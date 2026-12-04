/* AutoAmigo · Buscador de lugares PROPIO para las apps (cliente, panel), pedido del dueño 3-dic-2026.
 * Usa nuestro paquete de lugares (mapas/paquetes/ec, armado de OpenStreetMap con la zona y el cantón por límites reales)
 * y el mismo motor que el bot y la llamada (motor-lugares.js). Gratis y sin límite de uso.
 * Solo cambia de dónde sale la lista de sugerencias; el mapa y el diseño de las apps no se tocan.
 * BuscadorPropio.buscar(texto, cerca, max, base) → Promise<[{nombre, detalle, lat, lng}]> */
var BuscadorPropio = (function () {
  var cache = {};
  function paquete(base, c) {
    var k = base + c;
    if (!cache[k]) cache[k] = fetch(base + c + '.json').then(function (r) { return r.ok ? r.json() : []; }, function () { return []; });
    return cache[k];
  }
  function buscar(texto, cerca, max, base) {
    base = base || '../mapas/paquetes/ec/';   // el panel publicado pasa 'mapas/paquetes/ec/'
    var pl = MotorLugares.planes(String(texto || '')), k = 0;
    function intento() {
      if (k >= pl.length) return Promise.resolve([]);
      var q = pl[k++], c = MotorLugares.clave(q, 2);
      return (c ? paquete(base, c) : Promise.resolve([])).then(function (f) {
        var r = MotorLugares.buscarEn(f, q, cerca || null, max || 7);
        return r.length ? r : intento();
      });
    }
    return intento();
  }
  return { buscar: buscar };
})();
