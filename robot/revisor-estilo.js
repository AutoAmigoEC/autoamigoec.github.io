/* AutoAmigo · Revisor de la forma de hablar aprobada (robot/estilo-aprobado.md).
 * revisarEstilo(texto, previo) → { texto: arreglado, fallas: [lo que no se pudo arreglar solo] }
 * Arregla solo lo que es seguro arreglar; lo demás lo marca como falla. En el modo sombra, una respuesta de nuestro modelo con fallas NO se envía. */
var RevisorEstilo = (function () {
  function contarEmojis(t) { return (t.match(/\p{Extended_Pictographic}/gu) || []).length; }
  function revisarEstilo(texto, previo) {
    var t = String(texto || ''), fallas = [];
    // Arreglos seguros (los mismos del robot aprobado)
    t = t.replace(/\bun taxi\b/gi, 'una unidad').replace(/\bel taxi\b/gi, 'la unidad').replace(/\b(su|tu) taxi\b/gi, 'tu unidad')
      .replace(/\btaxis\b/gi, 'unidades').replace(/\btaxi\b/gi, 'unidad')
      .replace(/(^|[.!¡\n]\s*)anotad[oa][.!,:]?\s*/gi, '$1').replace(/,\s*anotad[oa]\b/gi, '')
      .replace(/\b(tu|su|la) unidad (está|va) en camino/gi, 'Unidad en camino').replace(/\b(tu|su) AutoAmigo/g, 'AutoAmigo')
      .replace(/tengo (la|tu) recogida en/gi, 'Te recogemos en').trim();
    // Lo que no se arregla solo: se marca
    if (/\b(usted|ustedes)\b/i.test(t)) fallas.push('trata de usted');
    if (/\b(le parece|desea|dígame|comparta|prefiere usted|su (carrera|unidad|dirección|ubicación|destino|referencia))\b/i.test(t)) fallas.push('trato formal de usted');
    if (/\bdetalles?\b/i.test(t)) fallas.push('usa la palabra "detalle"');
    if (/\by vas a\b/i.test(t)) fallas.push('dice "y vas a" en vez de "*Destino:*"');
    if (/\ben lugar de\b/i.test(t)) fallas.push('dice "en lugar de" (lo nuevo completa la dirección)');
    if (/\b(no hay problema|ya mismo|dime también)\b/i.test(t)) fallas.push('frase de confianza');
    if (/\b(claude|gemini|chatgpt|inteligencia artificial de google|modelo de lenguaje)\b/i.test(t)) fallas.push('dice qué IA es');
    if (contarEmojis(t) > 1) fallas.push('más de un emoji');
    if (/[🚕🚖🚗🚘🚙]/u.test(t)) fallas.push('emoji de carro');
    if (t.split('\n').length > 8 && !/Confirma tu carrera|bienvenid/.test(t)) fallas.push('mensaje demasiado largo');
    var conf = t.match(/^(Correcto|Listo|Perfecto)\./);
    if (conf && previo && String(previo).indexOf(conf[0]) === 0) fallas.push('repite la misma palabra de confirmación');
    return { texto: t, fallas: fallas };
  }
  return { revisarEstilo: revisarEstilo };
})();
if (typeof module !== 'undefined') module.exports = RevisorEstilo;
