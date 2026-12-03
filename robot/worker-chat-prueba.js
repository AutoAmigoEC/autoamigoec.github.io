/*
 * AutoAmigo · Servidor de PRUEBA del chat para pedir carreras (Cloudflare Worker, gratis).
 * Va en un worker APARTE (autoamigo-chat-prueba) para no tocar el servidor que ya funciona.
 *
 * Claves que pegas TÚ en Cloudflare (Settings -> Variables and Secrets), las mismas del otro servidor:
 *   GEMINI_KEY      clave gratis de Google AI Studio
 *   FIREBASE_SA     el archivo JSON completo de la cuenta de servicio de Firebase
 * Rutas: /chat/nuevo  /chat/leer  /chat/guardar  /chat/ia  /chat/pedir   (y /chat/enviar, el bot anterior que conversaba todo con IA)
 * Robot COMBINADO (aprobado): la página hace los pasos con botones; /chat/ia SOLO lee los datos del texto libre (JSON).
 */
const DB = 'https://autoamigo-be443-default-rtdb.firebaseio.com';
let acceso = null, accesoHasta = 0, accesoAuth = null, accesoAuthHasta = 0;

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors() });
    try {
      const url = new URL(req.url);
      if (req.method !== 'POST') return json({ ok: true, servicio: 'AutoAmigo chat (prueba)' });
      if (url.pathname.endsWith('/chat/nuevo')) return json(await chatNuevo(req, env));
      if (url.pathname.endsWith('/chat/leer')) return json(await chatLeer(await req.json(), env));
      if (url.pathname.endsWith('/chat/guardar')) return json(await chatGuardar(await req.json(), env));
      if (url.pathname.endsWith('/chat/ia')) return json(await chatIA(await req.json(), env));
      if (url.pathname.endsWith('/chat/pedir')) return json(await chatPedir(await req.json(), env));
      if (url.pathname.endsWith('/chat/enviar')) return json(await chatEnviar(req, await req.json(), env));
      return json({ ok: false, error: 'ruta' }, 404);
    } catch (e) {
      return json({ ok: false, error: String(e && e.message || e) }, 500);
    }
  }
};

// =====================================================================================================
// ---------------- Chat web para pedir carreras (prueba) ----------------
// Cada cliente tiene un link personal (chat.html?c=CODIGO). La conversación se guarda en Firebase
// (chatbot/<codigo>), así no se borra aunque cierre todo: al volver por el mismo link aparece completa.
// El bot entiende con Gemini (plan gratis en la prueba) y busca direcciones con NUESTRO paquete de lugares
// (mapas/paquetes/<pais>, armado desde OpenStreetMap) + la libreta de lugares; solo si no encuentra nada
// pregunta al buscador público. En la PRUEBA la carrera NO se manda a los conductores: queda en chatbotPruebas.
// =====================================================================================================
const CHAT_WEB = 'https://autoamigoec.github.io';
const CHAT_PAIS = 'ec';
const CHAT_MAX_DIA = 80;               // mensajes por chat al día (para no gastar el plan gratis)
const CHAT_CENTRO = { lat: -2.170, lng: -79.922 };   // Guayaquil: se prefieren lugares cerca de aquí si no hay ubicación
const CFG_DEF = { arranqueC: 50, kmC: 50, minimaC: 250 };

function codigoChat() { const a = new Uint8Array(18); crypto.getRandomValues(a); return b64urlBytes(a); }
function codigoValido(c) { return typeof c === 'string' && /^[A-Za-z0-9_-]{20,30}$/.test(c); }

async function chatNuevo(req, env) {
  const ip = req.headers.get('cf-connecting-ip') || '';
  const dia = diaEcuador(Date.now()), k = 'chatbotLimite/' + dia + '/' + (await huella('ip|' + ip));
  const n = (await db(env, 'GET', k)) || 0;
  if (n >= 30) throw new Error('Demasiados chats nuevos hoy desde esta conexión.');
  await db(env, 'PUT', k, n + 1);
  const c = codigoChat(), t = Date.now();
  await db(env, 'PUT', 'chatbot/' + c, { creado: t });   // la bienvenida con botones la pone la página
  return { ok: true, c };
}

async function chatLeer(b, env) {
  if (!codigoValido(b.c)) throw new Error('Link no válido.');
  const ch = await db(env, 'GET', 'chatbot/' + b.c);
  if (!ch) throw new Error('Este chat no existe.');
  return { ok: true, mensajes: ordenar(ch.mensajes), estado: ch.paso || null };
}
function ordenar(m) { return Object.keys(m || {}).map(k => Object.assign({ id: k }, m[k])).sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1)); }

