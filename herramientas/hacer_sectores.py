# Arma pedir-prueba/sectores.json: nombres de barrios, ciudadelas y urbanizaciones de Guayaquil, Samborondón y Durán
# sacados de NUESTRO paquete de lugares (mapas/paquetes/ec). Lo usa la llamada para corregir nombres mal oídos (dueño 10-dic-2026).
import json, glob, re, unicodedata
def n(t):
    t = unicodedata.normalize('NFD', t.lower()); t = ''.join(c for c in t if unicodedata.category(c) != 'Mn')
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9ñ ]', ' ', t)).strip()
PREF = re.compile(r'^(urb\.?|urbanizaci[oó]n|cdla\.?|ciudadela|coop\.?|cooperativa|barrio|conjunto( residencial)?|sector)\s+', re.I)
S = {}
for f in sorted(glob.glob('mapas/paquetes/ec/*.json')):
    for r in json.load(open(f)):
        if r[3] not in ('barrio', 'sector', 'zona:residential') or not (-2.35 < r[1] < -1.85 and -80.15 < r[2] < -79.75): continue
        nom = re.split(r'\s+-\s+|,|\(', r[0])[0].strip()
        nom = PREF.sub('', nom).strip()
        nom = re.split(r'\s+(etapa|mz|manzana)\b', nom, flags=re.I)[0].strip()
        k = n(nom)
        if len(k.replace(' ', '')) < 6 or re.search(r'\d', k) or len(k.split()) > 4: continue
        S.setdefault(k, nom)
json.dump(sorted(S.values(), key=n), open('pedir-prueba/sectores.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(S), 'nombres')
