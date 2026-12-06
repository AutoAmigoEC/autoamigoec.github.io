#!/usr/bin/env python3
"""Arma la página PÚBLICA del bot de AutoAmigo (pedido del dueño 4-dic-2026): pedir/index.html.
Es EL MISMO bot aprobado de la prueba del chat (herramientas/chat_aprobado.py: instrucciones, saludo, resumen,
revisor de estilo, mapa propio), con estos cambios para clientes de verdad:
  - cerebro: Claude por NUESTRO servidor (robot/worker-bot.js), no la cuenta del dueño. Nivel económico → Haiku; difícil → Sonnet;
  - la carrera se crea DE VERDAD en Firebase (la ve el panel y les suena a los conductores) y el cliente recibe
    los avisos reales (en camino, llegó, taxímetro, total y calificación);
  - el cliente pone su nombre y celular la primera vez (se recuerda en su teléfono);
  - sin la barra de simulación ni los textos de prueba;
  - ícono de llamada arriba (como WhatsApp): pantalla de llamada sin texto; contesta el mismo bot por voz.
Uso: python3 herramientas/bot_publico.py RUTA_DEL_SIMULADOR_APROBADO
"""
import os, subprocess, sys, tempfile

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
tmp = tempfile.mkdtemp()
subprocess.run([sys.executable, os.path.join(RAIZ, 'herramientas/chat_aprobado.py'), sys.argv[1], tmp], check=True, stdout=subprocess.DEVNULL)
s = open(os.path.join(tmp, 'index.html')).read()

def R(a, b, n=1):
    global s
    assert a in s, 'no está: ' + a[:90]
    s = s.replace(a, b, n)

# ---------- Página completa (vive en GitHub Pages, no dentro de Claude) ----------
if not s.lstrip().lower().startswith('<!doctype'):
    s = '<!doctype html>\n' + s
R('<title>', '<meta name="robots" content="noindex">\n<title>', 1) if '<title>' in s else None

# ---------- Encabezado: ícono de llamada (como WhatsApp) en vez de los botones de prueba ----------
R('<button class="prueba" id="llamar" style="border:0;color:#fff;font:inherit;font-size:11px;font-weight:700;cursor:pointer;background:#12B76A;margin-right:6px">📞 LLAMAR</button><button class="prueba" id="nueva" style="border:0;color:#fff;font:inherit;font-size:11px;font-weight:700;cursor:pointer">NUEVA</button>',
  '<button id="llamar" class="tel" aria-label="Llamar a AutoAmigo"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.5 15.5 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2Z"/></svg></button><button id="nueva" hidden></button>')

