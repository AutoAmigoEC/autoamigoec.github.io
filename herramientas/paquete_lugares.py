#!/usr/bin/env python3
"""Arma el paquete de lugares de un país desde OpenStreetMap (gratis), para que AutoAmigo busque direcciones
sin depender de servicios externos. Pensado para cualquier país: se corre una vez por país (GitHub Actions).

Uso:  python3 herramientas/paquete_lugares.py <archivo.osm.pbf> <codigo_pais> <carpeta_salida>

Salida (carpeta_salida/<codigo_pais>/):
  - <prefijo>.json  : lugares cuyo nombre tiene alguna palabra que empieza con ese prefijo de 2 letras
                      cada lugar: [nombre, lat, lng, tipo, zona, ciudad]
  - info.json       : cuántos lugares, fecha, prefijos
Así el buscador solo baja el archivito de las letras que escribió el cliente (rápido y liviano).

ZONA y CIUDAD (corregido el 3-dic-2026, pedido del dueño): antes eran el barrio y la ciudad MÁS CERCANOS (hasta 3 y 30 km),
y así salían lugares en el sector equivocado (Plaza Lagos como "La Aurora"). Ahora salen de los LÍMITES reales de OpenStreetMap:
  - zona   = el área con nombre más pequeña que CONTIENE el punto (urbanización, barrio, parroquia);
  - ciudad = el cantón (admin_level 6) que lo contiene.
Si no hay un límite que lo contenga, se usa el barrio o la ciudad más cercanos pero marcados con "~" (= "cerca de"),
para que nadie los diga como si fueran exactos.
PROVINCIA y CALLE (3-dic-2026, para que las apps muestren lo mismo que el buscador público, pero con lo nuestro):
  - provincia = la provincia (admin_level 4) que contiene el punto;
  - calle     = la que el lugar tiene anotada (addr:street); si no tiene, la calle con nombre MÁS CERCANA medida contra
                la línea real de la calle, solo si está a 50 m o menos (como hace el buscador público); si no, ninguna.
Cada lugar: [nombre, lat, lng, tipo, zona, ciudad, provincia, calle]
"""
import json, math, os, re, sys, unicodedata, time
from array import array
try:
    import osmium
    _Base = osmium.SimpleHandler
except ImportError:          # para probar la parte de zonas sin osmium
    osmium = None
    _Base = object

TIPOS_LUGAR = {'city': 'ciudad', 'town': 'ciudad', 'village': 'pueblo', 'suburb': 'sector', 'quarter': 'sector',
               'neighbourhood': 'barrio', 'hamlet': 'pueblo', 'locality': 'sector', 'isolated_dwelling': 'lugar'}
CLAVES_PUNTO = ['amenity', 'shop', 'tourism', 'leisure', 'aeroway', 'office', 'healthcare', 'public_transport',
                'railway', 'building', 'landuse', 'man_made', 'historic', 'sport', 'club']
AMENITY_OK = None   # todas las amenity con nombre sirven (hospital, colegio, banco, iglesia, etc.)


def norm(t):
    t = unicodedata.normalize('NFD', t.lower())
    t = ''.join(c for c in t if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9ñ ]+', ' ', t).strip()


def tipo_de(tags):
    p = tags.get('place')
    if p in TIPOS_LUGAR: return TIPOS_LUGAR[p]
    if tags.get('aeroway') in ('aerodrome', 'terminal'): return 'aeropuerto'
    for k in ('amenity', 'shop', 'tourism', 'leisure', 'healthcare', 'office'):
        if k in tags: return k + ':' + tags[k]
    if 'public_transport' in tags or 'railway' in tags: return 'transporte'
    if 'landuse' in tags: return 'zona:' + tags['landuse']
    if 'building' in tags: return 'edificio'
    return 'lugar'


