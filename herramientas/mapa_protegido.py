#!/usr/bin/env python3
"""El revisador del mapa del conductor y del cliente (aprobado por el dueño el 25-nov-2026, prueba a2f74ed).

Guarda una huella de cada parte del mapa: movimiento del carro, cámara, zoom, efectos, Ir/Salir,
línea azul, cuadro de abajo y sus animaciones. Antes de cada commit se corre:

    python3 herramientas/mapa_protegido.py            -> dice si alguna parte protegida cambió
    python3 herramientas/mapa_protegido.py --guardar  -> SOLO cuando el dueño pidió ese cambio exacto

Si dice CAMBIÓ y el dueño no lo pidió, se deshace con git (no se publica).

TODO EL TRABAJO (pedido del dueño 4-dic-2026: "ponle revisador a todo nuestro trabajo hecho y mantenerlo siempre así"):
además de las partes del mapa, se guarda la huella de CADA archivo del proyecto (panel, apps, bot, llamada, servidores,
herramientas, imágenes). Si cambia cualquiera, el revisador lo dice. Solo se acepta (--guardar) si el dueño pidió ese cambio.
No se revisan los datos que se regeneran solos (mapas/paquetes) ni la lista de pendientes.
"""
import subprocess
import hashlib, json, re, sys, os

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
HUELLAS = os.path.join(AQUI, 'mapa_protegido.json')

