#!/usr/bin/env python3
"""Arma el servidor del bot CON el robot telefónico (pedido del dueño 12-dic-2026).

robot/worker-bot-telefono.js = robot/worker-bot.js (igual) + robot/telefono.js + el robot aprobado de pedir/index.html
copiado tal cual dentro de crearRobot(). Así el teléfono usa exactamente las mismas reglas que la llamada de la página.
Ese archivo es el que se pega en Cloudflare (worker autoamigo-bot). Volver a correr esto cada vez que cambie el bot.
"""
import os, re
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
leer = lambda r: open(os.path.join(RAIZ, r), encoding='utf-8').read()

bot = leer('robot/worker-bot.js')
assert bot.count('export default {') == 1
bot = bot.replace('export default {', 'const BOT = {', 1)

tel = leer('robot/telefono.js') + '\n' + leer('robot/telefono2.js')   # opción 1 (/tel/) y opción 2 (/tel2/, oído y voz nuestros)

pag = leer('pedir-prueba/index.html')   # el teléfono usa la versión de PRUEBA del robot (dueño 12-dic-2026)
i = pag.index('<script>\n/* AutoAmigo') + len('<script>\n')
j = pag.index('</script>', i)
js = pag[i:j].rstrip()
assert js.endswith('})();'), js[-40:]
cuerpo = js[js.index('(function(){') + len('(function(){'):-len('})();')]

ENGANCHE = r'''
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
'''

fabrica = ('\n// ==================== EL ROBOT APROBADO (copiado de pedir-prueba/index.html por herramientas/armar_telefono.py) ====================\n'
  'function crearRobot(G){\n'
  '  var window = G, document = G.document, localStorage = G.localStorage, sessionStorage = G.localStorage, navigator = G.navigator, location = G.location,\n'
  '      speechSynthesis = G.speechSynthesis, SpeechSynthesisUtterance = G.SpeechSynthesisUtterance, alert = G.alert, confirm = G.confirm,\n'
  '      addEventListener = G.addEventListener, removeEventListener = G.removeEventListener, requestAnimationFrame = G.requestAnimationFrame, matchMedia = G.matchMedia,\n'
  '      setInterval = G.setInterval, clearInterval = G.clearInterval, fetch = G.fetch, Date = G.Date, AudioContext, webkitAudioContext;\n'
  + cuerpo + ENGANCHE + '}\n')

salida = ('/* GENERADO por herramientas/armar_telefono.py — no editar a mano. Se pega completo en Cloudflare (worker autoamigo-bot). */\n'
  + bot + '\n' + tel + fabrica +
  '\nexport default {\n  async fetch(req, env, ctx) {\n    if (/\\/tel2\\//.test(new URL(req.url).pathname)) return telefono2(req, env, ctx);\n    if (/\\/tel\\//.test(new URL(req.url).pathname)) return telefono(req, env, ctx);\n    return BOT.fetch(req, env, ctx);\n  }\n};\n')
open(os.path.join(RAIZ, 'robot/worker-bot-telefono.js'), 'w', encoding='utf-8').write(salida)
print('robot/worker-bot-telefono.js', len(salida.encode()) // 1024, 'KB')
# Revisa que el archivo no tenga errores de escritura antes de pegarlo en Cloudflare
import shutil, subprocess, tempfile
if shutil.which('node'):
    tmp = os.path.join(tempfile.gettempdir(), 'revisar-worker-telefono.mjs')
    open(tmp, 'w', encoding='utf-8').write(salida)
    r = subprocess.run(['node', '--check', tmp], capture_output=True, text=True)
    if r.returncode: raise SystemExit('ERROR DE ESCRITURA en el código armado:\n' + r.stderr[:800])
    print('revisado con node: sin errores de escritura')