async function chatEnviar(req, b, env) {
  if (!codigoValido(b.c)) throw new Error('Link no válido.');
  const texto = String(b.texto || '').trim().slice(0, 500);
  if (!texto) throw new Error('Escribe un mensaje.');
  const ruta = 'chatbot/' + b.c, ch = await db(env, 'GET', ruta);
  if (!ch) throw new Error('Este chat no existe.');
  const dia = diaEcuador(Date.now()), cont = (ch.limite && ch.limite.dia === dia) ? ch.limite.n : 0;
  if (cont >= CHAT_MAX_DIA) throw new Error('Llegaste al límite de mensajes de hoy en la prueba.');
  const t = Date.now(), nuevos = {};
  const yo = b.yo && isFinite(b.yo.lat) && isFinite(b.yo.lng) ? { lat: +b.yo.lat, lng: +b.yo.lng } : (ch.yo || null);
  nuevos[clave(t)] = { de: 'cliente', t, texto };
  const historial = ordenar(ch.mensajes).concat([{ de: 'cliente', t, texto }]).slice(-24);
  const estado = Object.assign({ lugares: {} }, ch.estado || {});
  let resp;
  try { resp = await conversar(env, historial, estado, yo, b.c); }
  catch (e) { resp = { texto: 'Perdón, tuve un problema para entenderte. ¿Me lo repites, por favor?', error: String(e && e.message || e) }; }
  const tb = Date.now() + 1, mb = { de: 'bot', t: tb, texto: resp.texto };
  // Botones de opciones solo cuando el bot de verdad está preguntando cuál de ellas (las nombra en su mensaje)
  if (resp.opciones && resp.opciones.length > 1) {
    const tn = normTxt(resp.texto), nombradas = resp.opciones.filter(o => tn.includes(normTxt(o.split(' · ')[0]).split(' ').slice(0, 3).join(' ')));
    if (nombradas.length >= 2) mb.opciones = resp.opciones;
  }
  if (resp.tarjeta) mb.tarjeta = resp.tarjeta;
  nuevos[clave(tb)] = mb;
  const up = {};
  Object.keys(nuevos).forEach(k => { up[ruta + '/mensajes/' + k] = nuevos[k]; });
  up[ruta + '/estado'] = estado; up[ruta + '/limite'] = { dia, n: cont + 1 };
  if (yo) up[ruta + '/yo'] = yo;
  await db(env, 'PATCH', '', up);
  return { ok: true, mensajes: Object.keys(nuevos).map(k => Object.assign({ id: k }, nuevos[k])) };
}

// ---------- Robot combinado: guardar la conversación, leer texto libre con IA, pedir ----------
function limpiarMsg(m) {
  if (!m || (m.de !== 'bot' && m.de !== 'cliente')) return null;
  const o = { de: m.de, t: Math.min(Date.now() + 60e3, +m.t || Date.now()), texto: String(m.texto || '').slice(0, 800) };
  if (Array.isArray(m.botones)) o.botones = m.botones.slice(0, 8).map(b => [String(b[0]).slice(0, 20), String(b[1]).slice(0, 120)]);
  if (m.tarjeta && typeof m.tarjeta === 'object') { const t = m.tarjeta; o.tarjeta = { o: String(t.o || '').slice(0, 120), od: String(t.od || '').slice(0, 120), d: String(t.d || '').slice(0, 120), dd: String(t.dd || '').slice(0, 120), km: +t.km || 0, min: +t.min || 0, precio: String(t.precio || '').slice(0, 12) }; }
  if (m.ubi && isFinite(m.ubi.lat) && isFinite(m.ubi.lng)) o.ubi = { lat: +m.ubi.lat, lng: +m.ubi.lng };
  return o;
}
async function chatGuardar(b, env) {
  if (!codigoValido(b.c)) throw new Error('Link no válido.');
  const ruta = 'chatbot/' + b.c, ch = await db(env, 'GET', ruta + '/creado');
  if (!ch) throw new Error('Este chat no existe.');
  const up = {};
  (Array.isArray(b.mensajes) ? b.mensajes.slice(0, 12) : []).forEach((m, i) => { const x = limpiarMsg(m); if (x) up[ruta + '/mensajes/' + clave(x.t + i)] = x; });
  const est = JSON.stringify(b.estado || {});
  if (est.length < 6000) up[ruta + '/paso'] = JSON.parse(est);
  await db(env, 'PATCH', '', up);
  return { ok: true };
}
// La IA NO conversa: solo lee el mensaje libre y devuelve los datos en JSON (prompt aprobado del simulador combinado)
async function chatIA(b, env) {
  if (!codigoValido(b.c)) throw new Error('Link no válido.');
  if (!env.GEMINI_KEY) throw new Error('sin clave');
  const ruta = 'chatbot/' + b.c, ch = await db(env, 'GET', ruta + '/limite');
  const dia = diaEcuador(Date.now()), cont = (ch && ch.dia === dia) ? ch.n : 0;
  if (cont >= CHAT_MAX_DIA) throw new Error('Llegaste al límite de mensajes de hoy en la prueba.');
  const t = String(b.texto || '').slice(0, 500);
  const PASOS = { dir: 'pidiendo la dirección', ref: 'pidiendo la referencia', dest: 'pidiendo el destino', confirmar: 'esperando que confirme el resumen', corregir: 'preguntando qué corregir', menu: 'menú principal' };
  const prompt = [
    'Eres el LECTOR DE DATOS del chat de AutoAmigo (unidades de transporte en Ecuador). No conversas: lees el mensaje del cliente y devuelves JSON.',
    'Datos que ya tenemos: ' + JSON.stringify(b.datos || {}).slice(0, 600),
    'Paso actual del robot: ' + (PASOS[b.paso] || 'inicio') + '.',
    'MENSAJE DEL CLIENTE: "' + t.replace(/"/g, "'") + '"',
    'Devuelve SOLO un JSON con: "intencion" ("pedir", "cotizar", "confirmar", "corregir", "cancelar", "central", "otro"), "sector" (sector, urbanización o lugar principal de recogida, bien escrito, o null), "detalle" (etapa, manzana, solar, villa o calle con formato "etapa Barlovento, Mz 3, solar 3", o null), "referencia" (o null), "sin_referencia" (true si dice que no tiene), "destino" (bien escrito, o null), "sin_destino" (true si no sabe o va con taxímetro), "cot_origen" y "cot_destino" (si pregunta el precio entre lugares; null si no los dice), "respuesta" (SOLO si intencion es "otro": respuesta corta y formal, de tú, nunca "usted", nunca "taxi" sino "unidad", sin emojis; si no, null).',
    'Reglas: la etapa, manzana o solar COMPLETAN el sector, no lo reemplazan. Corrige la ortografía ("isla mocli" → "Isla Mocolí", "etapaba varlovento" → etapa Barlovento, "el dorado" → C.C. El Dorado).'
  ].join('\n');
  const modelo = env.CHAT_MODEL || env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modelo + ':generateContent?key=' + env.GEMINI_KEY, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 300 } })
  });
  const j = await r.json();
  const txt = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts.map(p => p.text || '').join('');
  let datos = null; try { datos = JSON.parse(txt); } catch (e) { }
  await db(env, 'PUT', ruta + '/limite', { dia, n: cont + 1 });
  // Se guarda lo que leyó la IA: con esto armaremos NUESTRO propio lector para usar la IA cada vez menos
  if (datos) await db(env, 'POST', 'chatbotLecturas', { t: Date.now(), paso: b.paso || null, texto: t, datos });
  return { ok: true, datos };
}
// En la PRUEBA la carrera NO se manda a ningún conductor: queda guardada en chatbotPruebas
async function chatPedir(b, env) {
  if (!codigoValido(b.c)) throw new Error('Link no válido.');
  const k = b.carrera || {}, lugar = x => x ? { nombre: String(x.nombre || '').slice(0, 160), detalle: String(x.detalle || '').slice(0, 160), lat: isFinite(x.lat) ? +x.lat : null, lng: isFinite(x.lng) ? +x.lng : null } : null;
  await db(env, 'POST', 'chatbotPruebas', { t: Date.now(), chat: b.c, recogida: lugar(k.o), referencia: String(k.ref || '').slice(0, 200), destino: lugar(k.d), precio: String(k.precio || '').slice(0, 12), prueba: true });
  return { ok: true };
}

