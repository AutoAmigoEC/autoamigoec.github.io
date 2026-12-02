/* AutoAmigo · Servidor de la PRUEBA del robot de llamadas con Gemini en vivo (Cloudflare Worker "autoamigo-voz").
 * Hace de puente entre la página de prueba (prueba-cliente/llamada.html) y Gemini en vivo, guardando la clave en secreto.
 * Secreto que pega el dueño en Cloudflare: GEMINI_KEY. Nada más.
 * Seguridad: solo acepta la página de AutoAmigo, fija el modelo, limita la duración de cada llamada y la cantidad por día. */
const MODELO = 'models/gemini-3.8-live';
const ORIGENES = ['https://autoamigoec.github.io'];
const MAX_MIN = 8;            // minutos máximos por llamada de prueba
const MAX_LLAMADAS_DIA = 60;  // llamadas de prueba por día (para no gastar de más)
let cuenta = { dia: '', n: 0 };   // contador simple por instancia (suficiente para pruebas)

export default {
  async fetch(req, env) {
    const url = new URL(req.url), origen = req.headers.get('origin') || '';
    if (url.pathname.endsWith('/voz/estado')) return new Response(JSON.stringify({ ok: true, clave: !!env.GEMINI_KEY, modelo: MODELO }), { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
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
        g.send(JSON.stringify({ setup }));
        return;
      }
      if (!configurado) return;
      if (m.realtimeInput || m.toolResponse || m.clientContent) g.send(JSON.stringify(m));   // solo audio, respuestas de herramientas y texto
    });
    g.addEventListener('message', ev => { try { yo.send(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data)); } catch (e) { } });
    const cerrar = () => { clearTimeout(cortar); try { yo.close(); } catch (e) { } try { g.close(); } catch (e) { } };
    g.addEventListener('close', cerrar); yo.addEventListener('close', cerrar);
    g.addEventListener('error', cerrar); yo.addEventListener('error', cerrar);
    return new Response(null, { status: 101, webSocket: cliente });
  }
};