ARCHIVOS = {
    # La prueba del conductor (desde el 26-nov-2026 usa la MISMA pantalla que la app publicada; sim.js pone las carreras y el GPS)
    'prueba-conductor/conductor.js': 'app/conductor.js',
    'prueba-conductor/app.html': ['@css'],
    # La app real (publicada el 26-nov-2026 con el mismo comportamiento aprobado)
    'app/conductor.js': [
        'posSuave', 'nuevaPosSuave', 'objetivoSuave', 'siguiendo', 'suaveK', 'camActual', 'camIr', 'camAhora', 'NAV_META',
        'rumboSeguir', 'aLaVista', 'vistaRecogida', 'ponerRuta', 'pintarFuentes', 'ponerResto', 'pintarBrujula', 'trazar', 'recortarBase', 'seguirFuera', 'pintarMapa',
        'retomar', 'vistaInicio', 'reiniciarCarrera', 'orientarConRuta', 'marcarPasos', 'distPaso', 'rutaNav', 'pedirRuta',
        'proyectar', 'iniciarNav', 'salirNav', 'seguirNav', 'libreArriba', 'vistaNav', 'ajustarFlecha', 'abajoFlecha',
        'relleno', 'rellenoCarro', 'centrar', 'verRuta', 'posBotones', 'deslizarHoja', 'moverMapa', 'animar', 'ponerHTML',
        'igualarNodos', 'render', 'pintarHoja', 'pintarNav', 'alEstadoNav', 'barraMini', 'hojaCarrera',
        '@M.easeTo = function (o)', '@(function cuadro()', 'abajo', 'mueve', 'arriba',
    ],
    'app/conductor.html': ['@css'],
    # La app del cliente (aprobada por el dueño el 26-nov-2026: mapa igual al del conductor, de "Tu viaje" a finalizar)
    'prueba-cliente/app.html': [
        'posSuave', 'nuevaPosSuave', 'objetivoSuave', 'siguiendo', 'suaveK', 'camActual', 'camIr', 'camAhora', 'NAV_META',
        'rumboSeguir', 'aLaVista', 'vistaRecogida', 'margenQueCabe', 'camVista', 'ponerRuta', 'pintarFuentes', 'ponerResto', 'pintarBrujula', 'puntos', 'carro', 'retomar',
        'reiniciarViaje', 'vistaInicio', 'empezarSeguimiento', 'pararSeguimiento', 'orientarConRuta', 'marcarPasos', 'distPaso',
        'rutaSeg', 'pedirRuta', 'ponerMargen', 'proyectar', 'iniciarNav', 'salirNav', 'seguir', 'libreArriba', 'vistaNav',
        'ajustarFlecha', 'abajoFlecha', 'relleno', 'rellenoCarro', 'centrar', 'verRuta', 'calcularRuta', 'cotizar', 'pedir',
        'aceptar', 'llego', 'iniciar', 'finalizar', 'cancelar', 'pintarNav', 'deslizarHoja', 'agrandar', 'achicarSuave', 'poner', 'pasarASeguir',
        'abajo', 'mueve', 'arriba', '@M.easeTo = function (o)', '@(function cuadro()', '@css',
    ],
    # El inicio nuevo del cliente (aprobado por el dueño el 27-nov-2026: será el que se publique).
    # Protege el mapa (igual que app.html) + la pantalla de inicio: su código, sus estilos y los dibujos de "Pide a tu manera".
    'prueba-cliente/inicio-nuevo.html': [
        'posSuave', 'nuevaPosSuave', 'objetivoSuave', 'siguiendo', 'suaveK', 'camActual', 'camIr', 'camAhora', 'NAV_META',
        'rumboSeguir', 'aLaVista', 'vistaRecogida', 'margenQueCabe', 'camVista', 'ponerRuta', 'pintarFuentes', 'ponerResto', 'pintarBrujula', 'puntos', 'carro', 'retomar',
        'reiniciarViaje', 'vistaInicio', 'empezarSeguimiento', 'pararSeguimiento', 'orientarConRuta', 'marcarPasos', 'distPaso',
        'rutaSeg', 'pedirRuta', 'ponerMargen', 'proyectar', 'iniciarNav', 'salirNav', 'seguir', 'libreArriba', 'vistaNav',
        'ajustarFlecha', 'abajoFlecha', 'relleno', 'rellenoCarro', 'centrar', 'verRuta', 'calcularRuta', 'cotizar', 'pedir',
        'aceptar', 'llego', 'iniciar', 'finalizar', 'cancelar', 'pintarNav', 'deslizarHoja', 'agrandar', 'achicarSuave', 'poner', 'pasarASeguir',
        'abajo', 'mueve', 'arriba', '@M.easeTo = function (o)', '@(function cuadro()', '@css',
        'pintarInicio', '@css-inicio',
        '@archivo:prueba-cliente/img/atajos/viaje-dibujo.jpg',
    ],
    # El BOT publicado y su LLAMADA (pedido del dueño 6-dic-2026: "ponle revisador al bot y a la llamada actual").
    # Versión aprobada guardada en la rama bot-aprobado-2026-12-06 (commit 2a4c544). Solo se cambia lo que el dueño pida.
    'pedir/index.html': [
        # llamada: escuchar, hablar, interrumpir, eco, empezar y colgar
        'iniciarLlamada', 'colgar', 'limpiarLlamada', 'pantallaEncendida', 'escuchar', 'pararEscucha', 'hablar', 'interrumpir', 'esEco',
        'revisarLlamada', 'vozNavegador', 'vigilar', 'pararVigia', 'decirCorto', 'paraDecir', 'nuevasPalabras', 'vozFija',
        # bot: cerebro, reglas, resumen, envío de carreras, cuentas e historial
        'sampleServidor', 'instrucciones', 'textoExtra', 'nivelIA', 'respuestaCorta', 'pasoSiguiente', 'yaDados', 'textoResumen',
        'crearEnServidor', 'enviarLote', 'textoLote', 'textoPanel', 'traerHistorial', 'revisarFicha', 'modoFicha', 'mensajeCreada',
    ],
}

def bloque(txt, inicio):
    i = txt.find(inicio)
    if i < 0: return None
    if txt.find(inicio, i + 1) >= 0 and not inicio.startswith('@'): pass
    j = txt.find('{', i)
    n = 0
    for k in range(j, len(txt)):
        if txt[k] == '{': n += 1
        elif txt[k] == '}':
            n -= 1
            if n == 0: return txt[i:k + 1]
    return None