// ---------- El bot: Gemini con herramientas (buscar lugar, cotizar, pedir) ----------
const INSTRUCCIONES_BOT =
  'Eres el asistente de AutoAmigo, una empresa de taxis de Ecuador. Hablas en español de Ecuador, amable, corto y claro (máximo 2 o 3 frases).\n' +
  'Tu trabajo: ayudar al cliente a pedir un taxi. Necesitas el lugar de RECOGIDA y el DESTINO.\n' +
  'Reglas:\n' +
  '- Para cada lugar que diga el cliente, usa buscar_lugar. Si hay varias opciones parecidas, pregunta cuál es (muestra 2 a 4 opciones con su zona). Si hay una clara, úsala.\n' +
  '- Si el cliente dice "aquí", "donde estoy" o "mi ubicación", usa mi_ubicacion.\n' +
  '- Cuando tengas recogida y destino confirmados, usa cotizar y muéstrale el precio estimado; pregunta si confirma.\n' +
  '- Solo cuando el cliente confirme claramente (sí, dale, confirmo), usa pedir_carrera.\n' +
  '- Pregunta una referencia para encontrarlo (ej. "casa blanca, garita 2") si no la dio, pero no es obligatoria.\n' +
  '- No inventes lugares ni precios: usa solo lo que te devuelven las herramientas. El precio es estimado: se paga lo que marque el taxímetro, en efectivo.\n' +
  '- Si no entiendes o el cliente pide hablar con una persona, dile que la central lo atiende al número de AutoAmigo.\n' +
  '- No hables de otros temas que no sean los viajes de AutoAmigo.';
const HERRAMIENTAS = [{ functionDeclarations: [
  { name: 'buscar_lugar', description: 'Busca un lugar (dirección, ciudadela, centro comercial, calle, etc.) en Ecuador. Devuelve opciones con id.',
    parameters: { type: 'OBJECT', properties: { texto: { type: 'STRING', description: 'lo que dijo el cliente, ej. "riocentro ceibos"' } }, required: ['texto'] } },
  { name: 'mi_ubicacion', description: 'Devuelve la ubicación actual del cliente (si la compartió) como lugar con id.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'cotizar', description: 'Calcula distancia, tiempo y precio estimado entre dos lugares (ids de buscar_lugar o mi_ubicacion).',
    parameters: { type: 'OBJECT', properties: { recogida_id: { type: 'STRING' }, destino_id: { type: 'STRING' } }, required: ['recogida_id', 'destino_id'] } },
  { name: 'pedir_carrera', description: 'Pide la carrera. Solo después de que el cliente confirmó el precio.',
    parameters: { type: 'OBJECT', properties: { recogida_id: { type: 'STRING' }, destino_id: { type: 'STRING' }, referencia: { type: 'STRING' } }, required: ['recogida_id', 'destino_id'] } }
] }];

