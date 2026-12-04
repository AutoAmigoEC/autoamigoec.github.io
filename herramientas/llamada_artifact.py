#!/usr/bin/env python3
"""Arma la prueba de la LLAMADA como artifact de Claude (pedido del dueño 3-dic-2026: "probarlo sin pagar, con mis tokens de aquí").
Es la MISMA página prueba-cliente/llamada.html, con tres cambios:
  - cerebro: Claude con la cuenta del dueño (capacidad `sample`), con las mismas instrucciones, herramientas y revisor de estilo;
  - oído: el dictado de Claude (capacidad `dictation`) en vez del reconocedor de Chrome;
  - mapa: los lugares van junto a la página (lugares/<letra>.json), igual que la prueba del chat.
La voz sigue siendo la "voz siempre igual" del navegador.
Uso: python3 herramientas/llamada_artifact.py CARPETA_SALIDA CARPETA_LUGARES
"""
import os, re, shutil, sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sal, lugares = sys.argv[1], sys.argv[2]
os.makedirs(sal, exist_ok=True)
s = open(os.path.join(RAIZ, 'prueba-cliente/llamada.html')).read()
leer = lambda p: open(os.path.join(RAIZ, p)).read()

def R(a, b, n=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, n)

# Página sin esqueleto (el artifact lo pone): título y estilos arriba
cab = re.search(r'<title>.*?</title>', s, re.S).group(0)
est = re.search(r'<style>.*?</style>', s, re.S).group(0).replace(':root{', ':root{color-scheme:dark;', 1)
cuerpo = re.search(r'<body>(.*)</body>', s, re.S).group(1)
s = cab + '\n' + est + '\n' + cuerpo

# Módulos en línea
for src, archivo in (('motor-lugares.js?v=3', 'prueba-cliente/motor-lugares.js'), ('lugares-aprobados.js?v=1', 'prueba-cliente/lugares-aprobados.js'),
                     ('../robot/revisor-estilo.js?v=3', 'robot/revisor-estilo.js')):
    R('<script src="%s"></script>' % src, '<script>\n' + leer(archivo).replace('if (typeof module', '// if (typeof module') + '\n</script>')
R("var estilo = fetch('../robot/estilo-aprobado.md?v=' + Date.now()).then(function (r) { return r.text(); }, function () { return ''; });",
  "var estilo = Promise.resolve(ESTILO_APROBADO);")
R("la misma ley del chat). */\n(function () {", "la misma ley del chat). */\nvar ESTILO_APROBADO = " + repr(leer('robot/estilo-aprobado.md')).replace('</', '<\\/') + ";\n(function () {")

# Mapa: lugares junto a la página
R("fetch('../mapas/paquetes/ec/' + c + '.json')", "fetch('lugares/' + c + '.json')")
R("var q = pl[k++], c = MotorLugares.clave(q, 2);", "var q = pl[k++], c = MotorLugares.clave(q, 1);")
R("cl.forEach(function (w) { letras[w.slice(0, 2)] = 1; });", "cl.forEach(function (w) { letras[w.slice(0, 1)] = 1; });")
R("fetch('../mapas/paquetes/ec/' + k + '.json')", "fetch('lugares/' + k + '.json')")

# Solo el modo Claude; sin servidor
R('<label class="voz">Modo: <select id="modo">', '<label class="voz" hidden>Modo: <select id="modo">')
R('<label class="voz">Voz de la operadora: <select id="voz"></select></label>', '<label class="voz" hidden>Voz de la operadora: <select id="voz"></select></label>')
R("Prueba: no se envía ninguna carrera a los conductores. Mejor con audífonos.", "Prueba con tu cuenta de Claude: no se envía ninguna carrera a los conductores. Usa Chrome en la compu.")
i = s.index("  fetch('llamada-servidor.json"); j = s.index("  });", i) + len("  });")
s = s[:i] + """  SRV = 'artifact';
  var samp = null, dict = null;
  if (window.claude) { claude.use('sample').then(function (x) { samp = x; }); claude.use('dictation').then(function (x) { dict = x; if (x) prepararDictado(); }); }""" + s[j:]
R("selModo.value = ['natural', 'fija', 'igual', 'claude'].indexOf(mg) >= 0 ? mg : 'claude';", "selModo.value = 'claude';")

# Oído: el dictado de Claude empieza con el toque de Llamar (sin esperar nada antes)
R("""  function llamar() {
    if (enLlamada) return;""", """  function llamar() {
    if (enLlamada) return;
    if (!dict || !samp) { sub(!samp ? 'Esta vista no puede usar Claude. Ábrela en claude.ai.' : 'El dictado solo funciona en Chrome en la compu (o la app de escritorio).'); return; }
    dict.start({ language: 'es' }).catch(function (e) { sub(e && e.code === 'not_granted' ? 'Necesito permiso para usar el micrófono (menú Permisos del artifact).' : 'Micrófono: ' + (e && (e.message || e.code) || e)); if (enLlamada) colgar(''); });""")
R("    var mic = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });",
  "    var mic = Promise.resolve(null);")
