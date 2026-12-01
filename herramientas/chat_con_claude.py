#!/usr/bin/env python3
"""Arma la versión del chat de prueba que usa a Claude como inteligencia (para probar "como si ya tuviera IA").
Toma prueba-cliente/chat.html tal cual y solo cambia:
  - la inteligencia: en vez del servidor (Gemini), pregunta a Claude desde la página publicada (sample.json);
  - los lugares: un paquete reducido de Guayaquil, Samborondón, Daule y Durán, incluido en la misma página publicada.
Uso: python3 herramientas/chat_con_claude.py CARPETA_SALIDA
"""
import glob, json, os, sys, unicodedata

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sal = sys.argv[1]
os.makedirs(os.path.join(sal, 'lugares'), exist_ok=True)

def norm(t):
    return unicodedata.normalize('NFD', t.lower()).encode('ascii', 'ignore').decode()

# Paquete reducido: zona de Guayaquil, partido por la primera letra de cada palabra (26 archivos) del nombre
grupos = {}
for f in glob.glob(os.path.join(RAIZ, 'mapas/paquetes/ec/*.json')):
    if f.endswith('info.json'):
        continue
    for r in json.load(open(f)):
        if -2.35 < r[1] < -1.85 and -80.15 < r[2] < -79.75:
            for w in set(norm(r[0]).replace('-', ' ').split()):
                if len(w) >= 2 and w[0] in 'abcdefghijklmnopqrstuvwxyz':
                    grupos.setdefault(w[0], {})[tuple(r[:3])] = r
for k, v in grupos.items():
    json.dump(list(v.values()), open(os.path.join(sal, 'lugares', k + '.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

s = open(os.path.join(RAIZ, 'prueba-cliente/chat.html')).read()
def R(a, b):
    global s
    assert a in s, a[:80]
    s = s.replace(a, b, 1)

R("fetch('chat-servidor.json?v=' + Date.now())", "Promise.resolve({ ok: false })")
R("fetch('../mapas/paquetes/ec/' + larga.slice(0, 2) + '.json')", "fetch('lugares/' + larga.slice(0, 1) + '.json')")
R("$('#est').textContent = 'Modo de prueba · sin servidor';", "$('#est').textContent = 'Prueba con inteligencia (Claude)';")
# La inteligencia: Claude lee TODO lo que escribe el cliente (mismo lector aprobado que irá en el servidor)
R("  function leerConIA(t) {\n    if (!SRV) return Promise.resolve(lectorPropio(t));",
  r"""  var IA = null; try { window.claude && window.claude.use('sample').then(function (x) { IA = x; }); } catch (e) { }
  function promptLector(t) {
    var PASOS = { dir: 'pidiendo la dirección de recogida', ref: 'pidiendo la referencia', dest: 'pidiendo el destino', confirmar: 'esperando que confirme el resumen', corregir: 'preguntando qué corregir', cot_o: 'preguntando el origen para cotizar', cot_d: 'preguntando el destino para cotizar', cotizado: 'acaba de dar un precio y preguntó si le envía una unidad', menu: 'inicio' };
    var hist = S.mensajes.slice(-6).map(function (m) { return (m.de === 'cliente' ? 'CLIENTE: ' : 'ROBOT: ') + m.texto; }).join('\n');
    return [
      'Eres el LECTOR DE DATOS del chat de AutoAmigo (unidades de transporte en Guayaquil, Samborondón, Daule y Durán, Ecuador). No conversas: lees el último mensaje del cliente y devuelves JSON.',
      'Datos que ya tenemos: ' + JSON.stringify({ direccion: S.b.dir ? S.b.dir.nombre : null, referencia: S.b.ref === undefined ? null : S.b.ref, destino: S.b.dest === undefined ? null : (S.b.dest ? S.b.dest.nombre : 'sin destino') }),
      'Paso actual del robot: ' + (PASOS[S.paso] || 'inicio') + '.',
      'Últimos mensajes:\n' + hist,
      'ÚLTIMO MENSAJE DEL CLIENTE: "' + t + '"',
      'Devuelve SOLO un JSON con: "intencion" ("pedir", "cotizar", "confirmar", "corregir", "cancelar", "central", "otro"), "sector" (sector, urbanización o lugar principal de recogida, bien escrito, o null), "detalle" (etapa, manzana, solar, villa o calle con formato "etapa Barlovento, Mz 3, solar 3", o null), "referencia" (o null), "sin_referencia" (true si dice que no tiene), "destino" (bien escrito, o null), "sin_destino" (true si no sabe o va con taxímetro), "cot_origen" y "cot_destino" (si pregunta el precio entre lugares; null si no los dice), "respuesta" (SOLO si intencion es "otro": respuesta corta y formal, de tú, nunca "usted", nunca "taxi" sino "unidad", sin emojis; si no, null).',
      'Reglas: la etapa, manzana o solar COMPLETAN el sector, no lo reemplazan. Corrige la ortografía ("isla mocli" → "Isla Mocolí", "etapaba varlovento" → etapa Barlovento, "el dorado" → C.C. El Dorado). Si responde a lo que el robot preguntó (por ejemplo da solo un lugar cuando se le pidió el destino), ponlo en el campo de ese paso. "Sí", "dale", "ok" cuando se espera confirmar = "confirmar". Si pregunta algo de AutoAmigo, usa "otro" y responde con estos datos: tarifa del taxímetro con arranque $0.50, $0.50 por km, $0.05 cada 30 segundos de espera, carrera mínima $2.50, pago en efectivo; atendemos las 24 horas. Si pide algo que no sabes, dile que la central le escribirá por este chat.'
    ].join('\n');
  }
  function leerConIA(t) {
    if (!SRV && IA) { usosIA++; return IA.json(promptLector(t), { modelTier: 'quick', cache: false }).then(function (j) { return j && typeof j === 'object' ? j : lectorPropio(t); }, function (e) { if (e && e.code === 'not_granted') IA = null; return lectorPropio(t); }); }
    if (!SRV) return Promise.resolve(lectorPropio(t));""")
open(os.path.join(sal, 'index.html'), 'w').write(s)
print(len(grupos), 'archivos de lugares')