def partes(ruta, nombres):
    txt = open(os.path.join(RAIZ, ruta), encoding='utf-8').read()
    out = {}
    for nom in nombres:
        if nom == '@css':
            m = re.search(r'<style>(.*?)</style>', txt, re.S)
            lineas = [l for l in (m.group(1) if m else '').splitlines() if re.search(r'hoja|nav-|\.bm|\.yo|brujula|b-centrar|b-ruta|fundiendo', l)]
            out[nom] = '\n'.join(lineas)
        elif nom == '@css-inicio':
            m = re.findall(r'<style>(.*?)</style>', txt, re.S)
            lineas = [l for b in m for l in b.splitlines() if re.search(r'\.x-|\.barra|\.uinicio', l)]
            out[nom] = '\n'.join(lineas)
        elif nom.startswith('@archivo:'):
            ruta_a = os.path.join(RAIZ, nom[len('@archivo:'):])
            out[nom] = open(ruta_a, 'rb').read().hex() if os.path.exists(ruta_a) else None
        elif nom.startswith('@'):
            out[nom] = bloque(txt, nom[1:])
        else:
            out[nom] = bloque(txt, 'function ' + nom + '(')
    return out

def huella(s): return None if s is None else hashlib.sha256(s.encode('utf-8')).hexdigest()[:16]

NO_REVISAR = re.compile(r'^(mapas/paquetes/|PENDIENTES\.md$|herramientas/mapa_protegido\.json$)')
def todo_el_trabajo():
    """Huella de cada archivo del proyecto que está en git (menos lo que se regenera solo)."""
    lista = subprocess.run(['git', 'ls-files'], cwd=RAIZ, capture_output=True, text=True).stdout.split('\n')
    out = {}
    for ruta in sorted(x for x in lista if x and not NO_REVISAR.search(x)):
        ab = os.path.join(RAIZ, ruta)
        out[ruta] = hashlib.sha256(open(ab, 'rb').read()).hexdigest()[:16] if os.path.exists(ab) else None
    return out

def main():
    actual = {r: {n: huella(c) for n, c in partes(r, ns if isinstance(ns, list) else ARCHIVOS[ns]).items()} for r, ns in ARCHIVOS.items()}
    actual['@todo'] = todo_el_trabajo()
    if '--guardar' in sys.argv:
        json.dump(actual, open(HUELLAS, 'w'), indent=1, ensure_ascii=False); print('Huellas guardadas.'); return 0
    guard = json.load(open(HUELLAS))
    cambios = [(r, n) for r in actual if r != '@todo' for n in actual[r] if actual[r][n] != guard.get(r, {}).get(n)]
    viejo = guard.get('@todo', {}); nuevo = actual['@todo']
    archivos = sorted(set(viejo) | set(nuevo))
    trabajo = [(a, 'nuevo' if a not in viejo else 'borrado' if a not in nuevo or nuevo[a] is None else 'cambió') for a in archivos if viejo.get(a) != nuevo.get(a)]
    if not cambios and not trabajo: print('OK: el mapa protegido está intacto.\nOK: el bot y la llamada aprobados están intactos.\nOK: todo el trabajo aprobado está intacto.'); return 0
    if cambios:
        print('CAMBIÓ una parte protegida (mapa, bot o llamada):')
        for r, n in cambios: print('  -', r, '→', n)
    else: print('OK: el mapa protegido está intacto.')
    if trabajo:
        print('CAMBIÓ el trabajo aprobado:')
        for a, q in trabajo: print('  -', a, '(' + q + ')')
    print('Solo se permite si el dueño pidió ese cambio exacto. Si no, deshacer con git.')
    return 1

if __name__ == '__main__': sys.exit(main())