# ---------- Estilos: sin barra de simulación; pantalla de llamada sin texto; ficha del cliente ----------
R('</style>', '''  .sim{display:none!important}
  .tel{margin-left:auto;border:0;background:transparent;color:#fff;width:42px;height:42px;border-radius:50%;display:grid;place-items:center;cursor:pointer}
  .tel:active{background:rgba(255,255,255,.15)}
  /* Llamada: pantalla completa, sin texto de lo que se dice */
  .llbar{position:fixed;inset:0;z-index:30;flex-direction:column!important;justify-content:space-between;align-items:center!important;
    padding:calc(env(safe-area-inset-top,0px) + 56px) 24px calc(env(safe-area-inset-bottom,0px) + 48px)!important;background:linear-gradient(180deg,#0A0F3C,#141B5C)!important}
  .ll-i{align-items:center;text-align:center;flex:none!important;gap:10px!important}
  .ll-i::before{content:"";width:112px;height:112px;border-radius:50%;background:#fff url(../logo.png) center/70% no-repeat;box-shadow:0 0 0 10px rgba(255,255,255,.08);margin-bottom:14px;animation:latido 2.4s ease-in-out infinite}
  .ll-i b{font-size:26px!important;font-weight:800} .ll-i span{font-size:15px!important}
  #ll-parcial,#ll-diag,#ll-hablar{display:none!important}
  #ll-colgar{width:72px;height:72px;border-radius:50%!important;padding:0!important;font-size:0!important;background:#E5252A url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='white' d='M12 9c-1.6 0-3.2.3-4.6.8v3.1c0 .4-.2.7-.6.9-1 .5-1.9 1.1-2.7 1.8-.2.2-.4.3-.7.3s-.5-.1-.7-.3L.3 13.2A1 1 0 0 1 0 12.5c0-.3.1-.5.3-.7C3.3 9 7.4 7.3 12 7.3s8.7 1.7 11.7 4.5c.2.2.3.4.3.7 0 .3-.1.5-.3.7l-2.5 2.4c-.2.2-.4.3-.7.3s-.5-.1-.7-.3c-.8-.7-1.7-1.3-2.7-1.8-.3-.2-.6-.5-.6-.9V9.8C15.2 9.3 13.6 9 12 9Z'/%3E%3C/svg%3E") center/34px no-repeat!important}
  @keyframes latido{50%{box-shadow:0 0 0 18px rgba(255,255,255,.04)}}
  @media (prefers-reduced-motion:reduce){.ll-i::before{animation:none}}
  .ficha[hidden]{display:none!important}
  .ficha{position:fixed;inset:0;z-index:40;background:rgba(10,15,60,.55);display:grid;place-items:center;padding:16px}
  .ficha form{background:#fff;border-radius:18px;padding:22px 18px;width:min(360px,100%);display:flex;flex-direction:column;gap:12px;box-shadow:0 10px 30px rgba(0,0,0,.25)}
  .ficha h2{margin:0;font-size:19px;color:#0A0F3C} .ficha p{margin:0;color:#475467;font-size:14px;line-height:1.4}
  .ficha label{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:700;color:#344054}
  .ficha input{font:inherit;font-size:16px;padding:12px;border:1px solid #D0D5DD;border-radius:12px}
  .ficha button{border:0;border-radius:12px;padding:13px;font:inherit;font-weight:800;font-size:15px;background:#0A0F3C;color:#fff;cursor:pointer}
  .ficha small{color:#667085;font-size:12px;line-height:1.35}
  .ficha .f-error{color:#D92D20;font-size:13px;font-weight:700}
  .ficha a{color:#0A0F3C}
  .ficha [hidden]{display:none!important}
</style>''')
R('<b>📞 Llamada de prueba · <span id="ll-tiempo">0:00</span></b>', '<b>AutoAmigo</b><span id="ll-tiempo">0:00</span>')

# ---------- Ficha del cliente (primera vez) ----------
R('<div class="sim" id="sim" hidden></div>', '''<div class="sim" id="sim" hidden></div>
  <div class="ficha" id="ficha" hidden><form id="ficha-f">
    <h2 id="f-titulo">Bienvenido/a a AutoAmigo</h2>
    <p id="f-texto">Para enviarte una unidad necesitamos tu nombre, tu número de celular y una clave. Solo te los pedimos esta vez.</p>
    <label id="f-nombre-l">Nombre <input id="f-nombre" autocomplete="given-name" maxlength="40"></label>
    <label>Celular <input id="f-tel" type="tel" inputmode="tel" autocomplete="tel" placeholder="09…" maxlength="15" required></label>
    <label><span id="f-clave-t">Crea una clave</span> <input id="f-clave" type="password" autocomplete="new-password" minlength="4" maxlength="40" required></label>
    <label id="f-clave2-l">Confirma tu clave <input id="f-clave2" type="password" autocomplete="new-password" maxlength="40"></label>
    <small id="f-error" class="f-error" hidden></small>
    <small>Usamos tu número solo para tus carreras: el conductor o la central pueden llamarte si hace falta. Con tu clave nadie más puede ver tus carreras.</small>
    <button id="f-boton">Continuar</button>
    <small id="f-otra"><a href="#" id="f-cambiar">Usar otro número</a> · ¿Olvidaste tu clave? Comunícate con la central.</small>
  </form></div>''')

