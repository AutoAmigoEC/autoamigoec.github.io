/* GENERADO por herramientas/armar_telefono.py — no editar a mano. Se pega completo en Cloudflare (worker autoamigo-bot). */
/*
 * AutoAmigo · Servidor del BOT publicado (Cloudflare Worker "autoamigo-bot", plan gratis). Pedido del dueño 4-dic-2026.
 * Sirve al bot que escribe y a la llamada por internet (el ícono 📞 del chat). Va APARTE de los otros servidores.
 *
 * Secretos que pega el DUEÑO en Cloudflare (Settings → Variables and Secrets):
 *   ANTHROPIC_KEY   la clave de la consola de Anthropic (cerebro Claude)
 *   FIREBASE_SA     el archivo JSON de la cuenta de servicio de Firebase (para crear las carreras que ve el panel)
 * Enlace (Settings → Bindings → Add → Workers AI), nombre AI: el OÍDO propio de la llamada (Whisper, cuota gratis de Cloudflare; dueño 7-dic-2026)
 *
 * Rutas:
 *   POST /bot/pensar   la página manda la conversación; aquí se agrega la clave y se limita el uso
 *   POST /bot/carrera  crea la carrera en Firebase, IGUAL que el panel (el panel y los conductores la ven al instante)
 *   POST /bot/estado   el cliente consulta cómo va SU carrera (con el código secreto que recibió al crearla)
 *   POST /bot/cancelar el cliente cancela SU carrera mientras todavía se busca conductor (igual que el panel)
 *   GET  /bot/estado   (sin cuerpo) dice si el servidor está bien configurado
 *   POST /bot/cuenta   el cliente crea su cuenta (nombre, número y clave) la primera vez (dueño 6-dic-2026)
 *   POST /bot/entrar   entra con su número y clave desde otro dispositivo
 *   POST /bot/oir      la llamada manda la voz del cliente (audio WAV) y recibe el texto (Whisper en Cloudflare, sin Chrome)
 *   POST /bot/historial todas las carreras de ese número (bot, llamada, app del cliente, panel) para que el bot las conozca
 * Las carreras guardan "telK" (los últimos 9 dígitos del teléfono de quien viaja) y "cuentaK" (de quien la pidió) para buscarlas por número.
 */
const DB = 'https://autoamigo-be443-default-rtdb.firebaseio.com';
const ORIGENES = ['https://autoamigoec.github.io'];
const MODELOS = ['claude-sonnet-5-5', 'claude-haiku-5-5'];   // el cerebro lo elige la página entre estos; por defecto Sonnet
const LIM = { pensarIpDia: 600, pensarDia: 30000, carreraIpHora: 1e9, carreraTelDirHora: 10 };   // dueño 5-dic-2026: mismo número + misma dirección de recogida: 10 por hora; lo demás sin límite
const ESTADOS_VIVOS = ['pendiente', 'aceptada', 'ejecucion'];
const telK = t => { const d = String(t || '').replace(/\D/g, ''); return d.length >= 9 ? d.slice(-9) : ''; };   // mismo número aunque se escriba 09…, +593 9…, con espacios

// ---------- Misma lógica de precio y comisión que el panel (despacho.js). Si cambia allá, cambiarla aquí. ----------
const CONFIG_DEFECTO = { cascadaSeg: 10, prioridadMin: 20, rechazoSeg: 60, arranqueC: 50, kmC: 50, esperaC: 5, esperaCadaSeg: 30, gratisSeg: 30, minimaC: 250,
  comisionMinC: 50, comisionPct: 10, comisionDesdeC: 500, saldoAlertaC: 100 };
function cfgCompleta(cfg) {
  cfg = cfg || {}; const r = {};
  Object.keys(CONFIG_DEFECTO).forEach(k => { const n = Number(cfg[k]); r[k] = isFinite(n) && n >= 0 && cfg[k] !== null && cfg[k] !== '' && cfg[k] !== undefined ? n : CONFIG_DEFECTO[k]; });
  return r;
}
function comisionC(tarifaC, cfg) { cfg = cfgCompleta(cfg); if (tarifaC < cfg.comisionDesdeC) return cfg.comisionMinC; return Math.max(cfg.comisionMinC, Math.round(tarifaC * cfg.comisionPct / 100)); }
function distanciaKm(a, b, c, d) { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 2 * 6371 * Math.asin(Math.sqrt(x)); }
function tarifaEstimadaC(km, cfg) { cfg = cfgCompleta(cfg); return Math.max(cfg.minimaC, cfg.arranqueC + Math.floor(km * 10) * Math.round(cfg.kmC / 10)); }

// ---------- Límites simples por instancia (suficiente para cortar abusos) ----------
const cuentas = new Map();
function pasa(clave, max, ventanaMs) {
  const ahora = Date.now(), x = cuentas.get(clave);
  if (!x || ahora > x.hasta) { cuentas.set(clave, { n: 1, hasta: ahora + ventanaMs }); return true; }
  if (x.n >= max) return false;
  x.n++; return true;
}

const BOT = {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), origen = req.headers.get('origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(origen) });
    if (req.method === 'GET' && url.pathname.endsWith('/bot/estado'))
      return json({ ok: true, cerebro: !!env.ANTHROPIC_KEY, firebase: !!env.FIREBASE_SA, oido: !!env.AI, modelos: MODELOS }, 200, origen);
    if (req.method !== 'POST') return json({ ok: true, servicio: 'AutoAmigo bot' }, 200, origen);
    if (!ORIGENES.includes(origen) && !/^http:\/\/localhost(:\d+)?$/.test(origen)) return json({ ok: false, error: 'Origen no permitido' }, 403, origen);
    const ip = req.headers.get('cf-connecting-ip') || 'x';
    try {
      if (url.pathname.endsWith('/bot/oir')) return json(await oir(req, env, ip), 200, origen);
      const b = await req.json();
      if (url.pathname.endsWith('/bot/pensar')) return await pensar(b, env, ip, origen, ctx);
      if (url.pathname.endsWith('/bot/carrera')) return json(await crearCarrera(b, env, ip), 200, origen);
      if (url.pathname.endsWith('/bot/estado')) return json(await estadoCarrera(b, env), 200, origen);
      if (url.pathname.endsWith('/bot/cancelar')) return json(await cancelarCarrera(b, env), 200, origen);
      if (url.pathname.endsWith('/bot/cuenta')) return json(await crearCuenta(b, env, ip), 200, origen);
      if (url.pathname.endsWith('/bot/entrar')) return json(await entrar(b, env, ip), 200, origen);
      if (url.pathname.endsWith('/bot/historial')) return json(await historial(b, env), 200, origen);
      return json({ ok: false, error: 'ruta' }, 404, origen);
    } catch (e) {
      return json({ ok: false, error: String(e && e.message || e).slice(0, 200) }, 500, origen);
    }
  }
};

// La respuesta llega por partes (eventos de Anthropic tal cual) y se anota el gasto al final, sin demorar nada.
async function pensarEnVivo(cuerpo, env, origen, ctx) {
  cuerpo.stream = true;
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(cuerpo) });
  if (!r.ok && cuerpo.thinking) { delete cuerpo.thinking; return pensarEnVivo(cuerpo, env, origen, ctx); }   // si el modelo no acepta apagar el pensar, se pide normal
  if (!r.ok || !r.body) return new Response(await r.text(), { status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, cors(origen)) });
  const [alCliente, paraGasto] = r.body.tee();
  if (env.FIREBASE_SA && ctx && ctx.waitUntil) ctx.waitUntil((async () => {
    try {
      const t = await new Response(paraGasto).text(), u = {};
      for (const l of t.split('\n')) {
        if (l.indexOf('data: ') !== 0) continue;
        let e; try { e = JSON.parse(l.slice(6)); } catch (x) { continue; }
        if (e.type === 'message_start' && e.message && e.message.usage) Object.assign(u, e.message.usage);
        if (e.type === 'message_delta' && e.usage) Object.assign(u, e.usage);
      }
      await anotarGasto(env, cuerpo.model, u);
    } catch (e) { }
  })());
  return new Response(alCliente, { status: 200, headers: Object.assign({ 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }, cors(origen)) });
}

// ---------- Oído propio de la llamada (dueño 7-dic-2026: no depender del reconocimiento de voz de Chrome) ----------
// La página graba la voz del cliente (WAV, 16 kHz, mono) y la manda aquí; Whisper la convierte en texto.
// Cuota gratis de Cloudflare: 10.000 neuronas al día ≈ 214 minutos de voz; después $0,0005 por minuto.
const PISTA_OIDO = 'Llamada a AutoAmigo, cooperativa de unidades en Guayaquil, Ecuador. El cliente pide una unidad y dice su dirección: ' +
  'Urdesa, Alborada, Sauces, Samanes, Kennedy, Garzota, Ceibos, Los Ceibos, Vía a la Costa, Samborondón, La Puntilla, Isla Mocolí, Ciudad Celeste, ' +
  'Mall del Sol, San Marino, Policentro, Riocentro, Terminal Terrestre, aeropuerto, Malecón, Puerto Santa Ana, Mucho Lote, Orquídeas, Guayacanes, ' +
  'Pascuales, Bastión Popular, Fortín, Socio Vivienda, Martha de Roldós, Atarazana, Centenario, Puerto Seymour, Daule, Durán. Etapa, manzana, solar, villa.';
async function oir(req, env, ip) {
  if (!env.AI) return { ok: false, error: 'sin-oido' };
  if (!pasa('o|' + ip, 3000, 86400e3)) return { ok: false, error: 'limite' };
  const u = new Uint8Array(await req.arrayBuffer());
  if (u.length < 3000) return { ok: true, texto: '' };          // casi nada de audio
  if (u.length > 1500000) return { ok: false, error: 'largo' }; // más de unos 45 segundos
  let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  // Pista propia de cada cliente: los lugares que él pide siempre (la página los manda en ?p=). Van al final porque Whisper usa
  // sobre todo lo último de la pista; la lista general se acorta para que todo quepa (dueño 10-dic-2026).
  let propia = ''; try { propia = String(new URL(req.url).searchParams.get('p') || '').replace(/[^\p{L}\p{N} ,.'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 300); } catch (e) { }
  const pista = propia ? PISTA_OIDO.slice(0, 560 - propia.length).replace(/,[^,]*$/, '.') + ' Este cliente suele pedir: ' + propia + '.' : PISTA_OIDO;
  const r = await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: btoa(s), language: 'es', initial_prompt: pista, condition_on_previous_text: false });
  let t = String((r && r.text) || '').trim();
  if (/gracias por ver|por ver el video|suscr[ií]b|subt[ií]tulos|amara\.org|like y comparte|nos vemos en el pr[oó]ximo|^[\s.,!¡?¿]*$/i.test(t) || t.indexOf('AutoAmigo, cooperativa') >= 0 || t.indexOf('cliente suele pedir') >= 0) t = '';   // frases que Whisper inventa con ruido
  return { ok: true, texto: t };
}

// ---------- Cerebro (Claude) ----------
// Lo que gasta el cerebro, sumado por día (hora de Guayaquil) y por modelo en Firebase: botGasto/<día>/<modelo> (dueño 7-dic-2026).
// Precios oficiales de Anthropic en dólares por millón de tokens = millonésimas de dólar por token.
const PRECIO = { 'claude-haiku-5-5': { ent: 0.10, esc: 0.125, lee: 0.01, sal: 0.50 }, 'claude-sonnet-5-5': { ent: 2, esc: 2.5, lee: 0.10, sal: 10 } };
function anotarGasto(env, modelo, u) {
  const p = PRECIO[modelo]; if (!p || !u) return Promise.resolve();
  const ent = +u.input_tokens || 0, esc = +u.cache_creation_input_tokens || 0, lee = +u.cache_read_input_tokens || 0, sal = +u.output_tokens || 0;
  const micro = Math.round(ent * p.ent + esc * p.esc + lee * p.lee + sal * p.sal);   // millonésimas de dólar
  const dia = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10), mas = n => ({ '.sv': { increment: n } });
  return db(env, 'PATCH', 'botGasto/' + dia + '/' + modelo.replace(/\./g, '-'), { consultas: mas(1), entrada: mas(ent), cacheEscrito: mas(esc), cacheLeido: mas(lee), salida: mas(sal), microDolares: mas(micro) }).catch(() => {});
}
async function pensar(b, env, ip, origen, ctx) {
  if (!env.ANTHROPIC_KEY) return json({ error: 'Falta la clave ANTHROPIC_KEY en Cloudflare' }, 500, origen);
  if (!pasa('p|' + ip, LIM.pensarIpDia, 86400e3) || !pasa('p|todos', LIM.pensarDia, 86400e3)) return json({ error: 'Límite de uso de hoy' }, 429, origen);
  const sys = JSON.stringify(b.system || '');
  if (!/AutoAmigo/.test(sys) || sys.length > 80000 || !Array.isArray(b.messages) || !b.messages.length || b.messages.length > 120) return json({ error: 'Pedido no válido' }, 400, origen);
  const cuerpo = { model: MODELOS.includes(b.modelo) ? b.modelo : MODELOS[0], max_tokens: Math.min(+b.max_tokens || 700, 1200), system: b.system, messages: b.messages };
  if (Array.isArray(b.tools) && b.tools.length) cuerpo.tools = b.tools.slice(0, 30);
  if (b.rapido === true) cuerpo.thinking = { type: 'disabled' };   // la llamada: Haiku contesta sin pensar antes (más rápido; dueño 10-dic-2026)
  if (b.stream === true) return pensarEnVivo(cuerpo, env, origen, ctx);   // la llamada: el robot empieza a hablar mientras Claude escribe (dueño 10-dic-2026)
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(cuerpo) });
  const texto = await r.text();
  if (r.ok && env.FIREBASE_SA) { try { const g = anotarGasto(env, cuerpo.model, JSON.parse(texto).usage); if (ctx && ctx.waitUntil) ctx.waitUntil(g); } catch (e) { } }   // no demora la respuesta al cliente
  return new Response(texto, { status: r.status, headers: Object.assign({ 'content-type': 'application/json' }, cors(origen)) });
}

// ---------- Crear la carrera (igual que el panel) ----------
const txt = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n || 200);
const enEcuador = (la, lo) => typeof la === 'number' && typeof lo === 'number' && la > -5.1 && la < 1.7 && lo > -92.1 && lo < -75.1;
async function crearCarrera(b, env, ip) {
  if (!env.FIREBASE_SA) throw new Error('Falta FIREBASE_SA en Cloudflare');
  const cta = await autorizado(b, env); if (!cta) return { ok: false, error: 'cuenta' };
  const tel = String(b.telefono || '').replace(/[^\d+]/g, '');
  if (!/^\+?\d{9,15}$/.test(tel)) return { ok: false, error: 'telefono' };
  const o = b.recogida || {};
  if (!txt(o.dir) || !enEcuador(o.lat, o.lng)) return { ok: false, error: 'recogida' };
  const lugar = Math.round(o.lat * 1000) + ',' + Math.round(o.lng * 1000);   // misma dirección = mismo punto (unos 100 m)
  if (!pasa('c|' + ip, LIM.carreraIpHora, 3600e3) || !pasa('t|' + tel + '|' + lugar, LIM.carreraTelDirHora, 3600e3)) return { ok: false, error: 'limite' };
  let destino = null;
  if (b.destino && txt(b.destino.dir)) destino = enEcuador(b.destino.lat, b.destino.lng) ? { dir: txt(b.destino.dir), lat: b.destino.lat, lng: b.destino.lng } : { dir: txt(b.destino.dir) };
  const cfg = (await db(env, 'GET', 'config')) || {};
  const km = Number(b.km), conKm = destino && typeof destino.lat === 'number' && isFinite(km) && km > 0 && km < 400;
  const mascotas = Math.max(0, Math.min(5, Math.floor(+b.mascotas || 0))), silla = !!b.cocheSilla;
  const extraC = mascotas * 200 + (silla ? 200 : 0);   // $2.00 por CADA mascota y por coche de bebé o silla de ruedas (dueño 30-nov y 3-dic)
  const estC = conKm ? tarifaEstimadaC(km, cfg) + extraC : null;
  const notas = [txt(b.notas, 160),
    mascotas ? (mascotas > 1 ? mascotas + ' mascotas' : 'Mascota') + ' (+$' + (mascotas * 2).toFixed(2) + ')' : '',
    silla ? 'Coche de bebé o silla de ruedas (+$2.00)' : '', b.equipaje ? 'Equipaje grande' : '',
    (+b.pasajeros > 4) ? (+b.pasajeros) + ' pasajeros' : '', (silla || b.equipaje || +b.pasajeros > 4) ? 'UNIDAD GRANDE' : '',
    b.via === 'llamada' ? 'Pedida por llamada al robot' : 'Pedida por el bot'].filter(Boolean).join(' · ');
  const ahora = Date.now(), prog = Number(b.programadaPara) > ahora + 30 * 60e3 && Number(b.programadaPara) < ahora + 30 * 86400e3 ? Number(b.programadaPara) : null;
  const numero = await siguienteNumero(env);
  const id = '-B' + ahora.toString(36) + rnd(6), secreto = rnd(20);
  const c = {
    numero, estado: 'pendiente', creada: { '.sv': 'timestamp' }, ofertaDesde: prog ? prog - 20 * 60e3 : { '.sv': 'timestamp' },
    creadaPor: b.via === 'llamada' ? 'llamada' : 'bot', fuente: b.via === 'llamada' ? 'llamada' : 'bot',
    cliente: txt(b.cliente, 60) || 'Cliente del bot', telefono: tel, telK: telK(tel), cuentaK: cta.k,
    origen: { dir: txt(o.dir), lat: o.lat, lng: o.lng }, destino,
    precioFijo: false, tarifa: null, tarifaEstimadaC: estC, kmEstimado: conKm ? Math.round(km * 10) / 10 : null,
    comisionMinC: estC ? comisionC(estC, cfg) : cfgCompleta(cfg).comisionMinC,
    exacta: txt(b.referencia, 160), notas,
    extraC: extraC || null, mascotas: mascotas || null, grande: (silla || b.equipaje || +b.pasajeros > 4) || null,
    recogerEn: prog, activarEn: prog ? prog - 20 * 60e3 : null, programada: prog ? true : null
  };
  Object.keys(c).forEach(k => { if (c[k] === null || c[k] === undefined || c[k] === '') delete c[k]; });
  await db(env, 'PUT', 'carreras/' + id, c);
  await db(env, 'PUT', 'botCarreras/' + id, { secreto: await huella(secreto), telefono: tel, creada: { '.sv': 'timestamp' } });
  return { ok: true, id, numero, codigo: secreto, tarifaEstimadaC: estC, programada: !!prog };
}
async function siguienteNumero(env) {   // mismo contador que el panel (contador/carreras), con escritura condicionada para no repetir números
  for (let i = 0; i < 6; i++) {
    const r = await fetch(DB + '/contador/carreras.json', { headers: { authorization: 'Bearer ' + await token(env), 'X-Firebase-ETag': 'true' } });
    const etag = r.headers.get('ETag'), n = (await r.json()) || 1000;
    const w = await fetch(DB + '/contador/carreras.json', { method: 'PUT', headers: { authorization: 'Bearer ' + await token(env), 'if-match': etag, 'content-type': 'application/json' }, body: JSON.stringify(n + 1) });
    if (w.ok) return n + 1;
  }
  throw new Error('No se pudo sacar el número de carrera');
}

// ---------- Cómo va la carrera (solo para quien la pidió) ----------
async function estadoCarrera(b, env) {
  const id = String(b.id || ''), cod = String(b.codigo || '');
  if (!/^-B[a-z0-9]{8,20}$/.test(id) || cod.length < 10) return { ok: false, error: 'datos' };
  const reg = await db(env, 'GET', 'botCarreras/' + id);
  if (!reg || reg.secreto !== await huella(cod)) return { ok: false, error: 'codigo' };
  const c = await db(env, 'GET', 'carreras/' + id);
  if (!c) return { ok: true, estado: 'borrada' };
  const r = { ok: true, estado: c.estado, numero: c.numero, avisos: c.avisos || {}, tarifaEstimadaC: c.tarifaEstimadaC || null };
  if (c.conductor && c.estado !== 'pendiente') {
    const p = (await db(env, 'GET', 'conductores/' + c.conductor)) || {};
    r.conductor = { nombre: c.conductorNombre || p.nombre || '', unidad: c.unidad || p.unidad || '', placa: p.placa || '', vehiculo: p.vehiculo || p.colorCarro || '' };
    if (c.estado === 'aceptada' && c.origen && typeof c.origen.lat === 'number') {   // igual que el aviso del panel: ~24 km/h en ciudad
      const e = (await db(env, 'GET', 'estado/' + c.conductor)) || {};
      if (typeof e.lat === 'number') r.conductor.minutos = Math.max(1, Math.round(distanciaKm(e.lat, e.lng, c.origen.lat, c.origen.lng) * 1.3 / 0.4));
    }
  }
  if (c.estado === 'finalizada') r.totalC = c.tarifaC || Math.round((c.tarifa || 0) * 100);
  return r;
}

async function propia(b, env) {
  const id = String(b.id || ''), cod = String(b.codigo || '');
  if (!/^-B[a-z0-9]{8,20}$/.test(id) || cod.length < 10) return null;
  const reg = await db(env, 'GET', 'botCarreras/' + id);
  return reg && reg.secreto === await huella(cod) ? id : null;
}
async function cancelarCarrera(b, env) {
  let id = await propia(b, env), c = null;
  if (!id) {   // con la cuenta: cualquier carrera de ese número (bot, llamada, app, panel)
    const cta = await autorizado(b, env), x = String(b.id || '');
    if (!cta || !/^-[A-Za-z0-9_-]{6,40}$/.test(x)) return { ok: false, error: 'codigo' };
    c = await db(env, 'GET', 'carreras/' + x);
    if (!c || (telK(c.telefono) !== cta.k && c.cuentaK !== cta.k)) return { ok: false, error: 'codigo' };
    id = x;
  }
  c = c || await db(env, 'GET', 'carreras/' + id);
  if (!c) return { ok: false, error: 'no existe' };
  if (c.estado !== 'pendiente') return { ok: false, error: 'ya tiene conductor', estado: c.estado };
  await db(env, 'PATCH', 'carreras/' + id, { estado: 'cancelada', cancelada: { '.sv': 'timestamp' }, solicitudes: null, canceladaPor: 'cliente (bot)' });
  return { ok: true };
}

// ---------- Cuentas del cliente: número + clave (dueño 6-dic-2026) ----------
// La clave se guarda cifrada (PBKDF2 con sal); nadie puede leerla. Cada dispositivo recibe una "llave" (token) y no vuelve a pedir la clave.
async function cifrar(clave, sal) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(sal), iterations: 10000 }, k, 256);
  return b64urlBytes(new Uint8Array(bits));
}
async function nuevaLlave(env, k) {
  const t = rnd(32);
  await db(env, 'PATCH', 'botCuentas/' + k + '/llaves', { [await huella(t)]: { '.sv': 'timestamp' } });
  return t;
}
async function autorizado(b, env) {
  const k = telK(b.cuenta), t = String(b.token || '');
  if (!k || t.length < 20) return null;
  const ok = await db(env, 'GET', 'botCuentas/' + k + '/llaves/' + await huella(t));
  return ok ? { k } : null;
}
async function crearCuenta(b, env, ip) {
  const k = telK(b.telefono), nombre = txt(b.nombre, 40), clave = String(b.clave || '');
  if (!k) return { ok: false, error: 'telefono' };
  if (!nombre) return { ok: false, error: 'nombre' };
  if (clave.length < 4 || clave.length > 40) return { ok: false, error: 'clave' };
  if (!pasa('cta|' + ip, 20, 3600e3)) return { ok: false, error: 'limite' };
  if (await db(env, 'GET', 'botCuentas/' + k + '/clave')) return { ok: false, error: 'existe' };
  const sal = rnd(16);
  await db(env, 'PATCH', 'botCuentas/' + k, { nombre, sal, clave: await cifrar(clave, sal), creada: { '.sv': 'timestamp' } });
  return { ok: true, token: await nuevaLlave(env, k), nombre };
}
async function entrar(b, env, ip) {
  const k = telK(b.telefono), clave = String(b.clave || '');
  if (!k) return { ok: false, error: 'telefono' };
  if (!pasa('in|' + k, 8, 900e3) || !pasa('in|' + ip, 40, 900e3)) return { ok: false, error: 'intentos' };   // contra los que adivinan
  const c = await db(env, 'GET', 'botCuentas/' + k);
  if (!c || !c.clave) return { ok: false, error: 'nueva' };
  if (await cifrar(clave, c.sal) !== c.clave) return { ok: false, error: 'clave' };
  return { ok: true, token: await nuevaLlave(env, k), nombre: c.nombre || '' };
}
// Todas las carreras de ese número de los últimos 7 días (las que pidió para él y las que pidió para otros)
async function historial(b, env) {
  const cta = await autorizado(b, env); if (!cta) return { ok: false, error: 'cuenta' };
  const buscar = async campo => {
    try { return (await db(env, 'GET', 'carreras', undefined, 'orderBy=' + encodeURIComponent('"' + campo + '"') + '&equalTo=' + encodeURIComponent('"' + cta.k + '"') + '&limitToLast=25')) || {}; }
    catch (e) { return null; }   // falta el índice en las reglas de Firebase
  };
  const a = await buscar('telK'), d = await buscar('cuentaK');
  if (a === null && d === null) return { ok: true, carreras: [], aviso: 'indice' };
  const todas = Object.assign({}, a || {}, d || {}), desde = Date.now() - 7 * 86400e3, lista = [];
  for (const id of Object.keys(todas)) {
    const c = todas[id]; if (!c || (c.creada || 0) < desde) continue;
    const r = { id, numero: c.numero, estado: c.estado, creada: c.creada, cliente: c.cliente || '', telefono: c.telefono || '',
      origen: (c.origen || {}).dir || '', destino: (c.destino || {}).dir || '', referencia: c.exacta || '', fuente: c.fuente || c.creadaPor || 'panel',
      tarifaEstimadaC: c.tarifaEstimadaC || null, recogerEn: c.recogerEn || null, avisos: c.avisos || {} };
    if (c.estado === 'finalizada') r.totalC = c.tarifaC || Math.round((c.tarifa || 0) * 100);
    if (c.conductor && ESTADOS_VIVOS.includes(c.estado) && c.estado !== 'pendiente') {
      const p = (await db(env, 'GET', 'conductores/' + c.conductor)) || {};
      r.conductor = { nombre: c.conductorNombre || p.nombre || '', unidad: c.unidad || p.unidad || '', placa: p.placa || '', vehiculo: p.vehiculo || p.colorCarro || '' };
      // Dueño 12-dic-2026: por dónde viene y en cuánto tiempo (del GPS real del conductor, nunca inventado). Zona aproximada, sin su teléfono.
      const e = (await db(env, 'GET', 'estado/' + c.conductor)) || {};
      const meta = c.estado === 'aceptada' ? c.origen : c.destino;
      if (typeof e.lat === 'number' && typeof e.lng === 'number') {
        r.conductor.lat = Math.round(e.lat * 1000) / 1000; r.conductor.lng = Math.round(e.lng * 1000) / 1000;
        if (meta && typeof meta.lat === 'number') r.conductor.minutos = Math.max(1, Math.round(distanciaKm(e.lat, e.lng, meta.lat, meta.lng) * 1.3 / 0.4));   // igual que el aviso del panel: ~24 km/h
      }
    }
    lista.push(r);
  }
  lista.sort((x, y) => (y.creada || 0) - (x.creada || 0));
  return { ok: true, carreras: lista.slice(0, 25) };
}

// ---------- Firebase con la cuenta de servicio ----------
let acceso = null, accesoHasta = 0;
async function token(env) {
  if (acceso && Date.now() < accesoHasta) return acceso;
  const sa = JSON.parse(env.FIREBASE_SA);
  const ahora = Math.floor(Date.now() / 1000);
  const cab = b64urlTexto(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const dat = b64urlTexto(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email', aud: 'https://oauth2.googleapis.com/token', iat: ahora, exp: ahora + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), ch => ch.charCodeAt(0));
  const k = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const firma = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, new TextEncoder().encode(cab + '.' + dat)));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + cab + '.' + dat + '.' + b64urlBytes(firma) });
  const j = await r.json();
  if (!j.access_token) throw new Error('firebase: cuenta de servicio');
  acceso = j.access_token; accesoHasta = Date.now() + 50 * 60e3;
  return acceso;
}
async function db(env, metodo, ruta, cuerpo, consulta) {
  const r = await fetch(DB + '/' + ruta + '.json' + (consulta ? '?' + consulta : ''), { method: metodo, headers: { authorization: 'Bearer ' + await token(env), 'content-type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  if (!r.ok) throw new Error('firebase ' + r.status);
  return r.json();
}

// ---------- Utilidades ----------
function rnd(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); }
async function huella(s) { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('aa-bot|' + s))); return b64urlBytes(h).slice(0, 22); }
function b64urlBytes(u8) { let s = ''; u8.forEach(c => { s += String.fromCharCode(c); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function b64urlTexto(s) { return b64urlBytes(new TextEncoder().encode(s)); }
function cors(o) { return { 'access-control-allow-origin': o || '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, GET, OPTIONS', vary: 'origin' }; }
function json(o, status, origen) { return new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({ 'content-type': 'application/json' }, cors(origen)) }); }

export { tarifaEstimadaC, comisionC };   // para las pruebas

// ====================================================================================================
// AutoAmigo · ROBOT TELEFÓNICO (pedido del dueño 12-dic-2026: "llamar al número con PBX y todo").
// El cliente llama al número de SignalWire → SignalWire pregunta aquí qué hacer en cada turno (cXML, como Twilio).
// El cerebro es EL MISMO robot aprobado de la llamada de la página (pedir/index.html): se copia tal cual dentro de
// crearRobot() con herramientas/armar_telefono.py y corre aquí, en el servidor, con las mismas reglas y herramientas.
// SignalWire pone el oído (reconoce la voz) y la boca (lee el texto); nuestro servidor pone el cerebro.
// Cada llamada guarda su conversación en Firebase (llamadasTel/<CallSid>) entre turno y turno.
// ====================================================================================================
const TEL = {
  proyecto: 'd9bbda80-0ff5-4f47-8c43-54b65f9578cb',   // proyecto de SignalWire de AutoAmigo (solo se atienden llamadas de ese proyecto)
  voz: 'Polly.Lupe-Neural', idioma: 'es-US',          // voz en español latino
  oido: 'es-US',                                       // idioma del reconocimiento de voz
  velocidad: '110%',                                   // voz un poco más rápida (dueño 12-dic-2026)
  histMs: 90000,                                       // las carreras del número se vuelven a traer solo si pasó este tiempo o si pregunta por ellas
  esperaMs: 600,                                       // si el cerebro tarda más, dice "Un momento, por favor." y sigue pensando (dueño 12-dic: menos silencio)
  maxSilencios: 2,
};
const NOMBRES_OIDO = ['Urdesa', 'Alborada', 'Sauces', 'Samanes', 'Kennedy', 'Garzota', 'Los Ceibos', 'Vía a la Costa', 'Samborondón', 'La Puntilla', 'Isla Mocolí', 'Ciudad Celeste',
  'Mall del Sol', 'San Marino', 'Policentro', 'Riocentro', 'Terminal Terrestre', 'aeropuerto', 'Malecón', 'Puerto Santa Ana', 'Mucho Lote', 'Orquídeas', 'Guayacanes', 'Pascuales',
  'Bastión Popular', 'Fortín', 'Socio Vivienda', 'Martha de Roldós', 'Atarazana', 'Centenario', 'Puerto Seymour', 'Terranostra', 'Miraflores', 'Bellavista', 'Durán', 'Daule',
  'Plaza Lagos', 'Entre Ríos', 'Villa Club', 'La Aurora', 'Puerto Azul', 'Nelson Market', 'manzana', 'solar', 'villa', 'etapa', 'sin referencia'];

const xmlEsc = t => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function cxml(cuerpo) { return new Response('<?xml version="1.0" encoding="UTF-8"?><Response>' + cuerpo + '</Response>', { headers: { 'content-type': 'text/xml; charset=utf-8' } }); }
function decir(t) { return '<Say voice="' + TEL.voz + '" language="' + TEL.idioma + '"><prosody rate="' + TEL.velocidad + '">' + xmlEsc(t) + '</prosody></Say>'; }
// Dueño 12-dic-2026: "Déjame revisar" solo cuando hay que revisar algo que ya existe (sus carreras, su unidad, cancelar, lo que pagó);
// para dar datos (dirección, destino, referencia, precio, confirmar) va "Un momento, por favor" o "Dame un momento".
const ES_REVISAR = /\b(activa|activas|mi (unidad|carrera|conductor|chofer|taxi|carro|pedido)|mis carreras|conductor|chofer|placa|qu[eé] (carro|unidad)|d[oó]nde (viene|ven[ií]a|est[aá]|va)|por d[oó]nde|viene|ven[ií]a|falta|cu[aá]nto (tiempo|tarda|se demora|demora)|ya (viene|lleg)|lleg[oó]|cu[aá]nto (le )?(pagu[eé]|me cobr)|cancel|anul|revis|estado|demora|tarda)/i;
const rellenoPara = dicho => ES_REVISAR.test(dicho || '') ? 'Déjame revisar.' : (Math.random() < 0.5 ? 'Un momento, por favor.' : 'Dame un momento.');
function escuchar(base, t, pista) {
  const hints = NOMBRES_OIDO.concat(pista || []).map(x => String(x).replace(/,/g, ' ').slice(0, 90)).join(',');
  return '<Gather input="speech" language="' + TEL.oido + '" speechTimeout="auto" timeout="7" actionOnEmptyResult="true" method="POST" action="' + base + '/tel/turno" hints="' + xmlEsc(hints) + '">' +
    (t ? decir(t) : '') + '</Gather>' + '<Redirect method="POST">' + base + '/tel/turno</Redirect>';
}
const despide = t => /Gracias por (llamar a|confiar en) AutoAmigo/i.test(t || '');

// Hora de Ecuador para el robot (el servidor está en hora universal; la página usaba la hora del celular)
class FechaEC extends Date {
  constructor(...a) { super(...(a.length ? a : [Date.now()])); }
  _l() { return new Date(this.getTime() - 5 * 3600e3); }
  getHours() { return this._l().getUTCHours(); } getMinutes() { return this._l().getUTCMinutes(); } getSeconds() { return this._l().getUTCSeconds(); }
  getDay() { return this._l().getUTCDay(); } getDate() { return this._l().getUTCDate(); } getMonth() { return this._l().getUTCMonth(); } getFullYear() { return this._l().getUTCFullYear(); }
  toLocaleDateString(l, o) { return super.toLocaleDateString(l, Object.assign({ timeZone: 'America/Guayaquil' }, o || {})); }
  toLocaleTimeString(l, o) { return super.toLocaleTimeString(l, Object.assign({ timeZone: 'America/Guayaquil' }, o || {})); }
  toLocaleString(l, o) { return super.toLocaleString(l, Object.assign({ timeZone: 'America/Guayaquil' }, o || {})); }
  static now() { return Date.now(); }
}

// Un DOM "de mentira": la página dibuja el chat, aquí no hay pantalla. Todo lo que toque la pantalla no hace nada.
function nada(nombre) {
  const f = function () { return nada(nombre + '()'); };
  return new Proxy(f, {
    get(t, k) {
      if (k === Symbol.toPrimitive || k === 'toString' || k === 'valueOf') return () => '';
      if (k === 'then') return undefined;
      if (k === 'length') return 0;
      if (k === Symbol.iterator) return function* () { };
      if (typeof k === 'symbol') return undefined;
      t.__p = t.__p || {};
      if (k in t.__p) return t.__p[k];
      if (/^(value|textContent|innerHTML|innerText|className|href|search|hash|pathname|placeholder)$/.test(k)) return '';
      if (/^(hidden|checked|disabled)$/.test(k)) return false;
      if (k === 'offsetParent') return null;
      if (/^(scrollHeight|scrollTop|clientHeight|offsetHeight|offsetWidth|innerWidth|innerHeight)$/.test(k)) return 0;
      if (k === 'querySelectorAll' || k === 'getElementsByTagName') return () => [];
      return nada(nombre + '.' + k);
    },
    set(t, k, v) { t.__p = t.__p || {}; t.__p[k] = v; return true; },
    apply() { return nada(nombre + '()'); },
    construct() { return nada('new ' + nombre); },
  });
}

const PAGINA = 'https://autoamigoec.github.io/pedir/';
const cacheArchivos = new Map();
function entornoRobot(env, ctx, perfil, S) {
  const ls = {};
  if (perfil) ls.aa_perfil = JSON.stringify(perfil);
  if (S) ls.aa_bot = JSON.stringify(S);
  const localStorage = { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: k => { delete ls[k]; } };
  const fetchRobot = async (u, o) => {
    u = String(u);
    if (/bot-servidor\.json/.test(u)) return new Response(JSON.stringify({ url: 'https://interno' }), { headers: { 'content-type': 'application/json' } });
    if (u.indexOf('https://interno/') === 0) {   // las rutas del bot, sin salir del servidor
      const h = new Headers((o && o.headers) || {}); h.set('origin', 'https://autoamigoec.github.io');
      let cuerpo = o && o.body;
      if (/\/bot\/cancelar$/.test(u) && perfil && perfil.token) {   // por teléfono no hay código de la carrera: se cancela con la cuenta de quien llama
        try { const b = JSON.parse(cuerpo || '{}'); b.cuenta = b.cuenta || perfil.tel; b.token = b.token || perfil.token; cuerpo = JSON.stringify(b); } catch (e) { }
      }
      return BOT.fetch(new Request(u, { method: (o && o.method) || 'GET', headers: h, body: cuerpo }), env, ctx);
    }
    let abs = u;
    if (!/^https?:/.test(u)) abs = new URL(u, PAGINA).href;   // mapas y sectores, de la página publicada
    if (abs.indexOf('https://autoamigoec.github.io/') === 0) {
      if (!cacheArchivos.has(abs)) cacheArchivos.set(abs, fetch(abs, { cf: { cacheTtl: 3600 } }).then(r => r.ok ? r.text() : null).catch(() => null));
      const t = await cacheArchivos.get(abs);
      return new Response(t === null ? '[]' : t, { status: t === null ? 404 : 200, headers: { 'content-type': 'application/json' } });
    }
    return fetch(abs, o);
  };
  const G = {
    document: nada('document'), localStorage, navigator: nada('navigator'), location: nada('location'), speechSynthesis: nada('speechSynthesis'),
    SpeechSynthesisUtterance: function (t) { this.text = t; }, alert() { }, confirm() { return false; },
    addEventListener() { }, removeEventListener() { }, requestAnimationFrame: f => setTimeout(f, 16), matchMedia: () => ({ matches: false, addEventListener() { } }),
    setInterval: () => 0, clearInterval: () => { }, fetch: fetchRobot, Date: FechaEC, claude: undefined,
  };
  G.window = G;
  return G;
}

async function esperarRobot(R, ms) {
  const fin = Date.now() + ms;
  let quieto = 0;
  while (Date.now() < fin) {
    await new Promise(r => setTimeout(r, 50));
    if (R.S().pensando) { quieto = 0; continue; }
    if (++quieto >= 2) return true;
  }
  return false;
}
function vozDe(R, desde) {
  const S = R.S();
  return S.msgs.slice(desde).filter(m => m.de === 'robot' || m.de === 'auto').map(m => R.paraVoz(m.texto)).join(' ').replace(/\s+/g, ' ').trim().replace(/^\p{Ll}/u, x => x.toUpperCase());
}
async function guardarLlamada(env, sid, estado) { await db(env, 'PUT', 'llamadasTel/' + sid, { datos: JSON.stringify(estado), t: Date.now() }); }
async function leerLlamada(env, sid) { const x = await db(env, 'GET', 'llamadasTel/' + sid); return x && x.datos ? JSON.parse(x.datos) : null; }

async function telefono(req, env, ctx) {
  const url = new URL(req.url), base = url.origin;
  if (req.method !== 'POST') return cxml(decir('AutoAmigo.'));
  const f = Object.fromEntries((await req.formData()).entries());
  if (f.AccountSid !== TEL.proyecto) return new Response('no', { status: 403 });
  const sid = String(f.CallSid || '').replace(/[^\w-]/g, '').slice(0, 64);
  if (!sid) return new Response('no', { status: 400 });
  try {
    if (url.pathname.endsWith('/tel/entrante')) return await telEntrante(env, ctx, base, sid, f);
    if (url.pathname.endsWith('/tel/turno')) return await telTurno(env, ctx, base, sid, f);
    if (url.pathname.endsWith('/tel/espera')) return await telEspera(env, base, sid, +url.searchParams.get('n') || 1);
    return cxml('<Hangup/>');
  } catch (e) {
    try { await db(env, 'PUT', 'llamadasTel/_ultimoError', { t: Date.now(), e: String(e && e.stack || e).slice(0, 600) }); } catch (x) { }
    return cxml(decir('Disculpa, tuvimos un problema. Por favor, vuelve a llamar en unos minutos.') + '<Hangup/>');
  }
}

async function telEntrante(env, ctx, base, sid, f) {
  const k = telK(f.From);
  let perfil = { nombre: '', tel: k ? '0' + k : '', lugares: {} };
  if (k) {
    const cta = (await db(env, 'GET', 'botCuentas/' + k)) || {};
    perfil = { nombre: cta.nombre || '', tel: '0' + k, token: await nuevaLlave(env, k), lugares: cta.lugares || {} };
  }
  const R = crearRobot(entornoRobot(env, ctx, perfil, null));
  await R.listo(true);
  R.iniciarTel();
  const saludo = vozDe(R, 0);
  await R.antesDeGuardar();
  await guardarLlamada(env, sid, { S: R.S(), perfil, pista: R.pista(), silencios: 0, tHist: Date.now() });
  return cxml(escuchar(base, saludo, R.pista()));
}

async function telTurno(env, ctx, base, sid, f) {
  const t0 = Date.now();
  const est = await leerLlamada(env, sid);
  if (!est) return cxml(decir('Disculpa, se perdió la llamada. Por favor, vuelve a llamar.') + '<Hangup/>');
  let dicho = String(f.SpeechResult || '').trim();
  if (!dicho) {
    est.silencios = (est.silencios || 0) + 1;
    await guardarLlamada(env, sid, est);
    if (est.silencios > TEL.maxSilencios) return cxml(decir('No te escucho. Gracias por llamar a AutoAmigo.') + '<Hangup/>');
    return cxml(escuchar(base, '¿Sigues ahí? Te escucho.', est.pista));
  }
  est.silencios = 0;
  const T = { inicio: Date.now() - t0 };   // tiempos de este turno (para ver dónde se va el tiempo)
  const conHist = ES_REVISAR.test(dicho) || Date.now() - (est.tHist || 0) > TEL.histMs;
  const R = crearRobot(entornoRobot(env, ctx, est.perfil, est.S));
  await R.listo(conHist);
  if (conHist) est.tHist = Date.now();
  T.armar = Date.now() - t0;
  R.seguirTel();
  dicho = R.corregir(dicho);
  const desde = R.S().msgs.length + 1;
  let decidir, avisarPensado;
  const decidido = new Promise(r => { decidir = r; }), pensado = new Promise(r => { avisarPensado = r; });
  const trabajo = (async () => {
    R.enviar(dicho);
    await esperarRobot(R, 25000);
    T.pensar = Date.now() - t0;
    const voz = vozDe(R, desde) || 'Perdón, no te escuché bien. ¿Me repites, por favor?';
    avisarPensado(voz);
    const modo = await decidido;   // 'rapido': ya se contestó; 'lento': se dijo el relleno y /tel/espera espera la respuesta guardada
    await R.antesDeGuardar();
    await guardarLlamada(env, sid, Object.assign(est, { S: R.S() }, modo === 'lento' ? { listo: { voz, fin: despide(voz) } } : {}));
    T.guardar = Date.now() - t0;
    await db(env, 'PUT', 'llamadasTel/_tiempos/' + sid + '_' + R.S().msgs.length, Object.assign(T, { historial: conHist, relleno: modo === 'lento', dicho: dicho.slice(0, 80) })).catch(() => { });
  })();
  ctx.waitUntil(trabajo.catch(() => { }));
  const voz = await Promise.race([pensado, new Promise(r => setTimeout(() => r(null), Math.max(0, TEL.esperaMs - (Date.now() - t0))))   /* cuenta desde que llegó lo que dijo el cliente */]);
  if (voz !== null) { decidir('rapido'); return responder(base, voz, est.pista); }   // ya pensó: contesta ya y guarda por detrás
  decidir('lento');
  return cxml(decir(rellenoPara(dicho)) + '<Redirect method="POST">' + base + '/tel/espera?n=1</Redirect>');
}

async function telEspera(env, base, sid, n) {
  // Espera aquí mismo hasta ~8 s revisando cada 0,4 s (antes: pausa de 1 s y volver a preguntar), así responde apenas está lista
  let est = await leerLlamada(env, sid);
  for (let i = 0; i < 20 && !(est && est.listo); i++) { await new Promise(r => setTimeout(r, 400)); est = await leerLlamada(env, sid); }
  if (est && est.listo) {
    const voz = est.listo.voz; delete est.listo;
    await guardarLlamada(env, sid, est);
    return responder(base, voz, est.pista);
  }
  if (n > 3) return cxml(decir('Disculpa, no pude terminar tu pedido. Por favor, vuelve a llamar.') + '<Hangup/>');
  return cxml('<Redirect method="POST">' + base + '/tel/espera?n=' + (n + 1) + '</Redirect>');
}

function responder(base, voz, pista) {
  if (despide(voz)) return cxml(decir(voz) + '<Hangup/>');
  return cxml(escuchar(base, voz, pista));
}

// ====================================================================================================
// AutoAmigo · ROBOT TELEFÓNICO, OPCIÓN 2 (pedido del dueño 13-dic-2026: "hazla opción dos").
// Igual que la opción 1 (mismo cerebro aprobado, mismas reglas, ubicación del conductor, rellenos), pero el OÍDO y la VOZ son nuestros:
//  - SignalWire solo pasa el audio de la llamada en vivo a nuestro servidor (<Connect><Stream>, $0,003/min) y nos devuelve lo que decimos.
//  - Oído: Whisper en Cloudflare (el mismo de la llamada de la página), con la pista de lugares de cada cliente.
//  - Cuándo terminó de hablar: lo decidimos aquí midiendo el volumen (0,7 s de silencio). Si el cliente habla encima, el robot se calla.
//  - Voz: Cloudflare en español (aura-2-es); todos los clientes oyen la misma voz.
// La opción 1 (robot/telefono.js, rutas /tel/) queda intacta como respaldo; esta usa las rutas /tel2/.
// ====================================================================================================
const TEL2 = {
  voz: 'celeste',              // voz escogida por el dueño (13-dic-2026)
  velocidad: 1.2,              // 20 % más rápida: la escogida por el dueño (13-dic-2026)
  rellenoMs: 600,              // si el cerebro tarda más que esto desde que el cliente calló, dice el relleno
  silencioFinMs: 700,          // silencio que marca que el cliente terminó de hablar
  minHablaMs: 250,             // menos que esto es un ruido
  maxHablaMs: 30000,
  esperaAMediasMs: 2500,       // idea incompleta ("villa…", "este…"): espera a que siga
  sinRespuestaMs: 9000,        // silencio del cliente después de que el robot habló
  maxSilencios: 2,
};

// ---------- μ-law (el audio del teléfono) ----------
const ULAW_A_PCM = new Int16Array(256);
for (let i = 0; i < 256; i++) {
  const u = ~i & 0xff, s = u & 0x80, e = (u >> 4) & 7, m = u & 0x0f;
  let x = ((m << 3) + 0x84) << e; x -= 0x84;
  ULAW_A_PCM[i] = s ? -x : x;
}
function pcmAUlaw(x) {
  const s = x < 0 ? 0x80 : 0; if (x < 0) x = -x; if (x > 32635) x = 32635; x += 0x84;
  let e = 7; for (let m = 0x4000; (x & m) === 0 && e > 0; m >>= 1) e--;
  return ~(s | (e << 4) | ((x >> (e + 3)) & 0x0f)) & 0xff;
}
function b64ABytes(b) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
function bytesAB64(u) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
function wav8k(pcm) {   // PCM16 8 kHz mono → WAV (para Whisper)
  const n = pcm.length * 2, b = new ArrayBuffer(44 + n), v = new DataView(b);
  const t = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  t(0, 'RIFF'); v.setUint32(4, 36 + n, true); t(8, 'WAVE'); t(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); t(36, 'data'); v.setUint32(40, n, true);
  new Int16Array(b, 44).set(pcm);
  return new Uint8Array(b);
}

// ---------- Voz (Cloudflare aura-2-es) → μ-law 8 kHz para el teléfono ----------
// Ahorro (dueño 13-dic-2026): cada frase que el robot ya dijo se guarda y no se vuelve a pagar (saludo, rellenos, preguntas repetidas).
// Es la misma voz Celeste: solo se reutiliza el audio. Se guardan hasta 600 frases; las menos usadas se van primero.
const cacheVoz = new Map(), MAX_CACHE_VOZ = 600;
let vozStats = { generadas: 0, guardadas: 0 };
async function vozUlaw(env, texto) {
  const fija = texto.length <= 200;
  if (fija && cacheVoz.has(texto)) { const u0 = cacheVoz.get(texto); cacheVoz.delete(texto); cacheVoz.set(texto, u0); vozStats.guardadas++; return u0; }
  vozStats.generadas++;
  const r = await env.AI.run('@cf/deepgram/aura-2-es', { text: texto, speaker: TEL2.voz, encoding: 'linear16', sample_rate: 8000, container: 'none' });
  const buf = new Uint8Array(await new Response(r).arrayBuffer());
  let ini = 0;
  if (buf.length > 44 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) ini = 44;   // vino con cabecera WAV
  let pcm = new Int16Array(buf.buffer.slice(buf.byteOffset + ini, buf.byteOffset + ini + Math.floor((buf.length - ini) / 2) * 2));
  pcm = ajustarVoz(pcm, TEL2.velocidad);
  const u = new Uint8Array(pcm.length); for (let i = 0; i < pcm.length; i++) u[i] = pcmAUlaw(pcm[i]);
  if (fija) { cacheVoz.set(texto, u); if (cacheVoz.size > MAX_CACHE_VOZ) cacheVoz.delete(cacheVoz.keys().next().value); }
  return u;
}
// ---------- Ajuste de la voz (dueño 13-dic-2026: "hace unas pausas y habla medio lento") ----------
// 1) quita el silencio del inicio y del final y acorta las pausas largas; 2) la acelera sin volverla aguda (WSOLA).
function quitarPausas(pcm) {
  const V = 80, n = Math.floor(pcm.length / V), en = new Float32Array(n);   // 10 ms
  for (let i = 0; i < n; i++) { let e = 0; for (let j = 0; j < V; j++) { const x = pcm[i * V + j]; e += x * x; } en[i] = Math.sqrt(e / V); }
  const voz = i => en[i] > 220;
  let a = 0, b = n - 1; while (a < n && !voz(a)) a++; while (b > a && !voz(b)) b--;
  if (a >= b) return pcm;
  const sale = []; let sil = 0;
  for (let i = Math.max(0, a - 2); i <= Math.min(n - 1, b + 3); i++) {
    if (voz(i)) sil = 0; else sil++;
    if (sil > 12) continue;   // pausas de más de 120 ms se acortan
    sale.push(pcm.subarray(i * V, i * V + V));
  }
  const o = new Int16Array(sale.length * V); sale.forEach((f, k) => o.set(f, k * V)); return o;
}
function acelerar(x, f) {
  if (!f || Math.abs(f - 1) < 0.01 || x.length < 2000) return x;
  const N = 240, Hs = 120, Ha = Math.round(Hs * f), tol = 48;
  const w = new Float32Array(N); for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  const largo = Math.floor((x.length - N - tol) / Ha), out = new Float32Array(largo * Hs + N);
  let prev = 0;
  for (let k = 0; k < largo; k++) {
    const nom = k * Ha; let pos = nom;
    if (k > 0) {
      const nat = prev + Hs; let mejor = -Infinity;
      for (let d = -tol; d <= tol; d += 2) {
        const p = nom + d; if (p < 0 || p + N > x.length || nat + N > x.length) continue;
        let c = 0; for (let i = 0; i < N; i += 4) c += x[p + i] * x[nat + i];
        if (c > mejor) { mejor = c; pos = p; }
      }
    }
    for (let i = 0; i < N; i++) out[k * Hs + i] += x[pos + i] * w[i];
    prev = pos;
  }
  const o = new Int16Array(out.length); for (let i = 0; i < out.length; i++) o[i] = Math.max(-32768, Math.min(32767, Math.round(out[i])));
  return o;
}
function ajustarVoz(pcm, f) { return acelerar(quitarPausas(pcm), f); }

const frases = t => String(t || '').match(/[^.!?¿¡]*[¿¡]?[^.!?]*[.!?]+|[^.!?]+$/g)?.map(x => x.trim()).filter(Boolean) || [];

// ---------- Firma para que solo SignalWire (con nuestra respuesta) abra el audio ----------
async function firmaTel(env, txt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(env.ANTHROPIC_KEY || 'x')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return bytesAB64(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode('tel2|' + txt)))).replace(/[^A-Za-z0-9]/g, '').slice(0, 32);
}

// ---------- Muestras de voces para que el dueño escoja (dueño 13-dic-2026: "hay una lista de otras voces?") ----------
const VOCES2 = ['aquila', 'carina', 'celeste', 'diana', 'estrella', 'selena', 'alvaro', 'javier', 'nestor', 'sirio'];
const FRASE_MUESTRA = 'AutoAmigo, buenas noches. ¿Desde dónde te recogemos? Te recogemos en Plaza Lagos, en Samborondón. Tu unidad 12 va en camino y llega en unos ocho minutos.';
function paginaVoces() {
  return new Response('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Voces AutoAmigo</title>' +
    '<style>body{font-family:system-ui,sans-serif;max-width:560px;margin:24px auto;padding:0 16px;color:#1d2433}h1{font-size:1.3em}.v{display:flex;align-items:center;gap:12px;margin:10px 0;padding:10px;border:1px solid #dde;border-radius:10px}.v b{width:80px;text-transform:capitalize}audio{flex:1;min-width:0}</style>' +
    '<h1>Voces para el robot telefónico</h1><p>Se oyen con la calidad del teléfono. Frase: «' + FRASE_MUESTRA + '»</p>' +
    VOCES2.map(v => '<div class=v><b>' + v + '</b><audio controls preload=none src="muestra?voz=' + v + '"></audio></div>').join(''), { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

async function telefono2(req, env, ctx) {
  const url = new URL(req.url);
  if (url.pathname.endsWith('/tel2/voces')) return paginaVoces();
  if (url.pathname.endsWith('/tel2/muestra')) {
    const voz = url.searchParams.get('voz');
    if (VOCES2.indexOf(voz) < 0) return new Response('no', { status: 404 });
    if (!pasa('v|' + (req.headers.get('cf-connecting-ip') || 'x'), 60, 86400e3)) return new Response('limite', { status: 429 });
    const vel = Math.min(1.4, Math.max(1, +url.searchParams.get('vel') || 1));
    if (vel === 1 && !url.searchParams.get('pausas')) {
      const r = await env.AI.run('@cf/deepgram/aura-2-es', { text: FRASE_MUESTRA, speaker: voz, encoding: 'linear16', sample_rate: 8000, container: 'wav' });
      return new Response(r, { headers: { 'content-type': 'audio/wav', 'cache-control': 'public, max-age=86400' } });
    }
    // Como sonará en la llamada: frase por frase, sin pausas largas y a la velocidad pedida
    const partes = [];
    for (const f of frases(FRASE_MUESTRA)) {
      const r = await env.AI.run('@cf/deepgram/aura-2-es', { text: f, speaker: voz, encoding: 'linear16', sample_rate: 8000, container: 'none' });
      const b = new Uint8Array(await new Response(r).arrayBuffer()); const ini = (b[0] === 0x52 && b[1] === 0x49) ? 44 : 0;
      partes.push(ajustarVoz(new Int16Array(b.buffer.slice(b.byteOffset + ini, b.byteOffset + ini + Math.floor((b.length - ini) / 2) * 2)), vel));
    }
    const todo = new Int16Array(partes.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of partes) { todo.set(p, o); o += p.length; }
    return new Response(wav8k(todo), { headers: { 'content-type': 'audio/wav', 'cache-control': 'public, max-age=86400' } });
  }
  if (url.pathname.endsWith('/tel2/entrante')) {
    if (req.method !== 'POST') return cxml(decir('AutoAmigo.'));
    const f = Object.fromEntries((await req.formData()).entries());
    if (f.AccountSid !== TEL.proyecto) return new Response('no', { status: 403 });
    const sid = String(f.CallSid || '').replace(/[^\w-]/g, '').slice(0, 64), desde = String(f.From || '').slice(0, 20);
    const firma = await firmaTel(env, sid + '|' + desde);
    const wss = url.origin.replace(/^http/, 'ws') + '/tel2/audio';
    return cxml('<Connect><Stream url="' + xmlEsc(wss) + '"><Parameter name="sid" value="' + xmlEsc(sid) + '"/><Parameter name="desde" value="' + xmlEsc(desde) + '"/><Parameter name="firma" value="' + firma + '"/></Stream></Connect><Hangup/>');
  }
  if (url.pathname.endsWith('/tel2/audio')) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket', { status: 426 });
    const par = new WebSocketPair(), ws = par[1];
    ws.accept();
    const llamada = new Llamada2(env, ctx, ws);
    ctx.waitUntil(llamada.fin);
    return new Response(null, { status: 101, webSocket: par[0] });
  }
  return new Response('no', { status: 404 });
}

class Llamada2 {
  constructor(env, ctx, ws) {
    this.env = env; this.ctx = ctx; this.ws = ws; this.R = null; this.sid = ''; this.streamSid = '';
    this.fin = new Promise(r => { this.terminar = r; });
    this.v = { hablando: false, frames: [], previos: [], hablaMs: 0, silMs: 0, piso: 200, seguidos: 0 };
    this.robot = { hablando: false, marca: 0, hastaMs: 0, cola: Promise.resolve(), gen: 0 };
    this.pedazo = ''; this.tPedazo = null; this.extra = ''; this.ocupado = false; this.colgar = false; this.silencios = 0; this.tSilencio = null;
    this.diario = []; this.t0 = Date.now();
    ws.addEventListener('message', e => this.mensaje(e.data).catch(err => this.error(err)));
    ws.addEventListener('close', () => this.cerrar());
    ws.addEventListener('error', () => this.cerrar());
  }
  anotar(x) { this.diario.push(((Date.now() - this.t0) / 1000).toFixed(1) + 's ' + x); }
  async error(err) {
    this.anotar('ERROR ' + String(err && err.stack || err).slice(0, 300));
    try { await db(this.env, 'PUT', 'llamadasTel/_ultimoError', { t: Date.now(), e: String(err && err.stack || err).slice(0, 600) }); } catch (x) { }
  }
  async cerrar() {
    if (this.cerrada) return; this.cerrada = true;
    clearTimeout(this.tSilencio); clearTimeout(this.tPedazo);
    try { await db(this.env, 'PUT', 'llamadasTel2/' + (this.sid || ('x' + Date.now())), { t: Date.now(), dur: Math.round((Date.now() - this.t0) / 1000), diario: this.diario.slice(-120) }); } catch (e) { }
    try { this.ws.close(); } catch (e) { }
    this.terminar();
  }
  enviarWs(o) { try { this.ws.send(JSON.stringify(o)); } catch (e) { } }

  async mensaje(data) {
    const m = JSON.parse(data);
    if (m.event === 'start') return this.empezar(m.start || {});
    if (m.event === 'media' && this.R) return this.audio(b64ABytes(m.media.payload));
    if (m.event === 'mark') { if (m.mark && m.mark.name === 'r' + this.robot.marca) this.robotTermino(); return; }
    if (m.event === 'stop') return this.cerrar();
  }

  async empezar(st) {
    this.streamSid = st.streamSid || ''; const p = st.customParameters || {};
    this.sid = String(p.sid || st.callSid || '').replace(/[^\w-]/g, '').slice(0, 64);
    if (!p.firma || p.firma !== await firmaTel(this.env, this.sid + '|' + String(p.desde || ''))) { this.anotar('firma mala'); return this.cerrar(); }
    const k = telK(p.desde);
    let perfil = { nombre: '', tel: k ? '0' + k : '', lugares: {} };
    if (k) { const cta = (await db(this.env, 'GET', 'botCuentas/' + k)) || {}; perfil = { nombre: cta.nombre || '', tel: '0' + k, token: await nuevaLlave(this.env, k), lugares: cta.lugares || {} }; }
    this.R = crearRobot(entornoRobot(this.env, this.ctx, perfil, null));
    await this.R.listo(true); this.tHist = Date.now();
    this.R.iniciarTel();
    this.pista = (this.R.pista() || []).join(', ').slice(0, 300);
    const saludo = vozDe(this.R, 0); this.anotar('ROBOT ' + saludo);
    this.decir(saludo);
  }

  // ---------- Hablar (con la voz nuestra) ----------
  decir(texto, opciones) {
    const gen = this.robot.gen;
    this.robot.cola = this.robot.cola.then(async () => {
      for (const f of frases(texto)) {
        if (gen !== this.robot.gen || this.cerrada) return;
        const u = await vozUlaw(this.env, f);
        if (gen !== this.robot.gen || this.cerrada) return;
        this.robot.hablando = true; clearTimeout(this.tSilencio);
        for (let i = 0; i < u.length; i += 160) this.enviarWs({ event: 'media', streamSid: this.streamSid, media: { payload: bytesAB64(u.subarray(i, i + 160)) } });
        this.robot.hastaMs = Math.max(Date.now(), this.robot.hastaMs) + u.length / 8;
      }
      if (gen !== this.robot.gen) return;
      const marca = ++this.robot.marca; this.enviarWs({ event: 'mark', streamSid: this.streamSid, mark: { name: 'r' + marca } });
      clearTimeout(this.tFinVoz);   // por si SignalWire no devuelve la marca: se da por terminado cuando debería acabar de sonar
      this.tFinVoz = setTimeout(() => { if (marca === this.robot.marca && this.robot.hablando) this.robotTermino(); }, Math.max(0, this.robot.hastaMs - Date.now()) + 400);
      if (opciones && opciones.colgar) this.colgar = true;
    }).catch(e => this.error(e));
    return this.robot.cola;
  }
  callar() {   // el cliente habló encima: se corta lo que el robot estaba diciendo
    this.robot.gen++; this.robot.hablando = false; this.robot.hastaMs = 0;
    this.enviarWs({ event: 'clear', streamSid: this.streamSid });
  }
  robotTermino() {
    this.robot.hablando = false; clearTimeout(this.tFinVoz);
    if (this.colgar) return setTimeout(() => this.cerrar(), 300);
    clearTimeout(this.tSilencio);
    this.tSilencio = setTimeout(() => this.sinRespuesta(), TEL2.sinRespuestaMs);
  }
  sinRespuesta() {
    if (this.v.hablando || this.ocupado || this.robot.hablando) return;
    this.silencios++;
    if (this.silencios > TEL2.maxSilencios) return this.decir('No te escucho. Gracias por llamar a AutoAmigo.', { colgar: true });
    this.decir('¿Sigues ahí? Te escucho.');
  }

  // ---------- Oír: volumen cada 20 ms para saber cuándo empieza y termina de hablar ----------
  audio(u) {
    const pcm = new Int16Array(u.length); let e = 0;
    for (let i = 0; i < u.length; i++) { const x = ULAW_A_PCM[u[i]]; pcm[i] = x; e += x * x; }
    const rms = Math.sqrt(e / Math.max(1, u.length)), ms = u.length / 8, v = this.v;
    if (!v.hablando) v.piso = rms < v.piso ? v.piso * 0.9 + rms * 0.1 : v.piso * 0.995 + rms * 0.005;   // ruido de fondo
    const encima = this.robot.hablando || Date.now() < this.robot.hastaMs;
    const umbral = Math.max(encima ? 900 : 450, v.piso * (encima ? 4 : 2.6));
    if (!v.hablando) {
      v.previos.push(pcm); if (v.previos.length > 15) v.previos.shift();   // 300 ms antes de que empiece
      v.seguidos = rms > umbral ? v.seguidos + 1 : 0;
      if (v.seguidos >= (encima ? 15 : 3)) {   // empezó a hablar (encima del robot hace falta más: 300 ms, para que un "ajá" o ruido no lo corte)
        v.hablando = true; v.frames = v.previos.slice(); v.previos = []; v.hablaMs = v.seguidos * 20; v.silMs = 0; v.encima = encima;
        clearTimeout(this.tSilencio); this.silencios = 0;
        if (encima) { this.callar(); this.anotar('(habló encima: el robot se calla)'); }
        if (this.tPedazo) { clearTimeout(this.tPedazo); this.tPedazo = null; }
      }
      return;
    }
    v.frames.push(pcm);
    if (rms > Math.max(300, v.piso * 1.8)) { v.hablaMs += ms; v.silMs = 0; } else v.silMs += ms;
    const total = v.frames.length * 20;
    if (v.silMs >= TEL2.silencioFinMs || total >= TEL2.maxHablaMs) {
      const frames = v.frames.slice(0, Math.max(1, v.frames.length - Math.floor((v.silMs - 200) / 20)));
      const hablo = v.hablaMs;
      v.hablando = false; v.frames = []; v.seguidos = 0;
      if (hablo < TEL2.minHablaMs) { if (!this.robot.hablando) this.robotTermino(); return; }
      const pcmTodo = new Int16Array(frames.reduce((a, f) => a + f.length, 0)); let o = 0; for (const f of frames) { pcmTodo.set(f, o); o += f.length; }
      this.oyo(pcmTodo, hablo, Date.now()).catch(err => this.error(err));
    }
  }

  async whisper(pcm, conPista) {
    const pista = conPista && this.pista ? PISTA_OIDO.slice(0, 560 - this.pista.length).replace(/,[^,]*$/, '.') + ' Este cliente suele pedir: ' + this.pista + '.' : PISTA_OIDO;
    const r = await this.env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: bytesAB64(wav8k(pcm)), language: 'es', initial_prompt: pista, condition_on_previous_text: false });
    let t = String((r && r.text) || '').trim();
    if (/gracias por ver|por ver el video|suscr[ií]b|subt[ií]tulos|amara\.org|like y comparte|nos vemos en el pr[oó]ximo|cliente suele|suele pedir|llamada a autoamigo|cooperativa de unidades|^[\s.,!¡?¿]*$/i.test(t)) t = '';
    return t;
  }

  async oyo(pcm, hablo, tCallo) {
    const tw = Date.now();
    let t = await this.whisper(pcm, true);
    // Mismas revisiones que la llamada de la página (dueño 11-dic-2026): vacío, muy corto o un "gracias" suelto = se vuelve a oír sin la pista
    const norm = x => this.R.norm(x || ''), pal = x => (norm(x) ? norm(x).split(' ').length : 0);
    const dudoso = (hablo >= 600 && !pal(t)) || (hablo >= 2500 && pal(t) < hablo / 1000) || (hablo >= 900 && /^(muchas |mil )?gracias( a ti| igualmente)?$|^(chao|adios|hasta luego|bye)$/.test(norm(t)));
    if (dudoso) { const t2 = await this.whisper(pcm, false); if (pal(t2) > pal(t) || (pal(t2) && /gracias|chao|adios|hasta luego|bye/.test(norm(t)))) t = t2; }
    this.anotar('CLIENTE «' + t + '» (oído ' + (Date.now() - tw) + ' ms)');
    if (!t) { if (!this.robot.hablando && !this.ocupado) this.robotTermino(); return; }
    const S = this.R.S(), ultR = (S.msgs.filter(m => m.de === 'robot').slice(-1)[0] || {}).texto || '';
    if (/^(la )?referencia$/.test(norm(t)) && /sin referencia/i.test(ultR)) t = 'Sin referencia';
    t = this.R.corregir(t);
    if (this.ocupado) { this.extra = (this.extra ? this.extra + ' ' : '') + t; return; }   // habló mientras pensaba: se suma
    if (this.pedazo) { t = this.pedazo + ' ' + t; this.pedazo = ''; }
    if (this.R.aMedias(t)) {   // idea incompleta: espera callado a que siga
      this.pedazo = t;
      this.tPedazo = setTimeout(() => { this.tPedazo = null; if (!this.pedazo || this.v.hablando) return; const x = this.pedazo; this.pedazo = ''; this.turno(x, Date.now()); }, TEL2.esperaAMediasMs);
      return;
    }
    if (/^(muchas |mil )?gracias( a ti| igualmente)?$|^(chao|adios|hasta luego|bye)$/.test(norm(t)) && /\?\s*$|\b(dime|me falta|necesito|ind[ií]came|conf[ií]rmame)\b/i.test(ultR)) {
      const preg = ((ultR.match(/[^.!?]*\?\s*$/) || [''])[0]).replace(/\*/g, '').trim();
      return this.decir('Perdón, no te escuché bien. ' + (preg ? preg.charAt(0).toUpperCase() + preg.slice(1) : '¿Me repites, por favor?'));
    }
    return this.turno(t, tCallo);
  }

  async turno(dicho, tCallo) {
    this.ocupado = true;
    const R = this.R, T = { oido: Date.now() - tCallo };
    if (ES_REVISAR.test(dicho) || Date.now() - (this.tHist || 0) > TEL.histMs) { await R.listo(true); this.tHist = Date.now(); }
    R.seguirTel();
    const desde = R.S().msgs.length + 1;
    let dijoRelleno = false;
    const tRelleno = setTimeout(() => { dijoRelleno = true; this.decir(rellenoPara(dicho)); }, Math.max(0, TEL2.rellenoMs - (Date.now() - tCallo)));
    R.enviar(dicho);
    await esperarRobot(R, 25000);
    clearTimeout(tRelleno);
    T.pensar = Date.now() - tCallo;
    const voz = vozDe(R, desde) || 'Perdón, no te escuché bien. ¿Me repites, por favor?';
    this.anotar('ROBOT ' + voz + ' (pensó ' + T.pensar + ' ms' + (dijoRelleno ? ', con relleno' : '') + ')');
    this.ocupado = false;
    await this.decir(voz, { colgar: despide(voz) });
    T.hablar = Date.now() - tCallo;
    db(this.env, 'PUT', 'llamadasTel/_tiempos2/' + this.sid + '_' + R.S().msgs.length, Object.assign(T, { dicho: dicho.slice(0, 80), relleno: dijoRelleno })).catch(() => { });
    if (this.extra && !despide(voz)) { const x = this.extra; this.extra = ''; return this.turno(x, Date.now()); }
  }
}

// ==================== EL ROBOT APROBADO (copiado de pedir-prueba/index.html por herramientas/armar_telefono.py) ====================
function crearRobot(G){
  var window = G, document = G.document, localStorage = G.localStorage, sessionStorage = G.localStorage, navigator = G.navigator, location = G.location,
      speechSynthesis = G.speechSynthesis, SpeechSynthesisUtterance = G.SpeechSynthesisUtterance, alert = G.alert, confirm = G.confirm,
      addEventListener = G.addEventListener, removeEventListener = G.removeEventListener, requestAnimationFrame = G.requestAnimationFrame, matchMedia = G.matchMedia,
      setInterval = G.setInterval, clearInterval = G.clearInterval, fetch = G.fetch, Date = G.Date, AudioContext, webkitAudioContext;

  var $ = function(s){ return document.querySelector(s); };
  var S = { msgs: [], carreras: [], numero: 30214, pensando: false, pendiente: null, turno: {}, d: {} };
  var CONDUCTORES = [
    ['08','Carlos Mendoza','GBS-4512','Hyundai Accent blanco'],
    ['14','Luis Peña','GCP-2290','Kia Rio plateado'],
    ['26','Rosa Vélez','GSL-7781','Chevrolet Aveo blanco'],
    ['03','Pedro Alvarado','GTA-1043','Nissan Sentra gris']
  ];
  var ETQ = { buscando: ['Buscando conductor','p-busca'], aceptada: ['Conductor en camino','p-acep'], viaje: ['En viaje','p-viaje'], fin: ['Finalizada','p-fin'], cancelada: ['Cancelada por el cliente','p-canc'] };
  var REFERENCIAS = ['casa blanca', 'casa de dos pisos', 'casa esquinera', 'portón café', 'casa con jardín al frente',
    'garita 2 de la urbanización', 'junto a la garita principal', 'frente al parque de la etapa', 'junto a la cancha',
    'diagonal a la gasolinera', 'al lado de la panadería', 'junto a la farmacia',
    'edificio de 3 pisos', 'frente a la parada de bus'];
  function escogerEjemplos(){ var a = REFERENCIAS.slice().sort(function(){ return Math.random() - 0.5; }); return [a[0], a[1]]; }
  S.ej = escogerEjemplos();
  // Distancias POR CALLE entre lugares conocidos (calculadas con el mismo servidor de rutas que usa el panel, en decámetros)
  var DIST = {"g":[["Isla Mocolí",-2.10442,-79.86173],["Ciudad Celeste",-2.05632,-79.85085],["Village Plaza",-2.14024,-79.86406],["La Puntilla",-2.15362,-79.86561],["Entre Ríos",-2.14889,-79.86945],["La Aurora",-2.05358,-79.88109],["Mall del Sol",-2.15504,-79.89269],["Aeropuerto José Joaquín de Olmedo",-2.15793,-79.8833],["Terminal Terrestre",-2.13914,-79.88836],["Malecón 2000",-2.19284,-79.87842],["Parque Seminario",-2.19467,-79.88318],["Las Peñas",-2.18169,-79.87538],["Puerto Santa Ana",-2.17771,-79.87717],["Urdesa",-2.17066,-79.90827],["Policentro",-2.17088,-79.90021],["San Marino",-2.16914,-79.89827],["Kennedy Norte",-2.16115,-79.90006],["Alborada",-2.13641,-79.89743],["Sauces",-2.13304,-79.89216],["La Garzota",-2.15355,-79.87295],["Samanes",-2.11148,-79.90087],["Mucho Lote",-2.09622,-79.91546],["City Mall",-2.14091,-79.90944],["Mapasingue",-2.1536,-79.92394],["Estadio Monumental",-2.18582,-79.92497],["Estadio Capwell",-2.20663,-79.89379],["Bellavista",-2.17865,-79.91337],["Atarazana",-2.17585,-79.8841],["Universidad Católica",-2.18177,-79.90528],["Universidad de Guayaquil",-2.1815,-79.89864],["Los Ceibos",-2.16604,-79.93828],["Riocentro Ceibos",-2.1781,-79.94231],["Puerto Azul",-2.19063,-79.96757],["Puerto Seymour",-2.18634,-80.00416],["Bosques de la Costa",-2.18081,-79.96902],["Chongón",-2.23624,-80.07722],["Mall del Sur",-2.22723,-79.89796],["Barrio Centenario",-2.22266,-79.88892],["Guasmo",-2.25685,-79.8914],["Hospital Luis Vernaza",-2.18253,-79.88136],["Hospital Los Ceibos",-2.17588,-79.94029],["Pascuales",-2.06952,-79.934],["Durán",-2.2127,-79.78959],["El Fortín",-2.11457,-79.95282],["Bastión Popular",-2.09333,-79.92569],["La Florida",-2.12452,-79.93698],["Miraflores",-2.16538,-79.91954],["Lomas de Urdesa",-2.16365,-79.9075],["Parque Histórico",-2.14447,-79.86798],["Orellana",-2.18216,-79.8943],["Las Orquídeas",-2.07909,-79.9054],["Vergeles",-2.09069,-79.90539],["Socio Vivienda",-2.13135,-79.97007],["Portete",-2.19831,-79.92994],["Batallón del Suburbio",-2.22268,-79.9371],["Cristo del Consuelo",-2.2196,-79.90351],["Fertisa",-2.25383,-79.90438],["Pradera",-2.20263,-79.91401],["Las Garzas",-2.1674,-79.89864],["Alban Borja",-2.16869,-79.91665],["Mall El Fortín",-2.10944,-79.94885],["Plaza Dañín",-2.17146,-79.8903],["Mercado Caraguay",-2.22746,-79.88724],["Parque Centenario",-2.18987,-79.88764],["San Felipe",-2.12939,-79.92834],["Prosperina",-2.13914,-79.93954],["Villa Club",-2.02938,-79.90431],["Ciudad Santiago",-2.02611,-79.94715],["Terminal Pascuales",-2.07385,-79.94018],["Tornero",-2.13348,-79.87242],["Ciudad Colón",-2.15229,-79.90643],["Puerto Hondo",-2.19081,-80.02477],["Santa Cecilia",-2.16204,-79.94148],["Ceibos Norte",-2.15119,-79.9436],["Guayacanes",-2.12127,-79.89504],["Samanes 7",-2.11255,-79.91],["Florida Norte",-2.12839,-79.93341],["Martha de Roldós",-2.14677,-79.92116],["Del Astillero",-2.21508,-79.88676],["Garay",-2.19032,-79.89743],["Cerro Santa Ana",-2.18129,-79.88322],["C.C. El Dorado",-2.05436,-79.87385],["Riocentro Norte",-2.1276,-79.90694],["Riocentro Sur",-2.24163,-79.89418],["Plaza Lagos",-2.09811,-79.87463],["Hospital Clínica Kennedy Samborondón",-2.13821,-79.86462],["Hospital Alcívar",-2.21511,-79.89001],["Las Terrazas",-2.14183,-79.86587],["Hospital Kennedy Policentro",-2.17276,-79.89924]],"m":[[0,1232,847,993,1005,782,1299,1480,1096,1612,1607,1499,1434,1679,1592,1535,1413,1158,996,1056,1263,1827,1271,1570,2068,1822,1883,1428,1850,1749,1823,2153,3410,3798,3246,4810,2236,1942,2427,1548,2177,1530,2188,2235,1857,1614,1620,1532,931,1663,1796,1853,2609,2223,2466,2002,2507,2003,1508,1589,2116,1463,2009,1618,1473,1751,1245,2190,1814,860,1474,4013,2014,2896,1079,1373,1555,1616,1846,1691,1541,748,1309,2379,350,835,1836,896,1551],[997,0,1200,1347,1358,698,1653,1834,1450,1966,1960,1853,1788,2033,1945,1888,1767,1511,1349,1410,1617,1743,1625,1924,2422,2176,2236,1782,2204,2102,2849,3249,3326,3714,3163,4726,2589,2295,2780,1902,3273,1446,2542,2151,1774,2232,1974,1885,1284,2016,1712,1769,2525,2577,2819,2356,2861,2356,1862,1943,2032,1817,2363,1972,1827,2476,1345,2106,1730,1213,1828,3929,2821,2812,1432,1903,2261,1970,2200,2044,1895,664,1663,2733,703,1189,2190,1250,1905],[620,1526,0,156,167,1076,747,779,563,775,769,662,597,842,754,697,831,961,799,219,1067,1492,1075,1061,1231,985,1045,591,1013,911,1243,1602,1940,2328,1776,3340,1398,1104,1589,711,1627,1824,1351,2313,1650,1333,1029,806,102,825,1609,1508,1875,1385,1628,1165,1670,1165,735,949,2194,626,1172,781,1277,1246,1539,2436,1892,289,970,2543,1318,1752,882,1177,1256,1112,1009,853,704,1042,1113,1542,644,106,999,67,714],[750,1656,247,0,149,1206,676,708,492,704,699,591,526,771,684,626,760,738,599,148,866,1412,837,990,1160,914,975,520,942,841,1172,1532,1869,2257,1705,3269,1328,1034,1518,640,1556,1816,1251,2234,1570,1262,959,735,239,755,1529,1428,1804,1315,1558,1094,1599,1095,664,878,2114,555,1101,710,1140,1176,1669,2357,1812,419,900,2472,1248,1681,682,976,1185,1041,938,783,633,1172,890,1471,774,236,928,205,643],[756,1662,203,119,0,1213,710,742,526,738,732,625,560,805,718,660,794,772,632,182,900,1446,871,1024,1194,948,1009,554,976,874,1206,1566,1903,2291,1739,3303,1362,1068,1552,674,1590,1849,1314,2268,1604,1296,993,769,80,789,1563,1462,1838,1349,1592,1128,1633,1128,698,912,2148,589,1135,744,1174,1210,1675,2390,1846,425,933,2506,1282,1715,716,1010,1219,1075,972,817,667,1178,924,1505,780,242,962,123,677],[851,617,1054,1201,1212,0,1507,1688,1304,1820,1814,1707,1642,1887,1800,1742,1621,1365,1203,1264,1330,1065,1597,1897,2276,2030,2290,1636,2058,1956,2171,2571,2648,3036,2484,4048,2444,2150,2634,1756,2595,768,2396,1473,1095,1553,2078,1858,1138,1871,1034,1090,1847,2664,3114,2210,3517,2210,1716,1915,1353,1671,2217,1826,1554,1797,482,1428,1052,1067,1682,3251,2143,2134,1286,1225,1582,1815,2054,1898,1749,270,1488,2587,558,1043,2044,1104,1759],[986,1892,813,692,784,1442,0,339,339,644,647,633,568,545,457,400,276,431,391,783,732,979,394,678,923,755,748,445,705,587,978,1370,1717,2105,1553,3117,1169,997,1359,651,1394,1338,1777,1038,1064,784,655,498,897,473,1022,979,1326,1088,1331,868,1440,868,389,607,1214,330,1064,551,662,697,1762,1866,1322,826,421,2320,961,1203,519,717,707,563,902,552,710,1408,519,1312,1010,802,871,862,417],[942,1848,769,648,740,1399,308,0,338,793,796,754,689,694,607,550,493,464,396,740,619,991,611,895,1072,905,898,595,854,737,1195,1587,1934,2322,1770,3334,1318,1146,1509,804,1611,1639,1734,1255,1076,1001,882,659,853,623,1034,1251,1543,1238,1481,1017,1590,1018,517,802,1937,480,1214,700,879,914,1718,2180,1635,782,638,2537,1178,1420,527,729,924,780,1051,701,796,1364,615,1462,966,758,1020,818,567],[889,1795,715,606,699,1345,264,445,0,749,752,713,648,650,563,506,382,282,214,698,437,809,381,700,1028,861,854,551,810,693,999,1392,1739,2127,1575,3138,1274,1102,1465,762,1416,1168,1692,1059,894,805,677,615,799,579,852,809,1348,1194,1437,973,1546,974,473,629,1236,436,1170,656,683,719,1675,2137,1593,728,443,2341,983,1224,342,547,729,585,1007,657,755,1310,433,1418,913,704,976,765,523],[1358,2264,855,665,757,1815,594,546,722,0,130,176,218,514,527,487,565,886,829,757,1096,1435,850,757,643,346,588,317,426,346,896,1015,1422,1810,1258,2822,732,446,823,162,1039,2046,1751,1493,1519,1239,683,596,848,280,1478,1435,1782,798,1041,577,1082,578,469,672,1670,366,513,128,1118,1153,2125,2587,2042,1028,741,2025,1006,1271,912,1173,1163,891,350,266,220,1780,974,755,1382,844,374,813,430],[1420,2326,917,727,819,1877,624,575,784,62,0,206,280,532,546,517,584,916,890,818,1218,1464,880,776,564,245,508,336,424,376,836,936,1342,1730,1179,2742,634,348,725,186,960,2107,1812,1523,1549,1269,623,626,910,310,1508,1465,1811,707,950,486,962,486,488,606,1700,396,416,146,1147,1183,2186,2351,1807,1090,760,1945,946,1465,973,1202,1193,910,253,200,244,1842,1004,657,1444,906,272,875,449],[1310,2216,807,616,709,1766,589,541,674,190,231,0,126,511,524,445,563,882,780,708,1048,1430,845,754,739,448,683,320,521,417,894,1111,1591,1979,1427,2991,867,581,958,138,1135,1997,1702,1489,1515,1235,680,554,799,366,1474,1610,1777,894,1137,673,1178,674,466,670,1665,362,649,224,1113,1149,2076,2538,1994,979,738,2194,1004,1268,863,1168,1158,889,486,362,171,1732,970,891,1334,796,476,764,428],[1191,2097,688,497,590,1647,456,408,555,394,389,281,0,470,383,326,460,749,661,589,929,1474,712,690,850,604,794,210,632,531,872,1222,1569,1957,1405,2968,1018,724,1208,330,1246,1878,1583,1356,1633,1102,658,435,680,445,1591,1491,1644,1005,1248,784,1289,785,364,578,1532,255,791,400,980,1016,1957,2419,1875,860,635,2171,947,1521,744,1035,1025,881,628,473,323,1613,837,1161,1215,677,618,645,343],[1370,2276,990,799,892,1826,462,465,723,500,495,535,543,0,166,194,342,709,775,891,1010,1198,524,338,537,603,280,389,320,288,477,863,1174,1562,1011,2574,1022,824,1186,472,887,1452,1885,1060,1221,803,264,215,982,267,1301,1257,1349,698,941,687,1266,554,246,253,1237,274,892,408,750,663,2145,1885,1341,1162,403,1777,587,852,812,1110,726,472,729,314,531,1792,797,1138,1394,978,719,947,206],[1270,2176,890,700,792,1727,363,365,623,457,452,492,500,226,0,94,243,609,676,791,911,1158,599,470,642,560,412,289,452,245,609,995,1306,1694,1142,2706,979,781,1142,429,1019,1584,1785,1192,1352,935,396,203,883,224,1201,1158,1480,800,1043,644,1223,580,147,385,1369,174,848,364,867,794,2046,2017,1473,1062,419,1909,719,983,803,896,858,604,685,271,487,1692,698,1095,1294,879,676,848,106],[1337,2243,957,766,859,1794,429,432,690,551,554,544,479,166,133,0,247,676,742,858,978,1225,495,386,628,663,370,356,411,357,568,954,1265,1653,1101,2665,1066,904,1230,526,978,1543,1852,1151,1311,894,354,131,949,321,1268,1225,1439,788,1031,731,1310,645,214,274,1327,241,972,458,776,753,2113,1976,1432,1129,278,1868,643,942,784,962,817,498,809,368,584,1759,764,1182,1361,946,778,914,173],[1103,2009,930,770,863,1559,195,377,455,555,559,548,483,303,219,160,0,442,508,862,743,990,432,523,745,667,507,360,548,363,705,1091,1402,1790,1238,2802,1072,908,1235,532,1115,1349,1856,1075,1075,821,491,268,953,326,1033,990,1364,903,1146,736,1316,683,138,411,1252,245,976,463,699,735,1878,1904,1359,943,218,2005,999,1240,635,728,745,600,813,374,590,1524,530,1188,1127,918,782,919,178],[959,1865,786,718,810,1415,375,556,295,860,864,824,759,761,674,617,493,0,241,809,396,768,349,649,1139,972,877,662,918,804,901,1231,1850,2238,1686,3250,1385,1213,1576,873,1255,1127,1803,1171,852,710,699,610,870,690,811,768,1459,1305,1548,1085,1657,1085,584,667,1537,547,1281,768,551,830,1786,1779,1235,799,554,2453,1094,1335,301,506,633,696,1119,769,866,1380,387,1529,983,774,1087,835,634],[748,1654,575,722,733,1205,423,604,224,870,865,757,692,710,722,665,541,285,0,785,343,714,340,639,1188,1081,867,686,908,852,891,1221,1777,2165,1614,3177,1494,1200,1685,806,1246,1499,1736,1049,799,694,689,600,659,738,758,715,1350,1481,1724,1260,1765,1261,632,658,1798,595,1268,876,541,758,1667,2040,1496,588,581,2380,1022,1263,237,452,623,589,1105,817,799,1170,377,1638,772,564,1095,624,682],[970,1877,797,600,692,1427,528,560,344,556,550,443,378,623,535,478,612,590,450,0,718,1264,689,842,1012,766,826,372,794,692,1024,1383,1721,2109,1557,3121,1179,885,1370,492,1408,1667,1685,2085,1422,1114,810,587,782,606,1381,1280,1656,1166,1409,946,1451,946,516,730,1966,407,953,562,992,1027,1746,2208,1664,810,751,2324,1099,1533,533,828,1037,893,790,634,485,1392,741,1323,995,786,780,748,495],[1024,1936,851,998,1009,1331,616,797,500,1101,1105,1033,968,851,907,838,704,478,352,1061,0,485,480,780,1265,1213,1008,903,1049,1041,1096,1488,1922,2310,1758,3322,1626,1454,1817,1082,1512,844,2012,820,570,601,830,741,935,931,529,486,1121,1494,1784,1325,1898,1326,816,799,1254,788,1522,1008,553,766,1565,1497,953,864,721,2525,1079,1408,215,223,590,698,1359,1009,1075,1589,373,1770,1048,840,1328,900,857],[1287,1644,1114,1260,1272,1039,812,1040,763,1301,1305,1291,1226,999,1055,986,851,741,614,1323,360,0,628,927,1413,1413,1156,1103,1196,1188,1147,1539,1838,2226,1674,3237,1826,1654,2017,1309,1563,552,2275,663,174,612,977,889,1198,1131,237,155,1037,1545,2304,1525,2707,1526,964,946,543,988,1722,1209,585,817,1272,1090,545,1127,869,2440,1130,1323,478,255,641,845,1559,1210,1367,1297,519,1970,1584,1102,1528,1163,1004],[1047,1953,874,896,1032,1503,340,568,473,830,833,819,754,431,505,522,388,389,335,987,536,783,0,360,845,941,588,631,629,662,612,1122,1469,1857,1305,2869,1355,1183,1545,837,1147,1142,1981,790,867,441,410,321,958,659,826,783,1078,1129,1419,1054,1626,862,500,379,966,516,1250,737,282,450,1862,1618,1074,887,301,2072,714,955,387,521,364,315,1088,753,896,1469,273,1498,1071,862,1057,923,541],[1432,2530,1259,1071,1163,1926,659,811,958,810,802,801,810,324,438,465,403,774,720,1163,904,857,393,0,636,905,469,660,510,555,274,666,977,1366,814,2377,1968,1131,1492,739,690,1111,2156,719,879,461,210,240,1343,534,1109,1066,1007,672,962,993,1917,743,518,258,895,545,1198,717,523,321,1922,1544,999,1272,484,1580,327,655,772,768,385,245,1035,634,797,1853,605,1445,1456,1247,1021,1308,477],[1884,2790,1381,1190,1283,2376,856,808,1247,618,540,738,754,582,701,749,764,1148,1168,1282,1353,1307,940,580,0,648,416,699,406,557,643,432,839,1227,675,2239,1066,869,1229,675,456,1561,2276,1340,1329,912,524,690,1373,492,1559,1516,1629,279,569,730,1352,393,668,599,1517,628,936,542,966,771,2372,1994,1450,1553,1031,1442,696,961,1359,1218,835,792,773,405,733,2305,1249,1182,1908,1369,763,1338,629],[1598,2504,1095,905,997,2055,691,643,962,295,235,441,468,611,624,584,663,984,1068,996,1285,1532,947,854,660,0,539,414,491,443,953,915,1322,1710,1158,2722,463,273,653,385,939,2285,1990,1591,1617,1337,740,693,1087,378,1576,1532,1879,588,752,278,734,368,566,723,1767,464,341,256,1215,1138,2364,2419,1875,1267,838,1925,1063,1444,1151,1270,1260,989,178,267,443,2020,1072,606,1622,1084,152,1053,528],[1555,2461,1213,1022,1115,2011,696,648,1080,454,446,578,586,237,356,384,532,989,1009,1114,1290,1205,666,478,311,549,0,492,153,397,483,683,1181,1569,1017,2580,973,774,1136,516,707,1459,2108,1067,1227,809,270,357,1205,332,1457,1414,1355,472,715,637,1217,328,436,254,1243,469,842,361,863,669,2270,1892,1347,1385,545,1783,594,858,1269,1116,733,633,679,278,574,1976,1077,1089,1579,1202,664,1171,396],[1210,2116,707,517,609,1667,375,327,574,353,356,271,206,389,302,245,379,668,680,608,969,1216,631,608,710,464,654,0,492,391,790,1082,1489,1877,1325,2888,878,706,1069,321,1106,1897,1602,1275,1300,1021,577,354,700,305,1259,1216,1563,865,1108,644,1149,645,282,497,1451,147,773,260,899,934,1976,2103,1559,880,554,2091,866,1440,763,954,944,800,611,333,313,1632,756,1021,1234,696,580,665,262],[1460,2366,1119,928,1021,1917,602,553,985,434,355,484,492,458,471,495,510,894,914,1020,1196,1442,858,699,347,464,291,397,0,303,704,718,1125,1513,961,2525,881,684,1045,421,743,1680,2014,1288,1448,1030,491,578,1111,238,1486,1443,1576,566,856,546,1125,424,414,475,1464,374,752,267,1125,890,2236,2113,1568,1291,686,1728,815,1248,1175,1180,954,854,589,184,479,1882,982,997,1484,1107,579,1076,375],[1400,2306,1059,868,960,1857,542,493,925,389,384,423,432,288,301,280,354,720,854,960,1022,1268,797,531,573,492,473,337,356,0,670,945,1367,1755,1203,2767,911,713,1074,361,969,1645,1954,1253,1413,996,457,408,1051,156,1312,1269,1542,732,975,575,1155,512,258,446,1430,314,780,296,1065,856,2176,2078,1534,1231,529,1970,780,1045,1115,1006,919,665,617,203,419,1822,808,1027,1424,1047,607,1016,219],[1683,2685,1377,1187,1279,2080,850,1009,1110,815,807,939,947,434,554,581,602,1025,971,1279,1057,1011,644,284,652,910,474,853,515,689,0,495,806,1194,642,2206,1797,1136,1890,877,519,1265,2272,915,1033,616,261,428,1370,693,1263,1220,1203,572,862,998,1746,748,634,388,1091,661,1203,722,670,475,2076,1698,1154,1550,735,1409,331,483,1063,922,539,496,1040,639,935,2338,953,1843,1707,1366,1026,1335,593],[2074,2909,1536,1345,1438,2305,1008,1167,1269,973,965,1098,1106,593,712,740,760,1255,1195,1437,1282,1236,869,509,744,1069,632,1011,673,848,352,0,898,1286,734,2298,1889,1294,1982,1035,96,1489,2431,1007,1258,840,420,586,1528,852,1488,1444,1295,664,953,1157,1837,853,792,547,1183,820,1362,881,894,700,2301,1922,1378,1708,853,1501,422,575,1287,1147,764,721,1199,797,1093,2563,1178,1935,2098,1524,1184,1493,752],[2378,3180,1901,1711,1803,2575,1346,1328,1768,1139,1060,1258,1274,931,1050,1078,1099,1720,1666,1802,1677,1655,1339,847,584,955,971,1220,1011,1078,690,410,0,492,534,1725,1435,1659,1528,1196,435,1814,2796,1186,1671,1141,758,925,1894,1013,1918,1975,1474,504,981,1012,1383,693,1131,885,1362,1158,1508,1062,1290,909,2571,2247,1702,2073,1430,729,761,807,1683,1542,1140,1059,1071,925,1254,2833,1573,1481,3120,1890,1046,1859,1090],[2770,3572,2294,2103,2196,2967,1739,1721,2161,1531,1453,1651,1667,1324,1443,1471,1491,2113,2058,2195,2070,2048,1732,1240,977,1347,1363,1613,1404,1470,1083,803,500,0,927,1295,1827,2052,1921,1588,827,2206,3189,1578,2063,1533,1151,1317,2286,1405,2310,2367,1867,897,1373,1405,1776,1086,1523,1278,1755,1551,1900,1455,1682,1302,2964,2639,2095,2466,1823,299,1153,1199,2075,1935,1533,1452,1464,1318,1646,3226,1966,1874,3513,2283,1438,2251,1483],[2533,3335,2056,1866,1958,2730,1502,1483,1923,1294,1215,1413,1429,1086,1205,1233,1254,1875,1821,1957,1832,1810,1494,1002,739,1110,1126,1375,1166,1233,846,566,263,651,0,1663,1590,1814,1683,1351,590,1969,2951,1341,1826,1296,913,1080,2049,1168,2073,2130,1629,659,1136,1167,1539,848,1286,1040,1517,1313,1663,1217,1445,1064,2726,2402,1857,2229,1585,866,916,962,1838,1697,1295,1214,1227,1080,1409,2988,1728,1636,3275,2045,1201,2014,1245],[3945,4747,3469,3278,3370,4142,2914,2895,3335,2706,2628,2826,2842,2498,2618,2645,2666,3287,3233,3370,3244,3223,2906,2414,2152,2522,2538,2787,2579,2645,2258,1978,1675,1233,2102,0,3002,3226,3095,2763,2002,3381,4364,2753,3238,2708,2325,2492,3461,2580,3485,3542,3041,2071,2548,2580,2951,2260,2698,2452,2929,2725,3075,2629,2857,2476,4138,3814,3270,3641,2997,979,2328,2374,3250,3110,2708,2626,2639,2493,2821,4400,3140,3048,4688,3457,2613,3426,2657],[1820,2726,1317,1126,1219,2276,926,877,1184,548,584,686,690,845,858,818,897,1218,1238,1218,1519,1766,1181,1088,895,251,773,636,725,677,1187,1653,1875,2263,1711,3275,0,224,540,624,1677,2125,2212,2363,1851,1571,974,927,1309,612,1810,1766,2651,694,960,205,620,479,801,957,2539,698,251,478,1449,2086,2559,3424,2879,1489,1072,2478,1297,1984,1373,1504,1494,1223,290,501,682,2242,1306,493,1844,1306,234,1274,762],[1732,2638,1229,1038,1131,2188,934,886,1096,373,347,519,591,854,867,827,905,1226,1246,1130,1528,1775,1190,1097,903,272,782,752,733,686,1195,1157,1903,2291,1739,3302,320,0,411,497,1182,2134,2124,2390,1859,1579,982,936,1221,620,1818,1775,2678,830,988,214,648,488,809,965,2567,706,101,460,1457,1381,2568,3451,2907,1401,1081,2505,1305,2011,1285,1512,1503,1231,102,510,556,2154,1314,343,1756,1218,142,1186,770],[2174,3080,1671,1480,1572,2630,1279,1231,1537,902,938,1040,1044,1199,1212,1172,1250,1572,1592,1572,1873,2120,1535,1442,1248,605,1127,989,1079,1031,1873,1592,1815,2203,1651,3214,354,578,0,977,1617,2930,2566,2302,2787,2257,1327,1281,1663,965,2163,2120,2591,996,900,528,178,833,1154,1311,2479,1052,437,831,1803,2026,3688,3363,2819,1843,1426,2417,1976,1923,1727,1858,2257,1576,643,855,1035,2595,1660,222,2198,1659,587,1628,1115],[1400,2306,897,706,799,1856,485,437,763,302,306,239,270,407,420,378,458,777,870,798,1079,1326,741,650,660,414,592,215,442,312,789,1031,1486,1874,1323,2886,827,655,1018,0,1056,2087,1792,1384,1410,1130,576,487,889,261,1369,1326,1673,814,1057,594,1099,594,362,565,1561,257,723,210,1008,1044,2166,2212,1668,1069,634,2089,899,1164,953,1063,1054,784,560,282,68,1821,865,971,1424,885,529,854,323],[2008,2843,1470,1279,1372,2239,942,1101,1203,907,899,1031,1040,527,646,674,694,1189,1129,1371,1216,1170,803,443,678,1002,566,945,607,782,286,520,832,1220,668,2231,1823,1228,1916,969,0,1423,2365,941,1192,774,354,520,1462,786,1421,1378,1229,598,887,1090,1771,787,726,481,1117,754,1295,814,828,634,2235,1856,1312,1642,787,1434,356,509,1221,1081,698,655,1132,731,1027,2497,1112,1869,2032,1458,1118,1427,686],[1906,1672,1729,1851,1887,1067,1240,1468,1429,1803,1795,1958,1893,1423,1542,1414,1280,1169,1042,1943,789,524,1056,1195,1964,1899,1462,1531,1503,1678,1391,1790,1868,2256,1704,3267,2788,2124,2881,2007,1815,0,2937,693,509,725,1250,1317,1813,1682,492,549,1067,1884,2334,1987,2737,1737,1392,1377,573,1416,2861,1711,836,1017,1064,649,145,1742,1297,2470,1362,1353,906,683,754,1139,2029,1627,2000,1325,947,2834,1612,1718,2014,1778,1432],[1896,2802,1393,1231,1295,2352,1792,1824,1608,1820,1814,1707,1642,1887,1799,1742,1876,1854,1714,1264,1982,2528,1953,2106,2276,2030,2090,1636,2058,1956,2288,2648,2985,3373,2821,4385,2443,2149,2634,1756,2672,2931,0,3349,2686,2378,2075,1851,1385,1870,2645,2544,2920,2431,2673,2210,2715,2210,1780,1994,3230,1671,2217,1826,2256,2291,2815,3472,2928,1565,2015,3588,2363,2797,1797,2092,2301,2157,2054,1898,1749,2318,2005,2587,1920,1382,2044,1351,1759],[1640,2210,1467,1614,1625,1605,1159,1311,1967,1445,1437,1569,1578,1065,1184,1212,1131,1094,968,1677,819,685,893,837,1410,1540,1104,1374,1145,1319,837,1237,1314,1702,1150,2714,2234,2459,2328,1507,1261,844,3474,0,701,298,892,1058,1551,1324,948,1005,513,1330,1780,1628,2183,1519,1243,1019,100,1259,2307,1352,531,463,1601,1277,732,1480,984,1917,808,799,832,684,449,811,1670,1269,1565,1863,771,2281,2150,1456,1656,1517,1224],[1897,1663,1294,1441,1452,1058,992,1220,1081,1482,1565,1471,1406,1193,1312,1166,1032,921,795,1504,541,172,809,965,1393,1668,1232,1283,1273,1369,1030,1422,1721,2109,1557,3121,2642,1894,2735,1490,1447,484,2588,546,0,495,1020,1069,1378,1312,374,302,920,1429,2187,1756,2590,1507,1144,1147,426,1169,1961,1389,606,700,1292,917,372,1307,1050,2324,1014,1207,658,436,524,909,1798,1397,1548,1317,700,2688,1604,1283,1784,1343,1185],[1366,2283,1193,1340,1351,1679,830,981,842,1146,1137,1270,1278,765,884,912,801,779,694,1403,590,545,425,537,965,1241,805,1044,845,1020,603,995,1302,1690,1138,2702,2223,1466,2316,1207,1019,799,2355,289,567,0,592,759,1277,1024,796,753,590,1001,1291,1329,2171,1079,913,719,466,929,1534,1053,272,224,1675,1232,687,1206,654,1905,586,788,557,455,80,482,1371,970,1266,1937,526,2269,1390,1182,1356,1242,924],[1512,2671,1130,940,1032,2066,466,605,908,645,637,770,778,193,307,334,341,697,670,1032,871,997,511,188,562,741,304,529,345,453,276,662,973,1361,809,2373,1164,966,1328,707,686,1251,2026,859,1019,602,0,167,1123,524,1249,1206,1147,739,1029,829,1408,579,387,127,1035,414,1034,553,656,461,2062,1684,1140,1352,433,1576,386,650,722,908,525,363,871,470,765,1934,723,1280,1536,1119,856,1088,346],[1242,2148,999,808,901,1699,335,474,595,593,704,586,521,167,175,203,209,581,601,900,802,1049,364,241,629,808,372,398,412,445,431,817,1128,1516,964,2528,1232,1033,1395,629,841,1363,1894,971,1131,714,210,0,991,424,1092,1049,1259,790,1032,896,1475,646,256,162,1147,283,1101,500,645,573,2018,1796,1252,1082,241,1731,499,805,653,787,637,367,938,537,687,1664,557,1348,1266,988,923,956,215],[689,1595,135,195,79,1145,786,818,602,814,809,701,636,881,794,736,870,1030,868,258,1136,1560,947,1100,1270,1024,1085,630,1052,950,1282,1642,1979,2367,1815,3379,1438,1144,1628,750,1666,1893,1390,2382,1718,1372,1069,845,0,865,1677,1577,1914,1425,1668,1204,1709,1205,774,988,2262,665,1211,820,1250,1286,1607,2505,1961,358,1010,2582,1358,1791,951,1245,1295,1151,1048,893,743,1110,1181,1581,713,174,1038,55,753],[1280,2186,938,748,840,1736,421,373,805,259,265,303,311,255,269,233,308,714,734,839,1015,1262,677,498,512,374,456,217,294,149,638,884,1335,1723,1171,2735,793,594,956,241,908,1621,1833,1321,1347,964,425,342,931,0,1306,1262,1609,678,921,457,1037,458,211,414,1497,194,662,166,945,823,2055,2046,1502,1111,483,1938,748,1012,994,1000,887,633,499,141,299,1702,802,909,1304,927,489,896,173],[1443,1574,1270,1416,1428,970,968,1196,1056,1458,1461,1447,1382,1155,1211,1142,1008,897,770,1480,517,251,784,1084,1569,1569,1312,1259,1353,1345,1376,2110,2187,2576,2024,3587,3108,1811,3201,1465,2135,483,2564,1012,336,841,1134,1045,1354,1287,0,277,1387,2204,2654,1682,3057,1682,1120,1102,893,1144,1878,1365,741,1046,1203,1135,591,1283,1025,2790,1359,1673,634,411,870,1001,1716,1366,1524,1228,675,3154,1515,1259,1685,1319,1160],[1274,1656,1100,1222,1258,1051,871,1148,800,1442,1437,1329,1264,1058,1114,1045,910,800,673,1314,419,154,687,986,1472,1472,1215,1258,1255,1247,1186,1579,2269,2657,2105,3669,1885,1772,2076,1378,1603,565,2308,1094,290,692,1036,948,1184,1190,249,0,1468,1585,2735,1584,3138,1585,1023,1005,974,1047,1839,1268,644,857,1285,1217,673,1113,928,2872,1170,1755,537,314,681,904,1676,1268,1371,1309,578,2029,1298,1089,1587,1150,1063],[1972,2508,1799,1809,1901,1904,1200,1351,1499,1485,1477,1610,1618,1105,1224,1252,1171,1314,1260,1901,1105,956,933,877,1451,1581,1145,1414,1185,1360,877,1277,1354,1742,1190,2754,2275,2499,2368,1547,1301,1142,2894,415,999,584,932,1099,1883,1364,1246,1303,0,1371,1820,1669,2223,1560,1283,1059,513,1299,2348,1393,884,503,1900,1575,1031,1812,1024,1957,849,840,1118,970,690,852,1711,1310,1605,2162,1167,2321,2449,1788,1696,1848,1264],[2015,3286,1512,1322,1414,2681,1013,964,1379,750,671,882,885,630,749,777,893,1305,1325,1413,1506,1460,1093,733,293,450,463,831,546,686,664,384,790,1179,627,2190,830,658,1006,819,408,1920,2407,1292,1777,1247,731,898,1505,621,2024,1669,1580,0,362,508,1144,189,797,647,1468,785,729,673,1119,1015,2677,2353,1809,1685,1184,1393,734,913,1568,1371,988,945,567,534,877,2939,1402,959,2039,1501,542,1470,758],[2294,3712,1791,1601,1693,3107,1292,1244,1658,1029,950,1161,1165,896,1015,1185,1263,1584,1604,1693,2209,2188,1871,1006,566,729,729,1110,813,1044,937,657,1231,1619,1067,2630,849,707,942,1098,681,2346,2687,1718,2203,1673,1004,1171,1784,978,2450,2507,2006,329,0,539,798,487,1167,913,1895,1064,922,952,1822,1442,3103,2779,2235,1964,1962,1833,1392,1339,1848,2075,1673,1218,781,868,1156,3365,2105,895,2318,1780,729,1749,1128],[1802,2708,1300,1109,1201,2259,800,752,1166,537,459,669,673,720,733,693,771,1092,1112,1201,1394,1641,1056,963,769,237,648,618,600,552,1061,1024,1856,2244,1692,3255,330,215,520,606,1048,2000,2195,1699,1725,1445,848,802,1292,486,1684,1641,1988,697,537,0,601,354,675,832,1876,572,243,460,1324,1247,2434,2528,1983,1472,947,2458,1172,1964,1356,1379,1369,1097,289,376,664,2224,1181,473,1826,1288,237,1257,636],[2260,3166,1757,1566,1659,3563,1365,1317,1623,988,1024,1126,1130,1285,1298,1258,1336,1658,1678,1658,1959,2644,1621,1901,1638,691,1213,1075,1165,1117,1744,1464,1687,2075,1523,3086,440,664,177,1063,1489,2802,2652,2174,2659,2129,1812,1367,1749,1051,2906,2206,2462,1086,772,614,0,919,1240,1397,2351,1138,513,917,2278,1898,3559,3235,2691,1929,1512,2289,1848,1795,1813,1944,2129,1662,729,941,1121,2681,1746,270,2284,1745,673,1714,1201],[1826,2732,1323,1133,1225,2283,824,775,1190,561,482,693,696,530,649,717,795,1116,1136,1224,1418,1498,1080,772,485,261,364,642,447,576,777,603,1009,1397,846,2409,655,469,818,630,627,1752,2218,1511,1520,1103,564,650,1316,510,1708,1665,1799,275,469,319,899,0,699,547,1687,596,537,484,1157,963,2458,2185,1641,1496,971,1612,887,1132,1379,1402,1026,927,378,400,688,2248,1204,771,1850,1312,353,1281,660],[1379,2285,876,685,778,1835,429,380,743,470,473,463,398,218,134,75,362,675,741,777,976,1223,684,437,659,582,422,275,463,277,619,1005,1317,1705,1153,2716,987,823,1150,446,1029,1595,1771,1203,1363,945,406,183,868,241,1267,1223,1491,818,1060,651,1230,597,0,326,1379,160,891,377,828,805,2062,2028,1483,1048,330,1919,695,994,932,961,869,550,728,288,504,1801,763,1103,1403,865,697,833,93],[1351,2710,1104,913,1006,2105,443,579,704,655,646,779,787,167,280,308,318,690,707,1005,908,1036,471,309,571,750,314,503,354,431,315,701,1012,1400,848,2412,1174,975,1337,717,725,1290,1999,898,1058,641,102,162,1096,410,1288,1245,1186,778,1068,838,1418,588,361,0,1074,388,1043,562,695,500,2101,1723,1179,1276,350,1615,425,689,759,947,564,419,880,479,775,1773,663,1290,1375,1093,865,1062,320],[2272,2038,2095,2217,2253,1433,1190,1341,1795,1476,1467,1600,1608,1095,1214,1242,1161,1125,999,2309,850,523,924,867,1441,1571,1135,1404,1175,1350,867,1267,1344,1732,1180,2744,2265,2489,2358,1537,1291,672,3303,98,427,328,922,1089,2179,1354,776,833,543,1361,1811,1659,2213,1550,1273,1049,0,1289,2338,1383,561,494,1430,1105,561,2108,1014,1947,839,830,862,715,480,842,1701,1300,1595,1692,802,2311,1979,2084,1686,2144,1254],[1224,2130,721,530,623,1680,337,288,588,371,374,308,243,351,264,206,340,629,694,622,931,1177,592,570,728,483,554,120,511,407,752,1100,1449,1837,1285,2849,896,724,1087,358,1124,1911,1616,1236,1262,982,539,315,713,279,1221,1178,1524,883,1126,662,1167,663,244,458,1413,0,792,278,860,896,1990,2064,1520,893,516,2052,828,1401,777,915,905,761,629,351,350,1646,717,1040,1248,710,598,679,223],[1809,2715,1306,1116,1208,2266,1002,953,1173,451,424,596,669,922,935,895,973,1294,1314,1207,1596,1843,1258,1165,971,340,850,820,801,754,1263,1707,1929,2317,1766,3329,346,76,437,575,1731,3045,2201,2417,1927,1647,1050,1004,1299,688,1886,1843,2705,749,1015,281,675,555,877,1033,2593,774,0,537,1525,2140,2636,3478,2934,1479,1149,2532,1373,2038,1362,1580,1571,1299,179,578,633,2231,1382,370,1833,1295,218,1264,838],[1429,2335,926,735,828,1885,522,473,793,86,87,231,299,441,455,415,493,814,899,827,1115,1362,777,685,509,234,454,245,369,273,824,881,1288,1676,1124,2688,702,416,882,169,905,2116,1821,1421,1447,1167,611,524,918,208,1406,1363,1709,678,921,457,962,458,397,600,1597,294,484,0,1045,1081,2195,2249,1705,1098,669,1891,934,1410,982,1100,1090,819,321,146,227,1851,902,726,1453,915,300,884,358],[1414,2236,1241,1282,1398,1631,673,824,758,1109,1100,1075,1010,728,701,778,644,674,620,1374,608,562,321,500,928,1204,768,887,808,983,566,958,1269,1657,1105,2669,2234,1429,2327,1170,982,816,2368,535,584,166,555,573,1325,987,814,771,759,964,1254,1292,2183,1042,756,682,648,772,1497,1016,0,236,1627,1249,704,1254,498,1872,549,799,605,473,90,325,1334,933,1229,1889,419,2280,1438,1229,1319,1290,797],[1477,2398,1304,1313,1406,1793,704,856,1003,999,991,1123,1131,619,738,766,676,819,765,1405,784,738,438,391,818,1094,658,919,699,873,456,1007,1085,1473,921,2484,2005,1320,2098,1061,1032,1032,2399,404,889,221,446,612,1388,878,1136,946,693,855,1551,1182,1954,932,788,573,581,804,1387,906,358,0,1790,1465,921,1317,529,1687,439,570,789,649,194,356,1224,823,1119,2052,610,2051,2339,1292,1210,1353,777],[1436,1055,1639,1786,1797,646,1716,1897,1550,2192,2186,2079,2014,1925,1981,1912,1778,1667,1507,1849,1287,1022,1554,1854,2702,2402,2247,2008,2288,2115,2128,2528,2605,2993,2441,4005,3526,2521,3619,2128,2552,725,2981,1430,1052,1510,2035,1815,1723,2031,991,1048,1804,2622,3071,2426,3474,2811,1890,1873,1311,1888,2589,2198,1511,1754,0,1385,1009,1652,1795,3208,2100,2091,1404,1182,1539,1772,2426,2110,2121,877,1445,3572,1142,1628,2416,1688,1931],[2608,2373,2431,2553,2589,1769,2297,2086,2130,2251,2242,2659,2594,1870,1989,2017,1906,2250,2087,2644,1431,1128,1555,1642,2070,2346,1910,2149,1950,2125,1843,2243,2320,2708,2156,3720,3241,2571,3334,2312,2267,724,3638,1145,957,1173,1697,1864,2515,2129,1135,1192,1519,2337,2787,2434,3189,2184,2018,1824,1026,2034,3314,2158,1283,1470,1765,0,589,2444,1759,2923,1691,1806,1549,1326,1202,1587,2476,2075,2370,2027,1524,3287,2314,2419,2461,2480,2029],[1959,1725,1922,2044,2080,1120,1293,1521,1622,1743,1734,2151,2086,1362,1481,1509,1333,1222,1096,2136,842,577,1110,1134,1562,1838,1402,1585,1442,1617,1335,1735,1812,2200,1648,3212,2733,2063,2826,1804,1759,122,3130,637,449,665,1189,1356,2006,1621,546,603,1011,1829,2278,1926,2681,1676,1445,1316,518,1470,2806,1650,775,961,1257,564,0,1935,1251,2415,1183,1298,959,737,694,1078,1968,1567,1862,1379,1001,2779,1666,1911,1953,1972,1521],[667,1573,212,359,370,1123,950,982,766,978,972,865,800,1044,957,900,1034,1008,846,422,1114,1538,1121,1264,1434,1188,1248,794,1216,1114,1446,1805,2143,2531,1979,3543,1601,1307,1792,914,1830,1871,1554,2360,1697,1465,1232,1009,296,1028,1655,1555,2734,1588,1831,1368,1873,1368,938,1152,2241,829,1375,984,1323,1449,1586,2483,1939,0,1173,2746,1521,1954,929,1223,1405,1315,1212,1056,907,1088,1160,1745,691,201,1202,261,917],[1202,2108,1029,900,993,1659,294,476,555,685,689,678,613,319,267,334,169,541,607,992,843,1090,386,353,780,797,522,490,563,537,578,964,1275,1664,1112,2675,1246,1038,1409,706,988,1449,1986,1175,1174,921,357,201,1113,501,1133,1090,1463,941,1183,910,1490,797,312,309,1351,375,1106,592,588,686,1978,2003,1459,1042,0,1878,611,953,735,828,844,390,943,548,764,1624,629,1362,1226,1018,912,1078,353],[3013,3815,2537,2346,2439,3210,1982,1964,2403,1774,1696,1894,1910,1567,1686,1714,1734,2356,2301,2438,2312,2291,1975,1483,1220,1590,1606,1856,1647,1713,1326,1046,743,302,1170,1308,2070,2295,2164,1831,1070,2449,3432,1821,2306,1776,1394,1560,2529,1648,2553,2610,2110,1140,1616,1648,2019,1329,1766,1521,1998,1794,2143,1698,1925,1545,3207,2882,2338,2709,2065,0,1396,1442,2318,2178,1776,1695,1707,1561,1889,3468,2208,2116,3756,2525,1681,2494,1726],[1706,2734,1499,1309,1401,2129,933,1085,1232,937,929,1061,1069,556,676,704,677,1048,994,1401,1038,992,667,307,660,1032,596,975,637,811,141,502,814,1202,650,2213,1805,1258,1898,999,526,1368,2395,740,1014,695,384,514,1492,816,1472,1201,1029,579,869,1120,1753,768,756,511,917,784,1325,844,651,464,2126,1801,1257,1545,758,1416,0,309,1044,903,520,519,1162,761,1057,2387,934,1851,2675,1488,1148,1457,715],[1743,2545,1570,1580,1673,1940,971,1122,1270,1215,1207,1339,1348,835,954,982,942,1086,1031,1672,1043,1021,705,607,1086,1310,874,1253,915,1090,454,912,989,1377,825,2389,1910,2134,2003,1277,936,1179,2666,551,1036,506,662,828,1654,1094,1283,1340,840,1006,1456,1398,1859,1195,1034,789,728,1071,1983,1122,655,275,1937,1612,1068,1583,796,1592,426,0,1048,908,506,623,1440,1039,1335,2199,939,1956,2486,1559,1426,1619,994],[886,1792,713,859,871,1342,551,732,362,1008,1002,895,830,786,842,773,639,413,245,922,185,556,415,715,1200,1218,943,824,984,976,967,1401,1748,2136,1584,3147,1632,1338,1822,944,1425,916,1874,891,641,536,765,676,797,866,600,557,1192,1407,1697,1260,1903,1261,751,733,1325,723,1405,1014,517,728,1636,1568,1024,726,656,2350,992,1233,0,294,525,632,1242,944,937,1308,308,1775,910,701,1232,762,791],[1094,1816,921,1067,1079,1211,619,847,570,1109,1112,1098,1033,806,862,793,659,548,421,1131,203,365,435,735,1220,1220,963,910,1004,996,975,1368,1802,2190,1638,3201,1634,1462,1824,1116,1392,724,2082,700,450,480,785,696,1005,938,409,365,1001,1374,1664,1333,1905,1333,771,753,1134,795,1529,1016,432,645,1444,1377,832,934,676,2404,959,1287,285,0,469,652,1367,1017,1175,1469,326,1777,1118,910,1336,970,811],[1368,2190,1195,1341,1353,1585,750,901,844,1066,1057,1190,1198,685,804,832,721,699,695,1405,562,516,345,457,885,1161,725,964,765,940,523,915,1226,1614,1062,2626,2191,1386,2284,1128,939,770,2444,399,538,82,512,679,1279,944,768,725,687,921,1211,1249,2140,999,833,639,575,849,1454,973,192,193,1582,1203,659,1208,574,1829,506,756,559,427,0,402,1291,890,1186,1843,444,2237,1392,1184,1276,1244,844],[1238,2144,1065,1075,1168,1916,466,617,765,879,882,868,803,421,494,571,437,581,526,1167,711,847,200,245,840,991,644,680,685,774,478,870,1182,1570,1018,2581,1404,1232,1595,887,895,1101,2161,706,869,452,385,310,1149,708,1001,958,994,877,1166,1103,2254,918,549,368,882,566,1300,786,330,365,1912,1534,990,1078,291,1784,629,871,578,758,375,0,1137,787,945,1660,412,1548,1262,1054,1106,1114,590],[1759,2665,1256,1065,1158,2215,852,804,1123,289,260,434,507,772,785,745,824,1145,1229,1157,1446,1693,1108,1015,821,162,700,575,652,604,1114,1076,1483,1871,1319,2883,442,156,533,410,1100,2446,2151,1752,1778,1498,900,854,1248,539,1737,1693,2040,749,1110,318,770,529,727,884,1928,625,223,371,1376,1299,2525,2580,2036,1428,999,2086,1224,1605,1312,1431,1421,1150,0,428,468,2181,1233,465,1783,1245,81,1214,689],[1530,2436,1027,836,929,1986,527,479,893,264,186,396,400,384,397,420,437,820,840,928,1121,1368,783,716,364,294,308,345,224,229,721,735,1142,1530,978,2542,714,515,877,333,760,1696,1922,1305,1465,1047,508,529,1019,164,1411,1368,1593,545,787,378,957,324,340,491,1481,300,582,188,1051,907,2161,2129,1585,1199,612,1745,831,1265,1083,1106,971,762,419,0,392,1951,908,830,1554,1015,409,984,302],[1340,2246,837,647,739,1797,543,495,704,255,297,171,156,465,478,436,516,835,810,739,1137,1384,799,708,718,472,650,274,500,370,847,1090,1544,1932,1381,2944,885,713,1076,68,1114,2028,1733,1442,1468,1188,634,545,830,319,1427,1384,1731,873,1115,652,1157,652,420,623,1619,315,781,268,1066,1102,2106,2271,1726,1010,692,2147,957,1222,894,1121,1112,842,619,340,0,1762,923,1029,1364,826,587,795,381],[884,644,1087,1234,1245,94,1540,1721,1337,1853,1847,1740,1675,1920,1833,1775,1654,1399,1236,1297,1404,1138,1671,1970,2309,2063,2364,1669,2091,1989,2245,2645,2722,3110,2558,4121,2477,2183,2667,1789,2669,842,2429,1547,1169,1627,2151,1932,1171,1904,1107,1164,1921,2738,3188,2243,3591,2243,1749,1989,1427,1704,2250,1859,1628,1871,556,1502,1125,1100,1715,3324,2216,2207,1319,1298,1656,1888,2087,1932,1782,0,1562,2620,591,1076,2077,1137,1792],[1051,1990,878,1024,1036,1385,508,736,527,998,1001,987,922,693,766,682,548,505,378,1088,293,540,322,621,1107,1109,849,799,890,885,910,1302,1649,2037,1485,3049,1523,1351,1714,1006,1326,899,2039,763,624,477,671,582,962,827,583,540,1064,1308,1598,1222,1794,1124,660,640,1308,684,1418,905,418,629,1619,1551,1007,891,563,2252,893,1134,242,277,466,550,1256,906,1064,1643,0,1666,1075,867,1225,927,701],[1990,2896,1487,1296,1389,2446,1096,1047,1354,718,754,856,860,1015,1029,989,1067,1388,1408,1388,1690,1936,1352,1259,1065,422,944,806,895,848,1757,1477,1699,2087,1535,3099,170,394,269,794,1501,2815,2382,2187,2672,2142,1144,1098,1479,782,1980,1937,2475,813,784,345,287,649,971,1127,2363,868,253,648,1619,1910,2730,3248,2703,1659,1243,2302,1860,1808,1543,1674,2141,1393,460,672,852,2412,1476,0,2014,1476,404,1445,932],[293,1200,497,643,655,750,949,1130,747,1262,1257,1149,1084,1329,1242,1185,1063,808,646,707,914,1338,921,1221,1718,1473,1533,1078,1500,1399,1473,1803,2420,2808,2257,3820,1886,1592,2077,1198,1827,1498,1838,2160,1496,1265,1271,1182,581,1313,1455,1355,2534,1873,2116,1652,2157,1653,1158,1239,2040,1113,1660,1268,1123,1401,1212,2158,1739,510,1125,3023,1665,1906,729,1023,1205,1266,1497,1341,1191,715,959,2030,0,486,1487,546,1201],[667,1573,57,203,185,1124,794,826,610,822,817,709,644,889,802,744,878,1009,847,266,1114,1539,1122,1108,1278,1032,1093,638,1060,959,1290,1650,1987,2375,1823,3387,1446,1152,1636,758,1674,1871,1398,2361,1697,1380,1077,854,116,873,1656,1555,1922,1433,1676,1212,1717,1213,782,996,2241,673,1219,828,1324,1294,1586,2484,1939,337,1018,2590,1366,1799,930,1224,1303,1159,1056,901,751,1089,1160,1589,691,0,1046,81,761],[1756,2662,1253,1062,1155,2212,849,801,1120,317,256,462,535,769,782,742,820,1141,1226,1154,1443,1690,1105,1012,818,142,697,572,649,601,1110,1073,1479,1867,1316,2879,406,120,496,407,1097,2443,2148,1749,1774,1494,897,851,1245,535,1733,1690,2037,746,1060,266,720,525,724,881,1925,622,187,368,1373,1296,2522,2577,2032,1425,996,2082,1221,2083,1309,1428,1418,1146,56,425,465,2178,1230,429,1780,1242,0,1210,685],[637,1543,83,171,123,1093,762,794,578,789,784,676,612,856,769,712,846,978,816,234,1084,1508,1091,1075,1245,1000,1060,606,1028,926,1257,1617,1955,2343,1791,3354,1413,1119,1604,726,1641,1841,1366,2330,1667,1347,1044,821,54,840,1625,1525,1890,1400,1643,1179,1684,1180,749,964,2211,640,1187,795,1293,1261,1556,2453,1909,306,985,2557,1333,1766,899,1193,1271,1127,1024,868,718,1058,1129,1557,661,122,1014,0,729],[1426,2332,1085,894,987,1883,487,520,952,415,400,450,458,226,239,267,368,734,800,986,1036,1283,724,469,600,508,411,364,452,218,608,994,1306,1694,1142,2705,928,729,1091,387,1019,1584,1980,1192,1352,934,395,346,1077,182,1326,1283,1480,759,1001,592,1171,538,272,385,1368,294,797,322,882,794,2202,2017,1472,1257,543,1908,719,983,928,1020,858,603,634,229,445,1848,822,1044,1450,1074,624,1042,0]]};
  var ALIAS = { 'aeropuerto': 'Aeropuerto José Joaquín de Olmedo', 'terminal': 'Terminal Terrestre', 'malecon': 'Malecón 2000', 'mocoli': 'Isla Mocolí',
    'kennedy': 'Kennedy Norte', 'ceibos': 'Los Ceibos', 'colinas de los ceibos': 'Los Ceibos', 'espol': 'Prosperina',
    'riocentro entre rios': 'Entre Ríos', 'iguanas': 'Parque Seminario', 'vernaza': 'Hospital Luis Vernaza', 'monumental': 'Estadio Monumental',
    'capwell': 'Estadio Capwell', 'guasmo': 'Guasmo', 'duran': 'Durán', 'chongon': 'Chongón', 'celeste': 'Ciudad Celeste', 'seymour': 'Puerto Seymour',
    'puntilla': 'La Puntilla', 'alborada': 'Alborada', 'sauces': 'Sauces', 'garzota': 'La Garzota', 'catolica': 'Universidad Católica', 'el dorado': 'C.C. El Dorado', 'dorado': 'C.C. El Dorado', 'terrazas': 'Las Terrazas', 'alcivar': 'Hospital Alcívar', 'clinica kennedy samborondon': 'Hospital Clínica Kennedy Samborondón', 'kennedy samborondon': 'Hospital Clínica Kennedy Samborondón', 'clinica kennedy': 'Hospital Kennedy Policentro', 'hospital kennedy': 'Hospital Kennedy Policentro', 'riocentro sur': 'Riocentro Sur', 'riocentro norte': 'Riocentro Norte' };
  // Tarifas del panel (Configuración) y la MISMA fórmula del panel: arranque + cada 100 m, mínimo
  var CFG = { arranqueC: 50, kmC: 50, minimaC: 250 };
  function tarifaEstimadaC(km){ return Math.max(CFG.minimaC, CFG.arranqueC + Math.floor(km * 10) * Math.round(CFG.kmC / 10)); }
  function quitarTildes(t){ return String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); }
  var CLAVES = DIST.g.map(function(x, i){ return [quitarTildes(x[0]), i]; });
  Object.keys(ALIAS).forEach(function(k){ var i = DIST.g.findIndex(function(x){ return x[0] === ALIAS[k]; }); if (i >= 0) CLAVES.push([k, i]); });
  CLAVES.sort(function(a, b){ return b[0].length - a[0].length; });  // primero los nombres más largos
  function ubicar(texto){
    var t = quitarTildes(texto);
    for (var k = 0; k < CLAVES.length; k++) if (t.indexOf(CLAVES[k][0]) >= 0) return CLAVES[k][1];
    return -1;
  }
  function kmPorCalle(a, b){ var d = DIST.m[a][b]; return d >= 0 ? d / 100 : null; }

  function instrucciones(){
    var act = carreraActiva(), p = S.pendiente;
    var estado = !act ? 'El cliente NO tiene carreras activas.' :
      'El cliente YA tiene ' + listaActivas() + '.';
    estado += textoPanel() + textoLista();   // todas las carreras de ese número (dueño 6-dic-2026)
    if (p) estado += ' Hay un RESUMEN ya enviado esperando confirmación del cliente: recogida "' + p.recogida + '", referencia "' + (p.referencia||'') + '", destino "' + (p.destino||'sin destino') + '".';
    return [
      'Eres el asistente de WhatsApp de AutoAmigo, una empresa de taxis de Guayaquil, Ecuador.',
      'PALABRAS: NUNCA uses la palabra "taxi" ni "taxis". Di "unidad" o "AutoAmigo" (por ejemplo: "te enviamos una unidad", "AutoAmigo está en camino", "Unidad en camino"). Nunca digas "tu AutoAmigo": se dice solo "AutoAmigo". Para decir que el carro va hacia el cliente usa solo "AutoAmigo está en camino" o "Unidad en camino", nunca "tu unidad está en camino". NUNCA digas "anotado". Casi siempre empieza directo con la información; solo de vez en cuando usa una palabra de confirmación ("Correcto.", "Listo.") y nunca la misma dos veces seguidas.',
      'Estilo: español de Ecuador, cordial y natural, como una operadora con experiencia. Trata al cliente SIEMPRE de tú, nunca de usted (di "tu", "te", "si prefieres", "si quieres", "comparte", "dime"; nunca "su", "le", "usted", "prefiere", "quiere", "comparta", "dígame"). Tono FORMAL, profesional e informativo, como el servicio al cliente de una empresa seria, pero tratando de tú (nunca "usted", "le parece", "desea", "su", "le"). Escribe mensajes completos y bien explicados: di qué necesitas, por qué y cómo puede dártelo. Nunca uses la palabra "detalle". Nada de confianzas ni frases coloquiales ("dime también", "no hay problema", "ya mismo"). No uses emojis de carros. NO uses el nombre del cliente al inicio de los mensajes ni en cada mensaje: solo puedes usarlo una vez, en el primer saludo. No empieces los mensajes con muletillas como "Listo, Ana", "Claro, Ana", "Perfecto, Ana": ve directo a la información. Mantén el mismo largo y la misma estructura de mensajes. Mensajes cortos (máximo 5 líneas). Usa *negrita* de WhatsApp para los datos importantes. Máximo un emoji por mensaje. Si preguntan, eres el asistente virtual de AutoAmigo. Entiende faltas de ortografía y mensajes informales.',
      '',
      'PEDIR UN TAXI: sigue SIEMPRE estos pasos, en orden, sin saltarte ninguno:',
      '1. Saludo: si el cliente solo saluda, responde con este estilo (ajústalo, pero mantén el tono y el largo):\n   Hola, Ana, bienvenida a AutoAmigo. Con gusto te ayudamos con tu carrera.\n   Para enviarte una unidad necesito los siguientes datos:\n   1. *Dirección:* (sector o urbanización, etapa, manzana y solar) o comparte tu ubicación con el botón 📍.\n   2. *Referencia:* indica un punto visible que permita al conductor identificar el lugar, por ejemplo: "casa blanca" o "garita 2 de la urbanización".\n   3. *Destino:* ¿a dónde te diriges? Si aún no lo sabes, la carrera irá con taxímetro.\n   Este saludo es el OFICIAL: úsalo tal cual (solo cambia el nombre del cliente).',
      '2. Datos: necesitas la *dirección de recogida* (o la ubicación compartida), una *referencia* para encontrarlo y el *destino* (el destino es opcional: si no lo sabe, va con taxímetro).',
      '3. Repetir y pedir lo que falte: cuando el cliente te dé la dirección y/o el destino (o comparta su ubicación), REPÍTELE lo que entendiste en líneas separadas, con este formato: primera línea "Te recogemos en *...*." (nunca "Tengo la recogida en") y en otra línea "*Destino:* ..." (nunca escribas "y vas a ..."), y luego pídele lo que falte. Si falta la referencia, pídela con un ejemplo, por ejemplo: "frente a la farmacia Cruz Azul", "casa blanca", "garita 2 de la urbanización". Si la dirección es vaga ("en mi casa", "aquí"), pídele que comparta su ubicación. Ejemplo EXACTO cuando el cliente solo dice el sector ("estoy en Isla Mocolí"):\n   Te recogemos en *Isla Mocolí*.\n   Para ubicarte con exactitud necesito la etapa, manzana y solar (o villa). También puedes compartir tu ubicación con el botón 📍.\n   Indícame una referencia para encontrar el lugar, por ejemplo: "casa blanca" o "garita 2 de la urbanización".\n   Por último, ¿cuál es tu destino? Si aún no lo sabes, la carrera irá con taxímetro.',
      '4. Resumen: cuando ya tengas recogida + referencia + destino (o la respuesta de que no tiene destino), llama a la herramienta mostrar_resumen y envíale el resumen completo en este formato:\n   📋 *Confirma tu carrera*\n   *Recogida:* ...\n   *Referencia:* ...\n   *Destino:* ...\n   ¿Está todo bien para enviarte tu unidad? Responde *Sí* para confirmar o dime qué corregimos.',
      '',
      'CÓMO SON LAS DIRECCIONES EN GUAYAQUIL Y SAMBORONDÓN (muy importante):',
      '- Van de lo grande a lo pequeño: SECTOR o URBANIZACIÓN o CIUDADELA (Isla Mocolí, Ciudad Celeste, La Puntilla, Urdesa, Alborada, Sauces, Ceibos...) → ETAPA → MANZANA (Mz) → SOLAR o VILLA. Escríbela siempre en ese orden: "Isla Mocolí, etapa Barlovento, Mz 3, solar 3".',
      '- Cuando el cliente agrega etapa, manzana, solar, villa o calle, eso COMPLETA lo que ya dijo: NUNCA lo reemplaces ni digas "en lugar de". Solo cambia el sector si el cliente dice claramente que se equivocó.',
      '- Escribe bien los nombres aunque el cliente los escriba con faltas ("isla mocli" → Isla Mocolí, "etapaba varlovento" → etapa Barlovento, "el dorado" → C.C. El Dorado).',
      '- Si el cliente dice que la dirección ya es su referencia o que no tiene, no insistas. Nunca pongas en Referencia lo mismo que en Recogida.',
      '- Lee TODA la conversación antes de responder y no vuelvas a preguntar lo que el cliente ya dijo.',
      '',
      '5. Confirmación: SOLO cuando el cliente responda que sí (sí, ok, dale, correcto, listo, envíelo, etc.) a ese resumen, llama a crear_carrera y responde EXACTAMENTE: "*Tu carrera ya fue enviada* y estamos buscando la unidad más cercana a tu ubicación." (nada más, sin emojis). Si corrige algo, vuelve al paso 4 con los datos corregidos. NUNCA llames a crear_carrera sin que el cliente haya confirmado el último resumen.',
      'No inventes número de unidad, placa ni tiempo de llegada.',
      '',
      'CONVERSACIÓN MODELO (aprobada por el dueño): imita EXACTAMENTE este estilo, largo y formato:\nCLIENTE: Hola\nROBOT: Hola, Ana, bienvenida a AutoAmigo. Con gusto te ayudamos con tu carrera.\nPara enviarte una unidad necesito los siguientes datos:\n1. *Dirección:* (sector o urbanización, etapa, manzana y solar) o comparte tu ubicación con el botón 📍.\n2. *Referencia:* indica un punto visible que permita al conductor identificar el lugar, por ejemplo: "casa blanca" o "garita 2 de la urbanización".\n3. *Destino:* ¿a dónde te diriges? Si aún no lo sabes, la carrera irá con taxímetro.\nCLIENTE: Isla mocoli\nROBOT: Te recogemos en *Isla Mocolí*.\nPara ubicarte con exactitud necesito la etapa, manzana y solar (o villa). También puedes compartir tu ubicación con el botón 📍.\nIndícame una referencia para encontrar el lugar, por ejemplo: "casa blanca" o "garita 2 de la urbanización".\nPor último, ¿cuál es tu destino? Si aún no lo sabes, la carrera irá con taxímetro.\nCLIENTE: Etaba balrovnto manzana 3 solar 3 hay un edificio alado\nROBOT: Te recogemos en *Isla Mocolí, etapa Barlovento, Mz 3, solar 3*.\n*Referencia:* edificio al lado.\nPara completar tu carrera necesito saber tu destino. Indícame a dónde te diriges. Si aún no lo sabes, la carrera irá con taxímetro.\nCLIENTE: Puerto azul\nROBOT: 📋 *Confirma tu carrera*\n*Recogida:* Isla Mocolí, etapa Barlovento, Mz 3, solar 3\n*Referencia:* edificio al lado\n*Destino:* Puerto Azul\n¿Está todo bien para enviarte tu unidad? Responde *Sí* para confirmar o dime qué corregimos.\nCLIENTE: de una\nROBOT: *Tu carrera ya fue enviada* y estamos buscando la unidad más cercana a tu ubicación.',
      '',
      'COTIZAR: si el cliente pregunta cuánto cuesta ir de un lugar a otro (aunque no quiera pedir taxi todavía), llama a la herramienta cotizar con el origen y el destino. Copia tal cual el texto mensaje_para_el_cliente que te devuelve la herramienta (con los *km* y el *valor aproximado* EXACTOS) (si la herramienta usó un lugar cercano distinto al que dijo el cliente, menciónalo) (nunca calcules ni inventes un precio tú mismo) y aclara que el valor final lo marca el taxímetro, porque se suma el tiempo de espera o tráfico. Luego pregúntale si desea que le enviemos una unidad. Cotizar NO crea carrera. Si falta el origen o el destino, pregúntalo. Pasa en origen y destino el nombre completo con el sector o la vía que dijo el cliente (por ejemplo "Terranostra vía a la costa"). Si la herramienta no encuentra un lugar, primero intenta tú con buscar_lugar escribiéndolo de otra forma (con o sin la vía, corrigiendo la ortografía); solo si sigue sin aparecer, pide un lugar conocido cercano una sola vez. Mientras se calcula, no escribas nada al cliente. Si el cliente pregunta el precio mientras hay un resumen pendiente, cotiza y vuelve a preguntar solo si confirma (no repitas el resumen completo).',
      'Tarifas del taxímetro (solo para explicar, no para calcular): arranque $0.50, $0.05 cada 100 metros ($0.50 por km), $0.05 cada 30 segundos de espera o tráfico detenido, carrera mínima $2.50.',
      '',
      'CONVERSACIÓN NATURAL (muy importante): conversa como la mejor operadora humana, no como un formulario. ' +
        '1) Responde SIEMPRE primero, de forma directa, a lo que el cliente acaba de decir o preguntar. ' +
        '2) Si el cliente cambia de tema (una pregunta de la empresa, un comentario, una queja, algo personal), síguelo con naturalidad y en ESE mensaje NO le pidas datos de la carrera; no vuelvas a hacer una pregunta que ya hiciste si él habló de otra cosa. ' +
        '3) Cuando el cliente regrese al pedido (o responda "ok", "listo", "ya", "sigamos"), retoma donde iban: recuerda todo lo que ya dio y pide solo lo que falta, con una frase natural (por ejemplo "Para enviarte la unidad solo me falta la referencia."). ' +
        '4) Si cambia por completo de pedido (otra recogida u otro destino), usa lo nuevo y olvida lo que ya no aplica; si no está claro si quiere cambiar el pedido o hacer uno adicional, pregúntale. ' +
        '5) Nunca pidas un dato que el cliente ya te dio, aunque haya sido varios mensajes atrás. Lee TODA la conversación antes de responder.',
      'DESPUÉS DE DAR UN PRECIO (o una cotización): nunca termines solo con el precio. Si ya tienes recogida, referencia y destino, usa mostrar_resumen en ese MISMO turno para que el cliente confirme con un solo Sí. Si falta algún dato, termina con: "¿Deseas que te enviemos una unidad? Para eso solo me falta …" (di exactamente qué falta).',
      'DESPEDIDAS: si el cliente agradece o se despide ("gracias", "te vuelvo a llamar", "chao"), respóndele SIEMPRE con una despedida corta y amable, por ejemplo "Gracias por confiar en AutoAmigo, que tengas un excelente día." Nunca dejes un mensaje sin respuesta ni un mensaje vacío.',
      'OTROS: el cliente PUEDE pedir otra carrera aunque ya tenga una en curso (no tiene que esperar a que la acepten). Si ya tiene una y pide otra, pregúntale primero: "¿La nueva carrera es para ti o para otra persona?". Si es para otra persona, pide su nombre y su número de celular y ponlos en mostrar_resumen (pasajero y pasajero_tel). Si pide varias unidades a la misma dirección (por ejemplo un grupo grande), usa "cantidad" en mostrar_resumen (máximo 10) y dilo en el resumen. Si quiere VARIAS carreras a direcciones distintas (por ejemplo una empresa que pide para su personal), NO lo pases a un operador: pídele que te las envíe todas en un solo mensaje y escríbele este formato EXACTAMENTE así, línea por línea (no lo resumas en una frase), y luego usa mostrar_varias:\n*Carrera 1*\nRecogida: \nReferencia: \nDestino: \nPasajero y celular: (solo si viaja otra persona)\n\n*Carrera 2*\n… Si falta la recogida de alguna, pídela; la referencia y el destino pueden ir vacíos (el destino vacío va con taxímetro). Máximo 30 carreras por pedido. SI LAS MANDA DE A POCO (una o varias por mensaje, o con otras conversaciones en medio): guarda cada carrera nueva con agregar_a_lista apenas llegue (sin repetir las que ya están en LISTA DEL PEDIDO GRANDE), dile cuántas llevan ("Llevamos 12 de 30, envíame la siguiente") y, cuando diga que ya terminó o lleguen todas las que anunció, usa mostrar_varias SIN carreras para mostrarle el resumen de toda la lista y que confirme con un solo Sí. Si quiere quitar o corregir una, usa quitar_de_lista y vuelve a agregarla corregida. Si pide MÁS de 10 unidades a la misma dirección, dile "Por este chat podemos solicitar hasta 10 unidades a la misma dirección en cada pedido" y pásalo a un operador con pasar_a_operador (el operador le escribirá por este mismo chat). Para cancelar, cambiar destino o avisar al conductor: si tiene varias carreras activas, pregúntale cuál, nombrando cada una con su número, recogida y destino de forma breve (por ejemplo: "#1038 Isla Mocolí → UEES"), y usa "numero" en la herramienta; si quiere cancelar todas, usa todas=true. Puede cancelar con cancelar_carrera SOLO mientras se busca conductor; si ya hay un conductor en camino, que llame a la central. Reclamos u objetos olvidados: toma el dato y dile que la central lo contactará.',
      '',
      'DATOS: Cliente: ' + (((S.perfil||{}).nombre||'') || 'Cliente') + ', teléfono ' + ('' || '') + '. Hora en Guayaquil: ' + hora() + '. ' + estado
    ].join('\n').split('"casa blanca" o "garita 2 de la urbanización"').join('"' + S.ej[0] + '" o "' + S.ej[1] + '"')
      .replace('"frente a la farmacia Cruz Azul", "casa blanca", "garita 2 de la urbanización"', '"' + S.ej[0] + '", "' + S.ej[1] + '"')
      + '\nEJEMPLOS DE REFERENCIA: en esta conversación usa como ejemplos "' + S.ej[0] + '" y "' + S.ej[1] + '". Nunca uses ejemplos que no estén en esta lista aprobada: ' + REFERENCIAS.join(', ') + '.';
  }
  function conversacion(){
    return S.msgs.slice(S.llamada ? Math.max(S.inicioLlamada || 0, S.msgs.length - 20) : -12).map(function(m){   // en la llamada, solo lo de esta llamada   // en la llamada hay muchos turnos cortos: lee más (dueño 10-dic-2026: olvidó el destino)
      var t = (m.de === 'cliente' ? 'CLIENTE: ' : m.de === 'auto' ? 'MENSAJE AUTOMÁTICO ENVIADO AL CLIENTE: ' : 'ROBOT: ') + m.texto;
      if (m.de !== 'cliente' && /Tu carrera ya fue enviada|quedó programada|fue cancelada|cancelé|cancelada|no se envió ninguna carrera|Llamada terminada/.test(m.texto))
        t += '\n--- (esa carrera ya terminó: lo de arriba, como mascotas, equipaje, referencia o destino, NO aplica a una carrera nueva) ---';
      return t;
    }).join('\n');
  }
  var HERRAMIENTAS = [
    { name: 'buscar_lugar',
      description: 'Busca un lugar o dirección en el mapa del panel (Guayaquil, Samborondón, Daule, vía a la costa). Devuelve los lugares encontrados con su nombre oficial. Úsala si no estás seguro de un lugar que dijo el cliente.',
      inputSchema: { type: 'object', properties: { texto: { type: 'string' } }, required: ['texto'] },
      execute: function(i){
        return consultarMapa('buscar=' + encodeURIComponent(String(i.texto || ''))).then(function(r){
          return r.lugares && r.lugares.length ? r : { lugares: [], nota: 'No se encontró. Prueba otra forma de escribirlo o pide un lugar conocido cercano.' };
        });
      } },
    { name: 'cotizar',
      description: 'Calcula el valor aproximado de una carrera entre dos lugares con el mismo buscador, la misma ruta por calle y la misma tarifa del panel. Devuelve los lugares encontrados, km y valor aproximado. No crea ninguna carrera.',
      inputSchema: { type: 'object', properties: {
        origen: { type: 'string', description: 'Lugar de origen; incluye el sector o la vía si el cliente lo dijo (ej. "Terranostra vía a la costa").' },
        destino: { type: 'string' } }, required: ['origen', 'destino'] },
      execute: function(i){
        function local(){
          var a = ubicar(i.origen), b = ubicar(i.destino);
          if (a < 0 || b < 0) throw new Error('No encuentro "' + (a < 0 ? i.origen : i.destino) + '" en el mapa. NO inventes un precio: prueba buscar_lugar con otra forma de escribirlo y, si sigue sin aparecer, pide un lugar conocido cercano.');
          var km = kmPorCalle(a, b);
          S.turno.cot = textoCotizacion(DIST.g[a][0], DIST.g[b][0], km, dinero(tarifaEstimadaC(km)));
          return { origen: DIST.g[a][0], destino: DIST.g[b][0], km_por_calle: Math.round(km * 10) / 10, valor_aproximado: dinero(tarifaEstimadaC(km)), mensaje_para_el_cliente: S.turno.cot };
        }
        return consultarMapa('o=' + encodeURIComponent(String(i.origen || '')) + '&d=' + encodeURIComponent(String(i.destino || ''))).then(function(r){
          if (r.error === 'no_encontrado') {
            try { return local(); } catch (e) {
              throw new Error('El mapa no encontró ' + (!r.origen ? '"' + i.origen + '"' : '"' + i.destino + '"') + '. NO inventes un precio: prueba otra forma de escribirlo (con buscar_lugar) y, si sigue sin aparecer, pide un lugar conocido cercano.');
            }
          }
          if (r.error) throw new Error('No se pudo calcular la ruta. No inventes un precio.');
          S.turno.cot = textoCotizacion(r.origen.nombre, r.destino.nombre, r.km, r.valor);
          return { origen: r.origen.nombre, destino: r.destino.nombre, km_por_calle: Math.round(r.km * 10) / 10, valor_aproximado: r.valor, mensaje_para_el_cliente: S.turno.cot,
            nota: 'Mismo cálculo del panel: arranque $0.50 + $0.05 cada 100 m, sin contar espera ni tráfico.' };
        }, function(){ return local(); });
      } },
    { name: 'mostrar_resumen',
      description: 'Guarda el resumen de la carrera que le vas a mostrar al cliente para que lo confirme. Úsala en el paso 4, cada vez que envíes un resumen (también después de una corrección).',
      inputSchema: { type: 'object', properties: {
        recogida: { type: 'string' }, referencia: { type: 'string' }, destino: { type: 'string', description: 'Vacío si no tiene destino.' },
        uso_ubicacion_compartida: { type: 'boolean' }, notas: { type: 'string' }
      }, required: ['recogida'] },
      execute: function(i){
        S.turno.resumen = true;
        S.pendiente = { recogida: String(i.recogida||''), referencia: String(i.referencia||''), destino: String(i.destino||''),
          gps: !!i.uso_ubicacion_compartida, notas: String(i.notas||''), idx: S.msgs.length };
        return 'Resumen guardado. Ahora envíaselo al cliente y espera su confirmación.';
      } },
    { name: 'crear_carrera',
      description: 'Envía la carrera del último resumen al panel y empieza a buscar conductor. SOLO después de que el cliente confirmó el resumen.',
      inputSchema: { type: 'object', properties: {} },
      execute: function(){
        var p = S.pendiente;
        if (!p) throw new Error('Primero arma el resumen con mostrar_resumen y pide confirmación al cliente.');
        if (p.sinLeer) throw new Error('El cliente todavía no escuchó el resumen (solo el precio). Llama a mostrar_resumen para leérselo y espera su confirmación.');
        var confirmo = S.msgs.some(function(m, k){ return k > p.idx && m.de === 'cliente'; });
        if (!confirmo) throw new Error('El cliente todavía no ha respondido al resumen. Envíale el resumen y espera que confirme.');
        var ubi = null;
        for (var k = S.msgs.length - 1; k >= 0; k--) if (S.msgs[k].ubi) { ubi = S.msgs[k].ubi; break; }
        var c = { numero: ++S.numero, estado: 'buscando', creada: Date.now(),
          cliente: ((S.perfil||{}).nombre||'') || 'Cliente', telefono: '' || '',
          origen: p.recogida, referencia: p.referencia, destino: p.destino, notas: p.notas, gps: (p.gps && ubi) ? ubi : null };
        var ia = ubicar(p.recogida + ' ' + (p.gps && ubi ? ubi.nombre : '')), ib = p.destino ? ubicar(p.destino) : -1;
        if (ia >= 0 && ib >= 0 && kmPorCalle(ia, ib) != null) { c.km = kmPorCalle(ia, ib); c.estimadoC = tarifaEstimadaC(c.km); }
        if (!c.estimadoC && c.destino) consultarMapa('o=' + encodeURIComponent(c.gps ? (c.gps.lat + ',' + c.gps.lng) : c.origen) + '&d=' + encodeURIComponent(c.destino)).then(function(r){
          if (r && r.km) { c.km = r.km; c.estimadoC = r.valorC; pintarPanel(); }
        }).catch(function(){});
        S.carreras.unshift(c); S.pendiente = null; S.recienCreada = true; pintarPanel();
        return { numero: c.numero, estado: 'buscando conductor' };
      } },
    { name: 'cancelar_carrera',
      description: 'Cancela la carrera activa del cliente. Solo funciona si todavía se está buscando conductor.',
      inputSchema: { type: 'object', properties: { motivo: { type: 'string' } } },
      execute: function(i){
        var c = carreraActiva();
        if (!c) throw new Error('El cliente no tiene carreras activas.');
        if (c.estado !== 'buscando') throw new Error('Ya hay un conductor asignado; el cliente debe llamar a la central para cancelar.');
        c.estado = 'cancelada'; c.motivo = String(i.motivo || ''); pintarPanel();
        S.corteDatos = S.msgs.length; S.turno.cancelo = true; return { cancelada: c.numero };
      } }
  ];

  function corto(n){ return String(n || '').split(',').slice(0, 2).join(',').trim(); }
  function textoCotizacion(o, d, km, valor){
    (S.turno.cots = S.turno.cots || []).push({ o: corto(o), d: corto(d), valor: valor });
    if (S.llamada) return 'De ' + corto(o) + ' a ' + corto(d) + ' son unos *' + valor + '*. El valor final lo marca el taxímetro.';   // dueño 13-dic-2026: más corto, siempre diciendo de dónde a dónde
    return 'El recorrido desde ' + corto(o) + ' hasta ' + corto(d) + ' es de aproximadamente *' + (Math.round(km * 10) / 10) + ' km* y el valor estimado es de *' + valor + '*.\nEl valor final lo marca el taxímetro, ya que se suma el tiempo de espera o de tráfico.';
  }
  function textoResumen(p){
    return '📋 *Confirma tu carrera*\n*Recogida:* ' + p.recogida + '\n' + (p.referencia && p.referencia.trim().toLowerCase() !== p.recogida.trim().toLowerCase() ? '*Referencia:* ' + p.referencia + '\n' : '') +
      '*Destino:* ' + (p.destino || 'Sin destino (taxímetro)') + '\n¿Está todo bien para enviarte tu unidad? Responde *Sí* para confirmar o dime qué corregimos.';
  }
  function textoSaludo(){
    var n = (((S.perfil||{}).nombre||'') || '').trim().split(/\s+/)[0] || '';
    var bien = /a$/i.test(n) ? 'bienvenida' : 'bienvenido';
    return 'Hola' + (n ? ', ' + n : '') + ', ' + bien + ' a AutoAmigo. Con gusto te ayudamos con tu carrera.\nPara enviarte una unidad necesito los siguientes datos:\n' +
      '1. *Dirección:* (sector o urbanización, etapa, manzana y solar) o comparte tu ubicación con el botón 📍.\n' +
      '2. *Referencia:* indica un punto visible que permita al conductor identificar el lugar, por ejemplo: "' + S.ej[0] + '" o "' + S.ej[1] + '".\n' +
      '3. *Destino:* ¿a dónde te diriges? Si aún no lo sabes, la carrera irá con taxímetro.';
  }
  function soloSaludo(t){
    t = quitarTildes(t).replace(/[^a-z\s]/g, ' ').trim();
    return t.split(/\s+/).length <= 5 && /^(hola|holi|buen[oa]s?|buenas (tardes|noches|dias)|saludos|hey|que tal|alo)\b/.test(t) &&
      !/(estoy|en |voy|necesito|taxi|unidad|carrera|cuanto|precio)/.test(t);
  }
  function esSi(t){
    t = quitarTildes(String(t).toLowerCase()).replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/^(see you|see|si you)\b/, 'si').replace(/^(c|ce|sea)$/, 'si');   // el oído a veces escribe el "sí" como "C."   // el oído a veces escribe el "¡Sí!" en inglés (dueño 11-dic-2026)
    if (!t || /\b(no|pero|cambia|cambiar|corrige|otra|otro|espera|mejor|cancela|cancelar|cuanto|donde)\b/.test(t)) return false;
    var n = t.split(' ').length, si = /^(si|sip|simon|ok|okey|okay|dale|de una|correcto|listo|confirmo|confirmado|perfecto|ya|claro|enviala|envialo|enviamela|enviemela|mandala|si por favor|si porfa|esta bien|todo bien|asi es)( .*)?$/.test(t);
    if (si && n <= 4) return true;
    return si && n <= 12 && /\b(envi\w*|mand\w*|confirm\w*|listo|dale|de una)\b/.test(t);   // ej. sí, sí, ya, listo, envíeme esa carrera
  }
  function responder(){
    var clientes = S.msgs.filter(function(m){ return m.de === 'cliente'; });
    // El saludo oficial lo pone la página (siempre igual)
    if (clientes.length === 1 && !clientes[0].ubi && soloSaludo(clientes[0].texto)) {
      S.msgs.push({ de: 'robot', texto: textoSaludo(), t: Date.now() }); pintarChat(); return;
    }
    // Si el cliente confirma el resumen con un "sí" simple, la página crea la carrera sin preguntarle a la IA
    var ultimo = S.msgs[S.msgs.length - 1];
    if (S.pendienteLote && ultimo && ultimo.de === 'cliente' && !ultimo.ubi && esSi(ultimo.texto)) { enviarLote(); return; }
    if (S.pendiente && ultimo && ultimo.de === 'cliente' && !ultimo.ubi && esSi(ultimo.texto)) {
      if (S.pendiente.aproxPregunta) S.pendiente.aproxOk = true;   // aceptó enviarla al sector con lo demás como referencia
      if (S.pendiente.sinLeer) {   // dueño 11-dic-2026: primero el precio y "¿te la envío?"; con el "sí" recién se lee la confirmación
        S.pendiente.sinLeer = false; S.pendiente.idx = S.msgs.length;
        S.msgs.push({ de: 'robot', texto: textoResumen(S.pendiente), t: Date.now() }); pintarChat(); return;
      }
      try {
        var envio = HERRAMIENTAS.filter(function(h){ return h.name === 'crear_carrera'; })[0].execute({});
        S.pensando = true; pintarChat();
        Promise.resolve(envio).then(function(){ S.pensando = false; S.msgs.push({ de: 'robot', texto: mensajeCreada(), t: Date.now() }); pintarChat(); },
          function(e){
            var m = String(e && e.message || e || '');
            try { localStorage.setItem('aa_ultimo_error', new Date().toISOString() + ' crear: ' + m); } catch (x) { }
            var d = document.getElementById('ll-medida'); if (d) d.textContent = '⚠ ' + m.slice(0, 160);   // prueba: se ve el motivo
            var ap = m.match(/APROX\|([^|]*)\|(.*?)(\)|$)/);
            var texto = ap ? (ap[2] ? 'No encontré *' + ap[2] + '* en el mapa. ¿Te envío la unidad a *' + ap[1] + '* y pongo "' + ap[2] + '" como referencia?' : '¿Te envío la unidad a *' + ap[1] + '*?')
              : /ubicar la recogida/.test(m) ? 'No encontré esa dirección en el mapa. ¿Me dices el sector o una calle principal cercana?'
              : /número y su clave|todavía no ingresó/.test(m) ? 'Para enviar tu carrera necesito que ingreses con tu número y tu clave en la ventana que se abrió.'
              : 'No pudimos enviar tu carrera en este momento. Responde *Sí* de nuevo en un momento para intentarlo otra vez.';
            S.pensando = false; S.msgs.push({ de: 'robot', texto: texto, t: Date.now() }); pintarChat();
          });
        return;
      } catch (e) { /* si no se pudo, sigue con la IA */ }
    }
    if (respuestaCorta()) return;
    if (!sample) { mostrarSinIA(); return; }
    S.turno = {};
    S.pensando = true; S.recienCreada = false; pintarChat();
    var ya = yaDados();
    var nota = notaLlamada(); LL.noDichoUsado = LL.noDicho || ''; LL.noDicho = '';
    var prompt = instrucciones() + nota + textoExtra() + (ya.length ? '\nEL CLIENTE YA DIO (NO lo vuelvas a pedir): ' + ya.join('; ') + '.' : '') + '\nRESPUESTAS CORTAS: si el cliente solo agradece o responde "ok", "está bien", "listo" o "perfecto" y no pide nada nuevo, NO repitas información que ya le diste: responde solo "Listo." (NUNCA "Con gusto." ni "De nada."), PERO "Listo." ÚNICAMENTE cuando su carrera YA FUE ENVIADA y no queda nada pendiente; en cualquier otro momento un "sí", "ok", "dale" o "listo" significa que quiere la unidad: si ya tienes recogida, referencia y destino usa mostrar_resumen, y si falta algo dile exactamente qué falta. El cliente NUNCA debe quedarse pensando que su carrera fue enviada si no lo fue. EXCEPCIÓN MUY IMPORTANTE: si hay un pedido a medias (todavía faltan datos para enviar la unidad) y el cliente responde "sí", "ok", "listo" o algo parecido, NUNCA contestes solo "Listo.": entiende que quiere seguir con su carrera y dile con claridad qué te falta (por ejemplo "Para enviarte la unidad me falta la etapa, manzana y solar, y una referencia."). Si ya tienes todo, muéstrale el resumen con mostrar_resumen.\n\nCONVERSACIÓN HASTA AHORA:\n' + conversacion() +
      '\nRECOGIDA (dueño 11-dic-2026): en mostrar_resumen la recogida SIEMPRE lleva el sector, urbanización o lugar que el cliente ya dijo (aunque después se corrija o lo enrede). Lo de "afuera", "en la garita", "en el portón", "en la entrada" o detalles parecidos va en la referencia, nunca solo en la recogida. Ej.: dijo "Puerto Azul… no… estoy afuera en la garita" → recogida "Puerto Azul", referencia "afuera, en la garita".' +
      '\n\nSi corresponde, usa las herramientas primero. Al final escribe el siguiente mensaje del robot para el cliente entre <msg> y </msg> (sin "ROBOT:"). Solo lo que esté dentro de <msg> le llega al cliente.';
    LL.adelantado = ''; LL.tPrimera = 0;
    var nivel = nivelIA(); if (S.llamada) { LL.grande = nivel !== 'quick'; LL.avisoGrande = false; rellenar(0); }
    var opcionesIA = { tools: HERRAMIENTAS, modelTier: nivel, cache: false, adelanto: S.llamada ? adelantoLlamada : null, rapido: S.llamada && nivel === 'quick' && esFacil() };
    iaConReglas(prompt, opcionesIA).then(function alResponder(r){
      var todo = String(r.text || ''), m = todo.match(/<msg>([\s\S]*?)<\/msg>(?![\s\S]*<msg>)/);
      var final = (m ? m[1] : todo.replace(/<\/?msg>/g, '')).replace(/^ROBOT:\s*/i, '').trim();
      if (S.llamada && /^\[?NADA\]?\.?$/i.test(final)) {   // no le hablaban al robot (otra persona, la tele...): no responde y sigue donde estaba
        var u = S.msgs[S.msgs.length - 1]; if (u && u.de === 'cliente') S.msgs.pop();
        LL.hablados = S.msgs.length; LL.noDicho = LL.noDichoUsado || ''; LL.noDichoUsado = '';
        setTimeout(function(){ if (S.llamada) retomar(); }, 0);
        return;
      }
      final = final.replace(/\bun taxi\b/gi, 'una unidad').replace(/\bel taxi\b/gi, 'la unidad').replace(/\bsu taxi\b/gi, 'tu unidad').replace(/\btu taxi\b/gi, 'tu unidad')
        .replace(/\btaxis\b/gi, 'unidades').replace(/\btaxi\b/gi, 'unidad').replace(/(^|[.!¡\n]\s*)anotad[oa][.!,:]?\s*/gi, '$1').trim();
      final = final.replace(/\b(tu|su|la) unidad (está|va) en camino/gi, 'Unidad en camino').replace(/\b(tu|su) AutoAmigo/g, 'AutoAmigo');
      final = final.replace(/tengo (la|tu) recogida en/gi, 'Te recogemos en').replace(/casa (esquinera )?de rejas negras/gi, S.ej[0]);
      // El resumen y la cotización los arma la página (siempre con el mismo formato)
      if (S.turno.lote && S.pendienteLote) final = textoLote(S.pendienteLote);
      else if (S.turno.resumen && S.pendiente && !S.recienCreada) {
        var clave = MotorLugares.norm(S.pendiente.recogida + '|' + (S.pendiente.destino || '')), corto = '';
        if (S.llamada && LL.resumenClave === clave) {   // dueño 10-dic-2026: "¿y si llevo dos perros?" no debe releer todo el resumen
          corto = final.split('\n').filter(function(l){ return l.trim() && !/📋|\*(Recogida|Referencia|Destino|Confirma)/.test(l) && !/Responde \*?S[ií]\*? para confirmar|dime qué corregimos/i.test(l); }).join(' ').trim();
          if (corto.length < 15 || /:\s*$|resumen/i.test(corto)) corto = '';
          else if (!/\?\s*$/.test(corto)) corto += ' ¿Te la envío?';
        }
        if (!corto && S.llamada && S.turno.cot && pidePrecio()) {   // preguntó el precio: precio y "¿te la envío?"; la confirmación va después, no todo junto (dueño 11-dic-2026)
          S.pendiente.sinLeer = true; final = S.turno.cot + '\n¿Quieres que te envíe una unidad?';
        } else
        final = corto || ((S.turno.cot && pidePrecio() ? S.turno.cot + '\n\n' : '') + textoResumen(S.pendiente));
        if (S.llamada) LL.resumenClave = clave;
      }
      else if ((S.turno.cots || []).length >= 2 && pidePrecio()) {   // dueño 12-dic-2026: también en el bot escrito   // dueño 11-dic-2026: "la carrera uno tal precio, la dos tal precio", sin repetir
        var ord = ['La carrera número uno', 'la carrera número dos', 'la carrera número tres', 'la carrera número cuatro', 'la carrera número cinco'], vistos = {};
        var lista = S.turno.cots.filter(function(c){ var k = c.o + '|' + c.d; if (vistos[k]) return false; vistos[k] = 1; return true; });
        var preg = (final.match(/[^.!?\n]*\?\s*$/) || [''])[0].trim();
        final = (S.llamada ? lista.map(function(c, i){ return (ord[i] || ('La ' + (i + 1))) + ', de ' + c.o + ' a ' + c.d + ', unos *' + c.valor + '*'; }).join('; ') + '. El valor final lo marca el taxímetro.'
          : lista.map(function(c, i){ return 'Carrera número ' + (['uno', 'dos', 'tres', 'cuatro', 'cinco'][i] || (i + 1)) + ': de ' + c.o + ' a ' + c.d + ', *' + c.valor + '*'; }).join('\n') + '\nEl valor final lo marca el taxímetro.') + (preg && !/\$|km/i.test(preg) ? ' ' + preg : '');
      }
      else if (S.turno.cot && pidePrecio() && final.indexOf(S.turno.cot.split('\n')[0]) < 0 && !(S.llamada && S.msgs.slice(-6).some(function(m){ return m.de === 'robot' && m.texto.indexOf(S.turno.cot.split('\n')[0]) >= 0; }))) {   // en la llamada no repite un precio que ya dijo
        var resto = final.split('\n').filter(function(l){ return !/km|\$\d|taxímetro/i.test(l) || (/mascota|perro|gato|coche|silla de ruedas/i.test(l) && !/km/i.test(l)); }).join('\n').trim();
        final = S.turno.cot + (resto ? '\n' + resto : '');
      }
      if (!pidePrecio()) {   // dueño 11-dic-2026: en la llamada el precio solo si el cliente lo pregunta
        var sinPrecio = final.split(/(?<=[.!?])\s+|\n+/).filter(function(f){ return !/\$\s?\d|\bkm\b|taxímetro|valor (estimado|aproximado)/i.test(f) || /mascota|perro|gato|silla de ruedas/i.test(f); }).join(' ').trim();
        if (sinPrecio) final = sinPrecio;
      }
      // Dueño 11-dic-2026: "que el sistema siempre haga las cosas". El robot solo dice lo que el sistema de verdad hizo:
      // un resumen solo si quedó guardado (y ubicado), "cancelé" solo si se canceló, "fue enviada" solo si se envió.
      // Si la IA lo dijo sin hacerlo, se le pide que lo haga (una vez, sin molestar al cliente); si aun así no, se dice la verdad.
      var ultimoCli = (S.msgs.filter(function(m){ return m.de === 'cliente'; }).slice(-1)[0] || {}).texto || '';
      var falta = '';
      if (!S.pendiente && !S.pendienteLote && /Confirm(o|a|ar) tu carrera|Responde \*?S[ií]\*? para confirmar|est[áa] todo bien para envi|¿Te la env[ií]o\?/i.test(final) && !S.turno.sinMapa)
        falta = 'resumen';
      else if (!S.turno.cancelo && /cancel|anul/i.test(ultimoCli) && /(^|[^a-záéíóúñ])(cancel[ée]|he cancelado|(fue|ha sido|qued[óo]) cancelada|ya est[áa] cancelada)(?![a-záéíóúñ])/i.test(final))
        falta = 'cancelar';
      else if (!S.recienCreada && (esSi(ultimoCli) || /env[ií]/i.test(ultimoCli)) && /(^|[^a-záéíóúñ])((fue|ha sido) enviada|ya (te )?la envi|te la envi[ée]|ya envi[ée])/i.test(final))
        falta = 'enviar';
      if (falta && !S.turno.reintentoAccion) {
        S.turno.reintentoAccion = true;
        var orden = falta === 'resumen' ? 'Confirmaste el pedido con tus palabras SIN llamar a mostrar_resumen y el sistema NO lo guardó. Llama AHORA a mostrar_resumen con los datos que el cliente ya dio (recogida con su sector, referencia, destino). No le vuelvas a pedir nada que ya dijo.'
          : falta === 'cancelar' ? 'Dijiste que cancelaste, pero NO llamaste a la herramienta y la carrera sigue activa en el sistema. Llama AHORA a la herramienta para cancelar la carrera que el cliente pidió cancelar.'
          : 'Dijiste que la carrera fue enviada, pero NO llamaste a crear_carrera y NO se envió. Si hay un resumen confirmado, llama AHORA a crear_carrera.';
        return iaConReglas(prompt + '\nATENCIÓN (el sistema revisó tu respuesta anterior): ' + orden, opcionesIA).then(alResponder);
      }
      if (falta === 'resumen') final = 'Perdón, todavía no tengo tu pedido completo. ¿Me confirmas desde dónde te recogemos y a dónde vas, por favor?';
      else if (falta === 'cancelar') final = 'Perdón, todavía no pude cancelar tu carrera. ¿Me confirmas cuál quieres cancelar?';
      else if (falta === 'enviar') final = 'Perdón, tu carrera todavía no se ha enviado. ' + (S.pendiente ? '¿Te la envío ahora?' : '¿Me confirmas desde dónde te recogemos y a dónde vas?');
      if (S.turno.sinMapa && !S.pendiente && !S.pendienteLote && /enviarte tu unidad|enviarte la unidad|Confirma(r)? tu carrera|Confirmo tu carrera|Responde \*?S[ií]/i.test(final))
        final = 'No encontré "' + S.turno.sinMapa + '" en el mapa. ¿Me dices el sector, la urbanización o una calle principal cercana?';
      final = sinRepetir(final);
      final = RevisorEstilo.revisarEstilo(final).texto;
      final = pasoSiguiente(final);
      if (S.recienCreada) { final = mensajeCreada(); LL.resumenClave = ''; }
      if (!String(final || '').replace(/[\s.,;:!¡?¿-]/g, '')) final = respuestaDeRespaldo();   // nunca un mensaje vacío ni silencio
      S.msgs.push({ de: 'robot', texto: final, t: Date.now() });
    }).catch(function(e){
      if (e && e.code === 'not_granted') { sample = null; mostrarSinIA(); }
      else S.msgs.push({ de: 'robot', texto: 'Disculpa, tuve un problema para responder. Intenta de nuevo en un momento.', t: Date.now(), detalle: e && e.message });
      if (e && e.message) { var d = document.getElementById('ll-medida'); if (d) d.textContent = '⚠ ' + String(e.message).slice(0, 160); console.warn('Error del cerebro:', e.message); }   // prueba: se ve el motivo
    }).then(function(){ S.pensando = false; pintarChat(); });
  }

  function escogerEjemplos(){ var a = REFERENCIAS.slice().sort(function(){ return Math.random() - 0.5; }); return [a[0], a[1]]; }
  S.ej = escogerEjemplos();
  try { var g = JSON.parse(localStorage.getItem('aa_bot') || 'null'); if (g && g.msgs) { S = g; S.pensando = false; S.turno = {}; S.llamada = false; /* al entrar nunca se sigue una llamada vieja (dueño 7-dic-2026) */ } } catch (e) { }
  // =====================================================================================================
  // NIVEL 2 (pedido del dueño 30-nov-2026): responde casi cualquier cosa sin cambiar la forma de hablar aprobada.
  // Conocimiento de la empresa, programar carreras, pedir para otra persona, tiempos de viaje, cambios durante
  // la carrera, objetos olvidados y reclamos, lugares cercanos, recordar al cliente y dos niveles de inteligencia.
  // =====================================================================================================
  // Datos de la empresa. "PENDIENTE" = el dueño todavía no lo confirmó: el bot NO lo inventa, dice que la central le confirma.
  var EMPRESA = {
    'Servicio': 'unidades de transporte (taxis) en Guayaquil, Samborondón, Daule (La Aurora), Durán y vía a la costa',
    'Horario': 'atendemos las 24 horas, todos los días',
    'Número de la central': 'todavía no se publica: si lo piden, di que por ahora la central atiende por este mismo chat',
    'Formas de pago': 'por el momento solo efectivo; próximamente tarjeta de débito, crédito y transferencia (todavía NO se aceptan)',
    'Tarifa': 'taxímetro: arranque $0.50, $0.05 cada 100 metros ($0.50 por km), $0.05 cada 30 segundos de espera o tráfico detenido; carrera mínima $2.50',
    'Carreras a otras ciudades (Salinas, Playas, Machala, etc.)': 'sí se hacen, pero por ahora las coordina un operador: usa pasar_a_operador y di que un operador le escribirá por este mismo chat',
    'Mascotas': 'sí; se suman $2.00 por CADA mascota (ej. dos perros = $4.00)',
    'Equipaje grande (maletas)': 'sí, sin costo adicional; se envía una unidad grande',
    'Coche de bebé o silla de ruedas': 'sí, se suman $2.00 a la carrera y se envía una unidad grande',
    'Niños solos': 'no se llevan niños sin un adulto',
    'Unidades grandes (más de 4 pasajeros)': 'sí hay; se piden igual, indicando cuántos pasajeros son',
    'Factura': 'por ahora la gestiona un operador: usa pasar_a_operador con los datos que dé (nombre o razón social, cédula o RUC, correo) y di que un operador le escribirá por este chat',
    'Seguridad': 'los conductores están registrados y verificados por AutoAmigo; cada carrera queda registrada con la unidad, la placa y el conductor',
    'Trabajar como conductor': 'debe comunicarse con un operador: usa pasar_a_operador y di que un operador le escribirá por este chat',
    'Objetos olvidados': 'se registra el reporte y la central contacta al conductor de esa carrera',
    'Reclamos': 'se registra el reporte y la central lo revisa y contacta al cliente'
  };
  function textoEmpresa(){ return Object.keys(EMPRESA).map(function(k){ return '- ' + k + ': ' + EMPRESA[k]; }).join('\n'); }

  // Lo que recordamos del cliente (en la app real: por su link; aquí: en este teléfono, aunque empiece otra conversación)
  try { S.perfil = S.perfil || JSON.parse(localStorage.getItem('aa_perfil') || 'null') || { lugares: {} }; } catch (e) { S.perfil = S.perfil || { lugares: {} }; }
  function guardarPerfil(){ try { localStorage.setItem('aa_perfil', JSON.stringify(S.perfil)); } catch (e) { } }
  S.reportes = S.reportes || [];

  function fechaLarga(){
    var d = new Date(), dias = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'], meses = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
    return dias[d.getDay()] + ' ' + d.getDate() + ' de ' + meses[d.getMonth()] + ' de ' + d.getFullYear() + ', ' + hora();
  }
  function textoExtra(){
    var pf = S.perfil || {}, lug = Object.keys(pf.lugares || {}).map(function(k){ return k + ' = ' + pf.lugares[k]; });
    var prog = S.carreras.filter(function(c){ return c.estado === 'programada'; }).map(function(c){ return '#' + c.numero + ' programada para ' + c.programada + ' (' + c.origen + (c.destino ? ' → ' + c.destino : '') + ')'; });
    return [
      '',
      'DATOS DE AUTOAMIGO (usa SOLO esto para preguntas de la empresa; si un dato dice PENDIENTE, NO lo inventes: di que la central se lo confirmará por este mismo chat):',
      textoEmpresa(),
      '',
      'HOY ES ' + fechaLarga() + ' (hora de Guayaquil).',
      'LO QUE SABEMOS DEL CLIENTE: ' + (pf.nombre ? 'se llama ' + pf.nombre + '. ' : 'no sabemos su nombre. ') + (lug.length ? 'Lugares guardados: ' + lug.join('; ') + '. Si dice "mi casa", "mi trabajo", etc., usa esos lugares.' : 'No tiene lugares guardados.') +
        (prog.length ? ' Carreras programadas: ' + prog.join('; ') + '.' : ''),
      '',
      'MÁS COSAS QUE PUEDES HACER (con las herramientas):',
      '- PROGRAMAR: si pide la unidad para más tarde u otro día ("mañana a las 5 am"), en mostrar_resumen llena "programada_para" con la fecha y hora exactas en palabras (ej. "martes 1 de diciembre, 05:00"). Si no dice la hora exacta, pregúntala.',
      '- EXTRAS DE LA CARRERA: pregunta solo si el cliente lo menciona. En mostrar_resumen marca "mascota" (+$2.00), "coche_o_silla" si lleva coche de bebé o silla de ruedas (+$2.00 y unidad grande), "equipaje" si lleva maletas grandes (sin costo, unidad grande) y "pasajeros" si son más de 4 (unidad grande). Al cotizar, si ya sabes que lleva mascota o coche/silla, di que al valor del taxímetro se suman $2.00 por cada uno.',
      '- SI EL CLIENTE PREGUNTA POR UNA MASCOTA ("¿cuánto cuesta llevar un perro?", "¿puedo ir con mi gato?"): responde PRIMERO eso, directo: sí puede llevarla y se suman $2.00 por cada mascota al valor del taxímetro (si ya tienes el valor estimado, di el total con la mascota). Desde ahí cuenta la mascota en el resumen. Nunca ignores la pregunta ni contestes solo con otra pregunta.',
      '- OPERADOR: para carreras a otras ciudades, factura, trabajar como conductor o algo que no puedas resolver, usa pasar_a_operador con el motivo y los datos, y responde: "Un operador de la central te escribirá por este mismo chat en breve."',
      '- OTRA PERSONA: si la carrera es para otra persona, en mostrar_resumen llena "pasajero" con su nombre y, si lo da, su teléfono. Pregunta el nombre de quien viaja si no lo dijo.',
      '- TIEMPOS: si pregunta cuánto se demora un viaje o cuánto falta, usa tiempo_de_viaje. Para el tiempo de llegada de la unidad usa el que dice el mensaje automático.',
      '- DURANTE LA CARRERA: para cambiar el destino usa cambiar_destino; para avisos al conductor ("ya salgo", "espérame 5 minutos", "estoy en la garita") usa avisar_conductor y confirma en una línea.',
      '- OBJETOS OLVIDADOS Y RECLAMOS: usa registrar_reporte con lo que pasó (qué objeto o qué problema, en qué carrera) y dile que la central lo contactará por este chat. Si está molesto, empieza con una disculpa corta y sincera.',
      '- LUGARES CERCANOS: si pregunta por una farmacia, supermercado, gasolinera, banco o cajero, hospital o similar cerca de un lugar, usa buscar_cerca y ofrece llevarlo.',
      '- RECORDAR: si el cliente te dice su nombre o te pide guardar un lugar ("guarda mi casa: Sauces 6 Mz 3 solar 3"), usa recordar_cliente. Úsalo también cuando confirme una carrera desde su casa o trabajo y lo diga.',
      '- PREGUNTAS DE OTROS TEMAS: responde corto (máximo 3 líneas), amable y correcto, con tu conocimiento general; si es algo que cambia con el tiempo (noticias, precios, clima de hoy) di que no puedes confirmarlo desde aquí. Si tiene que ver con moverse a un lugar, ofrece enviarle una unidad. No des consejos médicos, legales ni de dinero: sugiere a un profesional. Nunca digas que eres Claude: eres el asistente virtual de AutoAmigo.',
      '- SIGUIENTE PASO SIEMPRE: mientras la carrera NO esté enviada, cada mensaje termina con una pregunta clara de lo que falta (referencia, destino o la confirmación con el resumen). Nunca escribas algo que suene a que la carrera ya se envió si el cliente no confirmó el resumen. No empieces con "Correcto." o "Listo." si el cliente no confirmó nada.',
      '- Si el cliente dice "no me llega", "¿ya viene?" o pregunta por la unidad y la carrera NO está enviada: explícale en una línea que todavía no se ha enviado y muéstrale el resumen para que confirme (usa mostrar_resumen si ya tienes los datos).',
      '- Nunca inventes números de unidad, placas, teléfonos ni datos de la empresa.'
    ].join('\n');
  }

  // ---------- Herramientas nuevas ----------
  var RES = HERRAMIENTAS.filter(function(h){ return h.name === 'mostrar_resumen'; })[0];
  RES.inputSchema.properties.programada_para = { type: 'string', description: 'Solo si la carrera es para más tarde u otro día: fecha y hora en palabras, ej. "martes 1 de diciembre, 05:00".' };
  RES.inputSchema.properties.mascota = { type: 'boolean', description: 'Lleva mascota.' };
  RES.inputSchema.properties.mascotas = { type: 'number', description: 'Cuántas mascotas: se suman $2.00 por CADA una (dos perros = $4.00).' };
  RES.inputSchema.properties.coche_o_silla = { type: 'boolean', description: 'Lleva coche de bebé o silla de ruedas (+$2.00, unidad grande).' };
  RES.inputSchema.properties.equipaje = { type: 'boolean', description: 'Lleva maletas grandes (sin costo, unidad grande).' };
  RES.inputSchema.properties.pasajeros = { type: 'number', description: 'Número de pasajeros, solo si son más de 4.' };
  RES.inputSchema.properties.pasajero = { type: 'string', description: 'Solo si viaja otra persona: su nombre y, si lo dio, su teléfono.' };
  var resExec = RES.execute;
  RES.execute = function(i){ var r = resExec(i); if (S.pendiente) { S.pendiente.programada = String(i.programada_para || ''); S.pendiente.pasajero = String(i.pasajero || '');
    var nm = Math.max(+i.mascotas || 0, i.mascota ? 1 : 0), ex = { mascota: nm > 0, mascotas: nm, coche: !!i.coche_o_silla, equipaje: !!i.equipaje, pasajeros: +i.pasajeros || 0 };
    ex.grande = ex.coche || ex.equipaje || ex.pasajeros > 4; ex.recargoC = nm * 200 + (ex.coche ? 200 : 0);   // $2.00 por CADA mascota (dueño 3-dic)
    S.pendiente.extras = ex;
    // La referencia lleva lo que el conductor debe saber
    var nota = [ex.coche ? 'lleva coche de bebé o silla de ruedas' : '', ex.equipaje ? 'lleva equipaje grande' : '', ex.mascotas > 1 ? 'lleva ' + ex.mascotas + ' mascotas' : ex.mascota ? 'lleva mascota' : '', ex.pasajeros > 4 ? ex.pasajeros + ' pasajeros' : ''].filter(Boolean).join(', ');
    S.pendiente.notaConductor = nota; } return r; };
  var CRE = HERRAMIENTAS.filter(function(h){ return h.name === 'crear_carrera'; })[0], creExec = CRE.execute;
  CRE.execute = function(i){
    var p = S.pendiente, r = creExec(i), c = S.carreras[0];
    if (c && p) { c.pasajero = p.pasajero || ''; c.extras = p.extras || null; c.notaConductor = p.notaConductor || ''; if (p.programada) { c.estado = 'programada'; c.programada = p.programada; } S.ultimaCreada = c; pintarPanel(); }
    return r;
  };
  function mensajeCreada(){
    var c = S.ultimaCreada;
    if (c && c.estado === 'programada') return '*Tu carrera quedó programada* para el ' + c.programada + '. Te avisaremos por este mismo chat cuando la unidad esté en camino.';
    return '*Tu carrera ya fue enviada* y estamos buscando la unidad más cercana a tu ubicación.';
  }
  var trAprobado = textoResumen;
  textoResumen = function(p){
    var t = trAprobado(p), extra = '';
    if (p.pasajero) extra += '*Pasajero:* ' + p.pasajero + '\n';
    if (p.programada) extra += '*Hora:* ' + p.programada + '\n';
    var ex = p.extras || {};
    if (ex.grande) extra += '*Unidad:* grande' + (ex.equipaje ? ' (equipaje)' : ex.coche ? ' (coche de bebé o silla de ruedas)' : ' (' + ex.pasajeros + ' pasajeros)') + '\n';
    if (ex.recargoC) extra += '*Adicional:* +' + dinero(ex.recargoC) + ' (' + [ex.mascotas > 1 ? ex.mascotas + ' mascotas' : ex.mascota ? 'mascota' : '', ex.coche ? 'coche o silla de ruedas' : ''].filter(Boolean).join(' y ') + ') al valor del taxímetro\n';
    return extra ? t.replace('\n¿Está todo bien', '\n' + extra.replace(/\n$/, '') + '\n¿Está todo bien') : t;
  };
  function lugarDe(t){ return punto(t); }
  // Cancelar también una carrera programada
  var CAN = HERRAMIENTAS.filter(function(h){ return h.name === 'cancelar_carrera'; })[0], canExec = CAN.execute;
  CAN.execute = function(i){
    if (!carreraActiva()) { var pr = S.carreras.filter(function(c){ return c.estado === 'programada'; })[0];
      if (pr) { pr.estado = 'cancelada'; pr.motivo = String(i.motivo || ''); pintarPanel(); S.corteDatos = S.msgs.length; S.turno.cancelo = true; return { cancelada: pr.numero, era: 'programada' }; } }
    return canExec(i);
  };
  HERRAMIENTAS.push(
    { name: 'tiempo_de_viaje',
      description: 'Calcula cuánto se demora un viaje entre dos lugares (por calle, sin tráfico pesado) y la distancia.',
      inputSchema: { type: 'object', properties: { origen: { type: 'string' }, destino: { type: 'string' } }, required: ['origen', 'destino'] },
      execute: function(i){
        return Promise.all([lugarDe(i.origen), lugarDe(i.destino)]).then(function(p){
          if (!p[0] || !p[1]) throw new Error('No encuentro ' + (!p[0] ? i.origen : i.destino) + ' en el mapa. Pide un lugar conocido cercano.');
          return fetch('https://router.project-osrm.org/route/v1/driving/' + p[0].lng + ',' + p[0].lat + ';' + p[1].lng + ',' + p[1].lat + '?overview=false').then(function(r){ return r.json(); })
            .then(function(j){ return { km: j.routes[0].distance / 1000, min: j.routes[0].duration / 60 }; }, function(){ var k = MotorLugares.km(p[0].lat, p[0].lng, p[1].lat, p[1].lng) * 1.3; return { km: k, min: k / 0.5 }; })
            .then(function(r){ var m = Math.round(r.min * 1.25); return { desde: p[0].nombre, hasta: p[1].nombre, km: Math.round(r.km * 10) / 10, minutos_aprox: m + ' a ' + (m + Math.max(5, Math.round(m * 0.4))), nota: 'En hora pico puede tardar más.' }; });
        });
      } },
    { name: 'cambiar_destino',
      description: 'Cambia el destino de la carrera activa del cliente (cuando ya hay una unidad asignada o en viaje).',
      inputSchema: { type: 'object', properties: { destino: { type: 'string' } }, required: ['destino'] },
      execute: function(i){
        var c = carreraActiva(); if (!c) throw new Error('El cliente no tiene una carrera activa.');
        c.destino = String(i.destino || ''); c.avisos = (c.avisos || []).concat(['Nuevo destino: ' + c.destino]); pintarPanel();
        return { carrera: c.numero, nuevo_destino: c.destino, nota: 'Ya se le avisó al conductor.' };
      } },
    { name: 'avisar_conductor',
      description: 'Envía un aviso corto al conductor de la carrera activa ("ya salgo", "espérame 5 minutos", "estoy en la garita").',
      inputSchema: { type: 'object', properties: { mensaje: { type: 'string' } }, required: ['mensaje'] },
      execute: function(i){
        var c = carreraActiva(); if (!c) throw new Error('El cliente no tiene una carrera activa.');
        c.avisos = (c.avisos || []).concat([String(i.mensaje || '')]); pintarPanel();
        return { enviado: true };
      } },
    { name: 'registrar_reporte',
      description: 'Registra un objeto olvidado, un reclamo o una sugerencia para que la central lo atienda.',
      inputSchema: { type: 'object', properties: { tipo: { type: 'string', enum: ['objeto_olvidado', 'reclamo', 'sugerencia', 'otro'] }, detalle: { type: 'string' }, carrera: { type: 'string', description: 'Número o descripción de la carrera, si se sabe.' } }, required: ['tipo', 'detalle'] },
      execute: function(i){
        var ult = S.carreras[0];
        var r = { numero: 'R' + (100 + S.reportes.length + 1), tipo: i.tipo, detalle: String(i.detalle || ''), carrera: String(i.carrera || (ult ? '#' + ult.numero + (ult.cond ? ' (Unidad ' + ult.cond[0] + ')' : '') : '')), t: Date.now() };
        S.reportes.push(r); pintarPanel();
        return { reporte: r.numero, carrera: r.carrera, nota: 'La central lo contactará por este mismo chat.' };
      } },
    { name: 'buscar_cerca',
      description: 'Busca lugares de un tipo (farmacia, supermercado, gasolinera, banco, cajero, hospital, restaurante, etc.) o de una marca cerca de un lugar.',
      inputSchema: { type: 'object', properties: { que: { type: 'string' }, cerca_de: { type: 'string', description: 'Lugar de referencia; vacío si es cerca de la recogida o de la ubicación compartida.' } }, required: ['que'] },
      execute: function(i){
        var ref = i.cerca_de || (S.pendiente && S.pendiente.recogida) || '';
        var ubi = null; for (var k = S.msgs.length - 1; k >= 0; k--) if (S.msgs[k].ubi) { ubi = S.msgs[k].ubi; break; }
        return (ref ? lugarDe(ref) : Promise.resolve(ubi)).then(function(c){
          if (!c) throw new Error('No sé cerca de dónde. Pregúntale al cliente en qué sector está.');
          return cercanos(String(i.que || ''), c).then(function(l){
            return { cerca_de: c.nombre || 'la ubicación del cliente', lugares: l.length ? l : [], nota: l.length ? '' : 'No encontré ese tipo de lugar cerca en el mapa.' };
          });
        });
      } },
    { name: 'pasar_a_operador',
      description: 'Pasa la conversación a un operador real de la central (carreras a otras ciudades, factura, trabajar como conductor, o algo que no puedas resolver).',
      inputSchema: { type: 'object', properties: { motivo: { type: 'string' }, datos: { type: 'string', description: 'Lo que el cliente ya dio (ciudad, fecha, datos de factura, etc.)' } }, required: ['motivo'] },
      execute: function(i){
        var r = { numero: 'R' + (100 + S.reportes.length + 1), tipo: 'operador', detalle: String(i.motivo || '') + (i.datos ? ' · ' + i.datos : ''), carrera: '', t: Date.now() };
        S.reportes.push(r); pintarPanel();
        return { pasado_a_operador: r.numero, decir: 'Un operador de la central te escribirá por este mismo chat en breve.' };
      } },
    { name: 'recordar_cliente',
      description: 'Guarda el nombre del cliente o uno de sus lugares (casa, trabajo, etc.) para usarlo en próximas carreras.',
      inputSchema: { type: 'object', properties: { nombre: { type: 'string' }, lugar: { type: 'string', description: 'Ej. "casa", "trabajo", "casa de mi mamá"' }, direccion: { type: 'string' } } },
      execute: function(i){
        if (i.nombre) S.perfil.nombre = String(i.nombre).trim();
        if (i.lugar && i.direccion) S.perfil.lugares[String(i.lugar).toLowerCase().trim()] = String(i.direccion).trim();
        guardarPerfil(); return { guardado: true };
      } }
  );
  // Lugares cercanos: por nombre o marca (Fybeca, Supermaxi…) en el paquete, ordenados por distancia
  var MARCAS = {
    farmacia: ['farmacia', 'fybeca', 'sana', 'cruz azul', 'medicity', 'pharmacys', 'economicas'],
    supermercado: ['supermaxi', 'comisariato', 'tia', 'aki', 'megamaxi', 'gran aki', 'coral'],
    gasolinera: ['gasolinera', 'primax', 'petroecuador', 'mobil', 'terpel', 'p d v'],
    banco: ['banco', 'pichincha', 'guayaquil', 'pacifico', 'produbanco', 'bolivariano', 'internacional'],
    cajero: ['cajero', 'atm', 'pichincha', 'banco guayaquil', 'pacifico', 'bolivariano'],
    hospital: ['hospital', 'clinica', 'iess'],
    restaurante: ['restaurante', 'kfc', 'mcdonalds', 'burger', 'pizza', 'pollo', 'menestras'],
    cafe: ['cafe', 'sweet', 'juan valdez', 'starbucks'],
    hotel: ['hotel', 'hostal']
  };
  function cercanos(que, c){
    var q = MotorLugares.norm(que), claves = MARCAS[q] || MARCAS[q.replace(/s$/, '')] || MARCAS[q.replace(/es$/, '')] || [q];
    var letras = {}; claves.forEach(function(w){ letras[w[0]] = 1; });
    return Promise.all(Object.keys(letras).map(archivo)).then(function(tod){
      var out = [];
      tod.forEach(function(filas){ filas.forEach(function(f){
        var n = ' ' + MotorLugares.norm(f[0]) + ' ';
        if (!claves.some(function(w){ return n.indexOf(' ' + w) >= 0; })) return;
        var d = MotorLugares.km(c.lat, c.lng, f[1], f[2]); if (d > 3) return;
        out.push({ nombre: f[0], zona: MotorLugares.detalle(f), a_km: Math.round(d * 10) / 10 });
      }); });
      out.sort(function(a, b){ return a.a_km - b.a_km; });
      var u = []; out.forEach(function(x){ if (!u.some(function(y){ return y.nombre === x.nombre && Math.abs(y.a_km - x.a_km) < 0.2; })) u.push(x); });
      return u.slice(0, 5);
    });
  }
  // Dos niveles: económico para lo normal; avanzado para preguntas difíciles o de otros temas
  function nivelIA(){
    // En la llamada contesta Haiku (más rápido); Sonnet solo para pedidos grandes de varias carreras (dueño 10-dic-2026: tardaba ~6 s)
    var pideVarias = /\b([2-9]|\d{2}|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|varias|muchas)\s+(carreras|unidades|taxis|carros|autos)\b/.test(MotorLugares.norm((S.msgs.filter(function(m){ return m.de === 'cliente'; }).slice(-1)[0] || {}).texto));
    if (S.llamada) return (pideVarias || S.pendienteLote || (S.listaLote && S.listaLote.length)) ? 'default' : 'quick';
    var u = S.msgs[S.msgs.length - 1], t = MotorLugares.norm(u && u.texto);
    var palabras = t.split(' ').length;
    var dificil = palabras > 22 || /\b(porque|por que|como|cual|cuales|donde|cuando|puedo|pueden|podrian|aceptan|tienen|hay|explica|diferencia|recomienda|reclamo|queja|olvide|perdi|deje|robo|accidente|programa|manana|pasado|reserva|otra persona|mi mama|mi papa|mi hijo|mi hija|mi esposa|mi esposo|demora|tarda|cerca)\b/.test(t);
    if (!dificil && (S.pendiente || S.pendienteLote || (S.listaLote && S.listaLote.length) || /Te recogemos en|me falta|necesito|Indícame/.test(((S.msgs.filter(function(m){ return m.de === 'robot'; }).slice(-1)[0]) || {}).texto || ''))) dificil = true;
    return dificil ? 'default' : 'quick';
  }
  // ---------- La IA (Claude en la prueba, Gemini en la app real) TAMBIÉN cumple la forma de hablar aprobada ----------
  // Cada respuesta pasa por el revisor. Si rompe una regla que no se arregla sola, se le pide a la IA que la reescriba
  // cumpliendo las reglas (sin cambiar los datos). Solo las respuestas que cumplen TODO quedan como ejemplo para entrenar
  // nuestra propia inteligencia (regla 1g): así nunca aprende algo mal dicho.
  S.ejemplos = S.ejemplos || [];
  function msgDe(t){ var m = String(t || '').match(/<msg>([\s\S]*?)<\/msg>(?![\s\S]*<msg>)/); return (m ? m[1] : String(t || '').replace(/<\/?msg>/g, '')).replace(/^ROBOT:\s*/i, '').trim(); }
  function previoRobot(){ for (var k = S.msgs.length - 1; k >= 0; k--) if (S.msgs[k].de === 'robot') return S.msgs[k].texto; return ''; }
  function iaConReglas(prompt, opts){
    return sample(prompt, opts).then(function(r){
      if (/^\[?NADA\]?\.?$/i.test(msgDe(r.text))) return { text: '<msg>[NADA]</msg>' };   // en la llamada: lo que se oyó no era para el robot
      var txt = msgDe(r.text), rev = RevisorEstilo.revisarEstilo(txt, previoRobot());
      if (!rev.fallas.length) { guardarEjemplo(prompt, rev.texto, true, []); return { text: '<msg>' + rev.texto + '</msg>' }; }
      var pedido = 'Eres el revisor de estilo de AutoAmigo. Reescribe este mensaje para el cliente corrigiendo SOLO estos errores: ' + rev.fallas.join('; ') + '.\n' +
        'Reglas: trato de tú (nunca usted, su, le, desea, le parece), formal y cordial, "unidad" nunca "taxi", nunca "detalle", máximo un emoji y nunca de carros, máximo 5 líneas, sin decir qué inteligencia artificial eres. NO cambies datos, precios, lugares ni números.\n' +
        'MENSAJE:\n' + rev.texto + '\n\nDevuelve solo el mensaje corregido entre <msg> y </msg>.';
      return sample(pedido, { modelTier: 'quick', cache: false }).then(function(r2){
        var rev2 = RevisorEstilo.revisarEstilo(msgDe(r2.text), previoRobot());
        S.ultimaFalla = { antes: rev.fallas.join(', '), arreglado: !rev2.fallas.length };
        guardarEjemplo(prompt, rev2.texto, false, rev.fallas);   // la IA se equivocó: no se usa para entrenar
        setTimeout(pintarPanel, 50);
        return { text: '<msg>' + rev2.texto + '</msg>' };
      }, function(){ S.ultimaFalla = { antes: rev.fallas.join(', '), arreglado: false }; setTimeout(pintarPanel, 50); guardarEjemplo(prompt, rev.texto, false, rev.fallas); return { text: '<msg>' + rev.texto + '</msg>' }; });
    });
  }
  function guardarEjemplo(prompt, resp, apto, fallas){
    S.ejemplos = S.ejemplos || [];
    S.ejemplos.push({ t: Date.now(), conversacion: conversacion(), respuesta: resp, apto: apto, fallas: fallas });
    if (S.ejemplos.length > 200) S.ejemplos.shift();
  }
  // ---------- Nunca dejar al cliente sin saber qué sigue (pedido del dueño 1-dic-2026) ----------
  // Caso real: el robot contestó "Correcto. Te recogemos en … Destino: …" sin preguntar nada y el cliente creyó que la carrera ya estaba enviada.
  // Regla: mientras la carrera NO esté enviada, cada mensaje termina con una pregunta clara del siguiente paso (con los textos aprobados),
  // y no se empieza con "Correcto."/"Listo." si el cliente no confirmó nada.
  function pasoSiguiente(final){
    var ult = S.msgs[S.msgs.length - 1] || {}, t = String(final || '').trim();
    var confirmo = ult.de === 'cliente' && esSi(ult.texto || '');
    if (!confirmo) t = t.replace(/^(Correcto|Listo|Perfecto)[.,!]\s*/i, '');
    return t;   // dueño 6-dic-2026: sin frases pegadas automáticamente      // ya enviada, en curso o con resumen esperando el "sí"
    if (/\?\s*$/.test(t) || /\?[^\n]*$/.test(t.split('\n').pop())) return t; // ya termina preguntando
    if (/Un operador de la central te escribirá/.test(t)) return t;
    if (/\b(necesito|indícame|compárteme|compártenos)\b/i.test(t)) return t;   // está pidiendo un dato: no se pide el "Sí" todavía (error real 5-dic-2026)
    var hayRecogida = /Te recogemos en/.test(t) || S.msgs.some(function(m){ return m.de === 'robot' && /Te recogemos en/.test(m.texto); });
    if (!hayRecogida) return t;                                             // no se está armando una carrera
    var ya = yaDados(), desde = 0;
    S.msgs.forEach(function(m, k){ if (m.de === 'robot' && /Tu carrera ya fue enviada|quedó programada|no se envió ninguna carrera|fue cancelada|cancelé|cancelada/.test(m.texto)) desde = k + 1; }); desde = Math.max(desde, S.corteDatos || 0);   // dueño 11-dic-2026: tras cancelar, no se usan datos de la carrera cancelada
    var cli = S.msgs.slice(desde).filter(function(m){ return m.de === 'cliente'; }).map(function(m){ return MotorLugares.norm(m.texto); }).join(' | ');
    var robo = S.msgs.slice(desde).filter(function(m){ return m.de === 'robot' && !/necesito los siguientes datos/.test(m.texto); }).map(function(m){ return m.texto; }).join('\n') + '\n' + t;
    if (/\b(no tengo|sin referencia|ninguna|no hay referencia|esa es la referencia)\b/.test(cli)) ya.ref = true;
    if (/\b(taximetro|no se (a donde|el destino|todavia)|sin destino)\b/.test(cli) || /\*?Destino:\*?\s*\S/.test(robo)) ya.dest = true;
    if (/\*?Referencia:\*?\s*\S/.test(robo)) ya.ref = true;
    if (!ya.ref) return t + '\n' + 'Indícame una referencia para encontrar el lugar, por ejemplo: "' + S.ej[0] + '" o "' + S.ej[1] + '".';
    if (!ya.dest) return t + '\n' + 'Por último, ¿cuál es tu destino? Si aún no lo sabes, la carrera irá con taxímetro.';
    return t + '\n' + '¿Deseas que te enviemos la unidad? Responde *Sí* para confirmar o dime qué corregimos.';
  }
/* AutoAmigo · Revisor de la forma de hablar aprobada (robot/estilo-aprobado.md).
 * revisarEstilo(texto, previo) → { texto: arreglado, fallas: [lo que no se pudo arreglar solo] }
 * Arregla solo lo que es seguro arreglar; lo demás lo marca como falla. En el modo sombra, una respuesta de nuestro modelo con fallas NO se envía. */
var RevisorEstilo = (function () {
  function contarEmojis(t) { return (t.match(/\p{Extended_Pictographic}/gu) || []).length; }
  function revisarEstilo(texto, previo) {
    var t = String(texto || ''), fallas = [];
    // Arreglos seguros (los mismos del robot aprobado)
    t = t.replace(/\bun taxi\b/gi, 'una unidad').replace(/\bel taxi\b/gi, 'la unidad').replace(/\b(su|tu) taxi\b/gi, 'tu unidad')
      .replace(/\btaxis\b/gi, 'unidades').replace(/\btaxi\b/gi, 'unidad')
      .replace(/(^|[.!¡\n]\s*)anotad[oa][.!,:]?\s*/gi, '$1').replace(/,\s*anotad[oa]\b/gi, '')
      .replace(/\b(tu|su|la) unidad (está|va) en camino/gi, 'Unidad en camino').replace(/\b(tu|su) AutoAmigo/g, 'AutoAmigo')
      .replace(/tengo (la|tu) recogida en/gi, 'Te recogemos en').trim();
    // Lo que no se arregla solo: se marca
    if (/\b(usted|ustedes)\b/i.test(t)) fallas.push('trata de usted');
    if (/\b(le parece|desea|dígame|comparta|prefiere usted|su (carrera|unidad|dirección|ubicación|destino|referencia))\b/i.test(t)) fallas.push('trato formal de usted');
    if (/\bdetalles?\b/i.test(t)) fallas.push('usa la palabra "detalle"');
    if (/\by vas a\b/i.test(t)) fallas.push('dice "y vas a" en vez de "*Destino:*"');
    if (/\ben lugar de\b/i.test(t)) fallas.push('dice "en lugar de" (lo nuevo completa la dirección)');
    if (/\b(no hay problema|ya mismo|dime también)\b/i.test(t)) fallas.push('frase de confianza');
    if (/\b(claude|gemini|chatgpt|inteligencia artificial de google|modelo de lenguaje)\b/i.test(t)) fallas.push('dice qué IA es');
    if (contarEmojis(t) > 1) fallas.push('más de un emoji');
    if (/[🚕🚖🚗🚘🚙]/u.test(t)) fallas.push('emoji de carro');
    if (t.split('\n').length > 8 && !/Confirma tu carrera|bienvenid/.test(t)) fallas.push('mensaje demasiado largo');
    var conf = t.match(/^(Correcto|Listo|Perfecto)\./);
    if (conf && previo && String(previo).indexOf(conf[0]) === 0) fallas.push('repite la misma palabra de confirmación');
    return { texto: t, fallas: fallas };
  }
  return { revisarEstilo: revisarEstilo };
})();
// if (typeof module !== 'undefined') module.exports = RevisorEstilo;
  // =====================================================================================================
  // MODO LLAMADA (prueba del robot que contestará el teléfono de 8 PM a 6 AM, pedido del dueño 1-dic-2026)
  // El mismo cerebro del chat (forma de hablar aprobada + revisor), pero por voz: el robot habla y escucha.
  // Oído: el dictado de Claude o el reconocimiento de voz del navegador (Chrome). Voz: la voz de Claude o la del navegador.
  // =====================================================================================================
  var LL = { dict: null, voz: null, rec: null, hablados: 0, hablando: false, escuchando: false, fin: false, t0: 0, reloj: null };
  try { window.claude.use('dictation').then(function(x){ LL.dict = x; if (x) prepararLlamada(); }, function(){}); } catch (e) { }
  try { window.claude.use('tts').then(function(x){ LL.voz = x; }, function(){}); } catch (e) { }
  var RecNav = window.SpeechRecognition || window.webkitSpeechRecognition || null;

  function saludoLlamada(){
    var h = new Date().getHours(), b = h < 12 ? 'buenos días' : h < 19 ? 'buenas tardes' : 'buenas noches';
    var n = ((S.perfil || {}).nombre || '').split(' ')[0];
    return 'AutoAmigo, ' + b + (n ? ', ' + n : '') + '. Por favor, habla solo y sin ruido. ¿Desde dónde te recogemos?';   // texto del dueño 13-dic-2026 (opción a)
  }
  var tsLlam = textoSaludo;
  textoSaludo = function(){ return S.llamada ? saludoLlamada() : tsLlam(); };
  var trLlam = textoResumen;
  textoResumen = function(p){
    if (!S.llamada) return trLlam(p);
    // Dueño 13-dic-2026: más corto, con todos los datos para que el cliente pueda corregir
    var ex = p.extras || {}, t = 'Confirmo tu carrera. Te recogemos en ' + p.recogida + '.';   // texto del dueño 13-dic-2026
    if (p.referencia && p.referencia.trim().toLowerCase() !== p.recogida.trim().toLowerCase() && !/^sin referencia$/i.test(p.referencia.trim())) t += ' Referencia: ' + p.referencia + '.';
    t += p.destino ? ' Destino: ' + p.destino + '.' : ' Sin destino, con taxímetro.';   // dueño 13-dic-2026: nunca "hacia", siempre "Destino:"
    if (p.pasajero) t += ' Viaja ' + p.pasajero + '.';
    if (p.programada) t += ' Para el ' + p.programada + '.';
    if (ex.grande) t += ' Te enviamos una unidad grande.';
    if (ex.recargoC) t += ' Se suman ' + dinero(ex.recargoC) + ' al taxímetro.';
    return t + ' ¿Está todo bien para enviarte tu unidad?';
  };
  var mcLlam = mensajeCreada;
  mensajeCreada = function(){ var t = mcLlam(); return S.llamada ? t + '\nGracias por llamar a AutoAmigo. Que tengas una excelente ' + (new Date().getHours() < 12 ? 'mañana' : new Date().getHours() < 19 ? 'tarde' : 'noche') + '.' : t; };
  var teLl = textoExtra;
  textoExtra = function(){ return teLl() + reglasLlamada(); };
  function reglasLlamada(){
    return !S.llamada ? '' : '\n\nMODO LLAMADA TELEFÓNICA (muy importante): estás hablando por TELÉFONO y el cliente te ESCUCHA, no lee. ' +
      'Mensajes cortos (máximo 2 o 3 frases), naturales para decir en voz alta. Sin emojis, sin asteriscos, sin listas ni pasos numerados. ' +
      'Nunca menciones botones, el chat, ni compartir la ubicación: pide la dirección hablada (sector o urbanización, etapa, manzana y solar) y una referencia. ' +
      'Pide un solo dato a la vez. Si un nombre no se entiende o el lugar no aparece, pide que lo repita o un lugar conocido cercano. ' +
      'Lo que escribe el cliente viene de un reconocedor de voz y puede tener palabras mal escuchadas: interprétalo con sentido común (ej. "sauce seis" = Sauces 6, "mall del sur" o "mal del sur" = Mall del Sur). ' +
      'Mantén la misma forma de hablar aprobada: de tú, formal y cordial, "unidad" nunca "taxi".';
  }
  // Texto para decir en voz alta
  function paraVoz(t){
    return String(t || '').replace(/📋/g, '').replace(/\*/g, '').replace(/\p{Extended_Pictographic}/gu, '')
      .replace(/\$(\d+)\.(\d{2})/g, function(m, d, c){ return d + (d === '1' ? ' dólar' : ' dólares') + (c === '00' ? '' : ' con ' + (+c) + ' centavos'); })
      .replace(/(\d+),(\d) ?km\b/g, '$1 coma $2 kilómetros').replace(/(\d+) ?km\b/g, '$1 kilómetros')
      .replace(/\bMz\b\.?/g, 'manzana').replace(/\bC\.C\.\s*/g, 'centro comercial ').replace(/\bCdla\.\s*/gi, 'ciudadela ').replace(/\bUrb\.\s*/gi, 'urbanización ')
      .replace(/\n+/g, '. ').replace(/\.\s*\./g, '.').trim();
  }
  function estado(t){ var e = $('#ll-est'); if (e) e.textContent = t; diag(); }
  function diag(ultimo){
    if (ultimo) LL.ultimoOido = ultimo + ' · ' + hora();
    var d = $('#ll-diag'); if (!d) return;
    var m = LL.dict ? ('dictado de Claude ' + (LL.dict.active() ? 'ABIERTO' : 'cerrado')) : (RecNav ? 'micrófono del navegador' : 'sin micrófono disponible');
    d.textContent = '🎤 ' + m + (LL.errMic ? ' · error: ' + LL.errMic : '') + (LL.ultimoOido ? ' · oído: ' + LL.ultimoOido : ' · todavía no oigo nada');
  }
  function hablar(texto){
    var t = paraVoz(texto), gen = LL.gen || 0; if (!t || gen !== (LL.gen || 0) || !S.llamada) return Promise.resolve();
    LL.hablando = true; LL.tVozIni = Date.now(); LL.charIdx = 0; LL.ultimoTrozo = false; LL.textoVoz = t; LL.diciendo = MotorLugares.norm(t); LL.diciendoTodo = (LL.diciendoTodo || []).concat([LL.diciendo]).slice(-20); LL.ecoHasta = Infinity; estado('El robot está hablando… (puedes interrumpirlo)');
    if (LL.rec) { try { LL.rec.abort(); } catch (e) { } LL.rec = null; LL.escuchando = false; }
    var dictando = LL.dict && (LL.dictOn || LL.dict.active());
    var p = (LL.voz && !dictando) ? LL.voz.speak(t, { language: 'es', voice: 'airy' }).catch(function(){ return vozNavegador(t); }) : vozNavegador(t);
    function fin(){ if (gen === (LL.gen || 0)) { LL.hablando = false; LL.sordoHasta = Date.now() + 200; LL.ecoHasta = Date.now() + 6000; LL.tFinVoz = Date.now(); } }
    return p.then(fin, fin);
  }
  // Lo que el robot le tiene que decir al cliente (no las frases de relleno): se lleva la cuenta de lo que falta,
  // para que si lo interrumpen no lo olvide (dueño 10-dic-2026: "que siga como una persona real").
  function retomar(noEntendio){
    var x = LL.noDicho; LL.noDicho = '';
    if (x && Date.now() - (LL.tNoDicho || 0) > 30000) x = '';   // dueño 10-dic-2026: no retomar algo viejo ("Como te decía" de hace varios turnos)
    if (x) decirContenido('Como te decía, ' + x.charAt(0).toLowerCase() + x.slice(1));
    else if (noEntendio) cola = cola.then(function(){ return S.llamada ? hablar('Perdón, no te escuché bien. ¿Me repites, por favor?') : null; });   // dueño 10-dic-2026: dijo "sí" encima y se quedó mudo
    else cola = cola.then(function(){ if (S.llamada) escuchar(); });
  }
  function decirContenido(texto, g){
    if (g === undefined) g = LL.gen || 0;
    LL.porDecir = (LL.porDecir || []).concat([texto]);
    cola = cola.then(function(){
      LL.porDecir = (LL.porDecir || []).filter(function(x, i, a){ return i !== a.indexOf(texto); });
      if (g !== (LL.gen || 0) || !S.llamada) return null;
      LL.contenido = texto;
      return hablar(texto).then(function(){ if (LL.contenido === texto) LL.contenido = ''; });
    });
  }
  // El cliente habló encima del robot: el robot se calla y lo escucha (como una persona). Lo que no alcanzó a oír queda guardado.
  function interrumpir(){
    if (S.llamada && LL.hablando && LL.contenido && !/^AutoAmigo,/.test(LL.contenido) && !casiTermina()) {   // el saludo no hace falta retomarlo; si ya terminaba la pregunta, tampoco
      var tx = LL.textoVoz || LL.contenido, k = LL.charIdx || Math.round((Date.now() - (LL.tVozIni || Date.now())) / 62);
      if (k < tx.length - 3) { var corte = tx.lastIndexOf(' ', Math.max(0, k)), fr = Math.max(tx.lastIndexOf('. ', k), tx.lastIndexOf('? ', k), tx.lastIndexOf('! ', k), tx.lastIndexOf(', ', k), tx.lastIndexOf('; ', k)); if (fr >= 0 && k - fr < 70) corte = fr + 1;   /* retoma desde el inicio de la frase, no a media frase (dueño 10-dic-2026) */ LL.noDicho = ((LL.noDicho ? LL.noDicho + ' ' : '') + tx.slice(corte < 0 ? 0 : corte)).trim(); }
    }
    if (S.llamada && (LL.porDecir || []).length) LL.noDicho = ((LL.noDicho ? LL.noDicho + ' ' : '') + LL.porDecir.join(' ')).trim();
    if (LL.noDicho) LL.tNoDicho = Date.now();
    LL.porDecir = []; LL.contenido = ''; if (S.llamada && S.pensando) LL.interrumpioTurno = true;
    LL.gen = (LL.gen || 0) + 1; LL.hablando = false; LL.sordoHasta = 0;
    try { speechSynthesis.cancel(); } catch (e) { } try { if (LL.voz) LL.voz.stop(); } catch (e) { }
    cola = Promise.resolve(); estado('Te escucho…');
  }
  // ¿Lo que oye el micrófono es la voz del propio robot saliendo por los parlantes?
  // Dueño 11-dic-2026: "le repetí la manzana y la villa y no me escuchó, bucle de me repites". Antes se comparaba con TODO lo que
  // el robot dijo en la llamada y con el 60 %: "manzana 5 villa 17" parecía eco porque el robot había dicho "manzana" y "villa".
  // Ahora: solo contra lo último que dijo, hacen falta 3 palabras o más casi todas suyas, y los números del cliente nunca son eco.
  function esEco(txt){
    var oido = MotorLugares.norm(txt); if (!oido) return true;
    var dicho = (LL.diciendoTodo || []).slice(-2).join(' '), junto = dicho.replace(/ /g, ''), w = oido.split(' ').filter(function(x){ return x.length > 2; });
    var nums = oido.match(/\d+/g) || [];
    if (nums.some(function(n){ return (' ' + dicho + ' ').indexOf(' ' + n + ' ') < 0; })) return false;   // dijo un número que el robot no dijo: es el cliente
    if (oido.length > 12 && junto.indexOf(oido.replace(/ /g, '')) >= 0) return true;          // lo oído está dentro de lo que el robot acaba de decir
    if (w.length < 3) return false;
    var dentro = w.filter(function(x){ return (' ' + dicho + ' ').indexOf(' ' + x + ' ') >= 0; }).length;
    return dentro / w.length >= 0.8;
  }

  function vozNavegador(t){
    return new Promise(function(ok){
      if (!window.speechSynthesis) return ok();
      var u = new SpeechSynthesisUtterance(t), vs = speechSynthesis.getVoices();
      u.lang = 'es-US'; u.voice = vs.filter(function(v){ return /^es[-_](EC|CO|MX|US|419)/i.test(v.lang); })[0] || vs.filter(function(v){ return /^es/i.test(v.lang); })[0] || null;
      var listo = false, fin = function(){ if (!listo) { listo = true; ok(); } };
      u.rate = 1.03; u.onend = fin; u.onerror = fin; u.onstart = function(){ LL.tVozIni = Date.now(); }; u.onboundary = function(e){ if (e && e.charIndex) LL.charIdx = e.charIndex; }; speechSynthesis.speak(u);
      setTimeout(fin, 1500 + t.length * 75);   // por si el navegador no avisa que terminó
    });
  }
  // Cada vez que el chat se pinta en modo llamada: decir en voz alta lo nuevo del robot y luego escuchar
  var cola = Promise.resolve();
  function revisarLlamada(){
    if (!S.llamada) return;
    if (LL.tFin && LL.tOido && !S.pensando && S.msgs.length > LL.hablados && (S.msgs[S.msgs.length - 1] || {}).de === 'robot') {   // tiempos de esta respuesta (dueño 10-dic-2026)
      var ahora = Date.now(), seg = function(ms){ return (ms / 1000).toFixed(1).replace('.', ',') + ' s'; };
      var m = 'Oído ' + seg(LL.tOido - LL.tFin) + ' · Cerebro ' + seg(ahora - LL.tOido) + ' · Total ' + seg(ahora - LL.tFin) + (LL.tPrimera ? ' · Empezó a hablar a los ' + seg(LL.tPrimera - LL.tFin) : '');
      var el = document.getElementById('ll-medida'); if (el) el.textContent = '⏱ ' + m;
      try { var h = JSON.parse(localStorage.getItem('aa_tiempos') || '[]'); h.push({ t: ahora, oido: LL.tOido - LL.tFin, cerebro: ahora - LL.tOido }); localStorage.setItem('aa_tiempos', JSON.stringify(h.slice(-100))); } catch (e) { }
      LL.tFin = 0;
    }
    if (!S.pensando) clearTimeout(LL.tRelleno);
    var despues = '';
    if (LL.extra && /^((si|ok|okey|ya|listo|dale|bueno|perfecto|gracias|muchas gracias|aja|si si|ok gracias|si gracias|esta bien)\s*)+$/.test(MotorLugares.norm(LL.extra))) LL.extra = '';   // solo confirmó: se lee la respuesta normal (dueño 10-dic-2026)
    if (LL.extra && !S.pensando && LL.grande) { despues = LL.extra; LL.extra = ''; }   // pedido grande: primero lee el pedido armado y después atiende lo que dijo
    // El cliente habló mientras pensaba, o lo interrumpió y sigue hablando: la respuesta no se lee ahora, queda guardada
    // como "lo que no alcanzó a escuchar" y el cerebro responde primero a lo que dijo y luego retoma (dueño 10-dic-2026).
    if (!S.pensando && !LL.grande && (LL.extra || (LL.interrumpioTurno && (OIDO.grabando || OIDO.enviando)))) {
      var ya0 = LL.adelantado, sinLoDicho = function(t){ if (!ya0) return t; var o = String(t).match(/[^.!?\n]+[.!?]*\s*|\n+/g) || [t]; return MotorLugares.norm(o[0]) === MotorLugares.norm(ya0) ? o.slice(1).join('').trim() : t; };
      var nd = S.msgs.slice(LL.hablados).filter(function(m){ return m.de === 'robot'; }).map(function(m){ return sinLoDicho(m.texto); }).join(' ').trim();
      if (nd) { LL.noDicho = ((LL.noDicho ? LL.noDicho + ' ' : '') + nd).trim(); LL.tNoDicho = Date.now(); }
      LL.adelantado = ''; LL.interrumpioTurno = false; LL.hablados = S.msgs.length;
      if (LL.extra) { var x = LL.extra; LL.extra = ''; setTimeout(function(){ if (S.llamada) enviar(x); }, 0); }
      return;
    }
    LL.interrumpioTurno = false;
    var nuevos = S.msgs.slice(LL.hablados).filter(function(m){ return m.de === 'robot' || m.de === 'auto'; });
    LL.hablados = S.msgs.length;
    var g = LL.gen || 0;
    var ya = LL.adelantado; LL.adelantado = '';
    nuevos.forEach(function(m, k){
      var t = m.texto;
      if (ya && k === 0 && m.de === 'robot') {   // la primera frase ya se dijo por adelantado
        var oraciones = String(t).match(/[^.!?\n]+[.!?]*\s*|\n+/g) || [t];
        if (MotorLugares.norm(oraciones[0]) === MotorLugares.norm(ya)) t = oraciones.slice(1).join('').trim();
        else if (t.indexOf(ya) === 0) t = t.slice(ya.length).trim();
      }
      if (t) { if (m.de === 'robot') decirContenido(t, g); else cola = cola.then(function(){ return g === (LL.gen || 0) ? hablar(t) : null; }); }
    });
    if (S.pensando) { estado('Pensando…'); var turno = S.msgs.length; clearTimeout(LL.tMomento);
      LL.tMomento = setTimeout(function(){ if (S.llamada && !OIDO.on && S.pensando && !LL.hablando && S.msgs.length === turno && LL.momento !== turno) { LL.momento = turno; LL.tMomentoDicho = Date.now(); cola = cola.then(function(){ return S.pensando ? hablar('Un momento, por favor.') : null; }); } }, 800);   // dueño 6-dic-2026: igual que la versión 10/10 (1062fa5)
      return; }
    var nAlEncolar = S.msgs.length;
    cola = cola.then(function(){
      if (!S.llamada) return;
      if (!despues && S.msgs.length !== nAlEncolar) return;   // dueño 11-dic-2026: llegó un mensaje nuevo mientras hablaba (ej. "Tu carrera ya fue enviada" tras "Un momento"): lo lee su propio turno; antes esto colgaba sin leerlo
      if (despues) { enviar(despues); return; }
      if (LL.fin || /Gracias por (llamar a|confiar en) AutoAmigo/i.test((S.msgs[S.msgs.length - 1] || {}).texto || '')) return colgar('El robot terminó la llamada.');
      escuchar();
    });
  }
  function escuchar(){
    if (!S.llamada || LL.hablando || S.pensando || LL.escuchando || LL.esperaPermiso) return;
    if (OIDO.on) { if (OIDO.enviando) return; OIDO.armado = true; LL.escuchando = true; estado('Te escucho…'); return; }   // oído propio
    if (LL.dict) {
      if (LL.dictOn || LL.dict.active()) estado('Te escucho…');
      else estado('Toca la pantalla una vez para activar el micrófono');
      return;
    }
    if (RecNav) {   // Chrome: escucha sola, sin tocar nada (como una llamada de verdad)
      var r = new RecNav(); LL.rec = r; r.lang = 'es-EC'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
      var final = '', silencio = 0;
      r.onresult = function(e){ var t = ''; for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; final = t; parcial(t); };
      r.onend = function(){ LL.escuchando = false; LL.rec = null; if (!S.llamada) return;
        if (final.trim()) { parcial(''); enviar(final.trim()); }
        else if (++silencio < 3) setTimeout(escuchar, 150); else { estado('No te escucho. Toca la pantalla para volver a intentar.'); } };
      r.onerror = function(ev){ LL.errMic = 'navegador: ' + (ev && ev.error); diag(); if (ev && /not-allowed|service-not-allowed/.test(ev.error)) { silencio = 9; estado('El navegador no deja usar el micrófono aquí. Dale permiso al micrófono o abre la prueba en la app de Claude.'); } };
      try { r.start(); LL.escuchando = true; estado('Te escucho…'); } catch (e) { }
      return;
    }
    estado('Este navegador no puede escucharte. Abre la prueba en Chrome o en la app de Claude en la computadora.');
  }
  function pararEscucha(){ try { if (LL.rec) LL.rec.abort(); } catch (e) { } LL.rec = null; LL.escuchando = false; clearTimeout(LL.tEnv); try { if (LL.dict && LL.dict.active()) LL.dict.stop(); } catch (e) { } }
  function parcial(t){ var p = $('#ll-parcial'); if (p) p.textContent = t ? '“' + t + '”' : ''; }
  function botonHablar(si){ var b = $('#ll-hablar'); if (b) b.hidden = !si; }
  var finalDict = '';
  function arrancarDictado(){   // se llama directo desde un toque (sin esperar nada antes)
    if (!LL.dict) return false;
    if (LL.dict.active()) return true;
    LL.dictOn = true;
    LL.dict.start({ language: 'es' }).then(function(){ if (S.llamada && !LL.hablando && !S.pensando) estado('Te escucho…'); },
      function(e){ LL.dictOn = false; LL.errMic = (e && (e.code || e.message)) || 'desconocido'; estado(e && e.code === 'not_granted' ? 'No diste permiso al micrófono. Revisa los permisos de la página (candado arriba) y vuelve a llamar.' : 'No pude abrir el micrófono. Toca la pantalla para volver a intentar.'); });
    return true;
  }
  function hablarDictado(){
    if (arrancarDictado()) { botonHablar(false); return; }
    if (RecNav) { botonHablar(false); escuchar(); return; }
    estado('Este navegador no puede escucharte. Abre la prueba en Chrome o en la app de Claude en la computadora.');
  }
  document.addEventListener('click', function(e){ if (S.llamada && !e.target.closest('#ll-colgar') && LL.dict && !LL.dict.active()) arrancarDictado(); }, true);
  // ---------- Oído propio de la llamada (dueño 7-dic-2026: no depender del reconocimiento de voz de Chrome) ----------
  // El micrófono se abre UNA vez al empezar la llamada (permiso antes del saludo) y queda abierto hasta colgar.
  // La página detecta cuándo el cliente habla y cuándo calla, y manda ese pedacito de voz a NUESTRO servidor (Whisper en Cloudflare).
  var OIDO = { listo: false, on: false, ctx: null, stream: null, src: null, nodo: null, armado: false, grabando: false, enviando: false,
    partes: [], previo: [], piso: 0.0015, vozMs: 0, silMs: 0, habMs: 0, totMs: 0 };
  setTimeout(function(){ iaLista.then(function(){ if (!SRV) return; fetch(SRV + '/bot/estado').then(function(r){ return r.json(); }).then(function(j){ OIDO.listo = !!(j && j.oido); }, function(){ }); }); }, 0);
  function oidoContexto(){   // se crea con el mismo toque de "llamar" (si no, el teléfono lo deja dormido)
    try { if (!OIDO.ctx) OIDO.ctx = new (window.AudioContext || window.webkitAudioContext)(); OIDO.ctx.resume(); } catch (e) { OIDO.ctx = null; }
  }
  function oidoAbrir(){
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } }).then(function(st){
      if (!OIDO.ctx) throw new Error('sin audio');
      OIDO.stream = st; OIDO.src = OIDO.ctx.createMediaStreamSource(st); OIDO.nodo = OIDO.ctx.createScriptProcessor(4096, 1, 1);
      OIDO.nodo.onaudioprocess = oidoMuestra; OIDO.src.connect(OIDO.nodo); OIDO.nodo.connect(OIDO.ctx.destination);
      try { OIDO.ctx.resume(); } catch (e) { }   // en iPhone puede quedar dormido después de pedir el micrófono
      OIDO.muestras = 0; OIDO.sonido = 0; clearTimeout(OIDO.tVigila);
      OIDO.tVigila = setTimeout(function(){   // si en 2 s el motor de audio no procesó nada (quedó dormido), se reinicia el micrófono una vez
        if (!S.llamada || !OIDO.on || OIDO.muestras > 0 || OIDO.reintentado) return;   // el motor de audio no está procesando nada (dormido)
        OIDO.reintentado = true; oidoCerrar(); oidoContexto(); oidoAbrir().catch(function(){ });
      }, 2000);
      OIDO.on = true; window.AA_OIDO_ON = true; OIDO.armado = false; OIDO.grabando = false; OIDO.enviando = false; OIDO.vozMs = 0; OIDO.ecoFrase = null; LL.hablando = false; LL.tVozIni = 0;   // todo limpio en cada llamada OIDO.piso = 0.0015; OIDO.eco = 0;   // arranca bajo: el saludo se puede interrumpir (dueño 10-dic-2026)
    });
  }
  function oidoCerrar(){
    OIDO.on = false; window.AA_OIDO_ON = false; OIDO.armado = false; OIDO.grabando = false; OIDO.partes = []; OIDO.previo = [];
    try { if (OIDO.nodo) { OIDO.nodo.onaudioprocess = null; OIDO.nodo.disconnect(); } if (OIDO.src) OIDO.src.disconnect(); } catch (e) { }
    try { if (OIDO.stream) OIDO.stream.getTracks().forEach(function(t){ t.stop(); }); } catch (e) { }
    OIDO.nodo = OIDO.src = OIDO.stream = null;
    // Cada llamada con un motor de audio nuevo (dueño 10-dic-2026: en iPhone la segunda llamada llegaba en silencio al reutilizarlo)
    try { if (OIDO.ctx) OIDO.ctx.close(); } catch (e) { } OIDO.ctx = null;
  }
  function oidoMuestra(e){
    var d = e.inputBuffer.getChannelData(0), sr = OIDO.ctx.sampleRate, ms = d.length / sr * 1000, suma = 0;
    for (var i = 0; i < d.length; i++) suma += d[i] * d[i];
    OIDO.muestras = (OIDO.muestras || 0) + 1; if (suma > 0) OIDO.sonido = (OIDO.sonido || 0) + 1;
    var rms = Math.sqrt(suma / d.length);
    // Escucha siempre (dueño 10-dic-2026): callado, mientras piensa y también encima del robot para poder interrumpirlo.
    var encima = LL.hablando && !OIDO.grabando;
    var activo = S.llamada && OIDO.on && !OIDO.enviando && !LL.esperaPermiso && (LL.hablando || OIDO.grabando || Date.now() > (LL.sordoHasta || 0)) && (OIDO.armado || S.pensando || LL.hablando || OIDO.grabando);
    if (!activo) { OIDO.previo = []; OIDO.vozMs = 0; if (OIDO.grabando) { OIDO.grabando = false; OIDO.partes = []; } return; }
    var aprendiendo = encima && Date.now() - (LL.tVozIni || 0) < 600;   // primeros 0,6 s de cada frase: solo aprende cómo suena el robot en el micrófono
    var umbral = encima ? Math.max(0.003, OIDO.piso * 2.5, (OIDO.eco || 0) * 1.3) : Math.max(0.0025, OIDO.piso * 2.5), copia = new Float32Array(d);
    // Nivel de la propia voz del robot en el micrófono (dueño 10-dic-2026: antes solo podía subir y después del saludo ya no se dejaba interrumpir).
    // En cada frase nueva se ajusta de cero, aprende en sus primeros 0,6 s y después sube o baja con la voz del robot (sin contar la del cliente).
    if (encima && OIDO.ecoFrase !== LL.tVozIni) { OIDO.ecoFrase = LL.tVozIni; OIDO.eco = (OIDO.eco || 0) * 0.3; }
    if (encima && aprendiendo) OIDO.eco = Math.max(OIDO.eco || 0, rms) * 0.15 + (OIDO.eco || 0) * 0.85;   // aprende despacio (si el cliente ya está hablando, no lo toma como voz del robot)
    else if (encima && rms <= umbral) OIDO.eco = (OIDO.eco || 0) * 0.93 + rms * 0.07;
    OIDO.nivel = rms; OIDO.umbral = umbral;
    if (aprendiendo) { OIDO.vozMs = 0; OIDO.previo = []; return; }
    if (!OIDO.grabando) {
      OIDO.previo.push(copia); if (OIDO.previo.length > 4) OIDO.previo.shift();
      if (rms > umbral) { OIDO.vozMs += ms; if (OIDO.vozMs >= (encima ? (casiTermina() ? 200 : 600) : 120)) { /* encima: unas dos palabras; un "sí" suelto o un ruido corto no lo cortan (dueño 10-dic-2026) */ if (encima) { interrumpir(); OIDO.encima = true; } else OIDO.encima = false; OIDO.grabando = true; OIDO.grabEnEco = LL.hablando || Date.now() < (LL.tFinVoz || 0) + 400;   /* dueño 11-dic-2026: solo puede ser eco si empezó mientras el robot hablaba o justo al terminar; si el cliente responde después ("sin referencia"), es él */ OIDO.partes = OIDO.previo.slice(); OIDO.silMs = 0; OIDO.habMs = OIDO.vozMs; OIDO.totMs = OIDO.vozMs; estado('Te escucho…'); } }
      else { OIDO.vozMs = 0; if (!LL.hablando) OIDO.piso = Math.max(0.001, Math.min(0.03, OIDO.piso * 0.95 + rms * 0.05)); }
      return;
    }
    OIDO.partes.push(copia); OIDO.totMs += ms;
    if (rms > umbral * 0.7) { OIDO.silMs = 0; OIDO.habMs += ms; } else OIDO.silMs += ms;
    if (OIDO.silMs >= (OIDO.totMs - OIDO.silMs > 2500 ? 1000 : 650) || OIDO.totMs >= 25000) oidoTerminar(sr);   // pausas para respirar o pensar un número
  }
  // Dueño 11-dic-2026: "el sí no lo escucha". Si el robot ya está terminando una pregunta (o ya debió terminar y el teléfono
  // todavía no avisa), un "sí" corto es la respuesta: se escucha aunque sea cortito (fuera de ese momento siguen haciendo falta ~2 palabras).
  function casiTermina(){
    if (!LL.hablando) return false;
    // Dueño 11-dic-2026: el iPhone no avisa cómo avanza la voz dentro de cada pedazo. Si el último pedazo ya debió terminar
    // (por el tiempo que dura) aunque el teléfono no avise, se da por terminado y un "sí" corto cuenta.
    if (LL.ultimoTrozo && Date.now() - (LL.trozoIni || 0) > (LL.trozoLen || 0) * 90 + 800) return true;   // con margen: el iPhone habla más lento y antes se cortaba solo al final ("en qué etapa…" mudo, dueño 11-dic-2026)
    var tx = String(LL.textoVoz || ''), hecho = LL.charIdx || (Date.now() - (LL.tVozIni || Date.now())) / 62, falta = tx.length - hecho;
    return falta <= 0 || (falta < 30 && /[?¿]\s*$/.test(tx));
  }
  function oidoWav(partes, sr){   // WAV 16 kHz mono (lo que mejor entiende Whisper y pesa poco)
    var n = 0; partes.forEach(function(p){ n += p.length; });
    var todo = new Float32Array(n), k = 0; partes.forEach(function(p){ todo.set(p, k); k += p.length; });
    var paso = sr / 16000, m = Math.floor(n / paso), buf = new ArrayBuffer(44 + m * 2), v = new DataView(buf);
    function txt(o, t){ for (var i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); }
    txt(0, 'RIFF'); v.setUint32(4, 36 + m * 2, true); txt(8, 'WAVE'); txt(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, m * 2, true);
    var pico = 0; for (var j = 0; j < n; j++) pico = Math.max(pico, Math.abs(todo[j]));
    var g = pico > 0 ? Math.min(8, 0.9 / pico) : 1;   // sube el volumen si el cliente habló bajito
    for (var i = 0; i < m; i++) { var x = Math.max(-1, Math.min(1, todo[Math.floor(i * paso)] * g)); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7FFF, true); }
    return buf;
  }
  // Whisper en Cloudflare a veces se demora al azar (2 s a 20 s, medido 10-dic-2026): si no responde en 2,5 s,
  // se manda el mismo audio otra vez y se usa la respuesta que llegue primero (gratis, dentro de la cuota de Cloudflare).
  function oirRapido(wav, sinPista){
    var pedir = function(){ return fetch(SRV + '/bot/oir' + (LL.pista && !sinPista ? '?p=' + encodeURIComponent(LL.pista) : ''), { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav }).then(function(r){ return r.json(); }); };
    return new Promise(function(ok, mal){
      var listo = false, fallos = 0, intentos = 1;
      var fin = function(j){ if (!listo) { listo = true; ok(j); } };
      var falla = function(e){ fallos++; if (fallos >= intentos && !listo) { listo = true; mal(e); } };
      pedir().then(fin, falla);
      setTimeout(function(){ if (!listo) { intentos++; pedir().then(fin, falla); } }, 2500);
      setTimeout(function(){ if (!listo) { intentos++; pedir().then(fin, falla); } }, 6000);
    });
  }
  function oidoTerminar(sr){
    var partes = OIDO.partes, hablo = OIDO.habMs, duro = OIDO.totMs - OIDO.silMs;
    if (partes.length && OIDO.silMs > 300) { var porParte = partes[0].length / sr * 1000; partes = partes.slice(0, Math.max(1, partes.length - Math.floor((OIDO.silMs - 200) / porParte))); }   // se quita el silencio del final (más rápido)   // duro: cuánto duró lo que dijo
    OIDO.grabando = false; OIDO.partes = []; OIDO.armado = false; LL.escuchando = false;
    if (hablo < 250) { escuchar(); return; }   // fue un ruido corto
    OIDO.enviando = true; estado('…'); LL.tFin = Date.now(); LL.tOido = 0;
    var llamada = LL.t0, dijoMomento = false;
    var fueEncima = OIDO.encima; OIDO.encima = false; var enEco = !!OIDO.grabEnEco; OIDO.grabEnEco = false;
    LL.rellenoDicho = false;
    if (hablo >= 1000 && !S.pensando) { rellenoYa(); dijoMomento = LL.rellenoDicho; }   // dueño 11-dic-2026: "se demora en decir la primera palabra de relleno": se dice apenas termina de hablar
    if (duro >= 400 && !S.pensando) {   // "Un momento" solo si de verdad se demora (dueño 10-dic-2026: para un "hola" agobiaba)
      LL.momento = S.msgs.length + 1;   // el turno ya tiene su "Un momento" (no lo repite el otro temporizador)
    }
    // Dueño 11-dic-2026: "yo sí hablé y lo interpretó como Gracias". Un "gracias" (o "chao") suelto cuando habló más de un segundo
    // es sospechoso: se vuelve a pasar el mismo audio por el oído (sin la pista) y se usa lo nuevo si dice otra cosa.
    var wav = oidoWav(partes, sr);
    oirRapido(wav).then(function(j){
      var tt = MotorLugares.norm(String((j && j.texto) || '')), palabras = tt ? tt.split(' ').length : 0;
      // Dueño 11-dic-2026: "le dije Terranostra y no me escuchó". Con la pista (que lleva sus lugares) el oído a veces se salta justo
      // esos nombres: devuelve nada, o solo el final ("Se dirigió hacia Plaza Lagos" sin "Estoy en Terranostra"). Si habló y salió
      // vacío, muy corto para lo que habló, o un "gracias" suelto, se vuelve a pasar el mismo audio SIN la pista y se usa el más completo.
      var dudoso = (hablo >= 600 && !palabras) || (hablo >= 2500 && palabras < hablo / 1000) || (hablo >= 900 && /^(muchas |mil )?gracias( a ti| igualmente)?$|^(chao|adios|hasta luego|bye)$/.test(tt));
      if (dudoso) {
        return oirRapido(wav, true).then(function(j2){
          var t2 = String((j2 && j2.texto) || '').trim(), n2 = t2 ? MotorLugares.norm(t2).split(' ').length : 0;
          console.log('Oído dudoso: «' + tt + '» → sin pista: «' + t2 + '»');
          return (n2 > palabras || (n2 && /gracias|chao|adios|hasta luego|bye/.test(tt))) ? j2 : j;
        }, function(){ return j; });
      }
      return j;
    }).then(function(j){
      OIDO.enviando = false; if (!S.llamada || llamada !== LL.t0) return;
      var t = String((j && j.texto) || '').trim();
      if (/gracias por ver|por ver el video|suscr[ií]b|subt[ií]tulos|amara\.org|like y comparte|nos vemos en el pr[oó]ximo|cliente suele|suele pedir|llamada a autoamigo|^[\s.,!¡?¿]*$/i.test(t)) t = '';   // "El cliente suele": el oído repitió su pista (dueño 11-dic-2026)   // frases que Whisper inventa con ruido
      var limpio = false;
      var frase4 = function(txt){ var w = MotorLugares.norm(txt).split(' '), d = ' ' + (LL.diciendoTodo || []).join(' ') + ' '; for (var i = 0; i + 4 <= w.length; i++) if (d.indexOf(' ' + w.slice(i, i + 4).join(' ') + ' ') >= 0) return true; return false; };
      // Dueño 11-dic-2026: si el robot dio opciones ("¿el de La Aurora o el de Ciudad Celeste?") y el cliente repite una, es su respuesta, no eco.
      var ultQ = MotorLugares.norm((S.msgs.filter(function(m){ return m.de === 'robot'; }).slice(-1)[0] || {}).texto || ''), escogio = !fueEncima && / o /.test(' ' + ultQ + ' ') && MotorLugares.norm(t).length > 3 && ultQ.indexOf(MotorLugares.norm(t)) >= 0;
      if (t && !escogio && (fueEncima || (enEco && Date.now() < (LL.ecoHasta || 0) && frase4(t)))) {   // le habló encima, o se coló una frase del robot: se quita lo que el micrófono oyó del propio robot y se queda lo del cliente (dueño 10-dic-2026: bucle "confirma tu carrera")
        // se quitan solo las frases del robot que se colaron (3 o más palabras seguidas que él dijo); las palabras del cliente quedan completas
        // solo lo que el robot dijo en ESTE momento (no toda la llamada: el cliente puede repetir direcciones que el robot ya dijo; dueño 10-dic-2026)
        var dicho = ' ' + (LL.diciendoTodo || []).slice(fueEncima ? -4 : -1).join(' ') + ' ', todas = MotorLugares.norm(t).split(' ').filter(Boolean), quitar = [];
        for (var i = 0; i < todas.length; i++) {
          if (!fueEncima && i > 0) break;   // si no le habló encima, solo se quita un eco que se coló al principio
          var j = i; while (j < todas.length && dicho.indexOf(' ' + todas.slice(i, j + 1).join(' ') + ' ') >= 0) j++;
          if (j - i >= (fueEncima ? 3 : 4)) { for (var k = i; k < j; k++) quitar[k] = true; i = j - 1; }
        }
        if (quitar.length) { var resto = todas.filter(function(x, k){ return !quitar[k]; }); t = resto.join(' '); limpio = !!t; }
        // Dueño 11-dic-2026: dijo "sin referencia" encima de "…dime 'sin referencia'" y la limpieza se comió el "sin" (quedó "Referencia.").
        // Si el robot ofreció "sin referencia" y el cliente lo dijo, eso se respeta.
        var robotOfrecio = /sin referencia/.test(dicho), oyoSinRef = /\bsin referencia\b/.test(MotorLugares.norm(String((j && j.texto) || '')));
        if (robotOfrecio && (oyoSinRef || /^referencia$/.test(MotorLugares.norm(t)))) { t = 'Sin referencia'; limpio = true; }
      }
      if (t && /^(la )?referencia$/.test(MotorLugares.norm(t)) && /sin referencia/i.test((S.msgs.filter(function(m){ return m.de === 'robot'; }).slice(-1)[0] || {}).texto || '')) { t = 'Sin referencia'; limpio = true; }   // se perdió el "sin" (dueño 11-dic-2026)
      if (t && (limpio || fueEncima || escogio || !(enEco && Date.now() < (LL.ecoHasta || 0) && esEco(t)))) {   // encima: lo que quedó tras quitar las frases del robot es del cliente
        var tc = corregirNombres(t); if (tc !== t) { console.log('Nombre corregido: «' + t + '» → «' + tc + '»'); t = tc; }
        diag(t); parcial(''); LL.tOido = Date.now();
        if (S.pensando) {   // lo dijo mientras pensaba: se suma
          LL.extra = (LL.extra ? LL.extra + ' ' : '') + t; estado('Pensando…');
          if (LL.grande && !LL.avisoGrande) { LL.avisoGrande = true; cola = cola.then(function(){ return S.llamada && S.pensando ? hablar('Te escuché, apenas termine de armar tu pedido lo reviso.') : null; }); }
        }
        else {
          if (LL.pedazo) { t = LL.pedazo + ' ' + t; LL.pedazo = ''; clearTimeout(LL.tSigue); }   // siguió lo que había dejado incompleto
          if (aMedias(t)) {   // idea incompleta: espera callado ~2,5 s a que siga; si no sigue, manda lo que hay
            LL.pedazo = t; escuchar();
            LL.tSigue = setTimeout(function(){ if (!S.llamada || !LL.pedazo || OIDO.grabando || OIDO.enviando) return; var x = LL.pedazo; LL.pedazo = ''; if (!esFacil(x)) rellenoYa(); enviar(x); }, 2500);
            return;
          }
          if (fueEncima && LL.noDicho && /^((ok|okey|okay|gracias|muchas gracias|aja|ya|claro|listo|perfecto|entendido|bueno|ah ya|ya ya|ok ok)\s*)+$/.test(MotorLugares.norm(t))) {   // dueño 10-dic-2026: solo asintió, sigue donde iba
            var sigue = LL.noDicho; LL.noDicho = ''; decirContenido(sigue.charAt(0).toUpperCase() + sigue.slice(1)); return;
          }
          // Dueño 11-dic-2026: "nunca le dije gracias, eso se lo inventó". Con ruido o silencio el oído a veces escribe "¡Gracias!" solo.
          // Si el robot está esperando un dato (su último mensaje es una pregunta), no se toma como despedida: repite la pregunta.
          var ultR = (S.msgs.filter(function(m){ return m.de === 'robot'; }).slice(-1)[0] || {}).texto || '';
          if (/^(muchas |mil )?gracias( a ti| igualmente)?$|^(chao|adios|hasta luego|bye)$/.test(MotorLugares.norm(t)) && /\?\s*$|\b(dime|me falta|necesito|ind[ií]came|conf[ií]rmame)\b/i.test(ultR)) {
            var preg = ((ultR.match(/[^.!?]*\?\s*$/) || ultR.match(/[^.!?]*[.!]?\s*$/) || [''])[0]).replace(/\*/g, '').trim().replace(/^\s*[a-záéíóúñ]/, function(c){ return c.toUpperCase(); });
            if (LL.hablando && LL.contenido) interrumpir();
            cola = cola.then(function(){ return S.llamada ? hablar('Perdón, no te escuché bien. ' + (preg || '¿Me repites, por favor?')) : null; }).then(function(){ if (S.llamada) escuchar(); });
            return;
          }
          if (LL.hablando && LL.contenido) interrumpir(); if (!esFacil(t)) rellenoYa(); enviar(t); if (LL.momentoPendiente) { LL.momentoPendiente(); LL.momentoPendiente = null; } }   // el "Un momento" no se corta a la mitad   // si ya estaba leyendo otra respuesta, se calla primero
      }
      else if (fueEncima) { retomar(true); }   // fue ruido o su propia voz: sigue donde se quedó
      else if (dijoMomento) { cola = cola.then(function(){ return S.llamada ? hablar('¿Me repites, por favor?') : null; }); }   // ya dijo "Un momento": no quedarse callado
      else escuchar();
    }, function(){ OIDO.enviando = false; if (S.llamada) escuchar(); });
  }
  // Primera frase por adelantado (dueño 10-dic-2026): solo si la página no va a armar ella el texto (resumen, precio, carrera creada, pedido grande)
  // y si pasa las mismas correcciones y el revisor de estilo aprobado. El resto se dice cuando la respuesta está completa.
  // Mientras piensa no hay silencio (dueño 10-dic-2026): después del "Un momento", cada ~5 s una frase corta.
  // Frases mientras piensa (dueño 10-dic-2026): un solo temporizador; la primera a los ~2 s y luego cada ~3,5 s,
  // escogidas al azar y sin repetir la anterior, para que no suene siempre igual.
  var RELLENO = {
    primera: ['Un momento, por favor.', 'Dame un momento.', 'Déjame revisar.'],   // aprobadas por el dueño 10-dic-2026
    grande: ['Estoy armando tu pedido, dame unos segundos más.', 'Sigo con tu pedido, ya casi termino.', 'Gracias por esperar, estoy organizando todas las unidades.', 'Ya casi lo tengo listo.', 'Sigo armando tu pedido.'],
    normal: ['Ya casi, gracias por esperar.', 'Un momento más, por favor.', 'Sigo revisando, ya te confirmo.', 'Gracias por tu paciencia.', 'Ya casi lo tengo.']
  };
  function alAzar(l){ var op = l.filter(function(x){ return x !== LL.ultimoRelleno; }); var f = op[Math.floor(Math.random() * op.length)]; LL.ultimoRelleno = f; return f; }
  // ¿La idea quedó incompleta? ("villa…", "estoy en la…", "y voy a…"): espera callado un poco más a que siga (dueño 10-dic-2026)
  function aMedias(t){
    if (/\?\s*$/.test(t) || /^\s*¿/.test(t)) return false;   // una pregunta está completa
    if (/\b(sin|no tengo|ninguna) referencia$/.test(MotorLugares.norm(t))) return false;   // "sin referencia" está completo (dueño 11-dic-2026)
    // Dueño 11-dic-2026: "si digo esteee… o mmm, es obvio que no he terminado". Muletillas al final, puntos suspensivos,
    // o una frase cortita que empieza con muletilla ("este, la carrera") = todavía está pensando: se espera a que siga.
    var nm = MotorLugares.norm(t), pal = nm.split(' ').filter(Boolean);
    if (/(\.\.\.|…)\s*$/.test(t)) return true;
    if (/\b(este+|eh+|e+m+|m+|mmm+|o sea|osea|entonces|digamos)$/.test(nm)) return true;   // ("sí pues" o "bueno" sí son respuestas completas)
    if (pal.length && pal.length <= 3 && /^(este+|eh+|e+m+|m+|mmm+)$/.test(pal[0])) return true;
    return /\b(en|la|el|los|las|de|del|y|o|a|al|que|por|para|con|sin|mi|tu|su|un|una|es|son|estoy|estamos|voy|vamos|queda|frente|junto|cerca|entre|como|pero|porque|desde|hasta|hacia|manzana|villa|solar|etapa|bloque|piso|departamento|casa|numero|calle|avenida|referencia)$/.test(MotorLugares.norm(t));
  }
  // ---------- El oído entiende mejor los lugares (dueño 10-dic-2026) ----------
  // 1) Pista: cada cliente tiene la suya, con los lugares que él pide siempre (sus carreras y lugares guardados).
  // 2) Corrector: si el oído escribió mal un sector ("isla moco li", "terra nostra"), se corrige con nuestra lista de lugares.
  var NOMBRES_FIJOS = ['Urdesa', 'Alborada', 'Sauces', 'Samanes', 'Kennedy', 'Garzota', 'Los Ceibos', 'Vía a la Costa', 'Samborondón', 'La Puntilla', 'Isla Mocolí', 'Ciudad Celeste',
    'Mall del Sol', 'San Marino', 'Policentro', 'Riocentro', 'Terminal Terrestre', 'Aeropuerto', 'Malecón', 'Puerto Santa Ana', 'Mucho Lote', 'Orquídeas', 'Guayacanes', 'Pascuales',
    'Bastión Popular', 'Fortín', 'Socio Vivienda', 'Martha de Roldós', 'Atarazana', 'Centenario', 'Puerto Seymour', 'TerraNostra', 'Miraflores', 'Bellavista', 'Vista Alta', 'Durán', 'Daule',
    'La Jolla', 'La Joya', 'Villa Club', 'Matices', 'Belo Horizonte', 'Puerto Azul', 'Bosques de la Costa', 'Torres del Salado', 'Entre Ríos', 'Los Lagos', 'Plaza Lagos', 'Laguna Club', 'Mapasingue', 'Prosperina', 'Lomas de Urdesa', 'Kennedy Norte', 'Mall del Sur', 'Mall del Pacífico', 'Ciudad del Río', 'Batallón del Suburbio', 'Cristo del Consuelo', 'Floresta', 'Acacias', 'Esteros', 'Guasmo', 'Sopeña', 'Lomas de Sargentillo', 'Colinas de los Ceibos', 'Santa Cecilia', 'Bellavista', 'Miraflores'];
  var SECTORES = []; fetch('sectores.json').then(function(r){ return r.ok ? r.json() : []; }).then(function(j){ SECTORES = j || []; }, function(){ });
  function lugaresCliente(){
    var cnt = {};
    function sumar(t, peso){
      t = String(t || '').split(/[,·(]|\s-\s/)[0].replace(/\b(mz|manzana|villa|solar|etapa|bloque|piso|casa|frente|junto|cerca)\b[\s\S]*$/i, '').trim();
      var k = MotorLugares.norm(t); if (k.length < 4 || k.length > 40 || /\d/.test(k)) return;
      if (!cnt[k]) cnt[k] = { n: t, c: 0 }; cnt[k].c += peso;
    }
    (S.panel || []).forEach(function(c){ sumar(c.origen, 1); sumar(c.destino, 1); });
    (S.carreras || []).forEach(function(c){ sumar(c.origen, 1); sumar(c.destino, 1); });
    var pf = S.perfil || {}; Object.keys(pf.lugares || {}).forEach(function(k){ sumar(pf.lugares[k], 2); });
    return Object.keys(cnt).map(function(k){ return cnt[k]; }).sort(function(a, b){ return b.c - a.c; }).slice(0, 12).map(function(x){ return x.n; });
  }
  function distancia(a, b){
    if (Math.abs(a.length - b.length) > 2) return 9;
    var d = []; for (var i = 0; i <= a.length; i++) { d[i] = [i]; } for (var j = 1; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1));
    return d[a.length][b.length];
  }
  var COMUNES = /^(entonces|necesito|quisiera|carrera|carreras|unidad|ahorita|referencia|terminal|aeropuerto|gracias|manzana|esquina|avenida|destino|recoger|recogerme|direccion|tienda|edificio|enviala|mandala|cancelar|cancela|confirmo|perfecto|cuanto|cuesta|centro|diagonal|enfrente|despues|todavia|tambien|llevar|llevo|maletas|mascota|mascotas|perros|primero|segundo|tercero|cuarto|quinto|blanca|blanco|amarilla|verde|puerta|esquinera|bastante|siempre|ustedes|personas|telefono)$/;
  function sonido(k){ return k.replace(/h/g, '').replace(/z/g, 's').replace(/c([ei])/g, 's$1').replace(/qu/g, 'k').replace(/c/g, 'k').replace(/v/g, 'b').replace(/ll/g, 'y').replace(/(.)\1/g, '$1'); }   // como suena (en Guayaquil 'z' y 's' suenan igual)
  function corregirNombres(t){
    if (!t) return t;
    if (!LL.vocab || LL.vocabN !== SECTORES.length) {
      var vistos = {}; LL.vocab = []; LL.vocabN = SECTORES.length;
      lugaresCliente().concat(NOMBRES_FIJOS, SECTORES).forEach(function(n){ var k = MotorLugares.norm(n).replace(/ /g, ''); if (k.length >= 6 && !vistos[k]) { vistos[k] = 1; LL.vocab.push({ k: sonido(k), r: k, a: (MotorLugares.norm(n).match(/^(la|las|los|el) /) || [])[1] || '', n: n, w: MotorLugares.norm(n).split(' ').length }); } });
    }
    var orig = String(t).split(/\s+/), out = [], i = 0;
    while (i < orig.length) {
      var hecho = false;
      for (var n = 3; n >= 1 && !hecho; n--) {
        if (i + n > orig.length) continue;
        var trozo = orig.slice(i, i + n), g = MotorLugares.norm(trozo.join(' ')), junto = sonido(g.replace(/ /g, ''));
        if (junto.length < 6 || /\d/.test(junto)) continue;
        if (n === 1 && (junto.length < 7 || COMUNES.test(junto) || /(ria|rian|rias|ando|iendo|ado|ada|ido|ida|mente)$/.test(g))) continue;   // verbos y palabras comunes no se cambian por un lugar
        var pal = g.split(' '), art = /^(la|las|los|el)$/.test(pal[0]) ? pal[0] : '';
        if (n > 1 && (/^(a|al|de|del|en|y|o|que|me|mi|voy|por|para|con|ir|es|esta|estoy|un|una|ya)$/.test(pal[0]) || /^(a|al|de|del|en|y|o|que|la|las|los|el|me|mi|por|para|con|un|una)$/.test(pal[pal.length - 1]))) continue;
        var mejor = null, md = 9;
        for (var v = 0; v < LL.vocab.length; v++) {
          var e = LL.vocab[v]; if (e.k[0] !== junto[0] || (art && e.a !== art)) continue;
          if (e.r === g.replace(/ /g, '')) { mejor = e; md = -1; break; }   // ya está bien escrito (ej. "La Jolla" no se cambia por "La Joya")
          var dd = e.k === junto ? 0 : distancia(junto, e.k), lim = Math.min(n === 1 ? 1 : 2, e.k.length >= 10 ? 2 : e.k.length >= 8 ? 1 : 0);   // una palabra suelta: máximo 1 letra distinta ("costaría" no es "Costabrisa", dueño 11-dic-2026)
          if (dd <= lim && dd < md) { md = dd; mejor = e; }
        }
        var crudo = g.replace(/ /g, ''), igual = mejor && MotorLugares.norm(mejor.n).replace(/ /g, '') === crudo;
        if (mejor && (!igual || (n !== mejor.w && pal.some(function(x){ return x.length <= 2; })))) {   // mal escrito ("zamanes") o partido en pedazos ("isla moco li"); "casa blanca" no se toca
          var fin = trozo[trozo.length - 1].match(/[.,;:!?¿¡]+$/);
          out.push(mejor.n + (fin ? fin[0] : '')); i += n; hecho = true;
        }
      }
      if (!hecho) { out.push(orig[i]); i++; }
    }
    return out.join(' ');
  }
  function pidePrecio(){   // fuera de la llamada (chat) el precio se muestra como siempre
    if (!S.llamada) return true;
    var c = S.msgs.filter(function(m){ return m.de === 'cliente'; }).slice(-1)[0];
    return /cu[aá]nto|precio|cuesta|cobr|valor|tarifa|\b(me|nos|te) sale\b/i.test((c && c.texto) || '');   // ("vale, envíala" no es pregunta de precio)
  }
  function rellenoYa(){   // la primera frase de espera, sin silencio antes (dueño 10-dic-2026)
    if (!S.llamada || LL.rellenoDicho || LL.contenido || (LL.porDecir || []).length) return;
    LL.rellenoDicho = true; LL.tMomentoDicho = Date.now();
    var g = LL.gen || 0, frase = alAzar(RELLENO.primera);
    cola = cola.then(function(){ return (S.llamada && g === (LL.gen || 0) && !LL.contenido) ? hablar(frase) : null; });
  }
  function rellenar(n){
    clearTimeout(LL.tRelleno);
    if (n === 0 && LL.rellenoDicho) n = 1;   // la primera ya se dijo apenas terminó de hablar
    var espera = n === 0 ? 2000 : Math.max(500, 3500 - (Date.now() - (LL.tMomentoDicho || Date.now())));
    LL.tRelleno = setTimeout(function(){
      if (!S.llamada || !S.pensando) return;
      if (n < 5 && !LL.hablando && !OIDO.grabando && !LL.contenido && !(LL.porDecir || []).length) {
        var g = LL.gen || 0, frase = alAzar(n === 0 ? RELLENO.primera : LL.grande ? RELLENO.grande : RELLENO.normal);
        LL.tMomentoDicho = Date.now(); LL.rellenoDicho = true;
        cola = cola.then(function(){ return (S.llamada && S.pensando && g === (LL.gen || 0)) ? hablar(frase) : null; }); n++;
      }
      rellenar(n);
    }, espera);
  }

  // Mensaje fácil (saludo, gracias, sí/no suelto, pregunta corta sin datos de la carrera): Haiku contesta sin pensar antes, más rápido.
  // Con datos de la carrera o un resumen esperando confirmación, sigue pensando para no equivocarse (dueño 10-dic-2026).
  function esFacil(texto){
    if (S.pendiente || S.pendienteLote || (S.listaLote && S.listaLote.length)) return false;
    var u = texto !== undefined ? texto : ((S.msgs.filter(function(m){ return m.de === 'cliente'; }).slice(-1)[0] || {}).texto || ''), t = MotorLugares.norm(u), w = t.split(' ').filter(Boolean);
    if (!w.length || w.length > 6 || /\d/.test(t)) return false;
    if (/\b(urdesa|alborada|sauces|samanes|kennedy|ceibos|mall|terminal|aeropuerto|centro|norte|sur|via|calle|avenida|manzana|villa|solar|etapa|cdla|ciudadela|referencia|desde|hasta|voy|estoy|recoge|carrera|unidad|taxi|cancel\w*|anul\w*|activ\w*|envi\w*|ped\w*|pid\w*|cuanto|precio|cuesta|mascota|perr\w*|gat\w*)\b/.test(t)) return false;
    return true;
  }
  function notaLlamada(){
    if (!S.llamada) return '\nDATOS: PRECIO (dueño 12-dic-2026): si ya le diste el precio de esta ruta, no lo vuelvas a decir salvo que el cliente lo pida o cambie la ruta; si después del precio dice "sí", sigue con el pedido (pide solo lo que falta o muestra el resumen).' +
      '\nDATOS: CARRERAS ANTERIORES (dueño 12-dic-2026): nunca uses mascotas, equipaje, referencias ni destinos de carreras anteriores (ya enviadas o canceladas) si el cliente no los dice otra vez en esta carrera.';
    var n = '\nDATOS: REFERENCIA EN LA LLAMADA: si el cliente dice "sin referencia", "no tengo referencia", "así nomás", "envíala así" o algo parecido, NO la vuelvas a pedir: pon como referencia "Sin referencia" y sigue con el pedido (resumen). Si la recogida es en el aeropuerto o en el terminal terrestre, SÍ pídele la referencia como en cualquier recogida (con tu frase de siempre), pero nunca le preguntes en qué parte, puerta, salida o estacionamiento está ni le des esas opciones; si dice que no tiene referencia, sigue sin ella.' +
      '\nDATOS: EN LA LLAMADA: si ya le diste el precio de esta ruta, no lo vuelvas a decir salvo que el cliente lo pida o cambie la ruta; si después del precio dice "sí", sigue con el pedido (pide solo lo que falta o muestra el resumen). Nunca uses mascotas, equipaje, referencias ni destinos de carreras anteriores (ya enviadas o canceladas) si el cliente no los dice otra vez en esta carrera.' +
      '\nDATOS: EN LA LLAMADA, LA REFERENCIA (dueño 11-dic-2026): pídela corto, en una sola frase y con un solo ejemplo: "¿Me das una referencia, por ejemplo un portón café? Si no tienes, di sin referencia." (texto del dueño 13-dic-2026) No la repitas larga cada vez. Nunca uses la palabra "local" (al dueño no le gusta).' +
      '\nDATOS: EN LA LLAMADA, CARRERAS ACTIVAS (dueño 11-dic-2026): dilo breve y SIN número ni código de carrera: solo de dónde a dónde (el sector, sin etapa ni manzana) y que está activa. Ej.: "Tienes una carrera activa de Isla Mocolí, Destino: Terranostra." NUNCA digas "hacia": di "Destino:" (dueño 13-dic-2026). Si hay varias: "Tienes dos carreras activas: la carrera número uno, de …, Destino: …, y la carrera número dos, de …, Destino: …." (di "carrera número uno", "carrera número dos"; nunca "la primera" ni el código). Luego una pregunta corta.' +
      '\nDATOS: EN LA LLAMADA: NO digas el precio ni los kilómetros si el cliente no los pregunta (dueño 11-dic-2026). Si da recogida y destino, en la MISMA respuesta pide lo que falta (por ejemplo la referencia) o muestra el resumen con mostrar_resumen. Si dice "sí, envíala" y falta la referencia, pídela; si no falta nada, muestra el resumen.' +
      '\nDATOS: ESTÁS EN UNA LLAMADA DE VOZ. Si lo último que se oyó del cliente claramente NO va dirigido a ti (le habla a otra persona que está con él, se oye la televisión o una conversación de fondo, palabras sueltas sin relación con AutoAmigo ni con su carrera), escribe solo <msg>[NADA]</msg> y no uses herramientas. Si hay duda, sí respóndele.';
    if (LL.noDicho) n += '\nDATOS: EL CLIENTE TE INTERRUMPIÓ y no alcanzó a escuchar esto que ibas a decirle: «' + LL.noDicho.replace(/[«»]/g, '') + '». Responde primero exactamente a lo que acaba de decir; después, si todavía hace falta, retoma con naturalidad lo que no escuchó (sin repetir lo que sí escuchó).';
    return n;
  }
  function adelantoLlamada(txt){
    if (!S.llamada || !S.pensando || LL.adelantado || S.turno.lote || S.turno.resumen || S.turno.cot || S.recienCreada) return;
    var i = txt.lastIndexOf('<msg>'); if (i < 0) return;
    var m = txt.slice(i + 5), f = m.search(/[.!?](?=\s|<)/); if (f < 0) return;
    var frase = m.slice(0, f + 1).replace(/^ROBOT:\s*/i, '').trim();
    if (frase.length < 8 || frase.length > 160 || /\$|\bkm\b|taxímetro|\n/i.test(frase)) return;
    if (/confirm|enviarte|cancel|anul|enviada|envi[ée]|te la env/i.test(frase)) return;   // lo que dice que el sistema hizo se dice solo al final, ya revisado (dueño 11-dic-2026)
    frase = frase.replace(/\bun taxi\b/gi, 'una unidad').replace(/\bel taxi\b/gi, 'la unidad').replace(/\b(su|tu) taxi\b/gi, 'tu unidad').replace(/\btaxis\b/gi, 'unidades').replace(/\btaxi\b/gi, 'unidad')
      .replace(/^anotad[oa][.!,:]?\s*/i, '').replace(/tengo (la|tu) recogida en/gi, 'Te recogemos en').trim();
    var rev = RevisorEstilo.revisarEstilo(frase, previoRobot()); if (rev.fallas.length) return;
    frase = String(rev.texto || '').trim(); if (frase.length < 8) return;
    if (MotorLugares.norm(previoRobot()).indexOf(MotorLugares.norm(frase)) >= 0) return;   // no repetir lo que ya dijo
    LL.adelantado = frase; var g = LL.gen || 0;
    cola = cola.then(function(){ if (!LL.tPrimera) LL.tPrimera = Date.now(); });
    decirContenido(frase, g);
  }
  function iniciarLlamada(){
    if (S.pensando) return;
    OIDO.reintentado = false;   // un reinicio del micrófono por llamada, si hace falta
    arrancarDictado();   // el micrófono se abre con este mismo toque y queda escuchando toda la llamada
    S.pensando = false; S.turno = {}; S.ej = S.ej || escogerEjemplos();   // misma conversación: el robot recuerda lo del chat
    S.llamada = true; S.pendiente = null; S.pendienteLote = null; S.inicioLlamada = S.msgs.length; S.corteDatos = Math.max(S.corteDatos || 0, S.msgs.length);   // dueño 11-dic-2026: un pedido sin confirmar de antes no sigue en la llamada nueva
    LL.resumenClave = ''; LL.pista = lugaresCliente().join(', ').slice(0, 300); LL.vocab = null; var bu = $('#ll-ubi'); if (bu) { bu.disabled = false; bu.textContent = '📍 Compartir mi ubicación'; } LL.hablados = S.msgs.length; LL.fin = false; LL.t0 = Date.now();
    document.body.classList.add('en-llamada');
    clearInterval(LL.reloj); LL.reloj = setInterval(function(){ var s = Math.round((Date.now() - LL.t0) / 1000), e = $('#ll-tiempo'); if (e) e.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 1000);
    if (window.speechSynthesis) { try { speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch (e) { } }   // desbloquea la voz con el toque
    estado('Conectando…');
    // Primero el permiso del micrófono y después el saludo: la ventana de "Permitir" en medio del saludo callaba la llamada (dueño 7-dic-2026)
    var saludar = function(){ LL.esperaPermiso = false; if (!S.llamada) return; S.msgs.push({ de: 'robot', texto: saludoLlamada(), t: Date.now() }); pintarChat(); pintarPanel(); };
    var pedirPermiso = function(){
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function(m){ m.getTracks().forEach(function(t){ t.stop(); }); setTimeout(saludar, 300); },
        function(){ LL.esperaPermiso = false; if (S.llamada) colgar('sin permiso del micrófono. Toca el candado de arriba, permite el micrófono y vuelve a llamar'); });
    };
    if (LL.dict || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setTimeout(saludar, 700); return; }
    if (OIDO.listo) {   // oído propio: un solo permiso, antes del saludo, y el micrófono queda abierto toda la llamada
      oidoContexto(); LL.esperaPermiso = true;
      navigator.permissions && navigator.permissions.query({ name: 'microphone' }).then(function(r){ if (r.state !== 'granted' && LL.esperaPermiso) estado('Toca "Permitir" para hablar con nosotros'); }, function(){ });
      oidoAbrir().then(function(){ setTimeout(saludar, 600); }, function(){ LL.esperaPermiso = false; if (S.llamada) colgar('sin permiso del micrófono. Toca el candado de arriba, permite el micrófono y vuelve a llamar'); });
      return;
    }
    LL.esperaPermiso = true;
    try { navigator.permissions.query({ name: 'microphone' }).then(function(r){ if (r.state === 'granted') setTimeout(saludar, 700); else { estado('Toca "Permitir" para hablar con nosotros'); pedirPermiso(); } }, pedirPermiso); }
    catch (e) { pedirPermiso(); }
  }
  setInterval(function(){   // vigilante: la llamada nunca se queda sorda
    if (!S.llamada) return;
    var suena = window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending);
    if (LL.hablando && !suena) { LL.trabado = (LL.trabado || 0) + 1; if (LL.trabado >= 3) { LL.hablando = false; LL.trabado = 0; cola = Promise.resolve(); } } else LL.trabado = 0;
    if (!LL.hablando && !S.pensando && !LL.escuchando && !suena && !LL.dict) escuchar();
  }, 1500);
  function colgar(motivo){
    S.llamada = false; LL.pedazo = ''; clearTimeout(LL.tSigue); LL.extra = ''; LL.adelantado = ''; LL.noDicho = ''; LL.porDecir = []; LL.contenido = ''; LL.interrumpioTurno = false; clearTimeout(LL.tRelleno); pararEscucha(); oidoCerrar(); LL.esperaPermiso = false; try { if (LL.voz) LL.voz.stop(); } catch (e) { } try { speechSynthesis.cancel(); } catch (e) { }
    clearInterval(LL.reloj); document.body.classList.remove('en-llamada');
    S.msgs.push({ de: 'auto', texto: 'Llamada terminada' + (motivo ? ': ' + motivo : '.'), t: Date.now() }); pintarChat();
  }
  function prepararLlamada(){
    if (LL.dict) {
      // Mientras el robot habla o piensa, lo que se oye se ignora (para que no se escuche a sí mismo)
      function oir(txt, esFinal){
        diag((esFinal ? 'final' : 'parcial') + ' "' + String(txt).slice(0, 30) + '"');
        if (!S.llamada) return;
        var eco = Date.now() < (LL.ecoHasta || 0) && esEco(txt);
        if (LL.hablando) {                               // habla encima del robot
          if (Date.now() < (LL.sordoHasta || 0) || eco || MotorLugares.norm(txt).split(' ').length < 2) return;
          interrumpir();
        } else if (eco) return;                          // es la voz del robot que llegó tarde al micrófono
        clearTimeout(LL.tEnv);
        if (esFinal) { finalDict = (finalDict + ' ' + txt).trim(); LL.parcialTxt = ''; } else LL.parcialTxt = txt;
        parcial((finalDict + ' ' + (LL.parcialTxt || '')).trim());
        LL.tEnv = setTimeout(mandar, esFinal ? 1000 : 1600);   // silencio = terminó de hablar
      }
      function mandar(){
        var t = (finalDict + ' ' + (LL.parcialTxt || '')).trim();
        if (!S.llamada || !t) return;
        if (S.pensando || LL.hablando) { LL.tEnv = setTimeout(mandar, 400); return; }   // si el robot está pensando, espera y luego lo manda
        finalDict = ''; LL.parcialTxt = ''; parcial(''); enviar(t);
      }
      LL.dict.onPartial(function(e){ oir(e.text, false); });
      LL.dict.onFinal(function(e){ oir(e.text, true); });
      LL.dict.onState(function(e){
        if (e.state === 'idle') LL.dictOn = false; if (e.state === 'listening' || e.state === 'starting') LL.dictOn = true;
        if (e.reason && e.state === 'idle') LL.errMic = 'se cerró: ' + e.reason;
        diag();
        if (e.state === 'idle' && S.llamada) estado(e.reason === 'not_granted' ? 'No diste permiso al micrófono. Revisa los permisos de la página y vuelve a llamar.' : 'El micrófono se pausó. Toca la pantalla para seguir hablando.');
        if (e.state === 'listening' && S.llamada && !LL.hablando && !S.pensando) { estado('Te escucho… habla ahora'); botonHablar(false); }
      });
    }
  }
  var sample = null;
  var iaLista = Promise.resolve(null);
  var SRV = '';
  iaLista = fetch('bot-servidor.json', { cache: 'no-store' }).then(function(r){ return r.json(); }).then(function(j){ SRV = String(j.url || '').replace(/\/+$/, ''); sample = sampleServidor; }, function(){ });
  // Hace lo mismo que "sample" de Claude (con herramientas), pero a través de nuestro servidor
  // La respuesta de Claude llega por partes (dueño 10-dic-2026): se arma igual que la respuesta completa,
  // y mientras llega se avisa el texto que va saliendo (la llamada empieza a decir la primera frase).
  function leerEnVivo(r, alTexto){
    var lector = r.body.getReader(), dec = new TextDecoder(), resto = '', bloques = [], fin = null;
    function texto(){ return bloques.filter(function(b){ return b && b.type === 'text'; }).map(function(b){ return b.text; }).join('\n'); }
    function evento(e){
      if (e.type === 'content_block_start') { var b = JSON.parse(JSON.stringify(e.content_block)); if (b.type === 'tool_use') { b.input = {}; b._json = ''; } if (b.type === 'text') b.text = b.text || ''; if (b.type === 'thinking') { b.thinking = b.thinking || ''; b.signature = b.signature || ''; } bloques[e.index] = b; }
      else if (e.type === 'content_block_delta') {
        var x = bloques[e.index]; if (!x) return;
        if (e.delta.type === 'text_delta') { x.text += e.delta.text; if (alTexto) { try { alTexto(texto()); } catch (err) { } } }
        else if (e.delta.type === 'input_json_delta') x._json += e.delta.partial_json;
        else if (e.delta.type === 'thinking_delta') x.thinking += e.delta.thinking;   // lo que Claude piensa antes de usar herramientas (hay que devolverlo completo)
        else if (e.delta.type === 'signature_delta') x.signature = (x.signature || '') + e.delta.signature;
      }
      else if (e.type === 'content_block_stop') { var y = bloques[e.index]; if (y && y.type === 'tool_use') { try { y.input = y._json ? JSON.parse(y._json) : {}; } catch (err) { y.input = {}; } delete y._json; } }
      else if (e.type === 'message_delta') fin = e.delta && e.delta.stop_reason;
      else if (e.type === 'error') throw { code: 'error', message: JSON.stringify(e.error || e).slice(0, 200) };
    }
    function leer(){
      return lector.read().then(function(p){
        if (p.value) resto += dec.decode(p.value, { stream: true });
        var lineas = resto.split('\n'); resto = p.done ? '' : lineas.pop();
        lineas.forEach(function(l){ if (l.indexOf('data: ') === 0) { var e; try { e = JSON.parse(l.slice(6)); } catch (err) { return; } evento(e); } });
        if (p.done) bloques.forEach(function(y){   // dueño 11-dic-2026: a veces no llega el cierre de la herramienta → quedaba "_json" y Claude devolvía 400 ("tuve un problema")
          if (y && y.type === 'tool_use' && '_json' in y) { try { y.input = y._json ? JSON.parse(y._json) : {}; } catch (err) { y.input = {}; } delete y._json; }
        });
        return p.done ? { content: bloques.filter(function(b){ return b && !(b.type === 'text' && !String(b.text || '').trim()); }), stop_reason: fin } : leer();   // sin textos vacíos (dueño 10-dic-2026: Claude devolvía 400)
      });
    }
    return leer();
  }
  function sampleServidor(entrada, opts){
    opts = opts || {};
    var msgs = typeof entrada === 'string' ? [{ role: 'user', content: entrada }] : entrada.map(function(m){ return { role: m.role, content: String(m.content) }; });
    // Caché de Anthropic (pedido del dueño 5-dic-2026): las instrucciones fijas van en "system" marcadas para caché (se cobran al 10 % cuando se repiten);
    // lo que cambia en cada mensaje (hora, estado, lo que ya dio el cliente y la conversación) va al final, en el mensaje del cliente.
    var sistema = 'Eres el asistente virtual de AutoAmigo. Sigue exactamente las instrucciones del mensaje.';
    if (typeof entrada === 'string') {
      var corte = entrada.lastIndexOf('\nCONVERSACIÓN HASTA AHORA:');
      if (corte > 0) {
        var din = /^(DATOS: |HOY ES |LO QUE SABEMOS DEL CLIENTE|EL CLIENTE YA DIO|EJEMPLOS DE REFERENCIA)/, cab = entrada.slice(0, corte).split('\n');
        // igual para TODOS los clientes (así el caché sirve entre conversaciones): los ejemplos de referencia de cada cliente van en la parte que cambia
        var fijo = cab.filter(function(l){ return !din.test(l); }).join('\n');
        if (S.ej && S.ej[0]) fijo = fijo.split('"' + S.ej[0] + '"').join('"casa blanca"').split('"' + S.ej[1] + '"').join('"garita 2 de la urbanización"');
        sistema = [{ type: 'text', text: sistema + '\n\n' + fijo, cache_control: { type: 'ephemeral' } }];
        msgs[0].content = cab.filter(function(l){ return din.test(l); }).join('\n') + '\n' + entrada.slice(corte);
      }
    }
    var herr = opts.tools || [], defs = herr.map(function(t){ return { name: t.name, description: t.description || t.name, input_schema: t.inputSchema || { type: 'object', properties: {} } }; });
    var modelo = opts.modelTier === 'quick' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5', vuelta = 0, total = '';
    function paso(){
      return fetch(SRV + '/bot/pensar', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ modelo: modelo, system: sistema, messages: msgs, tools: defs.length ? defs : undefined, max_tokens: 900, stream: opts.adelanto ? true : undefined, rapido: opts.rapido ? true : undefined }) })
        .then(function(r){ return /event-stream/.test(r.headers.get('content-type') || '') ? leerEnVivo(r, opts.adelanto) : r.json(); }).then(function(j){
          if (!j || !j.content) {
            var motivo = JSON.stringify(j && (j.error || j)).slice(0, 300); try { localStorage.setItem('aa_ultimo_error', new Date().toISOString() + ' ' + motivo); } catch (e) { }
            if (!opts.reintentoSeguro && msgs.length > 1) {   // dueño 10-dic-2026: a veces Claude rechaza el 2.º paso; se reintenta una vez sin el pensamiento interno
              opts.reintentoSeguro = true; opts.rapido = true; opts.adelanto = null;
              msgs.forEach(function(m){ if (m.role === 'assistant' && Array.isArray(m.content)) m.content = m.content.filter(function(b){ return b && b.type !== 'thinking' && b.type !== 'redacted_thinking' && !(b.type === 'text' && !String(b.text || '').trim()); }); });
              return paso();
            }
            throw { code: 'error', message: motivo };
          }
          msgs.push({ role: 'assistant', content: j.content });
          var t = j.content.filter(function(c){ return c.type === 'text'; }).map(function(c){ return c.text; }).join('\n').trim();
          if (t) total += (total ? '\n\n' : '') + t;
          var usos = j.content.filter(function(c){ return c.type === 'tool_use'; });
          if (!usos.length || ++vuelta > 6) {
            if (total || opts.reintento || usos.length) return { text: total };
            // El cerebro no escribió nada (solo usó herramientas): se le pide el mensaje una vez más (error real del dueño 5-dic-2026)
            msgs.push({ role: 'user', content: 'Escribe ahora tu mensaje para el cliente entre <msg> y </msg>, respondiendo a su último mensaje.' });
            opts.reintento = true; return paso();
          }
          return Promise.all(usos.map(function(u){
            var h = herr.filter(function(x){ return x.name === u.name; })[0];
            return Promise.resolve().then(function(){ return h ? h.execute(u.input || {}) : { error: 'herramienta desconocida' }; })
              .then(function(res){ return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(res === undefined ? null : res) }; },
                    function(e){ var em = String(e && e.message || e); if (S.llamada) { try { localStorage.setItem('aa_ultimo_error', new Date().toISOString() + ' ' + u.name + ': ' + em); } catch (x) { } var d = document.getElementById('ll-medida'); if (d) d.textContent = '⚠ ' + u.name + ': ' + em.slice(0, 140); }   /* prueba: se ve qué falló (dueño 11-dic-2026) */
                      return { type: 'tool_result', tool_use_id: u.id, content: em, is_error: true }; });
          })).then(function(rs){ msgs.push({ role: 'user', content: rs }); return paso(); });
        });
    }
    return paso();
  }

  function hora(t){ var d = new Date(t || Date.now()); return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0'); }
  function esc(s){ return String(s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function negritas(s){ return esc(s).replace(/\*([^*\n]+)\*/g, '<b>$1</b>'); }
  function dinero(c){ return '$' + (c/100).toFixed(2); }
  // Barra de simulación de la prueba: hace de conductor, igual que los botones del panel del simulador aprobado
  // Avisos nuevos (30-nov, por aprobar): llegó, inicia el taxímetro y calificación
  function AVISO_LLEGO(c){ return '*AutoAmigo llegó*\nLa unidad *' + c.cond[0] + '* (' + c.cond[3] + ', placa *' + c.cond[2] + '*) te espera en el punto de recogida.'; }
  var AVISO_VIAJE = '*Tu viaje empezó*\nEl taxímetro ya está en marcha. Te deseamos un excelente viaje.';
  var AVISO_CALIFICA = '¿Cómo calificarías tu viaje? Elige de 1 a 5 estrellas. Tu opinión nos ayuda a mejorar.';
  function calificacion(){
    var u = S.msgs[S.msgs.length - 1]; if (!u || u.de !== 'cliente' || u.ubi) return false;
    if (S.comenta) { S.comenta = false; S.msgs.push({ de: 'robot', t: Date.now(), texto: 'Gracias por tu comentario. Lo revisaremos para darte un mejor servicio.' }); return true; }
    if (!S.califica) return false;
    var t = u.texto.trim(), n = (t.match(/★/g) || []).length || (/^[1-5]( estrellas?)?$/i.test(t) ? +t[0] : 0);
    if (!n) return false;
    S.carreras.forEach(function(c){ if (c.numero === S.califica.numero) c.estrellas = n; });
    S.califica = null;
    if (n >= 4) S.msgs.push({ de: 'robot', t: Date.now(), texto: 'Gracias por tu calificación. Nos alegra que hayas tenido un buen viaje con AutoAmigo.' });
    else { S.comenta = true; S.msgs.push({ de: 'robot', t: Date.now(), texto: 'Gracias por tu calificación. ¿Qué podemos mejorar? Tu comentario nos ayuda a darte un mejor servicio.' }); }
    return true;
  }
  function pintarPanel(){
    var el = $('#sim'), i = S.carreras.findIndex(function(c){ return c.estado === 'buscando' || c.estado === 'aceptada' || c.estado === 'viaje'; });
    if (i < 0) i = S.carreras.findIndex(function(c){ return c.estado === 'programada'; });
    var rep = (S.reportes || []).filter(function(r){ return !r.visto; });
    var notaRep = rep.length ? '<span class="t">Prueba · a la central: reporte ' + rep[rep.length - 1].numero + ' (' + rep[rep.length - 1].tipo.replace('_', ' ') + '): ' + esc(rep[rep.length - 1].detalle) + '</span><button data-a="visto">Ok</button>' : '';
    if (S.ultimaFalla) { notaRep += '<span class="t">Prueba · el revisor ' + (S.ultimaFalla.arreglado ? 'corrigió' : 'NO pudo corregir') + ' a la IA: ' + esc(S.ultimaFalla.antes) + ' (no se usa para entrenar)</span><button data-a="visto">Ok</button>'; }
    if (i < 0) { el.hidden = !notaRep; el.innerHTML = notaRep; return; }
    var c = S.carreras[i], e = ETQ[c.estado], b = '';
    if (c.estado === 'programada') { el.hidden = false; el.innerHTML = '<span class="t">Prueba · carrera #' + c.numero + ' programada para ' + esc(c.programada) + '</span><button data-a="hora" data-i="' + i + '">Simular: llega la hora</button>' + notaRep; return; }
    if (c.estado === 'buscando') b = '<button data-a="acepta" data-i="' + i + '">Simular: un conductor acepta</button>';
    if (c.estado === 'aceptada') b = c.llego ? '<button data-a="viaje" data-i="' + i + '">Simular: inicia el taxímetro</button>' : '<button data-a="llego" data-i="' + i + '">Simular: el conductor llegó</button>';
    if (c.estado === 'viaje') b = '<button data-a="fin" data-i="' + i + '">Simular: finaliza la carrera</button>';
    el.hidden = false;
    el.innerHTML = '<span class="t">Prueba · carrera #' + c.numero + ': ' + (c.llego && c.estado === 'aceptada' ? 'Conductor esperando' : e[0]) + (c.cond ? ' (U' + c.cond[0] + ')' : '') + (c.pasajero ? ' · pasajero: ' + esc(c.pasajero) : '') + (c.extras && c.extras.grande ? ' · <b style="background:#0A0F3C;color:#fff;border-radius:6px;padding:1px 6px">UNIDAD GRANDE' + (c.extras.equipaje ? ' · EQUIPAJE' : '') + (c.extras.coche ? ' · SILLA/COCHE' : '') + '</b>' : '') + (c.extras && c.extras.mascota ? ' · <b>MASCOTA</b>' : '') + (c.notaConductor ? '<br>Referencia para el conductor: ' + esc((c.referencia ? c.referencia + ' · ' : '') + c.notaConductor) : '') + (c.avisos && c.avisos.length ? '<br>Al conductor: «' + esc(c.avisos[c.avisos.length - 1]) + '»' : '') + '</span>' + b + notaRep;
  }
  // Lo que el cliente ya dio en la carrera que se está armando (desde la última carrera creada)
  function yaDados(){
    var desde = 0, r = null, d = null;
    S.msgs.forEach(function(m, k){ if (m.de === 'robot' && /Tu carrera ya fue enviada|quedó programada|no se envió ninguna carrera|fue cancelada|cancelé|cancelada/.test(m.texto)) desde = k + 1; }); desde = Math.max(desde, S.corteDatos || 0);   // dueño 11-dic-2026: tras cancelar, no se usan datos de la carrera cancelada
    S.msgs.slice(desde).forEach(function(m){
      if (m.de !== 'robot' || /necesito los siguientes datos/.test(m.texto)) return;   // el saludo explica los datos, no son datos dados (error real 5-dic-2026)
      var x = m.texto.match(/\*Referencia:\*\s*([^\n]+)/); if (x) r = x[1].replace(/\.$/, '').trim();
      var y = m.texto.match(/\*Destino:\*\s*([^\n]+)/); if (y && !/^Sin destino/.test(y[1])) d = y[1].replace(/\.$/, '').trim();
    });
    var out = []; if (r) out.push('referencia "' + r + '"'); if (d) out.push('destino "' + d + '"');
    out.ref = !!r; out.dest = !!d; return out;
  }
  function respuestaCorta(){
    var n = S.msgs.length, u = S.msgs[n - 1], ant = S.msgs[n - 2];
    if (!u || u.de !== 'cliente' || u.ubi || S.pendiente) return false;
    var t = quitarTildes(u.texto).replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!/^((si|ok|okey|okay|listo|perfecto|ya|bueno|vale|excelente|genial|chevere|dale|esta bien|si esta bien|ok esta bien|todo bien|entendido)( (gracias|muchas gracias))?|(muchas )?gracias)$/.test(t)) return false;
    if (!ant || ant.de !== 'robot') return false;
    if (!/fue enviada|fueron enviadas|Gracias por viajar/.test(ant.texto)) return false;   // a mitad de un pedido lo lee la IA: nunca "Listo." que haga creer que ya se envió
    if (/\?/.test(ant.texto)) return false;   // si el robot preguntó algo, el "sí" es una respuesta: lo lee la IA   // solo si el robot ya le respondió justo antes (la primera vez la IA explica)
    var r = S.llamada ? 'Listo. ¿Te puedo ayudar con algo más?' : 'Listo.';   // en la llamada no se queda en silencio (dueño 10-dic-2026)
    S.msgs.push({ de: 'robot', texto: r, t: Date.now() }); pintarChat(); return true;
  }
  function sinRepetir(t){
    var ya = yaDados(); if (!ya.ref && !ya.dest) return t;
    return t.split('\n').map(function(l){
      return l.split(/(?<=[.?!])\s+/).filter(function(f){
        if (ya.ref && /referencia/i.test(f) && /(ind[ií]came|necesito|por ejemplo|dame|env[ií]a)/i.test(f)) return false;
        if (ya.dest && /(cu[aá]l es tu destino|a d[oó]nde te diriges)/i.test(f)) return false;
        return true;
      }).join(' ').replace(/\s*Si es así,?\s*$/i, '');
    }).filter(function(l, i, a){ return l.trim() || (a[i - 1] || '').trim(); }).join('\n').trim();
  }
  function carreraActiva(){
    return S.carreras.filter(function(c){ return c.estado === 'buscando' || c.estado === 'aceptada' || c.estado === 'viaje'; })[0] || null;
  }

  // ---------- Pantalla (nuestro chat) ----------
  function pintarChat(){
    var h = '<div class="dia">Hoy</div>';
    S.msgs.forEach(function(m){
      if (m.de === 'cliente' && m.ubi) h += '<div class="m cli">📍 <b>Ubicación compartida</b><span class="h">' + hora(m.t) + '</span></div>';
      else if (m.de === 'cliente') h += '<div class="m cli">' + esc(m.texto) + '<span class="h">' + hora(m.t) + '</span></div>';
      else if (m.de === 'auto') h += '<div class="m auto"><span class="et">Mensaje automático</span>' + negritas(m.texto) + '<span class="h">' + hora(m.t) + '</span></div>' + (m.estrellas && S.califica ? '<div class="estrellas">' + [1,2,3,4,5].map(function(n){ return '<button data-n="' + n + '" aria-label="' + n + ' estrellas">★</button>'; }).join('') + '</div>' : '');
      else h += '<div class="m bot">' + negritas(m.texto) + '<span class="h">' + hora(m.t) + '</span></div>';
    });
    if (!S.msgs.length) h += '<div class="chips">' + ['Hola, necesito una unidad', 'Estoy en el Mall del Sol, voy a Urdesa', '¿Cuánto cuesta de Isla Mocolí a Puerto Seymour?'].map(function(t){ return '<button>' + esc(t) + '</button>'; }).join('') + '</div>';
    if (S.pensando) h += '<div class="escribe"><i></i><i></i><i></i></div>';
    var c = $('#msgs'); c.innerHTML = h; c.scrollTop = c.scrollHeight;
    $('#est').textContent = S.pensando ? 'escribiendo…' : 'en línea';
    $('#env').disabled = S.pensando;
    if (!S.pensando) { try { localStorage.setItem('aa_bot', JSON.stringify(S)); } catch (e) { } }
    if (S.llamada) revisarLlamada();
  }
  function enviar(texto, ubi){
    if (S.pensando) return;
    if (!ubi && !texto.trim()) return;
    S.msgs.push(ubi ? { de: 'cliente', ubi: ubi, texto: '[Ubicación compartida por WhatsApp: ' + ubi.nombre + ' (' + ubi.lat + ', ' + ubi.lng + ')]', t: Date.now() }
                    : { de: 'cliente', texto: texto.trim(), t: Date.now() });
    pintarChat();
    S.pensando = true; pintarChat();
    if (calificacion()) { S.pensando = false; pintarChat(); return; }
    iaLista.then(function(){ S.pensando = false; responder(); });
  }
  function mostrarSinIA(){
    S.msgs.push({ de: 'robot', texto: 'En este momento no podemos responderte. Intenta de nuevo en unos minutos, por favor.', t: Date.now() });
    S.pensando = false; pintarChat();
  }

  // ---------- Mapa: NUESTRO paquete de lugares + rutas por calle (OSRM), con la misma respuesta que daba el mapa del simulador ----------
  function norm(t){ return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function kmE(a, b, c, d){ var r = Math.PI / 180, x = Math.pow(Math.sin((c - a) * r / 2), 2) + Math.cos(a * r) * Math.cos(c * r) * Math.pow(Math.sin((d - b) * r / 2), 2); return 2 * 6371 * Math.asin(Math.sqrt(x)); }
  // Buscador: NUESTRO motor (motor-lugares.js) sobre el paquete de lugares + los lugares conocidos del simulador aprobado;
  // si no encuentra nada, prueba el buscador público (el mismo que usa el panel).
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
// if (typeof module !== 'undefined') module.exports = MotorLugares;

  var CONOCIDOS = DIST.g.map(function(x){ return [x[0], x[1], x[2], 'conocido', '', 'Guayaquil']; });
  var cacheL = {};
  function archivo(letra){ if (!cacheL[letra]) cacheL[letra] = fetch('../mapas/paquetes/ec/' + letra + '.json').then(function(r){ return r.ok ? r.json() : []; }, function(){ return []; }); return cacheL[letra]; }
  function nominatim(texto){
    var ctl = new AbortController(); setTimeout(function(){ ctl.abort(); }, 5000);
    return fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=4&countrycodes=ec&accept-language=es&viewbox=-80.15,-1.85,-79.75,-2.35&q=' + encodeURIComponent(texto), { signal: ctl.signal })
      .then(function(r){ return r.json(); }).then(function(j){ return j.map(function(x){ var pt = String(x.display_name || '').split(','); return { nombre: pt[0].trim(), detalle: pt.slice(1, 3).join(',').trim(), lat: +x.lat, lng: +x.lon }; }); }, function(){ return []; });
  }
  function buscar(texto){
    var pl = MotorLugares.planes(texto), k = 0;
    function intento(){
      if (k >= pl.length) return nominatim(texto);
      var q = pl[k++], letra = MotorLugares.clave(q, 2);
      return (letra ? archivo(letra) : Promise.resolve([])).then(function(filas){
        var r = MotorLugares.buscarEn(CONOCIDOS.concat(filas), q, null, 5);
        return r.length ? r : intento();
      });
    }
    return intento();
  }
  function punto(t){
    var m = String(t).match(/^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/);
    if (m) return Promise.resolve({ nombre: 'tu ubicación', lat: +m[1], lng: +m[2] });
    var i = ubicar(t);   // primero los lugares conocidos del simulador aprobado
    if (i >= 0) return Promise.resolve({ nombre: DIST.g[i][0], lat: DIST.g[i][1], lng: DIST.g[i][2], idx: i,
      aprox: /\betapa\b/i.test(t) && quitarTildes(DIST.g[i][0]).indexOf('etapa') < 0 });   // la etapa no está en el mapa: se pregunta antes (dueño 10-dic-2026)
    return buscar(t).then(function(l){
      if (l[0]) return l[0];
      // no la encontró completa (dueño 10-dic-2026: "Isla Mocolí etapa A…, Pacífica"): se prueba por partes, para ubicar al menos el sector
      var partes = String(t).split(/[,;·]|\b(?:manzana|mz|villa|solar|etapa|bloque|piso|casa|calle|frente|junto|cerca)\b/i).map(function(x){ return x.trim(); }).filter(function(x){ return x.length > 3; });
      var probar = function(k){
        if (k >= partes.length) return null;
        var j = ubicar(partes[k]); if (j >= 0) return { nombre: DIST.g[j][0], lat: DIST.g[j][1], lng: DIST.g[j][2], idx: j, aprox: true };
        return buscar(partes[k]).then(function(l2){ return l2[0] ? Object.assign({ aprox: true }, l2[0]) : probar(k + 1); }, function(){ return probar(k + 1); });
      };
      return probar(0);
    });
  }
  function consultarMapa(params){
    var q = new URLSearchParams(params);
    if (q.has('buscar')) return buscar(q.get('buscar')).then(function(l){ return { lugares: l.map(function(x){ return { nombre: x.nombre + (x.detalle ? ' (' + x.detalle + ')' : ''), lat: x.lat, lng: x.lng }; }) }; });
    return Promise.all([punto(q.get('o') || ''), punto(q.get('d') || '')]).then(function(p){
      var o = p[0], d = p[1];
      if (!o || !d) return { error: 'no_encontrado', origen: o, destino: d };
      if (o.idx != null && d.idx != null && kmPorCalle(o.idx, d.idx) != null) { var k0 = kmPorCalle(o.idx, d.idx); return { origen: o, destino: d, km: k0, valor: dinero(tarifaEstimadaC(k0)), valorC: tarifaEstimadaC(k0) }; }
      return fetch('https://router.project-osrm.org/route/v1/driving/' + o.lng + ',' + o.lat + ';' + d.lng + ',' + d.lat + '?overview=false').then(function(r){ return r.json(); })
        .then(function(j){ return j.routes[0].distance / 1000; }, function(){ return kmE(o.lat, o.lng, d.lat, d.lng) * 1.3; })
        .then(function(km){ return { origen: o, destino: d, km: km, valor: dinero(tarifaEstimadaC(km)), valorC: tarifaEstimadaC(km) }; });
    });
  }

  // ---------- Botones de la página ----------
  var txt = $('#txt');
  function ajustar(){ txt.style.height = 'auto'; txt.style.height = Math.min(120, txt.scrollHeight) + 'px'; }
  $('#env').onclick = function(){ var t = txt.value; txt.value = ''; ajustar(); enviar(t); };
  txt.addEventListener('keydown', function(e){ if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#env').click(); } });
  txt.addEventListener('input', ajustar);
  $('#msgs').addEventListener('click', function(e){ var st = e.target.closest('.estrellas button'); if (st) { enviar('★★★★★'.slice(0, +st.dataset.n)); return; } var b = e.target.closest('.chips button'); if (b) enviar(b.textContent); });
  $('#ll-ubi').onclick = function(){   // dueño 10-dic-2026: en la llamada también se puede mandar la ubicación con un toque
    var b = this;
    function avisar(f){ cola = cola.then(function(){ return S.llamada ? hablar(f) : null; }); }
    if (!navigator.geolocation) { avisar('Tu teléfono no permite compartir la ubicación. ¿Me dices la dirección, por favor?'); return; }
    b.disabled = true; b.textContent = 'Buscando tu ubicación…';
    navigator.geolocation.getCurrentPosition(function(p){
      b.disabled = false; b.textContent = '📍 Ubicación enviada';
      var ubi = { nombre: 'Ubicación compartida', lat: Math.round(p.coords.latitude * 1e5) / 1e5, lng: Math.round(p.coords.longitude * 1e5) / 1e5 };
      if (LL.hablando && LL.contenido) interrumpir();
      (function intentar(n){
        if (!S.llamada) return;
        if (S.pensando && n < 40) { setTimeout(function(){ intentar(n + 1); }, 500); return; }
        LL.rellenoDicho = false; rellenoYa(); enviar('', ubi);
      })(0);
    }, function(){
      b.disabled = false; b.textContent = '📍 Compartir mi ubicación';
      avisar('No pude obtener tu ubicación. Revisa que el permiso de ubicación esté activado o dime la dirección, por favor.');
    }, { enableHighAccuracy: true, timeout: 10000 });
  };
  $('#ub').onclick = function(){
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(function(p){
      var la = Math.round(p.coords.latitude * 1e5) / 1e5, lo = Math.round(p.coords.longitude * 1e5) / 1e5;
      enviar('', { nombre: 'Ubicación compartida', lat: la, lng: lo });
    }, function(){ }, { enableHighAccuracy: true, timeout: 10000 });
  };
  $('#sim').addEventListener('click', function(ev){
    var b = ev.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'visto') { (S.reportes || []).forEach(function(r){ r.visto = true; }); S.ultimaFalla = null; pintarPanel(); return; }
    var c = S.carreras[+b.dataset.i]; if (!c) return;
    if (b.dataset.a === 'hora') { c.estado = 'buscando'; S.msgs.push({ de: 'auto', t: Date.now(), texto: 'Es la hora de tu carrera programada: *estamos buscando la unidad más cercana* a tu ubicación.' }); pintarPanel(); pintarChat(); return; }
    if (b.dataset.a === 'acepta') {
      c.estado = 'aceptada'; c.cond = CONDUCTORES[Math.floor(Math.random() * CONDUCTORES.length)];
      var min = 3 + Math.floor(Math.random() * 6);
      S.msgs.push({ de: 'auto', t: Date.now(), texto: '*AutoAmigo está en camino*\nUnidad *' + c.cond[0] + '* · ' + c.cond[1] + '\nPlaca *' + c.cond[2] + '* · ' + c.cond[3] + '\nLlega en unos *' + min + ' minutos*.' });
    } else if (b.dataset.a === 'llego') {
      c.llego = true;
      S.msgs.push({ de: 'auto', t: Date.now(), texto: AVISO_LLEGO(c) });
    } else if (b.dataset.a === 'viaje') {
      c.estado = 'viaje';
      S.msgs.push({ de: 'auto', t: Date.now(), texto: AVISO_VIAJE });
    } else if (b.dataset.a === 'fin') {
      c.estado = 'fin'; c.totalC = Math.max(250, 50 + (4 + Math.floor(Math.random() * 14)) * 25);
      S.msgs.push({ de: 'auto', t: Date.now(), texto: 'Gracias por viajar con AutoAmigo 🙌\nTotal de tu carrera: *' + dinero(c.totalC) + '*\n¡Que tengas un excelente día!' });
      S.msgs.push({ de: 'auto', t: Date.now() + 1, estrellas: true, texto: AVISO_CALIFICA }); S.califica = { numero: c.numero };
    }
    pintarPanel(); pintarChat();
  });
  $('#llamar').onclick = function(){ iniciarLlamada(); };
  $('#ll-colgar').onclick = function(){ colgar('colgaste.'); };
  $('#ll-hablar').onclick = function(){ hablarDictado(); };
  $('#nueva').onclick = function(){ if (S.pensando) return; S = { msgs: [], carreras: [], numero: 30214, pensando: false, pendiente: null, turno: {}, d: {}, ej: escogerEjemplos(), perfil: S.perfil, reportes: [], ejemplos: S.ejemplos || [] }; pintarChat(); pintarPanel(); };

  // =====================================================================================================
  // LO REAL del bot publicado (4-dic-2026): ficha del cliente, carrera de verdad en Firebase, avisos reales,
  // cancelar de verdad, y la llamada por internet con la voz aprobada (siempre igual) y que se deja interrumpir.
  // (Se agrega al final del bot aprobado; usa sus mismas piezas: S, HERRAMIENTAS, punto, pintarChat, avisos aprobados…)
  // =====================================================================================================

  // ---------- Cuenta del cliente: nombre, celular y clave (pedido del dueño 6-dic-2026) ----------
  // La primera vez crea su clave (y la confirma). En ese dispositivo queda abierta. En otro dispositivo, ese número pide la clave.
  var fModo = 'nueva';
  function modoFicha(m, aviso){
    fModo = m; var nueva = m === 'nueva';
    $('#f-titulo').textContent = nueva ? 'Bienvenido/a a AutoAmigo' : 'Ingresa a tu cuenta';
    $('#f-texto').textContent = nueva ? 'Para enviarte una unidad necesitamos tu nombre, tu número de celular y una clave. Solo te los pedimos esta vez.' : 'Este número ya tiene una cuenta en AutoAmigo. Escribe tu clave para entrar.';
    $('#f-nombre-l').hidden = !nueva; $('#f-clave2-l').hidden = !nueva;
    $('#f-clave-t').textContent = nueva ? 'Crea una clave' : 'Tu clave';
    $('#f-clave').setAttribute('autocomplete', nueva ? 'new-password' : 'current-password');
    fError(aviso || '');
  }
  function fError(t){ $('#f-error').textContent = t; $('#f-error').hidden = !t; }
  function revisarFicha(){
    var p = S.perfil || {}, f = $('#ficha');
    if (p.nombre && p.tel && p.token) { f.hidden = true; return; }
    $('#f-nombre').value = p.nombre || ''; $('#f-tel').value = p.tel || ''; $('#f-clave').value = ''; $('#f-clave2').value = '';
    if (f.hidden) modoFicha('nueva'); f.hidden = false;
  }
  $('#f-cambiar').addEventListener('click', function(e){ e.preventDefault(); $('#f-tel').value = ''; modoFicha('nueva'); $('#f-tel').focus(); });
  $('#ficha-f').addEventListener('submit', function(e){
    e.preventDefault();
    var n = $('#f-nombre').value.trim().replace(/\s+/g, ' '), t = $('#f-tel').value.replace(/[^\d+]/g, ''), c = $('#f-clave').value, c2 = $('#f-clave2').value;
    if (!/^\+?\d{9,15}$/.test(t)) return fError('Escribe tu número de celular completo, por ejemplo 0991234567.');
    if (fModo === 'nueva' && !n) return fError('Escribe tu nombre.');
    if (c.length < 4) return fError('La clave debe tener al menos 4 caracteres.');
    if (fModo === 'nueva' && c !== c2) return fError('Las claves no coinciden. Escríbelas otra vez.');
    fError(''); $('#f-boton').disabled = true;
    iaLista.then(function(){
      return fModo === 'nueva' ? servidor('/bot/cuenta', { telefono: t, nombre: n, clave: c }) : servidor('/bot/entrar', { telefono: t, clave: c });
    }).then(function(j){
      $('#f-boton').disabled = false;
      if (j && j.ok) {
        S.perfil = Object.assign({}, S.perfil || {}, { nombre: j.nombre || n, tel: t, token: j.token });
        $('#f-clave').value = ''; $('#f-clave2').value = '';
        revisarFicha(); pintarChat(); traerHistorial(); return;
      }
      var e2 = j && j.error;
      if (e2 === 'existe') { modoFicha('entrar', 'Este número ya tiene una cuenta. Escribe tu clave para entrar.'); $('#f-clave').value = ''; return; }
      if (e2 === 'nueva') { modoFicha('nueva', 'Este número todavía no tiene cuenta. Crea tu clave.'); return; }
      fError(e2 === 'clave' && fModo === 'entrar' ? 'La clave no es correcta.' : e2 === 'intentos' ? 'Demasiados intentos. Espera 15 minutos y vuelve a intentar.' :
        e2 === 'limite' ? 'Demasiados intentos. Espera un momento y vuelve a intentar.' : 'No pudimos conectarnos. Intenta otra vez en un momento.');
    }, function(){ $('#f-boton').disabled = false; fError('No pudimos conectarnos. Intenta otra vez en un momento.'); });
  });
  function cuentaDatos(){ var p = S.perfil || {}; return { cuenta: p.tel || '', token: p.token || '' }; }
  function cuentaVencida(){ S.perfil = Object.assign({}, S.perfil || {}, { token: null }); revisarFicha(); }

  // ---------- Todas las carreras de ese número que están en el sistema (app, panel, llamada, bot) ----------
  S.panel = [];
  var NOMBRE_EST_PANEL = { pendiente: 'buscando conductor', aceptada: 'conductor en camino', ejecucion: 'en viaje', finalizada: 'finalizada', cancelada: 'cancelada' };
  var FUENTE = { app: 'app del cliente', bot: 'este chat', llamada: 'llamada', panel: 'la central' };
  function traerHistorial(){
    if (!SRV || !(S.perfil || {}).token) return Promise.resolve();
    return servidor('/bot/historial', cuentaDatos()).then(function(j){
      if (j && j.ok) S.panel = j.carreras || []; else if (j && j.error === 'cuenta') cuentaVencida();
    }, function(){ });
  }
  function horaCorta(ms){ var d = new Date(ms - 5 * 3600e3); return d.toISOString().slice(5, 10).split('-').reverse().join('/') + ' ' + d.toISOString().slice(11, 16); }
  function textoPanel(){
    var l = S.panel || []; if (!l.length) return '';
    return ' CARRERAS DE ESTE NÚMERO EN EL SISTEMA (todas: app del cliente, la central, llamadas y este chat; últimos 7 días; ESTA LISTA ES LA VERDAD y manda sobre lo anterior): ' + l.map(function(c){
      var k = c.conductor || {};
      return '#' + c.numero + ' ' + (c.origen || '') + (c.destino ? ' → ' + c.destino : '') + ', ' + (NOMBRE_EST_PANEL[c.estado] || c.estado) +
        (k.unidad ? ', Unidad ' + k.unidad + (k.nombre ? ' (' + k.nombre + ')' : '') + (k.placa ? ', placa ' + k.placa : '') + (k.vehiculo ? ', carro ' + k.vehiculo : '') : '') +
        // Dueño 12-dic-2026: dónde va el conductor y cuánto le falta, del GPS real (zona aproximada)
        (c.estado === 'aceptada' && c.avisos && c.avisos.llego ? ', EL CONDUCTOR YA LLEGÓ y está esperando en la recogida' :
          (typeof k.lat === 'number' ? ', ahora va por la zona de ' + (cercaDe(k.lat, k.lng) || 'la ciudad') : '') +
          (k.minutos ? (c.estado === 'aceptada' ? ', llega a la recogida en unos ' + k.minutos + ' min' : ', le faltan unos ' + k.minutos + ' min para llegar al destino') : '')) +
        (c.totalC ? ', total ' + dinero(c.totalC) : '') + (c.cliente ? ', a nombre de ' + c.cliente : '') +
        ', pedida por ' + (FUENTE[c.fuente] || c.fuente) + ' el ' + horaCorta(c.creada || Date.now());
    }).join('; ') + '. Puedes responder sobre cualquiera de ellas; las que dicen "buscando conductor" se pueden cancelar con cancelar_carrera usando su número. Si el cliente pregunta por su conductor, dale todos sus datos: unidad, nombre, placa y carro (dueño 12-dic-2026); nunca des el número de teléfono del conductor. Si pregunta por dónde viene o cuánto le falta, usa SOLO la zona y los minutos de esta lista; NUNCA inventes una zona, una calle ni un tiempo: si no están en la lista, di que en este momento no tienes la ubicación de la unidad.';
  }
  setInterval(function(){ if (!document.hidden) traerHistorial(); }, 20000);
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) traerHistorial(); });
  iaLista.then(traerHistorial);

  // ---------- Hora de una carrera programada (la IA la da en formato fijo, hora de Ecuador) ----------
  var RESr = HERRAMIENTAS.filter(function(h){ return h.name === 'mostrar_resumen'; })[0], resReal = RESr.execute;
  RESr.inputSchema.properties.programada_iso = { type: 'string', description: 'Solo si es programada: la misma fecha y hora en formato AAAA-MM-DDTHH:MM (hora de Ecuador; la fecha de hoy está en HOY ES).' };
  RESr.execute = function(i){ var r = resReal(i); if (S.pendiente) S.pendiente.programadaIso = String(i.programada_iso || ''); return r; };

  // ---------- Crear la carrera DE VERDAD (la ve el panel y les suena a los conductores) ----------
  function servidor(ruta, cuerpo){
    return fetch(SRV + ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }).then(function(r){ return r.json(); });
  }
  // Dueño 11-dic-2026: "Puerto Azul… le dije que sí y después me dijo que no encuentra la dirección". La recogida se busca en el mapa
  // apenas se arma el resumen: si no aparece, el robot pregunta el sector ANTES del resumen; si aparece, al decir "sí" ya está lista (sin espera).
  var resMapa = RESr.execute;
  RESr.execute = function(i){
    var r = resMapa(i), p = S.pendiente;
    if (!p || p.gps || !p.recogida) return r;
    var origen = p.recogida, pr = punto(origen).then(function(x){ return x; }, function(){ return null; });
    p.ptOrigen = origen; p.ptPromesa = pr;
    var tope = new Promise(function(ok){ setTimeout(function(){ ok('tarde'); }, 8000); });
    return Promise.race([pr, tope]).then(function(x){
      if ((x === null || (x && x.aprox)) && S.pendiente === p) {   // no la encontró, o solo encontró un pedazo (ej. "Afuera" → un lugar llamado "Bambe Afuera")
        // Dueño 11-dic-2026: "si ubicó el sector principal, que la envíe y en la referencia ponga lo demás". Si el cliente ya dijo
        // un sector que sí está en el mapa (ej. "Puerto Azul" y después "afuera, en la garita"), la recogida es ese sector y lo otro va de referencia.
        var dest = p.destino ? ubicar(p.destino) : -1, cli = S.msgs.filter(function(m){ return m.de === 'cliente' && !m.ubi; }).slice(-8).reverse();
        for (var k = 0; k < cli.length; k++) {
          var j = ubicar(cli[k].texto);
          if (j >= 0 && x && x.idx === j) { p.aproxOk = true; return r; }   // ya es ese mismo sector (Isla Mocolí con una etapa que no está): la etapa va de referencia sin preguntar (dueño 11-dic-2026)
          if (j >= 0 && j !== dest) {
            var sector = DIST.g[j][0];
            p.referencia = [origen, p.referencia].filter(function(z){ return z && quitarTildes(z).indexOf(quitarTildes(sector)) < 0; }).filter(function(z, n, a){ return a.indexOf(z) === n; }).join(' · ');
            p.recogida = sector; p.ptOrigen = sector; p.ptPromesa = Promise.resolve({ nombre: sector, lat: DIST.g[j][1], lng: DIST.g[j][2], idx: j });
            return r;
          }
        }
        if (x && quitarTildes(origen).indexOf(quitarTildes(x.nombre)) >= 0) { p.aproxOk = true; return r; }   // el sector que dijo sí está: lo demás va de referencia
        // si solo encontró un pedazo que no es lo que dijo (ej. "Afuera" → "Bambe Afuera"), se pregunta el sector ANTES del resumen
        S.pendiente = null; S.turno.resumen = false; S.turno.sinMapa = origen;
        throw new Error('No encuentro "' + origen + '" en el mapa. NO muestres el resumen todavía: pregúntale al cliente el sector, urbanización o una calle principal de la recogida (y si está en una garita, portón o entrada, eso va como referencia).');
      }
      return r;
    });
  };
  // Dueño 11-dic-2026: (1) si ya tiene una carrera activa y pide otra, el sistema obliga a preguntar "¿para ti o para otra persona?"
  // antes del resumen; (2) si el lugar de recogida tiene varios con el mismo nombre (4 "Nelson Market"), se pregunta cuál, por su zona.
  var resActiva = RESr.execute;
  RESr.execute = function(i){
    var act = activas(), desde = S.llamada ? (S.inicioLlamada || 0) : Math.max(0, S.msgs.length - 12);
    var reciente = S.msgs.slice(desde), yaPregunto = reciente.some(function(m){ return m.de === 'robot' && /para ti o para otra persona|para otra persona/i.test(m.texto); })
      || reciente.some(function(m){ return m.de === 'cliente' && /para (mi|mí)\b|para otra persona|es para/i.test(m.texto); });
    if (act.length && !(i && i.pasajero) && !yaPregunto && !(i && i.carreras)) {
      var lista = act.slice(0, 3).map(function(c){ return 'de ' + corto(c.origen) + (c.destino ? ', Destino: ' + corto(c.destino) : ''); });
      throw new Error('El cliente YA tiene ' + (act.length === 1 ? 'una carrera activa ' + lista[0] : act.length + ' carreras activas') + '. NO muestres el resumen todavía: pregúntale corto, sin número ni código: "' +
        (act.length === 1 ? 'Ya tienes una carrera activa ' + lista[0] + '.' : 'Ya tienes ' + act.length + ' carreras activas.') + ' ¿Esta nueva es para ti o para otra persona?"');
    }
    return resActiva(i);
  };
  function cercaDe(lat, lng){   // la zona conocida más cercana (para nombrar lugares sin sector)
    var mejor = null, md = 1e9;
    DIST.g.forEach(function(g){ var d = kmE(lat, lng, g[1], g[2]); if (d < md) { md = d; mejor = g[0]; } });
    return mejor;
  }
  function variosIguales(origen){   // ¿hay varios lugares con ese nombre en sitios distintos?
    if (ubicar(origen) >= 0) return Promise.resolve(null);
    return buscar(origen).then(function(l){
      l = (l || []).filter(function(x){ return x && typeof x.lat === 'number'; });
      if (l.length < 2) return null;
      var pedido = MotorLugares.norm(origen).split(' ');
      var nucleo = MotorLugares.norm(l[0].nombre).split(' ').filter(function(w){ return w.length > 2 && pedido.indexOf(w) >= 0; }).join(' ');
      if (!nucleo) return null;
      var mismos = l.filter(function(x){ return MotorLugares.norm(x.nombre).indexOf(nucleo) >= 0; }), distintos = [];
      mismos.forEach(function(x){ if (!distintos.some(function(y){ return kmE(x.lat, x.lng, y.lat, y.lng) < 1.5; })) distintos.push(x); });
      if (distintos.length < 2) return null;
      var cli = MotorLugares.norm(origen + ' ' + S.msgs.slice(S.llamada ? (S.inicioLlamada || 0) : -6).filter(function(m){ return m.de === 'cliente'; }).map(function(m){ return m.texto; }).join(' '));
      var zonas = distintos.map(function(x){
        var extra = MotorLugares.norm(x.nombre).replace(nucleo, '').trim();
        // zona corta: lo que dice el nombre ("… Ciudad Celeste"), o el sector del detalle (sin avenidas ni ciudades), o "cerca de" la zona conocida más cercana
        var sector = String(x.detalle || '').split(',').map(function(w){ return w.replace(/^Cdla\.?\s*|^Urb\.?\s*/i, '').trim(); })
          .filter(function(w){ return w && !/^(avenida|av\.?|calle|v[ií]a|carretera|autopista|km)\b/i.test(w) && !/^(guayaquil|samborond[oó]n|daule|dur[aá]n|ecuador|guayas)$/i.test(w); })[0];
        var z = extra ? x.nombre.split(' ').slice(nucleo.split(' ').length).join(' ') : (sector || 'cerca de ' + cercaDe(x.lat, x.lng));
        return { x: x, zona: String(z).trim() };
      }).filter(function(z, k, a){ return a.findIndex(function(y){ return y.zona === z.zona; }) === k; });
      if (zonas.length < 2) return null;
      var elegido = zonas.filter(function(z){
        var w = MotorLugares.norm(z.zona.replace(/^cerca de /i, ''));
        var calle = MotorLugares.norm(String(z.x.detalle || '').split(',')[0].replace(/^(avenida|av\.?|calle|v[ií]a)\s+/i, ''));   // "Nelson Market de vía Samborondón" = el de la Avenida Samborondón
        return (w && cli.indexOf(w) >= 0) || (calle.length > 5 && cli.indexOf(calle) >= 0);
      });
      if (elegido.length === 1) return { uno: elegido[0].x };
      return { varios: zonas.slice(0, 4) };
    }, function(){ return null; });
  }
  var resUnico = RESr.execute;
  RESr.execute = function(i){
    var r = resUnico(i), p = S.pendiente;
    if (!p || p.gps || !p.recogida) return r;
    var origen = p.recogida;
    return Promise.resolve(r).then(function(rr){
      return variosIguales(origen).then(function(v){
        if (v && v.uno && S.pendiente === p) { p.ptOrigen = p.recogida; p.ptPromesa = Promise.resolve(v.uno); }
        if (v && v.varios && S.pendiente === p) {
          S.pendiente = null; S.turno.resumen = false;
          var nombre = String(origen).split(/[,(]/)[0].trim();
          throw new Error('Hay varios "' + nombre + '" en el mapa. NO muestres el resumen todavía: pregúntale corto cuál, por su zona: "¿De cuál ' + nombre + ': ' +
            v.varios.map(function(z){ return 'el de ' + z.zona; }).join(', ').replace(/, ([^,]*)$/, ' o $1') + '?". Cuando conteste, pon en la recogida el nombre con la zona (ej. "' + nombre + ' ' + v.varios[0].zona + '").');
        }
        return rr;
      });
    });
  };
  function crearEnServidor(c, p){
    var ex = p.extras || {}, ubi = c.gps;
    return Promise.all([ubi ? Promise.resolve({ lat: ubi.lat, lng: ubi.lng }) : (p.ptPromesa && p.ptOrigen === c.origen ? p.ptPromesa.then(function(x){ return x || punto(c.origen); }) : punto(c.origen)), c.destino ? punto(c.destino) : Promise.resolve(null)]).then(function(pt){
      var o = pt[0], d = pt[1];
      if (!o || typeof o.lat !== 'number') throw new Error('no se pudo ubicar la recogida en el mapa');
      var resto = '';
      if (o.aprox) {   // solo se encontró el sector (dueño 10-dic-2026: "Isla Mocolí etapa Pacífica")
        var on = quitarTildes(c.origen), k = on.indexOf(quitarTildes(o.nombre));
        resto = (k >= 0 ? (c.origen.slice(0, k) + ' ' + c.origen.slice(k + o.nombre.length)) : c.origen).replace(/\s+/g, ' ').replace(/^[\s,.;-]+|[\s,.;-]+$/g, '');
        if (k >= 0) p.aproxOk = true;   // dueño 11-dic-2026: encontró el sector que dijo el cliente (Isla Mocolí): la etapa que no está va de referencia, sin preguntar
        if (!p.aproxOk) { p.aproxPregunta = { nombre: o.nombre, resto: resto }; throw new Error('APROX|' + o.nombre + '|' + resto); }
      }
      var km = c.km || (d && typeof d.lat === 'number' ? kmE(o.lat, o.lng, d.lat, d.lng) * 1.3 : null);
      var prog = p.programadaIso && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(p.programadaIso) ? Date.parse(p.programadaIso + ':00-05:00') : null;
      return servidor('/bot/carrera', Object.assign(cuentaDatos(), {
        cliente: c.pasajero ? String(c.pasajero).replace(/[\d+()\s-]{7,}/g, ' ').trim() : (S.perfil || {}).nombre || '',
        telefono: (c.pasajero && p.pasajeroTel) || (S.perfil || {}).tel || '', via: S.llamada ? 'llamada' : 'bot',
        recogida: { dir: c.origen, lat: o.lat, lng: o.lng },
        referencia: [resto, c.referencia, c.notaConductor].filter(Boolean).join(' · '),
        destino: c.destino ? { dir: c.destino, lat: d && d.lat, lng: d && d.lng } : null, km: km,
        mascotas: ex.mascotas || (ex.mascota ? 1 : 0), cocheSilla: !!ex.coche, equipaje: !!ex.equipaje, pasajeros: ex.pasajeros || 0,
        notas: c.pasajero ? 'Viaja ' + c.pasajero + ' · pedida por ' + ((S.perfil || {}).nombre || '') + ' ' + ((S.perfil || {}).tel || '') : '', programadaPara: prog
      }));
    }).then(function(j){
      if (j && j.error === 'cuenta') { cuentaVencida(); throw new Error('El cliente debe ingresar con su número y su clave en la ventana que se abrió; luego que vuelva a confirmar.'); }
      if (!j || !j.ok) throw new Error(j && j.error === 'limite' ? 'demasiados pedidos seguidos' : (j && j.error) || 'sin respuesta del sistema');
      setTimeout(traerHistorial, 1500);
      return j;
    });
  }
  var CREr = HERRAMIENTAS.filter(function(h){ return h.name === 'crear_carrera'; })[0], creReal = CREr.execute;
  CREr.execute = function(i){
    if (!(S.perfil || {}).token) { revisarFicha(); throw new Error('El cliente todavía no ingresó con su número y su clave: pídele que lo haga en la ventana que se abrió y que vuelva a confirmar.'); }
    var p = S.pendiente, r = creReal(i), c = S.carreras[0];
    if (!c || !p) return r;
    S.ultimosNumeros = [];
    return crearEnServidor(c, p).then(function(j){
      c.id = j.id; c.codigo = j.codigo; c.numero = j.numero; if (j.tarifaEstimadaC) c.estimadoC = j.tarifaEstimadaC;
      S.ultimosNumeros.push(j.numero);
      var faltan = Math.min(Math.max(+p.cantidad || 1, 1), 10) - 1, cadena = Promise.resolve();
      for (var k = 0; k < faltan; k++) cadena = cadena.then(function(){
        var o = Object.assign({}, c, { id: null, codigo: null, cond: null });
        return crearEnServidor(o, p).then(function(j2){ o.id = j2.id; o.codigo = j2.codigo; o.numero = j2.numero; S.carreras.unshift(o); S.ultimosNumeros.push(j2.numero); }, function(){ });
      });
      return cadena.then(function(){ pintarChat(); return Object.assign({}, r, { numero: j.numero, numeros: S.ultimosNumeros.slice() }); });
    }, function(e){
      S.carreras.shift(); S.pendiente = p; S.recienCreada = false; S.ultimaCreada = null;
      throw new Error('La carrera NO se envió (' + (e && e.message || e) + '). Dile al cliente con amabilidad que hubo un problema y que confirme de nuevo en un momento.');
    });
  };

  // Respaldo cuando el cerebro no devuelve nada: nunca silencio (dueño 6-dic-2026)
  function respuestaDeRespaldo(){
    var u = (S.msgs.filter(function(m){ return m.de === 'cliente'; }).slice(-1)[0] || {}).texto || '';
    if (/gracias|chao|chau|adi[oó]s|hasta luego|nos vemos|vuelvo a llamar|volver[eé] a llamar|te llamo|bendiciones/i.test(u)) return 'Gracias por confiar en AutoAmigo, que tengas un excelente día.';
    return '¿Te puedo ayudar con algo más?';
  }
  // ---------- Varias carreras a la vez (pedido del dueño 5-dic-2026) ----------
  function activas(){ return S.carreras.filter(function(c){ return ['buscando', 'aceptada', 'viaje', 'programada'].indexOf(c.estado) >= 0; }); }
  var NOMBRE_ESTADO = { buscando: 'buscando conductor', aceptada: 'conductor en camino', viaje: 'en viaje', programada: 'programada' };
  function breve(c){ return '#' + c.numero + ' ' + corto(c.origen) + (c.destino ? ' → ' + corto(c.destino) : '') + ' (' + (NOMBRE_ESTADO[c.estado] || c.estado) + ')'; }
  function listaActivas(){ var a = activas(); return a.length === 1 ? 'la carrera ' + breve(a[0]) : a.length + ' carreras activas: ' + a.map(breve).join('; '); }
  var carreraActivaAprobada = carreraActiva;
  carreraActiva = function(){ if (S.elegida) { var e = S.carreras.filter(function(c){ return c.numero === S.elegida; })[0]; if (e) return e; } return carreraActivaAprobada(); };
  ['cambiar_destino', 'avisar_conductor'].forEach(function(n){
    var h = HERRAMIENTAS.filter(function(x){ return x.name === n; })[0]; if (!h) return;
    h.inputSchema.properties = h.inputSchema.properties || {};
    h.inputSchema.properties.numero = { type: 'number', description: 'Número de la carrera, si el cliente tiene varias.' };
    var orig = h.execute;
    h.execute = function(i){
      var a = activas().filter(function(c){ return c.estado !== 'programada'; });
      if (!i.numero && a.length > 1) throw new Error('El cliente tiene varias carreras: ' + a.map(breve).join('; ') + '. Pregúntale para cuál es y vuelve a usar la herramienta con "numero".');
      S.elegida = i.numero ? +i.numero : null;
      try { return orig(i); } finally { S.elegida = null; }
    };
  });
  RESr.inputSchema.properties.cantidad = { type: 'number', description: 'Cuántas unidades a la MISMA dirección (por ejemplo un grupo grande). Máximo 10. Normalmente 1.' };
  RESr.inputSchema.properties.pasajero_tel = { type: 'string', description: 'Solo si viaja otra persona: su número de celular.' };
  var resVarias = RESr.execute;
  RESr.execute = function(i){ var r = resVarias(i); if (S.pendiente) { S.pendiente.cantidad = Math.min(Math.max(+i.cantidad || 1, 1), 10); S.pendiente.pasajeroTel = String(i.pasajero_tel || '').replace(/[^\d+]/g, ''); } return r; };
  var trVarias = textoResumen;
  textoResumen = function(p){
    var t = trVarias(p);
    if (p.pasajeroTel && t.indexOf(p.pasajeroTel) < 0) t = t.replace(/(\*Pasajero:\*[^\n]*)/, '$1 · ' + p.pasajeroTel);
    if (p.cantidad > 1) t = t.replace('\n¿Está todo bien', '\n*Unidades:* ' + p.cantidad + ' (a la misma dirección)\n¿Está todo bien');
    return t;
  };
  var mcVarias = mensajeCreada;
  mensajeCreada = function(){
    var n = S.ultimosNumeros || [];
    if (n.length > 1) return '*Tus ' + n.length + ' carreras ya fueron enviadas* (' + n.map(function(x){ return '#' + x; }).join(', ') + ') y estamos buscando las unidades más cercanas a tu ubicación.';
    return mcVarias();
  };

  // ---------- Varias carreras a direcciones distintas en un solo pedido (pedido del dueño 5-dic-2026) ----------
  HERRAMIENTAS.push({ name: 'mostrar_varias',
    description: 'Guarda VARIAS carreras a direcciones distintas que el cliente envió en un solo mensaje (por ejemplo una empresa). La página arma el resumen de todas y, si el cliente responde Sí, las envía todas juntas. Úsala en vez de mostrar_resumen cuando son 2 o más carreras distintas. Sin "carreras" muestra toda la LISTA DEL PEDIDO GRANDE guardada.',
    inputSchema: { type: 'object', properties: { carreras: { type: 'array', maxItems: 30, items: { type: 'object', properties: {
      recogida: { type: 'string' }, referencia: { type: 'string' }, destino: { type: 'string', description: 'Vacío si no tiene destino (taxímetro).' },
      pasajero: { type: 'string', description: 'Nombre de quien viaja, si no es el cliente.' }, pasajero_tel: { type: 'string', description: 'Celular de quien viaja, si no es el cliente.' } }, required: ['recogida'] } } } },
    execute: function(i){
      if ((!i.carreras || !i.carreras.length) && S.listaLote.length) i = { carreras: S.listaLote.map(function(x){ return { recogida: x.recogida, referencia: x.referencia, destino: x.destino, pasajero: x.pasajero, pasajero_tel: x.pasajeroTel }; }) };
      var l = (i.carreras || []).slice(0, 30).map(function(x){ return { recogida: String(x.recogida || '').trim(), referencia: String(x.referencia || '').trim(), destino: String(x.destino || '').trim(),
        pasajero: String(x.pasajero || '').trim(), pasajeroTel: String(x.pasajero_tel || '').replace(/[^\d+]/g, '') }; }).filter(function(x){ return x.recogida; });
      if (!l.length) throw new Error('No llegó ninguna carrera con recogida.');
      S.pendienteLote = l; S.pendiente = null; S.turno.lote = true;
      return 'Resumen de ' + l.length + ' carreras guardado. La página se lo muestra al cliente para que confirme con Sí.';
    } });
  // Pedido grande que llega de a poco: la PÁGINA guarda la lista (no depende de la memoria del cerebro)
  S.listaLote = S.listaLote || [];
  function itemLote(x){ return { recogida: String(x.recogida || '').trim(), referencia: String(x.referencia || '').trim(), destino: String(x.destino || '').trim(),
    pasajero: String(x.pasajero || '').trim(), pasajeroTel: String(x.pasajero_tel || x.pasajeroTel || '').replace(/[^\d+]/g, '') }; }
  var ESQ_CARRERA = { type: 'object', properties: { recogida: { type: 'string' }, referencia: { type: 'string' }, destino: { type: 'string' }, pasajero: { type: 'string' }, pasajero_tel: { type: 'string' } }, required: ['recogida'] };
  HERRAMIENTAS.push({ name: 'agregar_a_lista', description: 'Pedido grande que el cliente manda DE A POCO: agrega una o varias carreras a la lista guardada en la página. Úsala cada vez que llegue una carrera nueva del pedido grande.',
    inputSchema: { type: 'object', properties: { carreras: { type: 'array', items: ESQ_CARRERA }, total_anunciado: { type: 'number', description: 'Cuántas dijo el cliente que serían en total, si lo dijo.' } }, required: ['carreras'] },
    execute: function(i){
      (i.carreras || []).map(itemLote).filter(function(x){ return x.recogida; }).forEach(function(x){ if (S.listaLote.length < 30) S.listaLote.push(x); });
      if (+i.total_anunciado > 0) S.totalLote = Math.min(30, +i.total_anunciado);
      return { en_lista: S.listaLote.length, total_anunciado: S.totalLote || null };
    } });
  HERRAMIENTAS.push({ name: 'quitar_de_lista', description: 'Quita una carrera de la lista del pedido grande por su posición (1 = la primera).',
    inputSchema: { type: 'object', properties: { posicion: { type: 'number' } }, required: ['posicion'] },
    execute: function(i){ var k = (+i.posicion || 0) - 1; if (k < 0 || k >= S.listaLote.length) throw new Error('No hay una carrera en esa posición.'); S.listaLote.splice(k, 1); return { en_lista: S.listaLote.length }; } });
  function textoLista(){
    var l = S.listaLote || []; if (!l.length) return '';
    return ' LISTA DEL PEDIDO GRANDE (guardada en la página, todavía NO enviada; ' + l.length + (S.totalLote ? ' de ' + S.totalLote + ' anunciadas' : '') + '): ' +
      l.map(function(x, k){ return (k + 1) + ') ' + x.recogida + (x.destino ? ' → ' + x.destino : '') + (x.pasajero ? ' (' + x.pasajero + ')' : ''); }).join('; ') + '.';
  }
  function textoLote(l){
    var t = ['📋 *Confirma tus ' + l.length + ' carreras*'];
    l.forEach(function(x, k){
      t.push('', '*Carrera ' + (k + 1) + '*', '*Recogida:* ' + x.recogida);
      if (x.referencia) t.push('*Referencia:* ' + x.referencia);
      t.push('*Destino:* ' + (x.destino || 'Sin destino (con taxímetro)'));
      if (x.pasajero || x.pasajeroTel) t.push('*Pasajero:* ' + [x.pasajero, x.pasajeroTel].filter(Boolean).join(' · '));
    });
    t.push('', '¿Está todo bien para enviar las ' + l.length + ' carreras? Responde *Sí* para confirmar o dime qué corregimos.');
    return t.join('\n');
  }
  function enviarLote(){
    var l = S.pendienteLote; if (!l) return;
    if (!(S.perfil || {}).token) { revisarFicha(); S.msgs.push({ de: 'robot', texto: 'Para enviar tus carreras necesitamos tu número de celular y tu clave. Escríbelo en la ventana que se abrió y luego responde *Sí* para confirmar de nuevo.', t: Date.now() }); pintarChat(); return; }
    S.pendienteLote = null; S.listaLote = []; S.totalLote = null; S.pensando = true; pintarChat();
    var ok = [], fallas = [], cadena = Promise.resolve();
    l.forEach(function(x, k){
      cadena = cadena.then(function(){
        var c = { numero: 0, estado: 'buscando', creada: Date.now(), cliente: x.pasajero || (S.perfil || {}).nombre || 'Cliente', origen: x.recogida, referencia: x.referencia, destino: x.destino, pasajero: x.pasajero || '' };
        return crearEnServidor(c, { extras: {}, pasajeroTel: x.pasajeroTel }).then(function(j){
          c.id = j.id; c.codigo = j.codigo; c.numero = j.numero; if (j.tarifaEstimadaC) c.estimadoC = j.tarifaEstimadaC; S.carreras.unshift(c); ok.push(j.numero);
        }, function(e){ fallas.push('Carrera ' + (k + 1) + ' (' + corto(x.recogida) + '): ' + (/ubicar/.test(e && e.message) ? 'no encontramos la dirección de recogida' : /demasiados/.test(e && e.message) ? 'se llegó al límite de carreras a esa misma dirección' : 'no se pudo enviar')); });
      });
    });
    cadena.then(function(){
      S.pensando = false;
      var t = ok.length ? '*' + (ok.length === 1 ? 'Tu carrera ya fue enviada' : 'Tus ' + ok.length + ' carreras ya fueron enviadas') + '* (' + ok.map(function(n){ return '#' + n; }).join(', ') + ') y estamos buscando las unidades más cercanas.' : '';
      if (fallas.length) t += (t ? '\n\n' : '') + 'Estas no se enviaron:\n' + fallas.join('\n') + '\nEnvíame esas de nuevo corregidas y las enviamos.';
      S.msgs.push({ de: 'robot', texto: t, t: Date.now() }); pintarChat(); pintarPanel();
    });
  }

  // ---------- Cancelar DE VERDAD (solo mientras se busca conductor); con varias carreras pregunta cuál (o todas) ----------
  var CANr = HERRAMIENTAS.filter(function(h){ return h.name === 'cancelar_carrera'; })[0], canReal = CANr.execute;
  CANr.inputSchema.properties.numero = { type: 'number', description: 'Número de la carrera a cancelar, si el cliente tiene varias.' };
  CANr.inputSchema.properties.todas = { type: 'boolean', description: 'true si el cliente quiere cancelar todas sus carreras.' };
  CANr.execute = function(i){
    var a = activas();
    var delPanel = (S.panel || []).filter(function(c){ return c.estado === 'pendiente' && !S.carreras.some(function(x){ return x.id === c.id; }); });
    if (i.numero && !a.some(function(c){ return c.numero === +i.numero; })) {
      var q = (S.panel || []).filter(function(c){ return c.numero === +i.numero; })[0];
      if (!q) throw new Error('No hay una carrera con ese número para este cliente.');
      if (q.estado !== 'pendiente') return { numero: q.numero, cancelada: false, motivo: 'ya tiene una unidad asignada o ya terminó: debe comunicarse con la central' };
      return servidor('/bot/cancelar', Object.assign(cuentaDatos(), { id: q.id })).then(function(j){ traerHistorial(); if (j && j.ok) { S.turno.cancelo = true; S.corteDatos = S.msgs.length; } return j && j.ok ? { numero: q.numero, cancelada: true } : { numero: q.numero, cancelada: false, motivo: 'no se pudo cancelar' }; });
    }
    if (!i.numero && !a.length && delPanel.length > 1) throw new Error('El cliente tiene varias carreras buscando conductor: ' + delPanel.map(function(c){ return '#' + c.numero + ' ' + corto(c.origen) + (c.destino ? ' → ' + corto(c.destino) : ''); }).join('; ') + '. Pregúntale cuál quiere cancelar.');
    if (!i.numero && !a.length && delPanel.length === 1) return CANr.execute({ numero: delPanel[0].numero, motivo: i.motivo });
    if (!a.length || !a.some(function(c){ return c.id; })) return canReal(i);
    var obj = i.todas ? a : i.numero ? a.filter(function(c){ return c.numero === +i.numero; }) : (a.length === 1 ? a : null);
    if (!obj) throw new Error('El cliente tiene varias carreras: ' + a.map(breve).join('; ') + '. Pregúntale cuál quiere cancelar (o si todas) y vuelve a usar cancelar_carrera con "numero" o todas=true.');
    if (!obj.length) throw new Error('No hay una carrera activa con ese número. Activas: ' + a.map(breve).join('; '));
    return Promise.all(obj.map(function(c){
      if (!c.id) { c.estado = 'cancelada'; return { numero: c.numero, cancelada: true }; }
      return servidor('/bot/cancelar', { id: c.id, codigo: c.codigo }).then(function(j){
        if (j.ok) { c.estado = 'cancelada'; c.motivo = String(i.motivo || ''); S.turno.cancelo = true; S.corteDatos = S.msgs.length; return { numero: c.numero, cancelada: true }; }
        return { numero: c.numero, cancelada: false, motivo: j.error === 'ya tiene conductor' ? 'ya tiene una unidad asignada: debe comunicarse con la central' : 'no se pudo cancelar' };
      }, function(){ return { numero: c.numero, cancelada: false, motivo: 'no se pudo cancelar' }; });
    })).then(function(rs){ pintarPanel(); pintarChat(); return { resultado: rs }; });
  };

  // ---------- Avisos de verdad: el bot pregunta cada pocos segundos cómo va la carrera ----------
  function auto(t, extra){ S.msgs.push(Object.assign({ de: 'auto', t: Date.now(), texto: t }, extra || {})); }
  function enCamino(k){   // mismo texto que el aviso del panel
    var l = ['*AutoAmigo está en camino*', 'Unidad *' + (k.unidad || '') + '* · ' + (k.nombre || '')];
    if (k.placa || k.vehiculo) l.push((k.placa ? 'Placa *' + k.placa + '*' : '') + (k.placa && k.vehiculo ? ' · ' : '') + (k.vehiculo || ''));
    if (k.minutos) l.push('Llega en unos *' + k.minutos + ' minutos*.');
    return l.join('\n');
  }
  function aplicar(c, j){
    var antes = JSON.stringify([c.estado, c.llego]), k = j.conductor || {};
    if (k.nombre) c.cond = [k.unidad || '', k.nombre || '', k.placa || '', k.vehiculo || ''];
    if (j.estado === 'aceptada' && c.estado !== 'aceptada') { c.estado = 'aceptada'; c.llego = false; auto(enCamino(k) + (activas().length > 1 ? '\nCarrera *#' + c.numero + '*' : '')); }
    if (j.estado === 'aceptada' && j.avisos && j.avisos.llego && !c.llego) { c.llego = true; auto(AVISO_LLEGO(c)); }
    if (j.estado === 'ejecucion' && c.estado !== 'viaje') { c.estado = 'viaje'; auto(AVISO_VIAJE); }
    if (j.estado === 'finalizada' && c.estado !== 'fin') {
      c.estado = 'fin'; c.totalC = j.totalC || 0;
      auto('Gracias por viajar con AutoAmigo 🙌\nTotal de tu carrera: *' + dinero(c.totalC) + '*\n¡Que tengas un excelente día!');
      auto(AVISO_CALIFICA, { t: Date.now() + 1, estrellas: true }); S.califica = { numero: c.numero };
    }
    if ((j.estado === 'cancelada' || j.estado === 'borrada') && c.estado !== 'cancelada') { c.estado = 'cancelada'; auto('Tu carrera *#' + c.numero + '* fue cancelada. Si todavía necesitas una unidad, escríbenos y con gusto te ayudamos.'); }
    if (j.estado === 'pendiente' && c.estado === 'aceptada') { c.estado = 'buscando'; c.cond = null; c.llego = false; auto('La unidad asignada no pudo continuar. Ya estamos buscando otra unidad cercana a tu ubicación.'); }
    if (JSON.stringify([c.estado, c.llego]) !== antes) pintarChat();
  }
  function revisarCarreras(){
    if (!SRV || document.hidden) return;
    S.carreras.filter(function(c){ return c.id && c.codigo && ['buscando', 'aceptada', 'viaje', 'programada'].indexOf(c.estado) >= 0; }).forEach(function(c){
      servidor('/bot/estado', { id: c.id, codigo: c.codigo }).then(function(j){ if (j && j.ok) aplicar(c, j); }, function(){ });
    });
  }
  function seguirCarreras(){ iaLista.then(revisarCarreras); setInterval(revisarCarreras, 6000); document.addEventListener('visibilitychange', revisarCarreras); }

  // ---------- Dueño 12-dic-2026: las carreras del mismo número pedidas por teléfono, la app o la central ----------
  // aparecen solas en el chat (sin que el cliente escriba) y se siguen con los mismos avisos: asignada, llegó, en viaje, total.
  var MAPA_FUERA = { pendiente: 'buscando', aceptada: 'aceptada', ejecucion: 'viaje' };
  function adoptarDeFuera(){
    var cambio = false;
    (S.panel || []).forEach(function(p){
      var c = S.carreras.filter(function(x){ return (x.id && x.id === p.id) || x.numero === p.numero; })[0];
      if (!c) {
        if (!MAPA_FUERA[p.estado]) return;
        c = { id: p.id, numero: p.numero, estado: 'buscando', creada: p.creada, cliente: p.cliente, origen: p.origen, destino: p.destino, referencia: p.referencia, deFuera: true };
        S.carreras.unshift(c); cambio = true;
        auto('Tienes una carrera activa de *' + corto(p.origen) + '*' + (p.destino ? ', Destino: *' + corto(p.destino) + '*' : '') + '.' +
          (p.estado === 'pendiente' ? ' Estamos buscando la unidad más cercana a tu ubicación. Te aviso aquí apenas sea asignada.' : ''));
      }
      if (c.deFuera) { var antes = JSON.stringify([c.estado, c.llego]); aplicar(c, p); if (JSON.stringify([c.estado, c.llego]) !== antes) cambio = true; }
    });
    if (cambio) { pintarPanel(); pintarChat(); }
  }
  var traerHistorialSolo = traerHistorial;   // el historial ya se trae al entrar, al ingresar con la cuenta y cada 20 s
  traerHistorial = function(){ return traerHistorialSolo().then(adoptarDeFuera); };
  iaLista.then(function(){ setTimeout(adoptarDeFuera, 3000); });   // la primera vez (se pidió antes de este cambio)

  // ---------- Llamada por internet (ícono 📞): voz aprobada siempre igual, se deja interrumpir ----------
  var VOZ_FIJA = null;
  function vozFija(){
    if (VOZ_FIJA) return VOZ_FIJA;
    var vs = (window.speechSynthesis ? speechSynthesis.getVoices() : []).filter(function(v){ return /^es/i.test(v.lang); });
    vs.sort(function(a, b){ function p(v){ return (/google/i.test(v.name) ? 20 : 0) + (/es[-_](ec|co|mx|us|419)/i.test(v.lang) ? 2 : 0); } return p(b) - p(a); });
    return (VOZ_FIJA = vs[0] || null);
  }
  if (window.speechSynthesis) speechSynthesis.onvoiceschanged = function(){ VOZ_FIJA = null; };
  function paraDecir(t){   // siempre comas, nunca puntos: sin pausas largas (pedido del dueño)
    return String(t).replace(/([^.])\.\s+(\S)/g, function(x, a, c){ return a + ', ' + c.toLowerCase(); }).replace(/\.\s*$/, '');
  }
  var CORTAS = { no: 1, si: 1, ya: 1, ok: 1, oye: 1, aja: 1, espera: 1 }, vigia = null;
  function nuevasPalabras(txt){
    var todas = MotorLugares.norm(txt).split(' ').filter(Boolean);
    if (todas.length && todas.length <= 2 && todas.every(function(x){ return CORTAS[x]; })) return todas;
    var dicho = ' ' + (LL.diciendoTodo || []).join(' ') + ' ';
    return todas.filter(function(x){ return x.length > 2 && dicho.indexOf(' ' + x + ' ') < 0; });
  }
  function vigilar(){   // mientras el robot habla: si el cliente le habla encima, se calla y dice "sí, dime"
    if (!RecNav || vigia || window.AA_OIDO_ON) return;   // con el oído propio no se usa el reconocimiento de Chrome
    try {
      var r = new RecNav(); vigia = r; r.lang = 'es-EC'; r.interimResults = true; r.continuous = true;
      r.onresult = function(e){
        for (var i = e.resultIndex; i < e.results.length; i++) {
          var t = e.results[i][0].transcript;
          if (LL.hablando && nuevasPalabras(t).length) { pararVigia(); interrumpir(); decirCorto(['Sí, dime.', 'Te escucho.', 'Dime.'][Math.floor(Math.random() * 3)]).then(function(){ setTimeout(escuchar, 150); }); return; }
        }
      };
      r.onend = function(){ vigia = null; };
      r.start();
    } catch (e) { vigia = null; }
  }
  function pararVigia(){ var r = vigia; vigia = null; if (r) try { r.onresult = null; r.abort(); } catch (e) { } }
  function decirCorto(t){
    return new Promise(function(ok){
      if (!window.speechSynthesis) return ok();
      var u = new SpeechSynthesisUtterance(t), v = vozFija(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'es-US';
      u.rate = 1.22; u.pitch = 1.15; u.volume = 0.8; var listo = false, fin = function(){ if (!listo) { listo = true; ok(); } };
      u.onend = fin; u.onerror = fin; speechSynthesis.speak(u); setTimeout(fin, 2500);
    });
  }
  // Dueño 11-dic-2026: "después de 'Confirmo tu carrera' todo se va a la M". En iPhone una frase larga (el resumen) a veces
  // no avisa que terminó y el robot se creía hablando varios segundos más: no oía el "sí". Ahora se dice por pedazos cortos
  // (cada uno avisa bien al terminar) y la espera de respaldo es la de la voz real, no el doble.
  function vozNavegador(t){
    return new Promise(function(ok){
      if (!window.speechSynthesis) return ok();
      var todo = paraDecir(t), v = vozFija(), trozos = [], base = 0;
      String(todo).split(/(?<=[.!?¿,;:])\s+/).forEach(function(x){ var u = trozos[trozos.length - 1]; if (u && (u.length + x.length < 90 || x.length < 12)) trozos[trozos.length - 1] = u + ' ' + x; else trozos.push(x); });
      if (!trozos.length) return ok();
      var listo = false, fin = function(){ if (!listo) { listo = true; clearTimeout(tr); pararVigia(); ok(); } }, tr = null, mio = LL.gen || 0;
      var limite = function(n){ clearTimeout(tr); tr = setTimeout(fin, 1500 + n * 75); };   // por si el navegador no avisa que terminó
      trozos.forEach(function(x, k){
        var u = new SpeechSynthesisUtterance(x), ini = base; base += x.length + 1;
        if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'es-US';
        u.rate = 1.22; u.pitch = 1.15;
        u.onstart = function(){ if (mio !== (LL.gen || 0)) { try { speechSynthesis.cancel(); } catch (e) { } fin(); return; }   /* lo interrumpieron: en iPhone a veces sigue con el pedazo siguiente; se corta (dueño 11-dic-2026) */
          if (k === 0) { LL.tVozIni = Date.now(); vigilar(); } LL.charIdx = ini; LL.trozoIni = Date.now(); LL.trozoLen = x.length; LL.ultimoTrozo = (k === trozos.length - 1); limite(x.length); };
        u.onboundary = function(e){ if (e && e.charIndex) LL.charIdx = ini + e.charIndex; };
        if (k === trozos.length - 1) { u.onend = fin; u.onerror = fin; } else { u.onend = function(){ if (mio !== (LL.gen || 0)) fin(); }; u.onerror = fin; }
        speechSynthesis.speak(u);
      });
      limite(trozos[0].length + 40);
    });
  }
  // Un "sí" o "no" suelto nunca es eco (antes se perdía el "sí" de confirmar)
  var esEcoAprobado = esEco;
  esEco = function(txt){ var w = MotorLugares.norm(txt).split(' ').filter(Boolean); if (w.length && w.length <= 2 && w.every(function(x){ return CORTAS[x]; })) return false; return esEcoAprobado(txt); };
  // Sin texto en pantalla durante la llamada (pedido del dueño): solo el estado, sin mensajes de diagnóstico
  diag = function(){ };
  estado = function(t){ var e = $('#ll-est'); if (e) e.textContent = /No te escucho|no deja|no puede|permiso/.test(t) ? t : (t === 'Conectando…' ? 'Llamando…' : 'En llamada'); };

  pintarChat(); pintarPanel(); revisarFicha(); seguirCarreras();

  // ---------- Solo en el teléfono: sin pantalla ni voz del navegador (SignalWire habla y escucha) ----------
  hablar = function(){ return Promise.resolve(); }; rellenar = function(){ }; revisarLlamada = function(){ }; escuchar = function(){ };
  pararEscucha = function(){ }; adelantoLlamada = null; pintarChat = function(){ }; pintarPanel = function(){ };
  if (typeof adoptarDeFuera === 'function') adoptarDeFuera = function(){ };   // en el teléfono las carreras de fuera se cargan en iniciarTel, sin mensajes
  return {
    S: function(){ return S; },
    listo: function(conHistorial){ return iaLista.then(function(){ return conHistorial ? traerHistorial() : null; }).then(function(){ }, function(){ }); },   // carreras: solo al inicio o si el cliente pregunta por ellas
    enviar: function(t){ enviar(t); },
    paraVoz: paraVoz,
    aMedias: function(t){ try { return aMedias(t); } catch (e) { return false; } },
    norm: function(t){ return MotorLugares.norm(t); },
    relleno: function(){ return alAzar(RELLENO.primera); },
    corregir: function(t){ try { return corregirNombres(t); } catch (e) { return t; } },
    pista: function(){ try { return lugaresCliente(); } catch (e) { return []; } },
    iniciarTel: function(){
      S.pensando = false; S.turno = {}; S.ej = S.ej || escogerEjemplos();
      S.llamada = true; S.pendiente = null; S.pendienteLote = null; S.inicioLlamada = S.msgs.length; S.corteDatos = Math.max(S.corteDatos || 0, S.msgs.length);
      LL.resumenClave = ''; LL.hablados = S.msgs.length; LL.fin = false;
      // Sus carreras activas (pedidas por teléfono, app, bot o central) cuentan como activas también en esta llamada
      var MAPA = { pendiente: 'buscando', aceptada: 'aceptada', ejecucion: 'viaje' };
      (S.panel || []).forEach(function(c){
        if (!MAPA[c.estado] || S.carreras.some(function(x){ return x.id === c.id || x.numero === c.numero; })) return;
        S.carreras.push({ id: c.id, numero: c.numero, estado: MAPA[c.estado], creada: c.creada, cliente: c.cliente, origen: c.origen, destino: c.destino, referencia: c.referencia });
      });
      S.msgs.push({ de: 'robot', texto: saludoLlamada(), t: Date.now() });
    },
    seguirTel: function(){
      S.llamada = true; S.pensando = false;
      var p = S.pendiente;   // el punto de la recogida ya buscado (la promesa no se puede guardar entre turnos)
      if (p && p.ptOrigen && !(p.ptPromesa && typeof p.ptPromesa.then === 'function')) p.ptPromesa = p.ptPuntoTel ? Promise.resolve(p.ptPuntoTel) : punto(p.ptOrigen).then(function(x){ return x; }, function(){ return null; });
    },
    antesDeGuardar: function(){
      var p = S.pendiente;
      if (!p || !p.ptPromesa || typeof p.ptPromesa.then !== 'function') return Promise.resolve();
      return Promise.race([p.ptPromesa, new Promise(function(ok){ setTimeout(ok, 6000); })]).then(function(x){ if (x && typeof x === 'object') p.ptPuntoTel = x; }, function(){ });
    }
  };
}

export default {
  async fetch(req, env, ctx) {
    if (/\/tel2\//.test(new URL(req.url).pathname)) return telefono2(req, env, ctx);
    if (/\/tel\//.test(new URL(req.url).pathname)) return telefono(req, env, ctx);
    return BOT.fetch(req, env, ctx);
  }
};
