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
