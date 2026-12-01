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
async function buscarLugar(env, texto, yo) {
  const q = normTxt(texto), palabras = q.split(' ').filter(w => w.length >= 2), utiles = palabras.filter(w => !VACIAS.has(w));
  const usar = (utiles.length ? utiles : palabras);
  if (!usar.length) return [];
  const centro = yo || CHAT_CENTRO, hall = new Map();
  const puntuar = (nombre, zona, ciudad, lat, lng, extra) => {
    const nn = normTxt(nombre).split(' '), zz = normTxt(zona + ' ' + ciudad).split(' ');
    let p = 0;
    usar.forEach(w => { if (nn.some(x => x === w)) p += 3; else if (nn.some(x => x.startsWith(w))) p += 2; else if (zz.some(x => x.startsWith(w))) p += 1.2; });
    if (p < usar.length * 1.5) return -1;
    const dk = km(centro.lat, centro.lng, lat, lng);
    return p + extra - Math.min(3, dk / 15);
  };
  // 1) Libreta propia (lugares ya usados por clientes y la central)
  try {
    const lib = (await db(env, 'GET', 'libretaLugares')) || {};
    Object.keys(lib).forEach(k => { const x = lib[k]; const s = puntuar(x.nombre, x.detalle || '', '', x.lat, x.lng, 1.5 + Math.min(1, (x.usos || 0) / 10));
      if (s > 0) hall.set('L' + k, { id: 'L' + k, nombre: x.nombre, detalle: x.detalle || '', lat: x.lat, lng: x.lng, s }); });
  } catch (e) { }
  // 2) Paquete propio de OpenStreetMap (solo baja el archivito de la palabra más larga)
  try {
    const clave2 = usar.slice().sort((a, b) => b.length - a.length)[0].slice(0, 2);
    const filas = await paqueteDe(clave2);
    for (const f of filas) {
      const [nombre, lat, lng, tipo, zona, ciudad] = f;
      const bonus = /^(ciudad|aeropuerto|sector|barrio)/.test(tipo) ? 0.6 : (tipo === 'calle' ? -0.3 : 0.3);
      const s = puntuar(nombre, zona, ciudad, lat, lng, bonus);
      if (s > 0) { const id = 'P' + lat.toFixed(5) + ',' + lng.toFixed(5); const det = [zona, ciudad].filter(Boolean).join(', ');
        if (!hall.has(id) || hall.get(id).s < s) hall.set(id, { id, nombre, detalle: det, lat, lng, s }); }
    }
  } catch (e) { }
  let lista = Array.from(hall.values()).sort((a, b) => b.s - a.s);
  // quita repetidos con el mismo nombre muy cerca
  const fuera = []; lista.forEach(x => { if (!fuera.some(y => normTxt(y.nombre) === normTxt(x.nombre) && km(y.lat, y.lng, x.lat, x.lng) < 1.5)) fuera.push(x); });
  lista = fuera.slice(0, 5);
  // 3) Solo si no encontramos nada: buscador público gratuito
  if (!lista.length) {
    try {
      const u = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=4&countrycodes=' + CHAT_PAIS + '&accept-language=es&q=' + encodeURIComponent(texto);
      const r = await fetch(u, { headers: { 'user-agent': 'AutoAmigo/1.0 (autoamigoec.github.io)' } });
      const j = r.ok ? await r.json() : [];
      lista = j.map(x => { const lat = +x.lat, lng = +x.lon, partes = String(x.display_name || '').split(','); return { id: 'P' + lat.toFixed(5) + ',' + lng.toFixed(5), nombre: partes[0].trim(), detalle: partes.slice(1, 3).join(',').trim(), lat, lng }; });
    } catch (e) { }
  }
  return lista.map(x => ({ id: x.id, nombre: x.nombre, detalle: x.detalle, lat: x.lat, lng: x.lng }));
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
