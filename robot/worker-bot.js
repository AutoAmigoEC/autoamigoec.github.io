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

export default {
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
