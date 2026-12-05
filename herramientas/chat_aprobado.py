#!/usr/bin/env python3
"""Arma la prueba del chat con EL ROBOT APROBADO (simulador-aprobado.html del 2-nov-2026, "La IA redacta", nivel económico).
Se copian TAL CUAL del simulador aprobado: las instrucciones (estilo, saludo oficial, conversación modelo), las herramientas,
el saludo, el resumen, la cotización, el "sí" que confirma, el mensaje final y los arreglos de palabras.
Lo único que cambia:
  - la pantalla: es nuestro chat (no el teléfono de WhatsApp ni el panel simulado);
  - el mapa: en vez del navegador de Claude, busca en NUESTRO paquete de lugares y mide con OSRM
    (primero usa la misma tabla de distancias por calle del simulador aprobado);
  - "comparte tu ubicación con el clip 📎 → Ubicación" dice "con el botón 📍", porque en nuestro chat es ese botón.
Uso: python3 herramientas/chat_aprobado.py RUTA_DEL_SIMULADOR_APROBADO CARPETA_SALIDA
"""
import os, re, subprocess, sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sim = open(sys.argv[1]).read()
sal = sys.argv[2]
os.makedirs(sal, exist_ok=True)

def entre(a, b):
    i = sim.index(a); j = sim.index(b, i)
    return sim[i:j]

# Piezas del simulador aprobado, tal cual
referencias = entre("  var REFERENCIAS = [", "  var sample = null")
tabla = entre("  // Distancias POR CALLE", "  // Buscar y medir IGUAL que el panel")
aprobado = entre("  function instrucciones(){", "  // ================= CAMINO 1")
sies = entre("  function esSi(t){", "  function responder(){")
conductores = entre("  var CONDUCTORES = [", "  var S = {")
etq = entre("  var ETQ = {", "  function pintarPanel(){")
acciones = entre("    if (b.dataset.a === 'acepta') {", "    pintarPanel(); pintarChat();")
V1 = "    } else if (b.dataset.a === 'viaje') {\n      c.estado = 'viaje';\n"
assert V1 in acciones
acciones = acciones.replace(V1, "    } else if (b.dataset.a === 'llego') {\n      c.llego = true;\n      S.msgs.push({ de: 'auto', t: Date.now(), texto: AVISO_LLEGO(c) });\n" + V1 + "      S.msgs.push({ de: 'auto', t: Date.now(), texto: AVISO_VIAJE });\n")
V2 = "¡Que tengas un excelente día!' });\n"
assert V2 in acciones
acciones = acciones.replace(V2, V2 + "      S.msgs.push({ de: 'auto', t: Date.now() + 1, estrellas: true, texto: AVISO_CALIFICA }); S.califica = { numero: c.numero };\n")
responder = entre("  function responder(){", "  function mostrarSinIA(){")
for txt in (aprobado, responder):
    assert 'consultarMapa' in aprobado