R("Promise.all([estilo, mic, ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })))]).then(function (r) {\n        micStream = r[1];",
  "Promise.all([estilo, mic]).then(function (r) {\n        micStream = null;")
R("        empezarMicrofono(); empezarOido();\n        var hola", "        var hola")
R("    enLlamada = false; clearInterval(reloj); callarRobot(); pararOido();", "    enLlamada = false; clearInterval(reloj); callarRobot(); pararOido(); try { if (dict) dict.stop(); } catch (e) { }")

R("  function pararOido() {", r"""  // Dictado de Claude: lo parcial sirve para callar a la operadora al instante; lo final se junta y se manda al cerebro
  var acumulado = '', envioT = null, finHabla = 0;
  function reiniciarOidoArtefacto() { acumulado = ''; clearTimeout(envioT); envioT = null; finHabla = 0; }
  function robotReciente() { return nivelRobot().suena || Date.now() - finHabla < 2500; }
  function prepararDictado() {
    dict.onPartial(function (e) {
      var t = (e.text || '').trim(); if (!enLlamada || !t) return;
      var nuevas = palabrasNuevas(t).length;
      if (robotReciente() && esEco(t) && !nuevas) return;
      oyeCliente = Date.now(); clearTimeout(envioT);
      if (nivelRobot().suena && Date.now() > ajaHasta && nuevas) meInterrumpio();
    });
    dict.onFinal(function (e) {
      var t = (e.text || '').trim(); if (!enLlamada || !t) return;
      if (robotReciente() && esEco(t) && !palabrasNuevas(t).length) return;
      acumulado += (acumulado ? ' ' : '') + t; clearTimeout(envioT); envioT = setTimeout(enviarAcumulado, 650);
    });
    dict.onState(function (e) { if (e.state === 'idle' && enLlamada && e.reason && e.reason !== 'stopped') sub('El micrófono se detuvo (' + e.reason + '). Cuelga y vuelve a llamar.'); });
  }
  function enviarAcumulado() {
    var t = acumulado; acumulado = ''; if (!t || !enLlamada) return;
    lineas.c = null; linea('c', t);
    alCerebro(t + (interrumpida ? ' (Te interrumpió mientras hablabas: no repitas lo que estabas diciendo; responde directo a esto, corto y natural.)' : ''));
    dichoRobot = ''; interrumpida = false;
  }
  function pararOido() {""")
R("u.onend = function () {", "u.onend = function () { finHabla = Date.now();")

# Cerebro: Claude con la cuenta del dueño (sample), con las mismas herramientas
i = s.index("    pedidoClaude = new AbortController();\n    fetch(SRV + '/voz/claude'")
j = s.index("  // ---------- Modo \"voz fija\"")
s = s[:i] + r"""    pedidoClaude = new AbortController();
    var MODELOS = { 'claude-sonnet-5-5': 'default', 'claude-haiku-5-5': 'quick', 'claude-opus-5-5': 'complex' }, m = $('#cerebro').value;
    var msgs = historia.map(function (h, k) { return { role: h.role, content: k === 0 ? instrClaude + '\n\n' + h.content : String(h.content) }; });
    var herr = HERR_CLAUDE.map(function (h) { return { name: h.name, description: h.description, inputSchema: h.input_schema, execute: function (inp) { return ejecutar(h.name, inp || {}); } }; });
    samp(msgs, { model: m, modelTier: MODELOS[m] || 'default', effort: 'low', cache: false, signal: pedidoClaude.signal, tools: herr })
      .then(function (res) {
        clearTimeout(espera);
        if (g !== generacion || !enLlamada) return;
        var texto = String(res.text || '').trim();
        historia.push({ role: 'assistant', content: texto || '…' });
        if (!texto) { if (colgarPedido) { colgarPedido = false; colgar('La operadora terminó la llamada.'); } return; }
        if (window.RevisorEstilo) texto = RevisorEstilo.revisarEstilo(texto).texto;   // la forma de hablar aprobada es ley
        lineas.r = null; linea('r', texto); dichoRobot = (dichoRobot + ' ' + texto).slice(-600); nuevaRespuesta(); decir(texto, true);
        if (colgarPedido) { colgarPedido = false; colgarAlTerminar = true; }
        if (res.modelApplied === undefined && m) $('#nota').textContent = 'Contestó el nivel ' + res.modelTierApplied + ' (el modelo elegido no estaba disponible).';
      }, function (e) {
        clearTimeout(espera);
        if (e && e.code === 'cancelled') return;
        if (g === generacion) sub(e && e.code === 'rate_limited' ? 'Llegaste al límite de uso de Claude por ahora.' : 'Claude no respondió: ' + (e && (e.message || e.code) || e));
      });
  }

""" + s[j:]
open(os.path.join(sal, 'index.html'), 'w').write(s)
os.makedirs(os.path.join(sal, 'lugares'), exist_ok=True)
for f in os.listdir(lugares):
    shutil.copy(os.path.join(lugares, f), os.path.join(sal, 'lugares', f))
print('listo', len(s))