async function conversar(env, historial, estado, yo, codigo) {
  if (!env.GEMINI_KEY) throw new Error('sin clave');
  const modelo = env.CHAT_MODEL || env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  const contenidos = historial.map(m => ({ role: m.de === 'cliente' ? 'user' : 'model', parts: [{ text: m.texto }] }));
  let opciones = null, tarjeta = null;
  for (let vuelta = 0; vuelta < 5; vuelta++) {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + modelo + ':generateContent', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: INSTRUCCIONES_BOT }] }, contents: contenidos, tools: HERRAMIENTAS, generationConfig: { temperature: 0.3 } })
    });
    if (!r.ok) throw new Error('gemini ' + r.status);
    const j = await r.json(), partes = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
    const llamadas = partes.filter(p => p.functionCall);
    if (!llamadas.length) {
      const txt = partes.map(p => p.text || '').join('').trim() || '¿Me repites, por favor?';
      return { texto: txt, opciones, tarjeta };
    }
    contenidos.push({ role: 'model', parts: partes });
    const respuestas = [];
    for (const p of llamadas) {
      const f = p.functionCall, a = f.args || {};
      let res;
      try {
        if (f.name === 'buscar_lugar') {
          const lista = await buscarLugar(env, String(a.texto || ''), yo);
          lista.forEach(x => { estado.lugares[x.id] = x; });
          res = { opciones: lista.map(x => ({ id: x.id, nombre: x.nombre, zona: x.detalle })) };
          opciones = lista.length > 1 ? lista.slice(0, 4).map(x => x.nombre + (x.detalle ? ' · ' + x.detalle : '')) : null;
        } else if (f.name === 'mi_ubicacion') {
          if (!yo) res = { error: 'El cliente no compartió su ubicación. Pídele que toque el botón de ubicación o que escriba dónde está.' };
          else { const x = { id: 'yo', nombre: 'Tu ubicación actual', detalle: '', lat: yo.lat, lng: yo.lng }; estado.lugares.yo = x; res = { id: 'yo', nombre: x.nombre }; }
        } else if (f.name === 'cotizar') {
          const o = estado.lugares[a.recogida_id], d = estado.lugares[a.destino_id];
          if (!o || !d) res = { error: 'id de lugar no válido' };
          else { const q = await cotizarViaje(env, o, d); estado.cotizacion = { o: a.recogida_id, d: a.destino_id, km: q.km, min: q.min, precioC: q.precioC };
            res = { km: q.km, minutos: q.min, precio_estimado: '$' + (q.precioC / 100).toFixed(2) };
            tarjeta = { tipo: 'cotizacion', o: o.nombre, od: o.detalle || '', d: d.nombre, dd: d.detalle || '', km: q.km, min: q.min, precio: '$' + (q.precioC / 100).toFixed(2) }; opciones = null; }
        } else if (f.name === 'pedir_carrera') {
          const o = estado.lugares[a.recogida_id], d = estado.lugares[a.destino_id];
          if (!o || !d) res = { error: 'id de lugar no válido' };
          else { const q = estado.cotizacion && estado.cotizacion.o === a.recogida_id && estado.cotizacion.d === a.destino_id ? estado.cotizacion : await cotizarViaje(env, o, d);
            const idc = clave(Date.now());
            await db(env, 'PUT', 'chatbotPruebas/' + idc, { chat: codigo, t: Date.now(), o: { nombre: o.nombre, detalle: o.detalle || '', lat: o.lat, lng: o.lng }, d: { nombre: d.nombre, detalle: d.detalle || '', lat: d.lat, lng: d.lng }, referencia: String(a.referencia || '').slice(0, 200), km: q.km, precioC: q.precioC, estado: 'prueba' });
            await guardarEnLibreta(env, [o, d]);
            estado.carrera = idc;
            res = { ok: true, aviso: 'ES UNA PRUEBA: la carrera quedó guardada pero NO se envía a conductores. Díselo al cliente.' };
            tarjeta = { tipo: 'pedido', o: o.nombre, d: d.nombre, precio: '$' + (q.precioC / 100).toFixed(2) }; opciones = null; }
        } else res = { error: 'herramienta desconocida' };
      } catch (e) { res = { error: String(e && e.message || e) }; }
      respuestas.push({ functionResponse: { name: f.name, response: res } });
    }
    contenidos.push({ role: 'user', parts: respuestas });
  }
  return { texto: 'Perdón, me enredé. ¿Me dices otra vez desde dónde y a dónde vas?' };
}