# ---------- Cerebro: nuestro servidor (Claude). Nivel económico → Haiku; difícil → Sonnet ----------
R("  try { iaLista = window.claude.use('sample').then(function(x){ sample = x; }, function(){ }); } catch (e) { }", r"""  var SRV = '';
  iaLista = fetch('bot-servidor.json', { cache: 'no-store' }).then(function(r){ return r.json(); }).then(function(j){ SRV = String(j.url || '').replace(/\/+$/, ''); sample = sampleServidor; }, function(){ });
  // Hace lo mismo que "sample" de Claude (con herramientas), pero a través de nuestro servidor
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
        body: JSON.stringify({ modelo: modelo, system: sistema, messages: msgs, tools: defs.length ? defs : undefined, max_tokens: 900 }) })
        .then(function(r){ return r.json(); }).then(function(j){
          if (!j || !j.content) throw { code: 'error', message: JSON.stringify(j && (j.error || j)).slice(0, 200) };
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
                    function(e){ return { type: 'tool_result', tool_use_id: u.id, content: String(e && e.message || e), is_error: true }; });
          })).then(function(rs){ msgs.push({ role: 'user', content: rs }); return paso(); });
        });
    }
    return paso();
  }""")
R("La inteligencia artificial no está disponible aquí (o no diste permiso). Abre esta página dentro de Claude y permite el uso de Claude cuando te lo pregunte.",
  "En este momento no podemos responderte. Intenta de nuevo en unos minutos, por favor.")
R("localStorage.getItem('aa_chat_aprobado')", "localStorage.getItem('aa_bot')")
R("localStorage.setItem('aa_chat_aprobado', JSON.stringify(S))", "localStorage.setItem('aa_bot', JSON.stringify(S))")

R("'Hola, necesito un taxi'", "'Hola, necesito una unidad'")   # nunca "taxi" (forma de hablar aprobada)

# ---------- Mapa: el paquete grande de la página (no copias) ----------
R("function archivo(letra){ if (!cacheL[letra]) cacheL[letra] = fetch('lugares/' + letra + '.json')", "function archivo(letra){ if (!cacheL[letra]) cacheL[letra] = fetch('../mapas/paquetes/ec/' + letra + '.json')")
R("var q = pl[k++], letra = MotorLugares.clave(q, 1);", "var q = pl[k++], letra = MotorLugares.clave(q, 2);")

# ---------- Varias carreras a la vez (pedido del dueño 5-dic-2026) ----------
# Un cliente puede pedir otra carrera aunque ya tenga una en curso (para él, para otra persona o varias unidades para un grupo).
R("        if (carreraActiva()) throw new Error('El cliente ya tiene una carrera activa.');\n", "")
R("        if (carreraActiva()) throw new Error('El cliente ya tiene una carrera activa; no se creó otra.');\n", "")
R("    if (S.recienCreada || carreraActiva() || S.pendiente) return t;", "    if (S.recienCreada || S.pendiente) return t;")
R("    if (p && !act) estado += ", "    estado += textoPanel();   // todas las carreras de ese número (dueño 6-dic-2026)\n    if (p) estado += ")
R("""      'El cliente YA tiene la carrera #' + act.numero + ' en estado: ' + ({buscando:'buscando conductor', aceptada:'conductor en camino (Unidad ' + (act.cond||[])[0] + ')', viaje:'en viaje'})[act.estado] + '. Recogida: ' + act.origen + (act.destino ? '. Destino: ' + act.destino : '') + '.';""",
  """      'El cliente YA tiene ' + listaActivas() + '.';""")
R("'OTROS: si ya tiene una carrera activa, no crees otra, dile en qué estado va. Puede cancelarla con cancelar_carrera SOLO mientras se busca conductor; si ya hay un conductor en camino, que llame a la central.",
  "'OTROS: el cliente PUEDE pedir otra carrera aunque ya tenga una en curso (no tiene que esperar a que la acepten). Si ya tiene una y pide otra, pregúntale primero: \"¿La nueva carrera es para ti o para otra persona?\". Si es para otra persona, pide su nombre y su número de celular y ponlos en mostrar_resumen (pasajero y pasajero_tel). Si pide varias unidades a la misma dirección (por ejemplo un grupo grande), usa \"cantidad\" en mostrar_resumen (máximo 10) y dilo en el resumen. Si pide MÁS de 10 unidades a la misma dirección, dile \"Por este chat podemos solicitar hasta 10 unidades a la misma dirección en cada pedido\" y pásalo a un operador con pasar_a_operador (el operador le escribirá por este mismo chat). Para cancelar, cambiar destino o avisar al conductor: si tiene varias carreras activas, pregúntale cuál, nombrando cada una con su número, recogida y destino de forma breve (por ejemplo: \"#1038 Isla Mocolí → UEES\"), y usa \"numero\" en la herramienta; si quiere cancelar todas, usa todas=true. Puede cancelar con cancelar_carrera SOLO mientras se busca conductor; si ya hay un conductor en camino, que llame a la central.")

