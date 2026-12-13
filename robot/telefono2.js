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
