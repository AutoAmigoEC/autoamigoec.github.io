  // =====================================================================================================
  // MODO LLAMADA (prueba del robot que contestará el teléfono de 8 PM a 6 AM, pedido del dueño 1-dic-2026)
  // El mismo cerebro del chat (forma de hablar aprobada + revisor), pero por voz: el robot habla y escucha.
  // Oído: el dictado de Claude o el reconocimiento de voz del navegador (Chrome). Voz: la voz de Claude o la del navegador.
  // =====================================================================================================
  var LL = { dict: null, voz: null, rec: null, hablados: 0, hablando: false, escuchando: false, fin: false, t0: 0, reloj: null };
  try { window.claude.use('dictation').then(function(x){ LL.dict = x; if (x) prepararLlamada(); }, function(){}); } catch (e) { }
  try { window.claude.use('tts').then(function(x){ LL.voz = x; }, function(){}); } catch (e) { }
  var RecNav = window.SpeechRecognition || window.webkitSpeechRecognition || null;

  function saludoLlamada(){
    var h = new Date().getHours(), b = h < 12 ? 'buenos días' : h < 19 ? 'buenas tardes' : 'buenas noches';
    var n = ((S.perfil || {}).nombre || '').split(' ')[0];
    return 'AutoAmigo, ' + b + (n ? ', ' + n : '') + '. Con gusto te ayudamos con tu carrera. ¿Desde dónde te recogemos?';
  }
  var tsLlam = textoSaludo;
  textoSaludo = function(){ return S.llamada ? saludoLlamada() : tsLlam(); };
  var trLlam = textoResumen;
  textoResumen = function(p){
    if (!S.llamada) return trLlam(p);
    var ex = p.extras || {}, t = 'Confirmo tu carrera. Te recogemos en ' + p.recogida + '.';
    if (p.referencia && p.referencia.trim().toLowerCase() !== p.recogida.trim().toLowerCase()) t += ' Referencia: ' + p.referencia + '.';
    t += p.destino ? ' Destino: ' + p.destino + '.' : ' Sin destino, con taxímetro.';
    if (p.pasajero) t += ' Viaja ' + p.pasajero + '.';
    if (p.programada) t += ' Para el ' + p.programada + '.';
    if (ex.grande) t += ' Te enviamos una unidad grande.';
    if (ex.recargoC) t += ' Se suman ' + dinero(ex.recargoC) + ' al taxímetro.';
    return t + ' ¿Está todo bien para enviarte tu unidad?';
  };
  var mcLlam = mensajeCreada;
  mensajeCreada = function(){ var t = mcLlam(); return S.llamada ? t + '\nGracias por llamar a AutoAmigo. Que tengas una excelente ' + (new Date().getHours() < 12 ? 'mañana' : new Date().getHours() < 19 ? 'tarde' : 'noche') + '.' : t; };
  var teLl = textoExtra;
  textoExtra = function(){ return teLl() + reglasLlamada(); };
  function reglasLlamada(){
    return !S.llamada ? '' : '\n\nMODO LLAMADA TELEFÓNICA (muy importante): estás hablando por TELÉFONO y el cliente te ESCUCHA, no lee. ' +
      'Mensajes cortos (máximo 2 o 3 frases), naturales para decir en voz alta. Sin emojis, sin asteriscos, sin listas ni pasos numerados. ' +
      'Nunca menciones botones, el chat, ni compartir la ubicación: pide la dirección hablada (sector o urbanización, etapa, manzana y solar) y una referencia. ' +
      'Pide un solo dato a la vez. Si un nombre no se entiende o el lugar no aparece, pide que lo repita o un lugar conocido cercano. ' +
      'Lo que escribe el cliente viene de un reconocedor de voz y puede tener palabras mal escuchadas: interprétalo con sentido común (ej. "sauce seis" = Sauces 6, "mall del sur" o "mal del sur" = Mall del Sur). ' +
      'Mantén la misma forma de hablar aprobada: de tú, formal y cordial, "unidad" nunca "taxi".';
  }
  // Texto para decir en voz alta
  function paraVoz(t){
    return String(t || '').replace(/📋/g, '').replace(/\*/g, '').replace(/\p{Extended_Pictographic}/gu, '')
      .replace(/\$(\d+)\.(\d{2})/g, function(m, d, c){ return d + (d === '1' ? ' dólar' : ' dólares') + (c === '00' ? '' : ' con ' + (+c) + ' centavos'); })
      .replace(/(\d+),(\d) ?km\b/g, '$1 coma $2 kilómetros').replace(/(\d+) ?km\b/g, '$1 kilómetros')
      .replace(/\bMz\b\.?/g, 'manzana').replace(/\bC\.C\.\s*/g, 'centro comercial ').replace(/\bCdla\.\s*/gi, 'ciudadela ').replace(/\bUrb\.\s*/gi, 'urbanización ')
      .replace(/\n+/g, '. ').replace(/\.\s*\./g, '.').trim();
  }
  function estado(t){ var e = $('#ll-est'); if (e) e.textContent = t; diag(); }
  function diag(ultimo){
    if (ultimo) LL.ultimoOido = ultimo + ' · ' + hora();
    var d = $('#ll-diag'); if (!d) return;
    var m = LL.dict ? ('dictado de Claude ' + (LL.dict.active() ? 'ABIERTO' : 'cerrado')) : (RecNav ? 'micrófono del navegador' : 'sin micrófono disponible');
    d.textContent = '🎤 ' + m + (LL.errMic ? ' · error: ' + LL.errMic : '') + (LL.ultimoOido ? ' · oído: ' + LL.ultimoOido : ' · todavía no oigo nada');
  }
  function hablar(texto){
    var t = paraVoz(texto), gen = LL.gen || 0; if (!t || gen !== (LL.gen || 0) || !S.llamada) return Promise.resolve();
    LL.hablando = true; LL.diciendo = MotorLugares.norm(t); LL.diciendoTodo = (LL.diciendoTodo || []).concat([LL.diciendo]).slice(-3); LL.ecoHasta = Infinity; estado('El robot está hablando… (puedes interrumpirlo)');
    if (LL.rec) { try { LL.rec.abort(); } catch (e) { } LL.rec = null; LL.escuchando = false; }
    var dictando = LL.dict && (LL.dictOn || LL.dict.active());
    var p = (LL.voz && !dictando) ? LL.voz.speak(t, { language: 'es', voice: 'airy' }).catch(function(){ return vozNavegador(t); }) : vozNavegador(t);
    function fin(){ if (gen === (LL.gen || 0)) { LL.hablando = false; LL.sordoHasta = Date.now() + 500; LL.ecoHasta = Date.now() + 6000; } }
    return p.then(fin, fin);
  }
  // El cliente habló encima del robot: el robot se calla y lo escucha (como una persona)
  function interrumpir(){
    LL.gen = (LL.gen || 0) + 1; LL.hablando = false; LL.sordoHasta = 0;
    try { speechSynthesis.cancel(); } catch (e) { } try { if (LL.voz) LL.voz.stop(); } catch (e) { }
    cola = Promise.resolve(); estado('Te escucho…');
  }
  // ¿Lo que oye el micrófono es la voz del propio robot saliendo por los parlantes?
  function esEco(txt){
    var oido = MotorLugares.norm(txt); if (!oido) return true;
    var dicho = (LL.diciendoTodo || []).join(' '), junto = dicho.replace(/ /g, ''), w = oido.split(' ').filter(function(x){ return x.length > 2; });
    if (!w.length) return true;
    if (oido.length > 8 && junto.indexOf(oido.replace(/ /g, '')) >= 0) return true;          // lo oído está dentro de lo que dijo el robot
    var dentro = w.filter(function(x){ return (' ' + dicho + ' ').indexOf(' ' + x) >= 0 || junto.indexOf(x) >= 0; }).length;
    return dentro / w.length >= 0.6;
  }

  function vozNavegador(t){
    return new Promise(function(ok){
      if (!window.speechSynthesis) return ok();
      var u = new SpeechSynthesisUtterance(t), vs = speechSynthesis.getVoices();
      u.lang = 'es-US'; u.voice = vs.filter(function(v){ return /^es[-_](EC|CO|MX|US|419)/i.test(v.lang); })[0] || vs.filter(function(v){ return /^es/i.test(v.lang); })[0] || null;
      var listo = false, fin = function(){ if (!listo) { listo = true; ok(); } };
      u.rate = 1.03; u.onend = fin; u.onerror = fin; speechSynthesis.speak(u);
      setTimeout(fin, 1500 + t.length * 75);   // por si el navegador no avisa que terminó
    });
  }
  // Cada vez que el chat se pinta en modo llamada: decir en voz alta lo nuevo del robot y luego escuchar
  var cola = Promise.resolve();
  function revisarLlamada(){
    if (!S.llamada) return;
    var nuevos = S.msgs.slice(LL.hablados).filter(function(m){ return m.de === 'robot' || m.de === 'auto'; });
    LL.hablados = S.msgs.length;
    var g = LL.gen || 0;
    nuevos.forEach(function(m){ cola = cola.then(function(){ return g === (LL.gen || 0) ? hablar(m.texto) : null; }); });
    if (S.pensando) { estado('Pensando…'); return; }
    cola = cola.then(function(){
      if (!S.llamada) return;
      if (LL.fin || /Gracias por llamar a AutoAmigo/.test((S.msgs[S.msgs.length - 1] || {}).texto || '')) return colgar('El robot terminó la llamada.');
      escuchar();
    });
  }
  function escuchar(){
    if (!S.llamada || LL.hablando || S.pensando || LL.escuchando) return;
    if (LL.dict) {
      if (LL.dictOn || LL.dict.active()) estado('Te escucho…');
      else estado('Toca la pantalla una vez para activar el micrófono');
      return;
    }
    if (RecNav) {   // Chrome: escucha sola, sin tocar nada (como una llamada de verdad)
      var r = new RecNav(); LL.rec = r; r.lang = 'es-EC'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
      var final = '', silencio = 0;
      r.onresult = function(e){ var t = ''; for (var i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; final = t; parcial(t); };
      r.onend = function(){ LL.escuchando = false; LL.rec = null; if (!S.llamada) return;
        if (final.trim()) { parcial(''); enviar(final.trim()); }
        else if (++silencio < 3) setTimeout(escuchar, 150); else { estado('No te escucho. Toca la pantalla para volver a intentar.'); } };
      r.onerror = function(ev){ LL.errMic = 'navegador: ' + (ev && ev.error); diag(); if (ev && /not-allowed|service-not-allowed/.test(ev.error)) { silencio = 9; estado('El navegador no deja usar el micrófono aquí. Dale permiso al micrófono o abre la prueba en la app de Claude.'); } };
      try { r.start(); LL.escuchando = true; estado('Te escucho…'); } catch (e) { }
      return;
    }
    estado('Este navegador no puede escucharte. Abre la prueba en Chrome o en la app de Claude en la computadora.');
  }
  function pararEscucha(){ try { if (LL.rec) LL.rec.abort(); } catch (e) { } LL.rec = null; LL.escuchando = false; clearTimeout(LL.tEnv); try { if (LL.dict && LL.dict.active()) LL.dict.stop(); } catch (e) { } }
  function parcial(t){ var p = $('#ll-parcial'); if (p) p.textContent = t ? '“' + t + '”' : ''; }
  function botonHablar(si){ var b = $('#ll-hablar'); if (b) b.hidden = !si; }
  var finalDict = '';
  function arrancarDictado(){   // se llama directo desde un toque (sin esperar nada antes)
    if (!LL.dict) return false;
    if (LL.dict.active()) return true;
    LL.dictOn = true;
    LL.dict.start({ language: 'es' }).then(function(){ if (S.llamada && !LL.hablando && !S.pensando) estado('Te escucho…'); },
      function(e){ LL.dictOn = false; LL.errMic = (e && (e.code || e.message)) || 'desconocido'; estado(e && e.code === 'not_granted' ? 'No diste permiso al micrófono. Revisa los permisos de la página (candado arriba) y vuelve a llamar.' : 'No pude abrir el micrófono. Toca la pantalla para volver a intentar.'); });
    return true;
  }
  function hablarDictado(){
    if (arrancarDictado()) { botonHablar(false); return; }
    if (RecNav) { botonHablar(false); escuchar(); return; }
    estado('Este navegador no puede escucharte. Abre la prueba en Chrome o en la app de Claude en la computadora.');
  }
  document.addEventListener('click', function(e){ if (S.llamada && !e.target.closest('#ll-colgar') && LL.dict && !LL.dict.active()) arrancarDictado(); }, true);
  function iniciarLlamada(){
    if (S.pensando) return;
    arrancarDictado();   // el micrófono se abre con este mismo toque y queda escuchando toda la llamada
    S = { msgs: [], carreras: S.carreras || [], numero: S.numero || 30214, pensando: false, pendiente: null, turno: {}, d: {}, ej: escogerEjemplos(), perfil: S.perfil, reportes: S.reportes || [], ejemplos: S.ejemplos || [] };
    S.llamada = true; LL.hablados = 0; LL.fin = false; LL.t0 = Date.now();
    document.body.classList.add('en-llamada');
    clearInterval(LL.reloj); LL.reloj = setInterval(function(){ var s = Math.round((Date.now() - LL.t0) / 1000), e = $('#ll-tiempo'); if (e) e.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 1000);
    if (window.speechSynthesis) { try { speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch (e) { } }   // desbloquea la voz con el toque
    estado('Conectando…');
    setTimeout(function(){ S.msgs.push({ de: 'robot', texto: saludoLlamada(), t: Date.now() }); pintarChat(); pintarPanel(); }, 700);
  }
  function colgar(motivo){
    S.llamada = false; pararEscucha(); try { if (LL.voz) LL.voz.stop(); } catch (e) { } try { speechSynthesis.cancel(); } catch (e) { }
    clearInterval(LL.reloj); document.body.classList.remove('en-llamada');
    S.msgs.push({ de: 'auto', texto: 'Llamada terminada' + (motivo ? ': ' + motivo : '.'), t: Date.now() }); pintarChat();
  }
  function prepararLlamada(){
    if (LL.dict) {
      // Mientras el robot habla o piensa, lo que se oye se ignora (para que no se escuche a sí mismo)
      function oir(txt, esFinal){
        diag((esFinal ? 'final' : 'parcial') + ' "' + String(txt).slice(0, 30) + '"');
        if (!S.llamada) return;
        var eco = Date.now() < (LL.ecoHasta || 0) && esEco(txt);
        if (LL.hablando) {                               // habla encima del robot
          if (Date.now() < (LL.sordoHasta || 0) || eco || MotorLugares.norm(txt).split(' ').length < 2) return;
          interrumpir();
        } else if (eco) return;                          // es la voz del robot que llegó tarde al micrófono
        clearTimeout(LL.tEnv);
        if (esFinal) { finalDict = (finalDict + ' ' + txt).trim(); LL.parcialTxt = ''; } else LL.parcialTxt = txt;
        parcial((finalDict + ' ' + (LL.parcialTxt || '')).trim());
        LL.tEnv = setTimeout(mandar, esFinal ? 1000 : 1600);   // silencio = terminó de hablar
      }
      function mandar(){
        var t = (finalDict + ' ' + (LL.parcialTxt || '')).trim();
        if (!S.llamada || !t) return;
        if (S.pensando || LL.hablando) { LL.tEnv = setTimeout(mandar, 400); return; }   // si el robot está pensando, espera y luego lo manda
        finalDict = ''; LL.parcialTxt = ''; parcial(''); enviar(t);
      }
      LL.dict.onPartial(function(e){ oir(e.text, false); });
      LL.dict.onFinal(function(e){ oir(e.text, true); });
      LL.dict.onState(function(e){
        if (e.state === 'idle') LL.dictOn = false; if (e.state === 'listening' || e.state === 'starting') LL.dictOn = true;
        if (e.reason && e.state === 'idle') LL.errMic = 'se cerró: ' + e.reason;
        diag();
        if (e.state === 'idle' && S.llamada) estado(e.reason === 'not_granted' ? 'No diste permiso al micrófono. Revisa los permisos de la página y vuelve a llamar.' : 'El micrófono se pausó. Toca la pantalla para seguir hablando.');
        if (e.state === 'listening' && S.llamada && !LL.hablando && !S.pensando) { estado('Te escucho… habla ahora'); botonHablar(false); }
      });
    }
  }