def tipo_area(t):
    """Qué áreas sirven para decir dónde está un lugar."""
    if t.get('boundary') == 'administrative':
        try: lv = int(t.get('admin_level', '0'))
        except ValueError: return None
        if lv == 4: return 'provincia'
        if lv == 6: return 'canton'
        if lv >= 8: return 'zona'          # parroquia, barrio
        return None
    if t.get('place') in ('suburb', 'quarter', 'neighbourhood', 'city_block', 'borough'): return 'zona'
    if t.get('landuse') == 'residential': return 'zona'   # urbanizaciones
    return None


def limpio(nombre):
    return re.sub(r'^(Cant[oó]n|Parroquia)\s+', '', nombre).strip()


def dentro_anillo(lat, lng, anillo):
    """Punto en polígono (rayo)."""
    d = False; n = len(anillo); j = n - 1
    for i in range(n):
        yi, xi = anillo[i]; yj, xj = anillo[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi: d = not d
        j = i
    return d


class Zonas:
    """Áreas con nombre (urbanizaciones, barrios, parroquias, cantones) para saber en cuál ESTÁ un punto."""
    PASO = 0.05

    def __init__(self, areas):
        self.celdas = {}; self.areas = []
        for nombre, ti, anillos in areas:
            pts = [q for o, _ in anillos for q in o]
            if len(pts) < 3: continue
            la = [q[0] for q in pts]; lo = [q[1] for q in pts]
            caja = (min(la), max(la), min(lo), max(lo))
            tam = sum(abs(sum(o[i][1] * o[i - 1][0] - o[i - 1][1] * o[i][0] for i in range(len(o)))) / 2 for o, _ in anillos)
            k = len(self.areas); self.areas.append((limpio(nombre), ti, anillos, caja, tam))
            for cy in range(int(caja[0] // self.PASO), int(caja[1] // self.PASO) + 1):
                for cx in range(int(caja[2] // self.PASO), int(caja[3] // self.PASO) + 1):
                    self.celdas.setdefault((cy, cx), []).append(k)

    def en(self, lat, lng):
        out = []
        for k in self.celdas.get((int(lat // self.PASO), int(lng // self.PASO)), ()):
            nombre, ti, anillos, c, tam = self.areas[k]
            if not (c[0] <= lat <= c[1] and c[2] <= lng <= c[3]): continue
            for o, hoyos in anillos:
                if dentro_anillo(lat, lng, o) and not any(dentro_anillo(lat, lng, h) for h in hoyos):
                    out.append((tam, nombre, ti)); break
        out.sort()
        return out


def ubicar(nombre, lat, lng, zonas, barrios, ciudades, pueblos):
    """[zona, ciudad] de un lugar: por límites reales; si no hay, lo más cercano marcado con "~"."""
    dentro = zonas.en(lat, lng) if zonas else []
    canton = next((n for _, n, ti in dentro if ti == 'canton'), '')
    provincia = next((n for _, n, ti in dentro if ti == 'provincia'), '')
    zona = next((n for _, n, ti in dentro if ti == 'zona' and norm(n) not in (norm(nombre), norm(canton))), '')
    if not zona:
        ba = barrios.cerca(lat, lng, 0.6)
        zona = '~' + ba[0] if ba and ba[0] != nombre else ''
    ciudad = canton
    if not ciudad:
        ci = ciudades.cerca(lat, lng, 15) or pueblos.cerca(lat, lng, 5)
        ciudad = '~' + ci[0] if ci and ci[0] != nombre else ''
    return zona, ciudad, provincia


class Calles:
    """Líneas reales de las calles con nombre, para saber en qué calle está un lugar (a 50 m o menos)."""
    PASO = 0.001      # ~110 m

    def __init__(self):
        self.nombres = []; self.lineas = []; self.celdas = {}

    def agregar(self, nombre, nodos):
        k = len(self.nombres); self.nombres.append(nombre)
        a = array('d'); [a.extend(q) for q in nodos]; self.lineas.append(a)
        vistas = set()
        for i in range(len(nodos)):
            (la1, lo1) = nodos[i]; (la2, lo2) = nodos[i + 1] if i + 1 < len(nodos) else nodos[i]
            pasos = max(1, int(max(abs(la2 - la1), abs(lo2 - lo1)) / (self.PASO / 2)))
            for j in range(pasos + 1):
                c = (int((la1 + (la2 - la1) * j / pasos) // self.PASO), int((lo1 + (lo2 - lo1) * j / pasos) // self.PASO))
                if c not in vistas: vistas.add(c); self.celdas.setdefault(c, []).append(k)

    def cerca(self, lat, lng, max_m=50):
        cy, cx = int(lat // self.PASO), int(lng // self.PASO); mejor = ''; md = max_m
        fx = 111320 * math.cos(lat * math.pi / 180); fy = 110540
        vistos = set()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                for k in self.celdas.get((cy + dy, cx + dx), ()):
                    if k in vistos: continue
                    vistos.add(k); a = self.lineas[k]
                    for i in range(0, len(a) - 2, 2) if len(a) > 2 else [0]:
                        x1 = (a[i + 1] - lng) * fx; y1 = (a[i] - lat) * fy
                        x2 = ((a[i + 3] if len(a) > 2 else a[i + 1]) - lng) * fx; y2 = ((a[i + 2] if len(a) > 2 else a[i]) - lat) * fy
                        dx2, dy2 = x2 - x1, y2 - y1; L = dx2 * dx2 + dy2 * dy2
                        t = 0 if L == 0 else max(0, min(1, -(x1 * dx2 + y1 * dy2) / L))
                        d = math.hypot(x1 + t * dx2, y1 + t * dy2)
                        if d < md: md = d; mejor = self.nombres[k]
        return mejor


class Lector(_Base):
    def __init__(self):
        super().__init__()
        self.puntos = []      # (nombre, lat, lng, tipo)
        self.lugares = []     # (nombre, lat, lng, tipo) solo place=*, para asignar zona/ciudad
        self.calles = {}      # nombre -> [suma_lat, suma_lng, n]
        self.areas = []       # (nombre, tipo, [(anillo_exterior, [huecos])]) para saber en qué zona ESTÁ cada lugar
        self.vias = Calles()  # líneas reales de las calles con nombre
        self.dir = {}         # (nombre, lat, lng) redondeado -> calle anotada (addr:street)

    def area(self, a):
        t = a.tags; nombre = t.get('name')
        if not nombre: return
        ti = tipo_area(t)
        if not ti: return
        try:
            anillos = []
            for o in a.outer_rings():
                ext = [(n.lat, n.lon) for n in o]
                huecos = [[(n.lat, n.lon) for n in h] for h in a.inner_rings(o)]
                anillos.append((ext, huecos))
        except Exception:
            return
        if anillos: self.areas.append((nombre, ti, anillos))

    def node(self, n):
        t = n.tags
        nombre = t.get('name')
        if not nombre or not n.location.valid(): return
        lat, lng = n.location.lat, n.location.lon
        if t.get('addr:street'): self.dir[(nombre, round(lat, 4), round(lng, 4))] = t['addr:street']
        if 'place' in t and t['place'] in TIPOS_LUGAR:
            ti = TIPOS_LUGAR[t['place']]
            self.lugares.append((nombre, lat, lng, ti, t['place']))
            self.puntos.append((nombre, lat, lng, ti))
        elif any(k in t for k in CLAVES_PUNTO):
            self.puntos.append((nombre, lat, lng, tipo_de(t)))

    def way(self, w):
        t = w.tags
        nombre = t.get('name')
        if not nombre: return
        try:
            nodos = [(nd.lat, nd.lon) for nd in w.nodes if nd.location.valid()]
        except osmium.InvalidLocationError:
            return
        if not nodos: return
        lat = sum(a for a, _ in nodos) / len(nodos); lng = sum(b for _, b in nodos) / len(nodos)
        if t.get('addr:street'): self.dir[(nombre, round(lat, 4), round(lng, 4))] = t['addr:street']
        if 'highway' in t:
            self.vias.agregar(nombre, nodos)
            # Calles: se juntan los tramos con el mismo nombre que estén cerca (una calle por ciudad)
            k = (nombre, round(lat, 1), round(lng, 1))
            c = self.calles.setdefault(k, [0.0, 0.0, 0])
            c[0] += lat; c[1] += lng; c[2] += 1
        elif any(k in t for k in CLAVES_PUNTO) or t.get('place') in TIPOS_LUGAR:
            self.puntos.append((nombre, lat, lng, tipo_de(t)))


def km(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))


class Rejilla:
    """Para encontrar rápido el lugar (barrio / ciudad) más cercano a un punto."""
    def __init__(self, items, paso):
        self.paso = paso; self.celdas = {}
        for it in items:
            self.celdas.setdefault((int(it[1] // paso), int(it[2] // paso)), []).append(it)

    def cerca(self, lat, lng, max_km):
        cy, cx = int(lat // self.paso), int(lng // self.paso); mejor = None; md = max_km
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                for it in self.celdas.get((cy + dy, cx + dx), ()):
                    d = km(lat, lng, it[1], it[2])
                    if d < md: md = d; mejor = it
        return mejor


def main():
    pbf, pais, salida = sys.argv[1], sys.argv[2].lower(), sys.argv[3]
    h = Lector()
    h.apply_file(pbf, locations=True, idx='flex_mem')
    for (nombre, _, _), (sl, sg, n) in h.calles.items():
        h.puntos.append((nombre, sl / n, sg / n, 'calle'))
    ciudades = Rejilla([l for l in h.lugares if l[4] in ('city', 'town')], 0.3)          # primero ciudades de verdad
    pueblos = Rejilla([l for l in h.lugares if l[4] == 'village'], 0.1)                  # si no hay ciudad cerca, el pueblo
    barrios = Rejilla([l for l in h.lugares if l[4] in ('suburb', 'quarter', 'neighbourhood')], 0.05)
    zonas = Zonas(h.areas)
    print('áreas con nombre:', len(zonas.areas))
    vistos = set(); cubos = {}
    print('calles con línea:', len(h.vias.nombres), '| lugares con calle anotada:', len(h.dir))
    for nombre, lat, lng, tipo in h.puntos:
        zona, ciudad, provincia = ubicar(nombre, lat, lng, zonas, barrios, ciudades, pueblos)
        calle = '' if tipo == 'calle' else (h.dir.get((nombre, round(lat, 4), round(lng, 4))) or h.vias.cerca(lat, lng, 50))
        if calle and norm(calle) == norm(nombre): calle = ''
        clave = (norm(nombre), round(lat, 3), round(lng, 3))
        if clave in vistos: continue
        vistos.add(clave)
        fila = [nombre, round(lat, 6), round(lng, 6), tipo, zona, ciudad, provincia if provincia != ciudad else '', calle]
        prefijos = {p[:2] for p in norm(nombre).split() if len(p) >= 2}
        for p in prefijos: cubos.setdefault(p, []).append(fila)
    dest = os.path.join(salida, pais); os.makedirs(dest, exist_ok=True)
    for f in os.listdir(dest):
        if f.endswith('.json'): os.remove(os.path.join(dest, f))
    for p, filas in cubos.items():
        with open(os.path.join(dest, p + '.json'), 'w', encoding='utf-8') as f:
            json.dump(filas, f, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(dest, 'info.json'), 'w', encoding='utf-8') as f:
        json.dump({'pais': pais, 'lugares': len(vistos), 'prefijos': sorted(cubos), 'fecha': time.strftime('%Y-%m-%d'),
                   'fuente': 'OpenStreetMap (ODbL) - © colaboradores de OpenStreetMap'}, f, ensure_ascii=False)
    print('listo', pais, len(vistos), 'lugares en', len(cubos), 'archivos')


if __name__ == '__main__':
    main()
