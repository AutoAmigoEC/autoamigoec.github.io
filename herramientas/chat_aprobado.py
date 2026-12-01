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
aprobado = aprobado.replace("$('#c-nombre').value", "''").replace("$('#c-tel').value", "''")
responder = responder.replace("    if ($('#c-modo').value === 'plantillas') { responderPlantillas(); return; }\n", "")
responder = responder.replace("$('#c-nivel').value || 'quick'", "'quick'")
# Arreglo pedido por el dueño (30-nov): no volver a pedir la referencia (ni el destino) si el cliente ya la dio
A1 = "    var prompt = instrucciones() + '\\n\\nCONVERSACIÓN HASTA AHORA:\\n' + conversacion() +"
assert A1 in responder
responder = responder.replace(A1, "    var ya = yaDados();\n    var prompt = instrucciones() + (ya.length ? '\\nEL CLIENTE YA DIO (NO lo vuelvas a pedir): ' + ya.join('; ') + '.' : '') + '\\n\\nCONVERSACIÓN HASTA AHORA:\\n' + conversacion() +")
A2 = "      if (S.recienCreada) final ="
assert A2 in responder
responder = responder.replace(A2, "      final = sinRepetir(final);\n" + A2)
# Arreglo pedido por el dueño (30-nov): si el cliente solo dice "gracias", "está bien", "ok"… y ya se le explicó, respuesta corta
A3 = "    if (!sample) { mostrarSinIA(); return; }\n    S.turno = {};"
assert A3 in responder
responder = responder.replace(A3, "    if (respuestaCorta()) return;\n" + A3)
A4 = "\\n\\nCONVERSACIÓN HASTA AHORA:\\n' + conversacion() +"
assert A4 in responder
responder = responder.replace(A4, "\\nRESPUESTAS CORTAS: si el cliente solo agradece o responde \"ok\", \"está bien\", \"listo\" o \"perfecto\" y no pide nada nuevo, NO repitas información que ya le diste: responde solo con una frase muy corta, por ejemplo \"Listo.\" o \"Con gusto.\"" + A4)


CLIP = 'el clip 📎 → Ubicación'
cuerpo = (conductores + etq + referencias + tabla + aprobado + sies + responder).replace(CLIP, 'el botón 📍')
assert '$(\'#c-' not in cuerpo, 'quedó un campo del simulador'

html = open(os.path.join(RAIZ, 'prueba-cliente/chat.html')).read()
html = html[:html.index('<script>')]
html = html.replace('<small id="est">Asistente · responde al instante</small>', '<small id="est">en línea</small>')
html = html.replace('<div class="pie">', '<div class="sim" id="sim" hidden></div>\n  <div class="pie">')
html = html.replace('</style>', '''  .m.auto{align-self:flex-start;background:#fff;border-bottom-left-radius:6px;border-left:3px solid var(--rojo)}
  .m.auto .et{display:block;font-size:10.5px;font-weight:800;color:var(--rojo);letter-spacing:.04em;text-transform:uppercase;margin-bottom:2px}
  .estrellas{align-self:flex-start;display:flex;gap:6px}
  .estrellas button{border:0;background:#fff;border-radius:12px;width:44px;height:44px;font-size:22px;color:#F5B301;cursor:pointer;box-shadow:0 1px 2px rgba(16,24,40,.08)}
  .sim{flex:none;background:#FFF8E6;border-top:1px dashed #E7B54A;padding:8px 10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px}
  .sim .t{flex:1 1 150px;color:#7A4B00;font-weight:600;line-height:1.3}
  .sim button{border:0;background:var(--navy);color:#fff;border-radius:10px;padding:9px 12px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
</style>''')
html = html.replace('<span class="prueba">PRUEBA</span>', '<button class="prueba" id="nueva" style="border:0;color:#fff;font:inherit;font-size:11px;font-weight:700;cursor:pointer">NUEVA CONVERSACIÓN</button>')