# El "sí" directo: esperar a que el sistema confirme antes de decir "ya fue enviada" (si falla, no se le miente al cliente)
R("""        HERRAMIENTAS.filter(function(h){ return h.name === 'crear_carrera'; })[0].execute({});
        S.msgs.push({ de: 'robot', texto: mensajeCreada(), t: Date.now() });
        pintarChat(); return;""", """        var envio = HERRAMIENTAS.filter(function(h){ return h.name === 'crear_carrera'; })[0].execute({});
        S.pensando = true; pintarChat();
        Promise.resolve(envio).then(function(){ S.pensando = false; S.msgs.push({ de: 'robot', texto: mensajeCreada(), t: Date.now() }); pintarChat(); },
          function(){ S.pensando = false; S.msgs.push({ de: 'robot', texto: 'No pudimos enviar tu carrera en este momento. Responde *Sí* de nuevo en un momento para intentarlo otra vez.', t: Date.now() }); pintarChat(); });
        return;""")

# ---------- Varias carreras a direcciones distintas en un solo pedido (pedido del dueño 5-dic-2026) ----------
R("    var ultimo = S.msgs[S.msgs.length - 1];\n    if (S.pendiente && ultimo",
  "    var ultimo = S.msgs[S.msgs.length - 1];\n    if (S.pendienteLote && ultimo && ultimo.de === 'cliente' && !ultimo.ubi && esSi(ultimo.texto)) { enviarLote(); return; }\n    if (S.pendiente && ultimo")
R("      if (S.turno.resumen && S.pendiente && !S.recienCreada) final =",
  "      if (S.turno.lote && S.pendienteLote) final = textoLote(S.pendienteLote);\n      else if (S.turno.resumen && S.pendiente && !S.recienCreada) final =")
R("    if (S.recienCreada || S.pendiente) return t;", "    if (S.recienCreada || S.pendiente || S.pendienteLote) return t;")
R("Si pide MÁS de 10 unidades a la misma dirección,",
  "Si quiere VARIAS carreras a direcciones distintas (por ejemplo una empresa que pide para su personal), NO lo pases a un operador: pídele que te las envíe todas en un solo mensaje y escríbele este formato EXACTAMENTE así, línea por línea (no lo resumas en una frase), y luego usa mostrar_varias:\\n*Carrera 1*\\nRecogida: \\nReferencia: \\nDestino: \\nPasajero y celular: (solo si viaja otra persona)\\n\\n*Carrera 2*\\n… Si falta la recogida de alguna, pídela; la referencia y el destino pueden ir vacíos (el destino vacío va con taxímetro). Máximo 30 carreras por mensaje. Si pide MÁS de 10 unidades a la misma dirección,")

# ---------- Llamada (pedido del dueño 5-dic-2026) ----------
# 1) Saluda normal, pero recuerda todo lo que se habló por el chat (no se borra la conversación al llamar).
R("    S = { msgs: [], carreras: S.carreras || [], numero: S.numero || 30214, pensando: false, pendiente: null, turno: {}, d: {}, ej: escogerEjemplos(), perfil: S.perfil, reportes: S.reportes || [], ejemplos: S.ejemplos || [] };\n    S.llamada = true; LL.hablados = 0;",
  "    S.pensando = false; S.turno = {}; S.ej = S.ej || escogerEjemplos();   // misma conversación: el robot recuerda lo del chat\n    S.llamada = true; LL.hablados = S.msgs.length;")
