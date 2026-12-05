#!/usr/bin/env python3
"""Compara NUESTRO mapa dibujado (ecuador.pmtiles, armado con Planetiler) con OpenFreeMap (pedido del dueño 4-dic-2026).
1) Estilo: baja el estilo "liberty" de OpenFreeMap y lo guarda como copia nuestra; compara línea por línea (solo debe cambiar la fuente).
2) Teselas: para muchos puntos de Ecuador y todos los zooms, baja la tesela de OpenFreeMap y la nuestra y compara, capa por capa,
   cuántos elementos hay, qué nombres tienen, qué tipos (clase/subclase) y cuántos puntos de dibujo.
Uso: python herramientas/comparar_mapa.py ecuador.pmtiles SALIDA.json COPIA_ESTILO.json
"""
import gzip, json, math, os, sys, time, collections
import requests, mapbox_vector_tile
from pmtiles.reader import Reader, MmapSource

pm, salida, copia = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(os.path.dirname(salida), exist_ok=True)
S = requests.Session(); S.headers['User-Agent'] = 'AutoAmigo-comparacion/1.0'

# ---------- 1) Estilo ----------
estilo = S.get('https://tiles.openfreemap.org/styles/liberty', timeout=60).json()
json.dump(estilo, open(copia, 'w'), indent=1, ensure_ascii=False)
fuente = estilo['sources']['openmaptiles']['url']
tj = S.get(fuente, timeout=60).json()
plantilla = tj['tiles'][0]
lineas_estilo = json.dumps(estilo, indent=1, ensure_ascii=False).splitlines()
nuestro = json.loads(json.dumps(estilo)); nuestro['sources']['openmaptiles'] = {'type': 'vector', 'url': 'pmtiles://NUESTRO/ecuador.pmtiles'}
lineas_nuestro = json.dumps(nuestro, indent=1, ensure_ascii=False).splitlines()
dif_estilo = [(i + 1, a, b) for i, (a, b) in enumerate(zip(lineas_estilo, lineas_nuestro)) if a != b]

# ---------- 2) Teselas ----------
def tesela_de(lat, lng, z):
    n = 2 ** z; x = int((lng + 180) / 360 * n); r = math.radians(lat)
    y = int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n); return x, y
def decodificar(b):
    if not b: return {}
    if b[:2] == b'\x1f\x8b': b = gzip.decompress(b)
    return mapbox_vector_tile.decode(b)
def resumen(t):
    out = {}
    for capa, d in t.items():
        fs = d.get('features', [])
        def puntos(g):
            c = g.get('coordinates')
            def cuenta(x): return 1 if isinstance(x, (int, float)) else sum(cuenta(y) for y in x)
            return cuenta(c) // 2 if c is not None else 0
        out[capa] = {
            'n': len(fs),
            'nombres': sorted({str(f['properties'].get('name', '')) for f in fs if f['properties'].get('name')}),
            'clases': sorted({str(f['properties'].get('class', '')) + '/' + str(f['properties'].get('subclass', '')) for f in fs}),
            'campos': sorted({k for f in fs for k in f['properties']}),
            'puntos': sum(puntos(f.get('geometry', {})) for f in fs),
            # huella exacta: cada elemento con TODOS sus datos y TODAS sus coordenadas (el orden no importa)
            'huella': __import__('hashlib').sha256(json.dumps(sorted(json.dumps(f, sort_keys=True, ensure_ascii=False) for f in fs), ensure_ascii=False).encode()).hexdigest()[:16]}
    return out