script = r'''<script>
/* AutoAmigo · prueba del chat con EL ROBOT APROBADO (2-nov-2026). Claude hace de inteligencia, como en el simulador aprobado. */
(function(){
  var $ = function(s){ return document.querySelector(s); };
  var S = { msgs: [], carreras: [], numero: 30214, pensando: false, pendiente: null, turno: {}, d: {} };
''' + cuerpo.split("  var sample = null")[0] + r'''
  function escogerEjemplos(){ var a = REFERENCIAS.slice().sort(function(){ return Math.random() - 0.5; }); return [a[0], a[1]]; }
  S.ej = escogerEjemplos();
  try { var g = JSON.parse(localStorage.getItem('aa_chat_aprobado') || 'null'); if (g && g.msgs) { S = g; S.pensando = false; S.turno = {}; } } catch (e) { }
  var sample = null;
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
    if (i < 0) { el.hidden = true; el.innerHTML = ''; return; }
    var c = S.carreras[i], e = ETQ[c.estado], b = '';
    if (c.estado === 'buscando') b = '<button data-a="acepta" data-i="' + i + '">Simular: un conductor acepta</button>';
    if (c.estado === 'aceptada') b = c.llego ? '<button data-a="viaje" data-i="' + i + '">Simular: inicia el taxímetro</button>' : '<button data-a="llego" data-i="' + i + '">Simular: el conductor llegó</button>';
    if (c.estado === 'viaje') b = '<button data-a="fin" data-i="' + i + '">Simular: finaliza la carrera</button>';
    el.hidden = false;
    el.innerHTML = '<span class="t">Prueba · carrera #' + c.numero + ': ' + (c.llego && c.estado === 'aceptada' ? 'Conductor esperando' : e[0]) + (c.cond ? ' (U' + c.cond[0] + ')' : '') + '</span>' + b;
  }
  // Lo que el cliente ya dio en la carrera que se está armando (desde la última carrera creada)
  function yaDados(){
    var desde = 0, r = null, d = null;
    S.msgs.forEach(function(m, k){ if (m.de === 'robot' && /Tu carrera ya fue enviada|no se envió ninguna carrera|fue cancelada/.test(m.texto)) desde = k + 1; });
    S.msgs.slice(desde).forEach(function(m){
      if (m.de !== 'robot') return;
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
  var VAC = { el:1, la:1, los:1, las:1, de:1, del:1, en:1, al:1, y:1, a:1, por:1, calle:1, av:1, avenida:1, cdla:1, ciudadela:1, centro:1, comercial:1, cc:1, mz:1, manzana:1, solar:1, villa:1, etapa:1, via:1 };
  function buscar(texto){
    var todo = norm(texto).split(' '), nums = todo.filter(function(w){ return /^\d{1,2}$/.test(w); }).slice(0, 2);
    var ws = todo.filter(function(w){ return w.length >= 2 && !VAC[w] && !/^\d+$/.test(w); });
    if (!ws.length) return Promise.resolve([]);
    var larga = ws.slice().sort(function(a, b){ return b.length - a.length; })[0];
    return fetch('lugares/' + larga[0] + '.json').then(function(r){ return r.ok ? r.json() : []; }, function(){ return []; }).then(function(filas){
      var out = [];
      filas.forEach(function(f){
        var nn = norm(f[0]).split(' '), zz = norm(f[4] + ' ' + f[5]).split(' '), p = 0;
        ws.forEach(function(w){ if (nn.indexOf(w) >= 0) p += 3; else if (nn.some(function(x){ return x.indexOf(w) === 0; })) p += 2; else if (zz.some(function(x){ return x.indexOf(w) === 0; })) p += 1.2; });
        if (p < ws.length * 1.5) return;
        nums.forEach(function(d){ if (nn.indexOf(d) >= 0) p += 2.5; else if (nn.some(function(x){ return /^\d+$/.test(x); })) p -= 1; });
        if (ws.some(function(w){ return f[3].indexOf(w) >= 0; })) p += 1.5;
        if (/parking|parqueadero/.test(f[3])) p -= 1.5;
        p -= Math.min(1.2, Math.max(0, nn.length - ws.length - nums.length) * 0.2);
        p += (/^(ciudad|aeropuerto|sector|barrio)/.test(f[3]) ? 0.6 : f[3] === 'calle' ? -0.3 : 0.3) - Math.min(3, kmE(-2.17, -79.92, f[1], f[2]) / 15);
        out.push({ nombre: f[0] + (f[4] ? ', ' + f[4] : '') + (f[5] ? ', ' + f[5] : ''), lat: f[1], lng: f[2], s: p });
      });
      out.sort(function(a, b){ return b.s - a.s; });
      return out.slice(0, 5);
    });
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
    if (q.has('buscar')) return buscar(q.get('buscar')).then(function(l){ return { lugares: l.map(function(x){ return { nombre: x.nombre, lat: x.lat, lng: x.lng }; }) }; });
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
    var c = S.carreras[+b.dataset.i]; if (!c) return;
''' + acciones + '''    pintarPanel(); pintarChat();
  });
  $('#nueva').onclick = function(){ if (S.pensando) return; S = { msgs: [], carreras: [], numero: 30214, pensando: false, pendiente: null, turno: {}, d: {}, ej: escogerEjemplos() }; pintarChat(); pintarPanel(); };
  pintarChat(); pintarPanel();
})();
</script>
</body>
</html>
'''
# Los avisos que el simulador ponía en su panel lateral no existen en nuestro chat
open(os.path.join(sal, 'index.html'), 'w').write(html + script)
print('listo')