aprobado = aprobado.replace("$('#c-nombre').value", "((S.perfil||{}).nombre||'')").replace("$('#c-tel').value", "''")
responder = responder.replace("    if ($('#c-modo').value === 'plantillas') { responderPlantillas(); return; }\n", "")
responder = responder.replace("$('#c-nivel').value || 'quick'", "nivelIA()")
# Nivel 2 (30-nov): conocimiento de la empresa y nuevas capacidades; mensaje final según sea programada o no
FIJO = "'*Tu carrera ya fue enviada* y estamos buscando la unidad más cercana a tu ubicación.'"
assert responder.count(FIJO) == 2
responder = responder.replace(FIJO, "mensajeCreada()")
# Arreglo pedido por el dueño (30-nov): no volver a pedir la referencia (ni el destino) si el cliente ya la dio
A1 = "    var prompt = instrucciones() + '\\n\\nCONVERSACIÓN HASTA AHORA:\\n' + conversacion() +"
assert A1 in responder
responder = responder.replace(A1, "    var ya = yaDados();\n    var prompt = instrucciones() + (ya.length ? '\\nEL CLIENTE YA DIO (NO lo vuelvas a pedir): ' + ya.join('; ') + '.' : '') + '\\n\\nCONVERSACIÓN HASTA AHORA:\\n' + conversacion() +")
A2 = "      if (S.recienCreada) final ="
assert A2 in responder
AS = "    sample(prompt, { tools: HERRAMIENTAS"
assert AS in responder
responder = responder.replace(AS, "    iaConReglas(prompt, { tools: HERRAMIENTAS")
responder = responder.replace(A2, "      final = sinRepetir(final);\n      final = RevisorEstilo.revisarEstilo(final).texto;\n      final = pasoSiguiente(final);\n" + A2)
# Arreglo pedido por el dueño (30-nov): si el cliente solo dice "gracias", "está bien", "ok"… y ya se le explicó, respuesta corta
A3 = "    if (!sample) { mostrarSinIA(); return; }\n    S.turno = {};"
assert A3 in responder
responder = responder.replace(A3, "    if (respuestaCorta()) return;\n" + A3)
A4 = "\\n\\nCONVERSACIÓN HASTA AHORA:\\n' + conversacion() +"
assert A4 in responder
responder = responder.replace(A4, "\\nRESPUESTAS CORTAS: si el cliente solo agradece o responde \"ok\", \"está bien\", \"listo\" o \"perfecto\" y no pide nada nuevo, NO repitas información que ya le diste: responde solo con una frase muy corta, por ejemplo \"Listo.\" o \"Con gusto.\"" + A4)

A0 = "    var prompt = instrucciones() + "
assert A0 in responder
responder = responder.replace(A0, "    var prompt = instrucciones() + textoExtra() + ")

CLIP = 'el clip 📎 → Ubicación'
cuerpo = (conductores + etq + referencias + tabla + aprobado + sies + responder).replace(CLIP, 'el botón 📍')
assert '$(\'#c-' not in cuerpo, 'quedó un campo del simulador'

html = open(os.path.join(RAIZ, 'prueba-cliente/chat.html')).read()
html = html[:html.index('<script>')]
html = html.replace('<small id="est">Asistente · responde al instante</small>', '<small id="est">en línea</small>')
html = html.replace('<div class="pie">', '<div class="sim" id="sim" hidden></div>\n  <div class="llbar" id="ll"><div class="ll-i"><b>📞 Llamada de prueba · <span id="ll-tiempo">0:00</span></b><span id="ll-est">Conectando…</span><i id="ll-parcial"></i><small id="ll-diag" style="font-size:11px;color:#9AA3C7"></small></div><button id="ll-hablar" hidden>Hablar</button><button id="ll-colgar">Colgar</button></div>\n  <div class="pie">')
html = html.replace('</style>', '''  .m.auto{align-self:flex-start;background:#fff;border-bottom-left-radius:6px;border-left:3px solid var(--rojo)}
  .m.auto .et{display:block;font-size:10.5px;font-weight:800;color:var(--rojo);letter-spacing:.04em;text-transform:uppercase;margin-bottom:2px}
  .estrellas{align-self:flex-start;display:flex;gap:6px}
  .estrellas button{border:0;background:#fff;border-radius:12px;width:44px;height:44px;font-size:22px;color:#F5B301;cursor:pointer;box-shadow:0 1px 2px rgba(16,24,40,.08)}
  .llbar{display:none;flex:none;background:var(--navy);color:#fff;padding:12px 12px calc(env(safe-area-inset-bottom,0px) + 12px);gap:8px;align-items:center}
  body.en-llamada .llbar{display:flex} body.en-llamada .pie{display:none}
  .ll-i{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}.ll-i b{font-size:14px}.ll-i span{font-size:13px;color:#C9CDE6}.ll-i i{font-size:13px;color:#fff;font-style:normal;opacity:.85}
  .llbar button{border:0;border-radius:999px;padding:12px 16px;font:inherit;font-weight:800;font-size:14px;cursor:pointer}
  #ll-hablar{background:#12B76A;color:#fff} #ll-colgar{background:#E5252A;color:#fff}
  .sim{flex:none;background:#FFF8E6;border-top:1px dashed #E7B54A;padding:8px 10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px}
  .sim .t{flex:1 1 150px;color:#7A4B00;font-weight:600;line-height:1.3}
  .sim button{border:0;background:var(--navy);color:#fff;border-radius:10px;padding:9px 12px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
</style>''')
html = html.replace('<span class="prueba">PRUEBA</span>', '<button class="prueba" id="llamar" style="border:0;color:#fff;font:inherit;font-size:11px;font-weight:700;cursor:pointer;background:#12B76A;margin-right:6px">📞 LLAMAR</button><button class="prueba" id="nueva" style="border:0;color:#fff;font:inherit;font-size:11px;font-weight:700;cursor:pointer">NUEVA</button>')

