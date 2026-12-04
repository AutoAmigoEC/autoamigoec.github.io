/* AutoAmigo · Motor para entender lugares (lo usan el chat de prueba, la prueba con el robot aprobado y el servidor del chat).
 * Separa en lo que escribe el cliente QUÉ busca ("Nelson Market") de DÓNDE ("de Samborondón", "en la vía a la costa"),
 * exige que TODAS las palabras de lo que busca coincidan (antes bastaba con una y salían lugares equivocados)
 * y usa las zonas conocidas de Guayaquil para filtrar por sector aunque el mapa las nombre distinto. Gratis, sin servicios externos. */
var MotorLugares = (function () {
  function norm(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function km(a, b, c, d) { var r = Math.PI / 180, x = Math.pow(Math.sin((c - a) * r / 2), 2) + Math.cos(a * r) * Math.cos(c * r) * Math.pow(Math.sin((d - b) * r / 2), 2); return 2 * 6371 * Math.asin(Math.sqrt(x)); }
  // Zonas: [nombres como los escribe la gente, nombre bonito, caja [latMin, latMax, lngMin, lngMax] o centro [lat, lng, radio km]]
  var ZONAS = [
    [['via a samborondon', 'via samborondon', 'samborondon', 'samborondom', 'samboro'], 'Samborondón', { caja: [-2.175, -1.94, -79.888, -79.80] }],
    [['la puntilla', 'puntilla'], 'La Puntilla', { c: [-2.1536, -79.8656, 2.2] }],
    [['entre rios'], 'Entre Ríos', { c: [-2.1489, -79.8695, 1.6] }],
    [['isla mocoli', 'mocoli'], 'Isla Mocolí', { c: [-2.1044, -79.8617, 2.2] }],
    [['ciudad celeste'], 'Ciudad Celeste', { c: [-2.0563, -79.8600, 2.6] }],
    [['la aurora'], 'La Aurora', { c: [-2.0536, -79.8811, 3] }],
    [['villa club'], 'Villa Club', { c: [-2.0294, -79.9043, 2] }],
    [['via a la costa', 'via la costa', 'via costa'], 'Vía a la costa', { caja: [-2.25, -2.15, -80.12, -79.94] }],
    [['puerto azul'], 'Puerto Azul', { c: [-2.1906, -79.9676, 1.3] }],
    [['puerto seymour'], 'Puerto Seymour', { c: [-2.1863, -80.0042, 1.2] }],
    [['bosques de la costa'], 'Bosques de la Costa', { c: [-2.1808, -79.9690, 1] }],
    [['chongon'], 'Chongón', { c: [-2.2362, -80.0772, 2.5] }],
    [['duran', 'eloy alfaro'], 'Durán', { c: [-2.1700, -79.8300, 6] }],
    [['daule'], 'Daule', { caja: [-2.10, -1.80, -80.05, -79.88] }],
    [['centro de guayaquil', 'el centro', 'centro'], 'Centro de Guayaquil', { c: [-2.1930, -79.8850, 1.8] }],
    [['urdesa'], 'Urdesa', { c: [-2.1700, -79.9080, 1.5] }],
    [['kennedy'], 'Kennedy', { c: [-2.1620, -79.9000, 1.6] }],
    [['alborada'], 'Alborada', { c: [-2.1364, -79.8974, 1.8] }],
    [['sauces'], 'Sauces', { c: [-2.1300, -79.8920, 1.8] }],
    [['garzota'], 'La Garzota', { c: [-2.1536, -79.8730, 1.3] }],
    [['samanes'], 'Samanes', { c: [-2.1115, -79.9050, 1.8] }],
    [['ceibos', 'los ceibos'], 'Los Ceibos', { c: [-2.1660, -79.9383, 1.8] }],
    [['guasmo'], 'Guasmo', { c: [-2.2568, -79.8914, 2.5] }],
    [['mucho lote'], 'Mucho Lote', { c: [-2.0962, -79.9155, 1.8] }],
    [['norte de guayaquil', 'el norte'], 'Norte de Guayaquil', { caja: [-2.16, -2.05, -79.95, -79.86] }],
    [['sur de guayaquil', 'el sur'], 'Sur de Guayaquil', { caja: [-2.30, -2.20, -79.95, -79.86] }]
  ];
  var FRASES = []; ZONAS.forEach(function (z, i) { z[0].forEach(function (f) { FRASES.push([f, i]); }); });
  FRASES.sort(function (a, b) { return b[0].length - a[0].length; });
  var ZONA_PALABRA = {}; ZONAS.forEach(function (z, i) { z[0].forEach(function (f) { if (f.indexOf(' ') < 0) (ZONA_PALABRA[f] = ZONA_PALABRA[f] || []).push(i); }); });
  function dentro(z, lat, lng) {
    var g = z[2];
    if (g.caja) return lat >= g.caja[0] && lat <= g.caja[1] && lng >= g.caja[2] && lng <= g.caja[3];
    return km(g.c[0], g.c[1], lat, lng) <= g.c[2];
  }
  function centro(z) { var g = z[2]; return g.c ? { lat: g.c[0], lng: g.c[1] } : { lat: (g.caja[0] + g.caja[1]) / 2, lng: (g.caja[2] + g.caja[3]) / 2 }; }
  var VACIAS = { mi: 1, su: 1, tu: 1, el: 1, la: 1, los: 1, las: 1, de: 1, del: 1, en: 1, al: 1, y: 1, a: 1, por: 1, que: 1, queda: 1, esta: 1, cerca: 1, frente: 1, junto: 1,
    calle: 1, av: 1, avenida: 1, cdla: 1, ciudadela: 1, urb: 1, urbanizacion: 1, comercial: 1, cc: 1, mz: 1, manzana: 1, solar: 1, villa: 1, etapa: 1, via: 1, km: 1, sector: 1 };
  var SUAVES = { hospital: 1, clinica: 1, centro: 1, mall: 1, parque: 1, iglesia: 1, colegio: 1, escuela: 1, unidad: 1, educativa: 1, supermercado: 1, farmacia: 1, restaurante: 1, hotel: 1, banco: 1, gasolinera: 1, universidad: 1, edificio: 1, torre: 1, plaza: 1, tienda: 1, local: 1, conjunto: 1, casa: 1, departamento: 1, oficina: 1, trabajo: 1 };
  var ROMANOS = { 1: 'i', 2: 'ii', 3: 'iii', 4: 'iv', 5: 'v', 6: 'vi', 7: 'vii', 8: 'viii', 9: 'ix', 10: 'x', 11: 'xi', 12: 'xii' };
  // Separa: { palabras: lo que busca, numeros, zonas: [índices] }
  function separar(texto) {
    var t = ' ' + norm(texto) + ' ', zonas = [];
    FRASES.forEach(function (f) {
      var k = t.indexOf(' ' + f[0] + ' ');
      // Es zona solo si es todo lo que escribió o si va después de "de", "en", "del", "por" (así "Clínica Kennedy" sigue siendo un nombre)
      if (k >= 0 && t.trim() !== f[0] && !/ (de|en|del|por|la|sector|zona|via a|via)$/.test(t.slice(0, k))) k = -1;
      if (k >= 0) { var resto = t.replace(' ' + f[0] + ' ', ' ').trim();
        var quedan = resto.split(' ').filter(function (w) { return w && !VACIAS[w]; });
        if (!quedan.length || quedan.some(function (w) { return !/^\d+$/.test(w); })) { if (zonas.indexOf(f[1]) < 0) zonas.push(f[1]); t = ' ' + resto + ' '; } }
    });
    var todo = t.trim().split(' ');
    return { palabras: todo.filter(function (w) { return w.length >= 2 && !VACIAS[w] && !/^\d+$/.test(w); }),
      numeros: todo.filter(function (w) { return /^\d{1,2}$/.test(w); }).slice(0, 2), zonas: zonas };
  }
  // Puntaje de una fila [nombre, lat, lng, tipo, zona, ciudad] (o -1 si no sirve)
  function puntuar(f, q, cerca) {
    var nn = norm(f[0]).split(' '), zz = norm(detalle(f)).split(' '), p = 0, enNombre = 0;
    for (var i = 0; i < q.palabras.length; i++) {
      var w = q.palabras[i];
      if (nn.indexOf(w) >= 0) { p += 3; enNombre++; }
      else if (w.length >= 3 && nn.some(function (x) { return x.indexOf(w) === 0; })) { p += 2; enNombre++; }
      else if (zz.some(function (x) { return x.indexOf(w) === 0; })) p += 1;
      else if (ZONA_PALABRA[w] && ZONA_PALABRA[w].some(function (i) { return dentro(ZONAS[i], f[1], f[2]); })) p += 1;   // "samborondon": está dentro de esa zona
      else if (!SUAVES[w]) return -1;                   // TODAS las palabras deben aparecer (menos "hospital", "colegio"…)
    }
    if (!enNombre || q.palabras.every(function (w) { return SUAVES[w]; }) && q.palabras.length > 1 && enNombre < 2) return -1;                           // al menos una en el nombre
    if (q.zonas.length && !q.zonas.some(function (i) { return dentro(ZONAS[i], f[1], f[2]); })) return -1;
    q.numeros.forEach(function (d) { if (nn.indexOf(d) >= 0 || nn.indexOf(ROMANOS[d]) >= 0 || nn.indexOf(d + 'ta') >= 0 || nn.indexOf(d + 'da') >= 0 || nn.indexOf(d + 'ra') >= 0) p += 2.5; else if (nn.some(function (x) { return /^\d+$/.test(x); })) p -= 1; });
    var tipo = String(f[3] || '');
    if (q.palabras.some(function (w) { return tipo.indexOf(w) >= 0; })) p += 1.5;
    if (/parking|parqueadero/.test(tipo)) p -= 1.5;
    p -= Math.min(1.2, Math.max(0, nn.length - q.palabras.length - q.numeros.length) * 0.2);
    p += /^(ciudad|aeropuerto|sector|barrio)/.test(tipo) ? 0.6 : tipo === 'calle' ? -0.3 : 0.3;
    var c = cerca || { lat: -2.17, lng: -79.92 };
    return p - Math.min(3, km(c.lat, c.lng, f[1], f[2]) / 15);
  }
  // Zona y ciudad de cada lugar (dueño 3-dic: "revisa que no haya más errores así en todas las direcciones"):
  // el paquete ahora las saca de los LÍMITES reales de OpenStreetMap (urbanización/barrio/parroquia y cantón que CONTIENEN el punto).
  // Si no había límite, vienen con "~" = aproximado, y se dicen como "cerca de …", nunca como si fueran exactas.
  function parte(t) { t = String(t || ''); return t.charAt(0) === '~' ? 'cerca de ' + t.slice(1) : t; }
  // Cada lugar: [nombre, lat, lng, tipo, zona, ciudad, provincia, calle] (provincia y calle desde el 3-dic-2026)
  function sinRepetir(partes) { var out = []; partes.forEach(function (t) { if (t && !out.some(function (x) { return norm(x.replace(/^cerca de /, '')) === norm(t.replace(/^cerca de /, '')); })) out.push(t); }); return out; }
  function detalle(f) {          // corto, para decirlo: calle, zona, cantón
    if (f._d !== undefined) return f._d;
    return (f._d = sinRepetir([f[7] || '', parte(f[4]), parte(f[5])]).join(', '));
  }
  function direccion(f) {        // completo, como el buscador público: calle, zona, cantón, provincia, Ecuador
    return sinRepetir([f[7] || '', parte(f[4]), parte(f[5]), f[6] || '', 'Ecuador']).join(', ');
  }
  // Busca en filas ya cargadas. Devuelve [{nombre, detalle, lat, lng, s}]
  function buscarEn(filas, texto, cerca, max) {
    var q = typeof texto === 'string' ? separar(texto) : texto, out = [];
    if (q.zonas.length && q.palabras.every(function (w) { return SUAVES[w]; })) { var z = ZONAS[q.zonas[0]], cz = centro(z); return [{ nombre: z[1], detalle: '', lat: cz.lat, lng: cz.lng, s: 9 }]; }
    filas.forEach(function (f) { var s = puntuar(f, q, cerca); if (s > -1) out.push({ nombre: f[0], detalle: detalle(f), completo: direccion(f), lat: f[1], lng: f[2], s: s }); });
    out.sort(function (a, b) { return b.s - a.s; });
    var u = []; out.forEach(function (x) { if (!u.some(function (y) { return norm(y.nombre) === norm(x.nombre) && km(y.lat, y.lng, x.lat, x.lng) < 1.5; })) u.push(x); });
    // El nombre de la zona sale como la dice la gente (el mapa a veces la nombra distinto)
    if (q.zonas.length) u.forEach(function (x) { var zn = ZONAS[q.zonas[0]][1]; if (norm(x.detalle).indexOf(norm(zn)) < 0) x.detalle = zn + (x.detalle ? ' · ' + x.detalle : ''); });
    return u.slice(0, max || 5);
  }
  // Planes de búsqueda en orden: si el primero no encuentra nada se prueba el siguiente
  function planes(texto) {
    var q = separar(texto), out = [q];
    if (q.zonas.length && q.palabras.length) {
      var w = q.palabras.slice(); q.zonas.forEach(function (i) { norm(ZONAS[i][0][0]).split(' ').forEach(function (x) { if (x.length >= 2 && !VACIAS[x]) w.push(x); }); });
      out.push({ palabras: w, numeros: q.numeros, zonas: [] });
      out.push({ palabras: q.palabras, numeros: q.numeros, zonas: [] });
    }
    return out;
  }
  // Qué archivo del paquete hay que bajar: el de la palabra más larga de lo que busca
  function clave(texto, letras) {
    var q = typeof texto === 'string' ? separar(texto) : texto;
    if (!q.palabras.length) return null;
    var fuertes = q.palabras.filter(function (w) { return !SUAVES[w] && !ZONA_PALABRA[w]; });
    return (fuertes.length ? fuertes : q.palabras).slice().sort(function (a, b) { return b.length - a.length; })[0].slice(0, letras || 2);
  }
  return { detalle: detalle, direccion: direccion, planes: planes, norm: norm, km: km, separar: separar, buscarEn: buscarEn, clave: clave, ZONAS: ZONAS };
})();
if (typeof module !== 'undefined') module.exports = MotorLugares;