# 2) Si tarda en pensar, dice "Un momento, por favor." (como hacía Gemini) en vez de quedarse callado.
R("    if (S.pensando) { estado('Pensando…'); return; }",
  "    if (S.pensando) { estado('Pensando…'); var turno = S.msgs.length; clearTimeout(LL.tMomento);\n      LL.tMomento = setTimeout(function(){ if (S.llamada && S.pensando && !LL.hablando && S.msgs.length === turno && LL.momento !== turno) { LL.momento = turno; cola = cola.then(function(){ return S.pensando ? hablar('Un momento, por favor.') : null; }); } }, 800);   // dueño 6-dic-2026: igual que la versión 10/10 (1062fa5)\n      return; }")
# 3) Si algo la deja trabada (por ejemplo un ruido fuerte), vuelve a escuchar sola.
R("  function colgar(motivo){\n    S.llamada = false;",
  """  setInterval(function(){   // vigilante: la llamada nunca se queda sorda
    if (!S.llamada) return;
    var suena = window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending);
    if (LL.hablando && !suena) { LL.trabado = (LL.trabado || 0) + 1; if (LL.trabado >= 3) { LL.hablando = false; LL.trabado = 0; cola = Promise.resolve(); } } else LL.trabado = 0;
    if (!LL.hablando && !S.pensando && !LL.escuchando && !suena && !LL.dict) escuchar();
  }, 1500);
  function colgar(motivo){
    S.llamada = false;""")

# ---------- Conversación natural (pedido del dueño 6-dic-2026) ----------
# Ya no se pegan frases automáticas ("Indícame una referencia…", "¿Deseas que te enviemos…?") al final de las respuestas:
# el cerebro decide cuándo pedir un dato, como lo haría una persona.
R("    if (S.recienCreada || S.pendiente || S.pendienteLote) return t;", "    return t;   // dueño 6-dic-2026: sin frases pegadas automáticamente")
R("'OTROS: el cliente PUEDE pedir otra carrera aunque", """'CONVERSACIÓN NATURAL (muy importante): conversa como la mejor operadora humana, no como un formulario. ' +
        '1) Responde SIEMPRE primero, de forma directa, a lo que el cliente acaba de decir o preguntar. ' +
        '2) Si el cliente cambia de tema (una pregunta de la empresa, un comentario, una queja, algo personal), síguelo con naturalidad y en ESE mensaje NO le pidas datos de la carrera; no vuelvas a hacer una pregunta que ya hiciste si él habló de otra cosa. ' +
        '3) Cuando el cliente regrese al pedido (o responda "ok", "listo", "ya", "sigamos"), retoma donde iban: recuerda todo lo que ya dio y pide solo lo que falta, con una frase natural (por ejemplo "Para enviarte la unidad solo me falta la referencia."). ' +
        '4) Si cambia por completo de pedido (otra recogida u otro destino), usa lo nuevo y olvida lo que ya no aplica; si no está claro si quiere cambiar el pedido o hacer uno adicional, pregúntale. ' +
        '5) Nunca pidas un dato que el cliente ya te dio, aunque haya sido varios mensajes atrás. Lee TODA la conversación antes de responder.',
      'OTROS: el cliente PUEDE pedir otra carrera aunque""")

# "Sí"/"ok" a mitad de un pedido: no contestar solo "Listo." (error real del dueño 6-dic-2026)
R('responde solo con una frase muy corta, por ejemplo \"Listo.\" o \"Con gusto.\"',
  'responde solo con una frase muy corta, por ejemplo \"Listo.\" o \"Con gusto.\" EXCEPCIÓN MUY IMPORTANTE: si hay un pedido a medias (todavía faltan datos para enviar la unidad) y el cliente responde \"sí\", \"ok\", \"listo\" o algo parecido, NUNCA contestes solo \"Listo.\": entiende que quiere seguir con su carrera y dile con claridad qué te falta (por ejemplo \"Para enviarte la unidad me falta la etapa, manzana y solar, y una referencia.\"). Si ya tienes todo, muéstrale el resumen con mostrar_resumen.')