// ---------- Buscar lugares: libreta propia -> paquete propio (OpenStreetMap) -> buscador público ----------
function normTxt(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
const VACIAS = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'en', 'al', 'y', 'a', 'por', 'calle', 'av', 'avenida', 'cdla', 'ciudadela', 'centro', 'comercial', 'cc']);
async function paqueteDe(pref) {
  const r = await fetch(CHAT_WEB + '/mapas/paquetes/' + CHAT_PAIS + '/' + pref + '.json', { cf: { cacheTtl: 86400, cacheEverything: true } });
  return r.ok ? r.json() : [];
}
// ---------- Motor de lugares: el MISMO archivo que usa la página (prueba-cliente/motor-lugares.js) ----------
/* AutoAmigo · Motor para entender lugares (lo usan el chat de prueba, la prueba con el robot aprobado y el servidor del chat).
 * Separa en lo que escribe el cliente QUÉ busca ("Nelson Market") de DÓNDE ("de Samborondón", "en la vía a la costa"),
 * exige que TODAS las palabras de lo que busca coincidan (antes bastaba con una y salían lugares equivocados)
 * y usa las zonas conocidas de Guayaquil para filtrar por sector aunque el mapa las nombre distinto. Gratis, sin servicios externos. */
var MotorLugares = (function () {
  function norm(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function km(a, b, c, d) { var r = Math.PI / 180, x = Math.pow(Math.sin((c - a) * r / 2), 2) + Math.cos(a * r) * Math.cos(c * r) * Math.pow(Math.sin((d - b) * r / 2), 2); return 2 * 6371 * Math.asin(Math.sqrt(x)); }
  // Zonas: [nombres como los escribe la gente, nombre bonito, caja [latMin, latMax, lngMin, lngMax] o centro [lat, lng, radio km]]
  var ZONAS = [
    [['via a samborondon', 'via samborondon', 'samborondon', 'samborondom', 'samboro'], 'Samborondón', { caja: [-2.175, -1.94, -79.888, -79.80] }],
    [['la puntilla', 'puntilla'], 'La Puntilla', { c: [-2.1536, -79.8656, 2.2] }],
    [['entre rios'], 'Entre Ríos', { c: [-2.1489, -79.8695, 1.6] }],
    [['isla mocoli', 'mocoli'], 'Isla Mocolí', { c: [-2.1044, -79.8617, 2.2] }],
    [['ciudad celeste'], 'Ciudad Celeste', { c: [-2.0563, -79.8600, 2.6] }],
    [['la aurora'], 'La Aurora', { c: [-2.0536, -79.8811, 3] }],
    [['villa club'], 'Villa Club', { c: [-2.0294, -79.9043, 2] }],
    [['via a la costa', 'via la costa', 'via costa'], 'Vía a la costa', { caja: [-2.25, -2.15, -80.12, -79.94] }],
    [['puerto azul'], 'Puerto Azul', { c: [-2.1906, -79.9676, 1.3] }],
    [['puerto seymour'], 'Puerto Seymour', { c: [-2.1863, -80.0042, 1.2] }],
    [['bosques de la costa'], 'Bosques de la Costa', { c: [-2.1808, -79.9690, 1] }],
    [['chongon'], 'Chongón', { c: [-2.2362, -80.0772, 2.5] }],
    [['duran', 'eloy alfaro'], 'Durán', { c: [-2.1700, -79.8300, 6] }],
    [['daule'], 'Daule', { caja: [-2.10, -1.80, -80.05, -79.88] }],
    [['centro de guayaquil', 'el centro', 'centro'], 'Centro de Guayaquil', { c: [-2.1930, -79.8850, 1.8] }],
    [['urdesa'], 'Urdesa', { c: [-2.1700, -79.9080, 1.5] }],
    [['kennedy'], 'Kennedy', { c: [-2.1620, -79.9000, 1.6] }],
    [['alborada'], 'Alborada', { c: [-2.1364, -79.8974, 1.8] }],
    [['sauces'], 'Sauces', { c: [-2.1300, -79.8920, 1.8] }],
    [['garzota'], 'La Garzota', { c: [-2.1536, -79.8730, 1.3] }],
    [['samanes'], 'Samanes', { c: [-2.1115, -79.9050, 1.8] }],
    [['ceibos', 'los ceibos'], 'Los Ceibos', { c: [-2.1660, -79.9383, 1.8] }],
    [['guasmo'], 'Guasmo', { c: [-2.2568, -79.8914, 2.5] }],
    [['mucho lote'], 'Mucho Lote', { c: [-2.0962, -79.9155, 1.8] }],
    [['norte de guayaquil', 'el norte'], 'Norte de Guayaquil', { caja: [-2.16, -2.05, -79.95, -79.86] }],
    [['sur de guayaquil', 'el sur'], 'Sur de Guayaquil', { caja: [-2.30, -2.20, -79.95, -79.86] }]
  ];
  var FRASES = []; ZONAS.forEach(function (z, i) { z[0].forEach(function (f) { FRASES.push([f, i]); }); });
  FRASES.sort(function (a, b) { return b[0].length - a[0].length; });
  var ZONA_PALABRA = {}; ZONAS.forEach(function (z, i) { z[0].forEach(function (f) { if (f.indexOf(' ') < 0) (ZONA_PALABRA[f] = ZONA_PALABRA[f] || []).push(i); }); });
  function dentro(z, lat, lng) {
    var g = z[2];
    if (g.caja) return lat >= g.caja[0] && lat <= g.caja[1] && lng >= g.caja[2] && lng <= g.caja[3];
    return km(g.c[0], g.c[1], lat, lng) <= g.c[2];
  }
  function centro(z) { var g = z[2]; return g.c ? { lat: g.c[0], lng: g.c[1] } : { lat: (g.caja[0] + g.caja[1]) / 2, lng: (g.caja[2] + g.caja[3]) / 2 }; }
  var VACIAS = { mi: 1, su: 1, tu: 1, el: 1, la: 1, los: 1, las: 1, de: 1, del: 1, en: 1, al: 1, y: 1, a: 1, por: 1, que: 1, queda: 1, esta: 1, cerca: 1, frente: 1, junto: 1,
    calle: 1, av: 1, avenida: 1, cdla: 1, ciudadela: 1, urb: 1, urbanizacion: 1, comercial: 1, cc: 1, mz: 1, manzana: 1, solar: 1, villa: 1, etapa: 1, via: 1, km: 1, sector: 1 };
  var SUAVES = { hospital: 1, clinica: 1, centro: 1, mall: 1, parque: 1, iglesia: 1, colegio: 1, escuela: 1, unidad: 1, educativa: 1, supermercado: 1, farmacia: 1, restaurante: 1, hotel: 1, banco: 1, gasolinera: 1, universidad: 1, edificio: 1, torre: 1, plaza: 1, tienda: 1, local: 1, conjunto: 1, casa: 1, departamento: 1, oficina: 1, trabajo: 1 };
  var ROMANOS = { 1: 'i', 2: 'ii', 3: 'iii', 4: 'iv', 5: 'v', 6: 'vi', 7: 'vii', 8: 'viii', 9: 'ix', 10: 'x', 11: 'xi', 12: 'xii' };
  // Separa: { palabras: lo que busca, numeros, zonas: [índices] }
  function separar(texto) {
    var t = ' ' + norm(texto) + ' ', zonas = [];
    FRASES.forEach(function (f) {
      var k = t.indexOf(' ' + f[0] + ' ');
      // Es zona solo si es todo lo que escribió o si va después de "de", "en", "del", "por" (así "Clínica Kennedy" sigue siendo un nombre)
      if (k >= 0 && t.trim() !== f[0] && !/ (de|en|del|por|la|sector|zona|via a|via)$/.test(t.slice(0, k))) k = -1;
      if (k >= 0) { var resto = t.replace(' ' + f[0] + ' ', ' ').trim();
        var quedan = resto.split(' ').filter(function (w) { return w && !VACIAS[w]; });
        if (!quedan.length || quedan.some(function (w) { return !/^\d+$/.test(w); })) { if (zonas.indexOf(f[1]) < 0) zonas.push(f[1]); t = ' ' + resto + ' '; } }
    });
    var todo = t.trim().split(' ');
    return { palabras: todo.filter(function (w) { return w.length >= 2 && !VACIAS[w] && !/^\d+$/.test(w); }),
      numeros: todo.filter(function (w) { return /^\d{1,2}$/.test(w); }).slice(0, 2), zonas: zonas };
  }
  // Puntaje de una fila [nombre, lat, lng, tipo, zona, ciudad] (o -1 si no sirve)
  function puntuar(f, q, cerca) {
    var nn = norm(f[0]).split(' '), zz = norm(detalle(f)).split(' '), p = 0, enNombre = 0;
    for (var i = 0; i < q.palabras.length; i++) {
      var w = q.palabras[i];
      if (nn.indexOf(w) >= 0) { p += 3; enNombre++; }
      else if (w.length >= 3 && nn.some(function (x) { return x.indexOf(w) === 0; })) { p += 2; enNombre++; }
      else if (zz.some(function (x) { return x.indexOf(w) === 0; })) p += 1;
      else if (ZONA_PALABRA[w] && ZONA_PALABRA[w].some(function (i) { return dentro(ZONAS[i], f[1], f[2]); })) p += 1;   // "samborondon": está dentro de esa zona
      else if (!SUAVES[w]) return -1;                   // TODAS las palabras deben aparecer (menos "hospital", "colegio"…)
    }
    if (!enNombre || q.palabras.every(function (w) { return SUAVES[w]; }) && q.palabras.length > 1 && enNombre < 2) return -1;                           // al menos una en el nombre
    if (q.zonas.length && !q.zonas.some(function (i) { return dentro(ZONAS[i], f[1], f[2]); })) return -1;
    q.numeros.forEach(function (d) { if (nn.indexOf(d) >= 0 || nn.indexOf(ROMANOS[d]) >= 0 || nn.indexOf(d + 'ta') >= 0 || nn.indexOf(d + 'da') >= 0 || nn.indexOf(d + 'ra') >= 0) p += 2.5; else if (nn.some(function (x) { return /^\d+$/.test(x); })) p -= 1; });
    var tipo = String(f[3] || '');
    if (q.palabras.some(function (w) { return tipo.indexOf(w) >= 0; })) p += 1.5;
    if (/parking|parqueadero/.test(tipo)) p -= 1.5;
    p -= Math.min(1.2, Math.max(0, nn.length - q.palabras.length - q.numeros.length) * 0.2);
    p += /^(ciudad|aeropuerto|sector|barrio)/.test(tipo) ? 0.6 : tipo === 'calle' ? -0.3 : 0.3;
    var c = cerca || { lat: -2.17, lng: -79.92 };
    return p - Math.min(3, km(c.lat, c.lng, f[1], f[2]) / 15);
  }
  // Zona y ciudad de cada lugar (dueño 3-dic: "revisa que no haya más errores así en todas las direcciones"):
  // el paquete ahora las saca de los LÍMITES reales de OpenStreetMap (urbanización/barrio/parroquia y cantón que CONTIENEN el punto).
  // Si no había límite, vienen con "~" = aproximado, y se dicen como "cerca de …", nunca como si fueran exactas.
  function parte(t) { t = String(t || ''); return t.charAt(0) === '~' ? 'cerca de ' + t.slice(1) : t; }
  // Cada lugar: [nombre, lat, lng, tipo, zona, ciudad, provincia, calle] (provincia y calle desde el 3-dic-2026)
  function sinRepetir(partes) { var out = []; partes.forEach(function (t) { if (t && !out.some(function (x) { return norm(x.replace(/^cerca de /, '')) === norm(t.replace(/^cerca de /, '')); })) out.push(t); }); return out; }
  function detalle(f) {          // corto, para decirlo: calle, zona, cantón
    if (f._d !== undefined) return f._d;
    return (f._d = sinRepetir([f[7] || '', parte(f[4]), parte(f[5])]).join(', '));
  }
  function direccion(f) {        // completo, como el buscador público: calle, zona, cantón, provincia, Ecuador
    return sinRepetir([f[7] || '', parte(f[4]), parte(f[5]), f[6] || '', 'Ecuador']).join(', ');
  }
  // Busca en filas ya cargadas. Devuelve [{nombre, detalle, lat, lng, s}]
  function buscarEn(filas, texto, cerca, max) {
    var q = typeof texto === 'string' ? separar(texto) : texto, out = [];
    if (q.zonas.length && q.palabras.every(function (w) { return SUAVES[w]; })) { var z = ZONAS[q.zonas[0]], cz = centro(z); return [{ nombre: z[1], detalle: '', lat: cz.lat, lng: cz.lng, s: 9 }]; }
    filas.forEach(function (f) { var s = puntuar(f, q, cerca); if (s > -1) out.push({ nombre: f[0], detalle: detalle(f), completo: direccion(f), lat: f[1], lng: f[2], s: s }); });
    out.sort(function (a, b) { return b.s - a.s; });
    var u = []; out.forEach(function (x) { if (!u.some(function (y) { return norm(y.nombre) === norm(x.nombre) && km(y.lat, y.lng, x.lat, x.lng) < 1.5; })) u.push(x); });
    // El nombre de la zona sale como la dice la gente (el mapa a veces la nombra distinto)
    if (q.zonas.length) u.forEach(function (x) { var zn = ZONAS[q.zonas[0]][1]; if (norm(x.detalle).indexOf(norm(zn)) < 0) x.detalle = zn + (x.detalle ? ' · ' + x.detalle : ''); });
    return u.slice(0, max || 5);
  }
  // Planes de búsqueda en orden: si el primero no encuentra nada se prueba el siguiente
  function planes(texto) {
    var q = separar(texto), out = [q];
    if (q.zonas.length && q.palabras.length) {
      var w = q.palabras.slice(); q.zonas.forEach(function (i) { norm(ZONAS[i][0][0]).split(' ').forEach(function (x) { if (x.length >= 2 && !VACIAS[x]) w.push(x); }); });
      out.push({ palabras: w, numeros: q.numeros, zonas: [] });
      out.push({ palabras: q.palabras, numeros: q.numeros, zonas: [] });
    }
    return out;
  }
  // Qué archivo del paquete hay que bajar: el de la palabra más larga de lo que busca
  function clave(texto, letras) {
    var q = typeof texto === 'string' ? separar(texto) : texto;
    if (!q.palabras.length) return null;
    var fuertes = q.palabras.filter(function (w) { return !SUAVES[w] && !ZONA_PALABRA[w]; });
    return (fuertes.length ? fuertes : q.palabras).slice().sort(function (a, b) { return b.length - a.length; })[0].slice(0, letras || 2);
  }
  return { detalle: detalle, direccion: direccion, planes: planes, norm: norm, km: km, separar: separar, buscarEn: buscarEn, clave: clave, ZONAS: ZONAS };
})();

async function buscarLugar(env, texto, yo) {
  const filasLibreta = [];
  // 1) Libreta propia (lugares ya usados por clientes y la central): van primero
  try {
    const lib = (await db(env, 'GET', 'libretaLugares')) || {};
    Object.keys(lib).forEach(k => { const x = lib[k]; if (isFinite(x.lat) && isFinite(x.lng)) filasLibreta.push([x.nombre, +x.lat, +x.lng, 'libreta', x.detalle || '', '']); });
  } catch (e) { }
  // 2) Paquete propio de OpenStreetMap, con los planes del motor (con zona → zona como nombre → sin zona)
  let lista = [];
  for (const q of MotorLugares.planes(texto)) {
    const c = MotorLugares.clave(q, 2);
    let filas = [];
    try { if (c) filas = await paqueteDe(c); } catch (e) { }
    lista = MotorLugares.buscarEn(filasLibreta.concat(filas), q, yo || CHAT_CENTRO, 5);
    if (lista.length) break;
  }
  // 3) Solo si no encontramos nada: buscador público gratuito (el mismo del panel)
  if (!lista.length) {
    try {
      const u = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=4&countrycodes=' + CHAT_PAIS + '&accept-language=es&q=' + encodeURIComponent(texto);
      const r = await fetch(u, { headers: { 'user-agent': 'AutoAmigo/1.0 (autoamigoec.github.io)' } });
      const j = r.ok ? await r.json() : [];
      lista = j.map(x => { const partes = String(x.display_name || '').split(','); return { nombre: partes[0].trim(), detalle: partes.slice(1, 3).join(',').trim(), lat: +x.lat, lng: +x.lon }; });
    } catch (e) { }
  }
  return lista.map(x => ({ id: 'P' + (+x.lat).toFixed(5) + ',' + (+x.lng).toFixed(5), nombre: x.nombre, detalle: x.detalle, lat: x.lat, lng: x.lng }));
}
async function guardarEnLibreta(env, lugares) {
  for (const x of lugares) {
    if (!x || x.id === 'yo') continue;
    const k = (await huella('lib|' + normTxt(x.nombre) + '|' + x.lat.toFixed(4) + ',' + x.lng.toFixed(4)));
    const prev = await db(env, 'GET', 'libretaLugares/' + k);
    await db(env, 'PUT', 'libretaLugares/' + k, { nombre: x.nombre, detalle: x.detalle || '', lat: x.lat, lng: x.lng, usos: ((prev && prev.usos) || 0) + 1, t: Date.now() });
  }
}
function km(a, b, c, d) { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 2 * 6371 * Math.asin(Math.sqrt(x)); }

async function cotizarViaje(env, o, d) {
  let kmR = null, min = null;
  try {
    const r = await fetch('https://router.project-osrm.org/route/v1/driving/' + o.lng + ',' + o.lat + ';' + d.lng + ',' + d.lat + '?overview=false', { headers: { 'user-agent': 'AutoAmigo/1.0' } });
    const j = r.ok ? await r.json() : null;
    if (j && j.routes && j.routes[0]) { kmR = j.routes[0].distance / 1000; min = Math.round(j.routes[0].duration / 60); }
  } catch (e) { }
  if (kmR == null) { kmR = km(o.lat, o.lng, d.lat, d.lng) * 1.3; min = Math.round(kmR / 0.42); }
  let cfg = {};
  try { cfg = (await db(env, 'GET', 'config')) || {}; } catch (e) { }
  const n = k => (isFinite(+cfg[k]) && cfg[k] !== null && cfg[k] !== '' ? +cfg[k] : CFG_DEF[k]);
  const precioC = Math.max(n('minimaC'), n('arranqueC') + Math.floor(kmR * 10) * Math.round(n('kmC') / 10));
  return { km: Math.round(kmR * 10) / 10, min: Math.max(1, min), precioC };
}


// ---------------- Firebase y utilidades (copiadas del servidor principal) ----------------
async function token(env, cuentas) {
  if (!cuentas && acceso && Date.now() < accesoHasta) return acceso;
  if (cuentas && accesoAuth && Date.now() < accesoAuthHasta) return accesoAuth;
  const sa = JSON.parse(env.FIREBASE_SA);
  const ahora = Math.floor(Date.now() / 1000);
  const cab = b64urlTexto(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const dat = b64urlTexto(JSON.stringify({ iss: sa.client_email, scope: cuentas ? 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/cloud-platform' : 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email', aud: 'https://oauth2.googleapis.com/token', iat: ahora, exp: ahora + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), ch => ch.charCodeAt(0));
  const k = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const firma = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, new TextEncoder().encode(cab + '.' + dat)));
  const jwt = cab + '.' + dat + '.' + b64urlBytes(firma);
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + jwt });
  const j = await r.json();
  if (!j.access_token) throw new Error('firebase: cuenta de servicio');
  if (cuentas) { accesoAuth = j.access_token; accesoAuthHasta = Date.now() + 50 * 60e3; return accesoAuth; }
  acceso = j.access_token; accesoHasta = Date.now() + 50 * 60e3;
  return acceso;
}
async function db(env, metodo, ruta, cuerpo) {
  const r = await fetch(DB + '/' + ruta + '.json', {
    method: metodo,
    headers: { authorization: 'Bearer ' + await token(env), 'content-type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
  });
  if (!r.ok) throw new Error('firebase ' + r.status);
  return r.json();
}
function diaEcuador(t) { return new Date(t - 5 * 3600e3).toISOString().slice(0, 10); }   // Ecuador: UTC-5 todo el año
async function huella(s) { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('aa|' + s))); return b64urlBytes(h).slice(0, 16); }
function clave(t) { return t.toString(36) + Math.random().toString(36).slice(2, 7); }
function b64urlBytes(u8) { let s = ''; u8.forEach(c => { s += String.fromCharCode(c); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function b64urlTexto(s) { return b64urlBytes(new TextEncoder().encode(s)); }
function cors() { return { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, GET, OPTIONS' }; }
function json(o, status) { return new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({ 'content-type': 'application/json' }, cors()) }); }
