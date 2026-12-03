#!/usr/bin/env python3
"""Paquete reducido de lugares (Guayaquil, Samborondón, Daule y Durán) partido por la primera letra de cada palabra,
para las pruebas que se publican como artifact de Claude (no pueden bajar el paquete grande).
Sale del paquete grande mapas/paquetes/ec, que ya trae la zona y el cantón por LÍMITES reales (3-dic-2026).
Uso: python3 herramientas/lugares_reducidos.py CARPETA_SALIDA"""
import glob, json, os, sys, unicodedata
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sal = sys.argv[1]; os.makedirs(sal, exist_ok=True)
norm = lambda t: unicodedata.normalize('NFD', t.lower()).encode('ascii', 'ignore').decode()
grupos = {}
for f in glob.glob(os.path.join(RAIZ, 'mapas/paquetes/ec/*.json')):
    if f.endswith('info.json'): continue
    for r in json.load(open(f)):
        if -2.35 < r[1] < -1.85 and -80.15 < r[2] < -79.75:
            for w in set(norm(r[0]).replace('-', ' ').split()):
                if len(w) >= 2 and w[0] in 'abcdefghijklmnopqrstuvwxyz':
                    grupos.setdefault(w[0], {})[tuple(r[:3])] = r
for k, v in grupos.items():
    json.dump(list(v.values()), open(os.path.join(sal, k + '.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(grupos), 'archivos')