# A mitad de un pedido, las respuestas cortas ("sí", "ok") van al cerebro más inteligente
R("    return dificil ? 'default' : 'quick';", "    if (!dificil && (S.pendiente || S.pendienteLote || /Te recogemos en|me falta|necesito|Indícame/.test(((S.msgs.filter(function(m){ return m.de === 'robot'; }).slice(-1)[0]) || {}).texto || ''))) dificil = true;\n    return dificil ? 'default' : 'quick';")

# Respuesta corta: solo "Listo." (pedido del dueño 6-dic-2026: ni "Con gusto." ni "De nada.")
R('responde solo con una frase muy corta, por ejemplo "Listo." o "Con gusto." EXCEPCIÓN', 'responde solo "Listo." (NUNCA "Con gusto." ni "De nada."), PERO "Listo." ÚNICAMENTE cuando su carrera YA FUE ENVIADA y no queda nada pendiente; en cualquier otro momento un "sí", "ok", "dale" o "listo" significa que quiere la unidad: si ya tienes recogida, referencia y destino usa mostrar_resumen, y si falta algo dile exactamente qué falta. El cliente NUNCA debe quedarse pensando que su carrera fue enviada si no lo fue. EXCEPCIÓN')

# La respuesta corta FIJA (sin IA) solo justo después de que la carrera ya fue enviada; y siempre "Listo." (pedido del dueño 6-dic-2026)
R("    if (!ant || ant.de !== 'robot') return false;", "    if (!ant || ant.de !== 'robot') return false;\n    if (!/fue enviada|fueron enviadas|Gracias por viajar/.test(ant.texto)) return false;   // a mitad de un pedido lo lee la IA: nunca \"Listo.\" que haga creer que ya se envió")
R("    var r = /gracias/.test(t) ? 'Con gusto.' : 'Listo.';\n    if (ant.texto === r) r = r === 'Listo.' ? 'Perfecto.' : 'A ti.';", "    var r = 'Listo.';")

# Después de dar un precio, siempre preguntar si quiere la unidad (pedido del dueño 6-dic-2026)
R("'OTROS: el cliente PUEDE pedir otra carrera aunque", "'DESPUÉS DE DAR UN PRECIO (o una cotización): nunca termines solo con el precio. Si ya tienes recogida, referencia y destino, usa mostrar_resumen en ese MISMO turno para que el cliente confirme con un solo Sí. Si falta algún dato, termina con: \"¿Deseas que te enviemos una unidad? Para eso solo me falta …\" (di exactamente qué falta).',\n      'OTROS: el cliente PUEDE pedir otra carrera aunque")

# (6-dic-2026) Se quitó el reinicio del micrófono a los 12 s: hacía que Chrome dijera que no podía conectarse al micrófono.


# ---------- Pedido grande que llega de a poco (pedido del dueño 6-dic-2026) ----------
R("    estado += textoPanel();", "    estado += textoPanel() + textoLista();")
R("    if (!dificil && (S.pendiente || S.pendienteLote ||", "    if (!dificil && (S.pendiente || S.pendienteLote || (S.listaLote && S.listaLote.length) ||")
R("Máximo 30 carreras por mensaje.", "Máximo 30 carreras por pedido. SI LAS MANDA DE A POCO (una o varias por mensaje, o con otras conversaciones en medio): guarda cada carrera nueva con agregar_a_lista apenas llegue (sin repetir las que ya están en LISTA DEL PEDIDO GRANDE), dile cuántas llevan (\"Llevamos 12 de 30, envíame la siguiente\") y, cuando diga que ya terminó o lleguen todas las que anunció, usa mostrar_varias SIN carreras para mostrarle el resumen de toda la lista y que confirme con un solo Sí. Si quiere quitar o corregir una, usa quitar_de_lista y vuelve a agregarla corregida.")

