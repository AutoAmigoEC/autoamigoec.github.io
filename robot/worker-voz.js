/* AutoAmigo · Servidor de la PRUEBA del robot de llamadas con Gemini en vivo (Cloudflare Worker "autoamigo-voz").
 * Hace de puente entre la página de prueba (prueba-cliente/llamada.html) y Gemini en vivo, guardando la clave en secreto.
 * Secretos que pega el dueño en Cloudflare: GEMINI_KEY y ANTHROPIC_KEY (cerebro Claude Haiku 5.5, 3-dic-2026).
 * Seguridad: solo acepta la página de AutoAmigo, fija el modelo, limita la duración de cada llamada y la cantidad por día. */
const MODELO = 'models/gemini-3.8-live';
const ORIGENES = ['https://autoamigoec.github.io'];
const MAX_MIN = 8;            // minutos máximos por llamada de prueba
const MAX_LLAMADAS_DIA = 60;  // llamadas de prueba por día (para no gastar de más)
let cuenta = { dia: '', n: 0 };   // contador simple por instancia (suficiente para pruebas)

const CORS = o => ({ 'content-type': 'application/json', 'access-control-allow-origin': o || '*' });
async function tokenEfimero(origen, env) {
  if (!ORIGENES.includes(origen) && !/^http:\/\/localhost(:\d+)?$/.test(origen)) return new Response(JSON.stringify({ error: 'Origen no permitido' }), { status: 403, headers: CORS(origen) });
  if (!env.GEMINI_KEY) return new Response(JSON.stringify({ error: 'Falta la clave GEMINI_KEY en Cloudflare' }), { status: 500, headers: CORS(origen) });
  const dia = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  if (cuenta.dia !== dia) cuenta = { dia, n: 0 };
  if (++cuenta.n > MAX_LLAMADAS_DIA) return new Response(JSON.stringify({ error: 'Límite de llamadas de prueba de hoy' }), { status: 429, headers: CORS(origen) });
  const ahora = Date.now();
  const cuerpo = { uses: 1, expireTime: new Date(ahora + MAX_MIN * 60e3).toISOString(), newSessionExpireTime: new Date(ahora + 60e3).toISOString(),
    bidiGenerateContentSetup: { model: MODELO }, fieldMask: 'model' };   // el modelo lo fija el servidor; lo demás (nuestras instrucciones) lo manda la página
  const r = await fetch('https://generativelanguage.googleapis.com/v1alpha/auth_tokens?key=' + env.GEMINI_KEY, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.name) return new Response(JSON.stringify({ error: 'Gemini no dio la llave: ' + JSON.stringify(j).slice(0, 300) }), { status: 502, headers: CORS(origen) });
  return new Response(JSON.stringify({ token: j.name, modelo: MODELO }), { headers: CORS(origen) });
}