def ejemplos(fo, fn):
    """Hasta 6 elementos distintos: qué datos cambian (y si la forma cambia) entre OpenFreeMap y el nuestro."""
    j = lambda f: json.dumps(f, sort_keys=True, ensure_ascii=False)
    so, sn = collections.Counter(map(j, fo)), collections.Counter(map(j, fn))
    ao = [json.loads(x) for x in (so - sn).elements()]; an = [json.loads(x) for x in (sn - so).elements()]
    clave = lambda f: (f.get('id'), f['properties'].get('name'), f['properties'].get('class'))
    idx = collections.defaultdict(list)
    for f in an: idx[clave(f)].append(f)
    out = []
    for f in ao[:40]:
        g = idx.get(clave(f))
        if not g: out.append({'solo_openfreemap': {k: f['properties'][k] for k in list(f['properties'])[:8]}}); continue
        g = g.pop(0); pa, pb = f['properties'], g['properties']
        out.append({'nombre': pa.get('name'), 'datos_distintos': {k: [pa.get(k), pb.get(k)] for k in sorted(set(pa) | set(pb)) if pa.get(k) != pb.get(k)},
                    'forma_igual': f.get('geometry') == g.get('geometry')})
        if len(out) >= 6: break
    return {'solo_ofm': len(ao), 'solo_nuestro': len(an), 'muestra': out}

LUGARES = [('Guayaquil centro', -2.1894, -79.8891), ('Samborondón · Plaza Lagos', -2.0984, -79.8752), ('Urdesa', -2.1700, -79.9100),
           ('Quito centro', -0.2200, -78.5125), ('Quito norte', -0.1760, -78.4800), ('Cuenca', -2.9005, -79.0045), ('Manta', -0.9677, -80.7089),
           ('Durán', -2.1700, -79.8300), ('Daule · La Aurora', -2.0540, -79.8810), ('Salinas', -2.2140, -80.9580), ('Ambato', -1.2490, -78.6170),
           ('Loja', -3.9930, -79.2040)]
ZOOMS = list(range(5, 15))
lector = Reader(MmapSource(open(pm, 'rb')))
filas, total_iguales, total = [], 0, 0
for nombre, lat, lng in LUGARES:
    for z in ZOOMS:
        x, y = tesela_de(lat, lng, z)
        url = plantilla.replace('{z}', str(z)).replace('{x}', str(x)).replace('{y}', str(y))
        try: crudo_o = decodificar(S.get(url, timeout=60).content); ofm = resumen(crudo_o)
        except Exception as e: crudo_o = {}; ofm = {'error': str(e)}
        crudo_n = decodificar(lector.get(z, x, y)); nue = resumen(crudo_n)
        capas = sorted(set(ofm) | set(nue))
        detalle = {}
        for c in capas:
            a, b = ofm.get(c), nue.get(c)
            igual_c = a == b
            detalle[c] = {'igual': igual_c} if igual_c else {
                'openfreemap': {k: (v if k != 'nombres' else v[:15]) for k, v in (a or {}).items()},
                'nuestro': {k: (v if k != 'nombres' else v[:15]) for k, v in (b or {}).items()},
                'solo_openfreemap': sorted(set((a or {}).get('nombres', [])) - set((b or {}).get('nombres', [])))[:20],
                'solo_nuestro': sorted(set((b or {}).get('nombres', [])) - set((a or {}).get('nombres', [])))[:20],
                'ejemplos': ejemplos(crudo_o.get(c, {}).get('features', []), crudo_n.get(c, {}).get('features', []))}
        iguales = sum(1 for c in capas if detalle[c].get('igual'))
        total += len(capas); total_iguales += iguales
        filas.append({'lugar': nombre, 'z': z, 'x': x, 'y': y, 'capas': len(capas), 'capas_iguales': iguales, 'detalle': detalle})
        time.sleep(0.2)

r = {'fecha': time.strftime('%Y-%m-%d %H:%M'), 'openfreemap_teselas': plantilla, 'openfreemap_version': tj.get('version') or tj.get('name'),
     'estilo': {'lineas': len(lineas_estilo), 'lineas_distintas': len(dif_estilo), 'distintas': dif_estilo[:20]},
     'teselas': {'comparadas': len(filas), 'capas': total, 'capas_iguales': total_iguales, 'porcentaje_igual': round(100 * total_iguales / max(1, total), 1)},
     'por_tesela': filas}
json.dump(r, open(salida, 'w'), indent=1, ensure_ascii=False)
print(json.dumps({k: v for k, v in r.items() if k != 'por_tesela'}, indent=1, ensure_ascii=False))