# ---------- Cada llamada empieza totalmente limpia (pedido del dueño 6-dic-2026) ----------
# Sin tocar cómo escucha ni cómo habla (la versión 10/10): solo se limpia lo que quedaba de la llamada anterior.
R("""  function colgar(motivo){
    S.llamada = false; pararEscucha();""", """  function limpiarLlamada(){   // ambos micrófonos cerrados, voz callada, cola y marcas en cero
    LL.gen = (LL.gen || 0) + 1; LL.n = (LL.n || 0) + 1;
    try { pararVigia(); } catch (e) { } pararEscucha();
    try { speechSynthesis.cancel(); } catch (e) { } try { if (LL.voz) LL.voz.stop(); } catch (e) { }
    cola = Promise.resolve(); clearTimeout(LL.tMomento);
    LL.hablando = false; LL.escuchando = false; LL.diciendo = ''; LL.diciendoTodo = []; LL.ecoHasta = 0; LL.sordoHasta = 0; LL.trabado = 0; LL.momento = null;
  }
  // Pantalla encendida mientras dura la llamada (si el teléfono se bloquea solo, el navegador corta el micrófono)
  function pantallaEncendida(si){
    try {
      if (si && navigator.wakeLock && !LL.pantalla) navigator.wakeLock.request('screen').then(function(w){ LL.pantalla = w; w.addEventListener('release', function(){ LL.pantalla = null; }); }, function(){ });
      if (!si && LL.pantalla) { LL.pantalla.release(); LL.pantalla = null; }
    } catch (e) { }
  }
  document.addEventListener('visibilitychange', function(){ if (S.llamada && !document.hidden) pantallaEncendida(true); });
  function colgar(motivo){
    S.llamada = false; limpiarLlamada(); pantallaEncendida(false); S.pensando = false;""")
R("""    S.llamada = true; LL.hablados = S.msgs.length; LL.fin = false; LL.t0 = Date.now();""",
  """    limpiarLlamada(); pantallaEncendida(true);
    S.llamada = true; LL.hablados = S.msgs.length; LL.fin = false; LL.t0 = Date.now();""")
# Una respuesta que llega tarde (de una llamada que ya terminó) no se dice en la llamada siguiente
R("    iaConReglas(prompt, { tools: HERRAMIENTAS, modelTier: nivelIA(), cache: false }).then(function(r){",
  "    var deLlamada = S.llamada ? LL.n : 0;\n    iaConReglas(prompt, { tools: HERRAMIENTAS, modelTier: nivelIA(), cache: false }).then(function(r){\n      if (deLlamada && (!S.llamada || deLlamada !== LL.n)) { S.pensando = false; pintarChat(); return; }   // era de una llamada que ya terminó")

# ---------- Nunca quedarse callado (error real del dueño 6-dic-2026: "gracias, te volveré a llamar" → silencio) ----------
R("      if (S.recienCreada) final = mensajeCreada();\n      S.msgs.push({ de: 'robot', texto: final, t: Date.now() });",
  "      if (S.recienCreada) final = mensajeCreada();\n      if (!String(final || '').replace(/[\\s.,;:!¡?¿-]/g, '')) final = respuestaDeRespaldo();   // nunca un mensaje vacío ni silencio\n      S.msgs.push({ de: 'robot', texto: final, t: Date.now() });")
R("'OTROS: el cliente PUEDE pedir otra carrera aunque", "'DESPEDIDAS: si el cliente agradece o se despide (\"gracias\", \"te vuelvo a llamar\", \"chao\"), respóndele SIEMPRE con una despedida corta y amable, por ejemplo \"Aquí estamos cuando nos necesites. Que tengas un excelente día.\" Nunca dejes un mensaje sin respuesta ni un mensaje vacío.',\n      'OTROS: el cliente PUEDE pedir otra carrera aunque")

# ---------- Lo real: crear la carrera, avisos de verdad, cancelar ----------
R("  pintarChat(); pintarPanel();\n})();\n</script>", open(os.path.join(RAIZ, 'herramientas/bot_publico_real.js')).read() + "\n  pintarChat(); pintarPanel(); revisarFicha(); seguirCarreras();\n})();\n</script>")

os.makedirs(os.path.join(RAIZ, 'pedir'), exist_ok=True)
open(os.path.join(RAIZ, 'pedir/index.html'), 'w').write(s)
print('listo pedir/index.html', len(s))