// Cerebro Claude (pedido del dueño 3-dic-2026): la página manda la conversación; aquí se agrega la clave.
// Solo se permiten estos modelos; por defecto Sonnet 5.5 (el dueño lo eligió por ser más inteligente).
const CLAUDE_MODELOS = ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'];
const CLAUDE_MODELO = CLAUDE_MODELOS[0];
let cuentaC = { dia: '', n: 0 };
const MAX_TURNOS_DIA = 3000;   // respuestas por día (para no gastar de más en pruebas)
async function cerebroClaude(req, origen, env) {
  if (req.method === 'OPTIONS') return new Response(null, { headers: { ...CORS(origen), 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' } });
  if (!ORIGENES.includes(origen) && !/^http:\/\/localhost(:\d+)?$/.test(origen)) return new Response(JSON.stringify({ error: 'Origen no permitido' }), { status: 403, headers: CORS(origen) });
  if (!env.ANTHROPIC_KEY) return new Response(JSON.stringify({ error: 'Falta la clave ANTHROPIC_KEY en Cloudflare' }), { status: 500, headers: CORS(origen) });
  const dia = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  if (cuentaC.dia !== dia) cuentaC = { dia, n: 0 };
  if (++cuentaC.n > MAX_TURNOS_DIA) return new Response(JSON.stringify({ error: 'Límite de respuestas de hoy' }), { status: 429, headers: CORS(origen) });
  let b; try { b = await req.json(); } catch (e) { return new Response(JSON.stringify({ error: 'Pedido no válido' }), { status: 400, headers: CORS(origen) }); }
  const sys = JSON.stringify(b.system || '');
  if (!/AutoAmigo/.test(sys) || sys.length > 60000 || !Array.isArray(b.messages) || b.messages.length > 80) return new Response(JSON.stringify({ error: 'Pedido no válido' }), { status: 400, headers: CORS(origen) });
  const cuerpo = { model: CLAUDE_MODELOS.includes(b.modelo) ? b.modelo : CLAUDE_MODELO, max_tokens: Math.min(+b.max_tokens || 400, 600), system: b.system, messages: b.messages, tools: b.tools };
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(cuerpo) });
  const txt = await r.text();
  return new Response(txt, { status: r.status, headers: CORS(origen) });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), origen = req.headers.get('origin') || '';
    if (url.pathname.endsWith('/voz/estado')) return new Response(JSON.stringify({ ok: true, clave: !!env.GEMINI_KEY, claude: !!env.ANTHROPIC_KEY, modelo: MODELO, cerebro: CLAUDE_MODELO }), { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
    // Llave de un solo uso para que la página hable DIRECTO con Gemini (el servidor no pasa el audio: así no se corta por límite de uso)
    if (url.pathname.endsWith('/voz/token')) return tokenEfimero(origen, env);
    if (url.pathname.endsWith('/voz/claude')) return cerebroClaude(req, origen, env);
    if (!url.pathname.endsWith('/voz/ws')) return new Response('AutoAmigo voz', { status: 404 });
    if (req.headers.get('upgrade') !== 'websocket') return new Response('Se necesita WebSocket', { status: 426 });
    if (!ORIGENES.includes(origen) && !/^http:\/\/localhost(:\d+)?$/.test(origen)) return new Response('Origen no permitido', { status: 403 });
    if (!env.GEMINI_KEY) return new Response('Falta la clave GEMINI_KEY en Cloudflare', { status: 500 });
    const dia = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
    if (cuenta.dia !== dia) cuenta = { dia, n: 0 };
    if (++cuenta.n > MAX_LLAMADAS_DIA) return new Response('Límite de llamadas de prueba de hoy', { status: 429 });

    // Conexión con Gemini en vivo (la clave nunca sale de aquí)
    const arriba = await fetch('https://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=' + env.GEMINI_KEY, { headers: { Upgrade: 'websocket' } });
    const g = arriba.webSocket;
    if (!g) return new Response('Gemini no aceptó la conexión (' + arriba.status + ')', { status: 502 });
    g.accept();
    const par = new WebSocketPair(), cliente = par[0], yo = par[1];
    yo.accept();
    let configurado = false;
    const cortar = setTimeout(() => { try { yo.close(1000, 'Tiempo máximo de la prueba'); } catch (e) { } try { g.close(); } catch (e) { } }, MAX_MIN * 60e3);

    yo.addEventListener('message', ev => {
      let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data)); } catch (e) { return; }
      if (m.setup) {                       // la página manda nuestras instrucciones; el servidor fija el modelo y quita lo que no corresponde
        if (configurado) return; configurado = true;
        const s = m.setup, txt = JSON.stringify(s.systemInstruction || '');
        if (!/AutoAmigo/.test(txt) || txt.length > 60000) { yo.close(1008, 'Configuración no válida'); return; }
        const setup = { model: MODELO, generationConfig: s.generationConfig || { responseModalities: ['AUDIO'] }, systemInstruction: s.systemInstruction,
          tools: s.tools, inputAudioTranscription: {}, outputAudioTranscription: {}, realtimeInputConfig: s.realtimeInputConfig };
        try { g.send(JSON.stringify({ setup })); aviso('setup enviado a Gemini'); } catch (e) { aviso('no se pudo enviar el setup: ' + e.message); }
        return;
      }
      if (!configurado) return;
      if (m.realtimeInput || m.toolResponse || m.clientContent) { try { g.send(JSON.stringify(m)); } catch (e) { aviso('no se pudo enviar a Gemini: ' + e.message); } }   // solo audio, respuestas de herramientas y texto
    });
    // Avisos para saber qué pasa (se ven en la página de prueba)
    function aviso(t) { try { yo.send(JSON.stringify({ aaAviso: String(t).slice(0, 500) })); } catch (e) { } }
    aviso('conectado con Gemini (' + arriba.status + ')');
    // Gemini manda sus mensajes como texto o como binario (Blob/ArrayBuffer): se pasan siempre como texto
    g.addEventListener('message', ev => {
      const d = ev.data;
      const pasar = t => { try { yo.send(t); } catch (e) { } };
      try {
        if (typeof d === 'string') pasar(d);
        else if (d && typeof d.arrayBuffer === 'function') d.arrayBuffer().then(b => pasar(new TextDecoder().decode(b)), e => aviso('mensaje raro de Gemini: ' + e.message));
        else pasar(new TextDecoder().decode(d));
      } catch (e) { aviso('mensaje raro de Gemini: ' + e.message); }
    });
    let cerrado = false;
    const cerrar = (quien, ev) => { if (cerrado) return; cerrado = true; clearTimeout(cortar);
      const motivo = ((ev && ev.reason) || '').slice(0, 110);
      if (quien === 'gemini') { aviso('Gemini cerró: ' + (ev && ev.code) + ' ' + motivo); try { yo.close(4000, ('Gemini: ' + motivo).slice(0, 120)); } catch (e) { } }
      else { try { yo.close(); } catch (e) { } }
      try { g.close(); } catch (e) { } };
    g.addEventListener('close', ev => cerrar('gemini', ev)); yo.addEventListener('close', ev => cerrar('cliente', ev));
    g.addEventListener('error', ev => { aviso('error con Gemini: ' + ((ev && ev.message) || '')); cerrar('gemini', ev); }); yo.addEventListener('error', ev => cerrar('cliente', ev));
    return new Response(null, { status: 101, webSocket: cliente });
  }
};