script = r'''<script>
/* AutoAmigo · prueba del chat con EL ROBOT APROBADO (2-nov-2026). Claude hace de inteligencia, como en el simulador aprobado. */
(function(){
  var $ = function(s){ return document.querySelector(s); };
  var S = { msgs: [], carreras: [], numero: 30214, pensando: false, pendiente: null, turno: {}, d: {} };
''' + cuerpo.split("  var sample = null")[0] + r'''
  function escogerEjemplos(){ var a = REFERENCIAS.slice().sort(function(){ return Math.random() - 0.5; }); return [a[0], a[1]]; }
  S.ej = escogerEjemplos();
  try { var g = JSON.parse(localStorage.getItem('aa_chat_aprobado') || 'null'); if (g && g.msgs) { S = g; S.pensando = false; S.turno = {}; } } catch (e) { }
''' + open(os.path.join(RAIZ, 'herramientas/chat_aprobado_extra.js')).read() + open(os.path.join(RAIZ, 'robot/revisor-estilo.js')).read().replace('if (typeof module', '// if (typeof module') + open(os.path.join(RAIZ, 'herramientas/chat_llamada.js')).read() + r'''  var sample = null;
  var iaLista = Promise.resolve(null);
  try { iaLista = window.claude.use('sample').then(function(x){ sample = x; }, function(){ }); } catch (e) { }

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
    S.msgs.forEach(function(m, k){ if (m.de === 'robot' && /Tu carrera ya fue enviada|quedó programada|no se envió ninguna carrera|fue cancelada/.test(m.texto)) desde = k + 1; });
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
    if (/\?/.test(ant.texto)) return false;   // si el robot preguntó algo, el "sí" es una respuesta: lo lee la IA   // solo si el robot ya le respondió justo antes (la primera vez la IA explica)
    var r = /gracias/.test(t) ? 'Con gusto.' : 'Listo.';
    if (ant.texto === r) r = r === 'Listo.' ? 'Perfecto.' : 'A ti.';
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
    if (!S.msgs.length) h += '<div class="chips">' + ['Hola, necesito un taxi', 'Estoy en el Mall del Sol, voy a Urdesa', '¿Cuánto cuesta de Isla Mocolí a Puerto Seymour?'].map(function(t){ return '<button>' + esc(t) + '</button>'; }).join('') + '</div>';
    if (S.pensando) h += '<div class="escribe"><i></i><i></i><i></i></div>';
    var c = $('#msgs'); c.innerHTML = h; c.scrollTop = c.scrollHeight;
    $('#est').textContent = S.pensando ? 'escribiendo…' : 'en línea';
    $('#env').disabled = S.pensando;
    if (!S.pensando) { try { localStorage.setItem('aa_chat_aprobado', JSON.stringify(S)); } catch (e) { } }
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
    S.msgs.push({ de: 'robot', texto: 'La inteligencia artificial no está disponible aquí (o no diste permiso). Abre esta página dentro de Claude y permite el uso de Claude cuando te lo pregunte.', t: Date.now() });
    S.pensando = false; pintarChat();
  }

  // ---------- Mapa: NUESTRO paquete de lugares + rutas por calle (OSRM), con la misma respuesta que daba el mapa del simulador ----------
  function norm(t){ return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function kmE(a, b, c, d){ var r = Math.PI / 180, x = Math.pow(Math.sin((c - a) * r / 2), 2) + Math.cos(a * r) * Math.cos(c * r) * Math.pow(Math.sin((d - b) * r / 2), 2); return 2 * 6371 * Math.asin(Math.sqrt(x)); }
  // Buscador: NUESTRO motor (motor-lugares.js) sobre el paquete de lugares + los lugares conocidos del simulador aprobado;
  // si no encuentra nada, prueba el buscador público (el mismo que usa el panel).
''' + open(os.path.join(RAIZ, 'prueba-cliente/motor-lugares.js')).read().replace('if (typeof module', '// if (typeof module') + r'''
  var CONOCIDOS = DIST.g.map(function(x){ return [x[0], x[1], x[2], 'conocido', '', 'Guayaquil']; });
  var cacheL = {};
  function archivo(letra){ if (!cacheL[letra]) cacheL[letra] = fetch('lugares/' + letra + '.json').then(function(r){ return r.ok ? r.json() : []; }, function(){ return []; }); return cacheL[letra]; }
  function nominatim(texto){
    var ctl = new AbortController(); setTimeout(function(){ ctl.abort(); }, 5000);
    return fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=4&countrycodes=ec&accept-language=es&viewbox=-80.15,-1.85,-79.75,-2.35&q=' + encodeURIComponent(texto), { signal: ctl.signal })
      .then(function(r){ return r.json(); }).then(function(j){ return j.map(function(x){ var pt = String(x.display_name || '').split(','); return { nombre: pt[0].trim(), detalle: pt.slice(1, 3).join(',').trim(), lat: +x.lat, lng: +x.lon }; }); }, function(){ return []; });
  }
  function buscar(texto){
    var pl = MotorLugares.planes(texto), k = 0;
    function intento(){
      if (k >= pl.length) return nominatim(texto);
      var q = pl[k++], letra = MotorLugares.clave(q, 1);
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
    if (i >= 0) return Promise.resolve({ nombre: DIST.g[i][0], lat: DIST.g[i][1], lng: DIST.g[i][2], idx: i });
    return buscar(t).then(function(l){ return l[0] || null; });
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
''' + acciones + r'''    pintarPanel(); pintarChat();
  });
  $('#llamar').onclick = function(){ iniciarLlamada(); };
  $('#ll-colgar').onclick = function(){ colgar('colgaste.'); };
  $('#ll-hablar').onclick = function(){ hablarDictado(); };
  $('#nueva').onclick = function(){ if (S.pensando) return; S = { msgs: [], carreras: [], numero: 30214, pensando: false, pendiente: null, turno: {}, d: {}, ej: escogerEjemplos(), perfil: S.perfil, reportes: [], ejemplos: S.ejemplos || [] }; pintarChat(); pintarPanel(); };
  pintarChat(); pintarPanel();
})();
</script>
</body>
</html>
'''
# Los avisos que el simulador ponía en su panel lateral no existen en nuestro chat
# Error real del dueño (5-dic-2026): al cotizar se borraban las líneas con "$" o "taxímetro", y con ellas la respuesta sobre la mascota
# ("se suman $2.00 por cada mascota al valor del taxímetro"). Esas líneas de extras se conservan.
_viejo = "return !/km|\\$\\d|taxímetro/i.test(l); }"
assert _viejo in script, 'filtro de la cotización'
script = script.replace(_viejo, "return !/km|\\$\\d|taxímetro/i.test(l) || (/mascota|perro|gato|coche|silla de ruedas/i.test(l) && !/km/i.test(l)); }")
open(os.path.join(sal, 'index.html'), 'w').write(html + script)
print('listo')
