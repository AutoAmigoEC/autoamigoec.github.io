
  // =====================================================================================================
  // LO REAL del bot publicado (4-dic-2026): ficha del cliente, carrera de verdad en Firebase, avisos reales,
  // cancelar de verdad, y la llamada por internet con la voz aprobada (siempre igual) y que se deja interrumpir.
  // (Se agrega al final del bot aprobado; usa sus mismas piezas: S, HERRAMIENTAS, punto, pintarChat, avisos aprobados…)
  // =====================================================================================================

  // ---------- Ficha del cliente: nombre y celular, solo la primera vez ----------
  function revisarFicha(){
    var p = S.perfil || {}, f = $('#ficha');
    if (p.nombre && p.tel) { f.hidden = true; return; }
    $('#f-nombre').value = p.nombre || ''; $('#f-tel').value = p.tel || ''; f.hidden = false;
  }
  $('#f-tel').addEventListener('input', function(){ this.setCustomValidity(''); });
  $('#ficha-f').addEventListener('submit', function(e){
    e.preventDefault();
    var n = $('#f-nombre').value.trim().replace(/\s+/g, ' '), t = $('#f-tel').value.replace(/[^\d+]/g, '');
    if (!/^\+?\d{9,15}$/.test(t)) { $('#f-tel').setCustomValidity('Escribe tu número de celular completo, por ejemplo 0991234567.'); $('#f-tel').reportValidity(); return; }
    S.perfil = Object.assign({}, S.perfil || {}, { nombre: n, tel: t });
    revisarFicha(); pintarChat();
  });

  // ---------- Hora de una carrera programada (la IA la da en formato fijo, hora de Ecuador) ----------
  var RESr = HERRAMIENTAS.filter(function(h){ return h.name === 'mostrar_resumen'; })[0], resReal = RESr.execute;
  RESr.inputSchema.properties.programada_iso = { type: 'string', description: 'Solo si es programada: la misma fecha y hora en formato AAAA-MM-DDTHH:MM (hora de Ecuador). Hoy es ' + new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 16) + '.' };
  RESr.execute = function(i){ var r = resReal(i); if (S.pendiente) S.pendiente.programadaIso = String(i.programada_iso || ''); return r; };

  // ---------- Crear la carrera DE VERDAD (la ve el panel y les suena a los conductores) ----------
  function servidor(ruta, cuerpo){
    return fetch(SRV + ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }).then(function(r){ return r.json(); });
  }
  function crearEnServidor(c, p){
    var ex = p.extras || {}, ubi = c.gps;
    return Promise.all([ubi ? Promise.resolve({ lat: ubi.lat, lng: ubi.lng }) : punto(c.origen), c.destino ? punto(c.destino) : Promise.resolve(null)]).then(function(pt){
      var o = pt[0], d = pt[1];
      if (!o || typeof o.lat !== 'number') throw new Error('no se pudo ubicar la recogida en el mapa');
      var km = c.km || (d && typeof d.lat === 'number' ? kmE(o.lat, o.lng, d.lat, d.lng) * 1.3 : null);
      var prog = p.programadaIso && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(p.programadaIso) ? Date.parse(p.programadaIso + ':00-05:00') : null;
      return servidor('/bot/carrera', {
        cliente: (S.perfil || {}).nombre || '', telefono: (S.perfil || {}).tel || '', via: S.llamada ? 'llamada' : 'bot',
        recogida: { dir: c.origen, lat: o.lat, lng: o.lng },
        referencia: [c.referencia, c.notaConductor].filter(Boolean).join(' · '),
        destino: c.destino ? { dir: c.destino, lat: d && d.lat, lng: d && d.lng } : null, km: km,
        mascotas: ex.mascotas || (ex.mascota ? 1 : 0), cocheSilla: !!ex.coche, equipaje: !!ex.equipaje, pasajeros: ex.pasajeros || 0,
        notas: c.pasajero ? 'Pasajero: ' + c.pasajero : '', programadaPara: prog
      });
    }).then(function(j){
      if (!j || !j.ok) throw new Error(j && j.error === 'limite' ? 'demasiados pedidos seguidos' : (j && j.error) || 'sin respuesta del sistema');
      return j;
    });
  }
  var CREr = HERRAMIENTAS.filter(function(h){ return h.name === 'crear_carrera'; })[0], creReal = CREr.execute;
  CREr.execute = function(i){
    if (!(S.perfil || {}).tel) { revisarFicha(); throw new Error('El cliente todavía no puso su número de celular: pídele que lo escriba en la ventana que se abrió y que vuelva a confirmar.'); }
    var p = S.pendiente, r = creReal(i), c = S.carreras[0];
    if (!c || !p) return r;
    return crearEnServidor(c, p).then(function(j){
      c.id = j.id; c.codigo = j.codigo; c.numero = j.numero; if (j.tarifaEstimadaC) c.estimadoC = j.tarifaEstimadaC;
      pintarChat();
      return Object.assign({}, r, { numero: j.numero });
    }, function(e){
      S.carreras.shift(); S.pendiente = p; S.recienCreada = false; S.ultimaCreada = null;
      throw new Error('La carrera NO se envió (' + (e && e.message || e) + '). Dile al cliente con amabilidad que hubo un problema y que confirme de nuevo en un momento.');
    });
  };

  // ---------- Cancelar DE VERDAD (solo mientras se busca conductor) ----------
  var CANr = HERRAMIENTAS.filter(function(h){ return h.name === 'cancelar_carrera'; })[0], canReal = CANr.execute;
  CANr.execute = function(i){
    var c = carreraActiva() || S.carreras.filter(function(x){ return x.estado === 'programada'; })[0];
    if (!c || !c.id) return canReal(i);
    return servidor('/bot/cancelar', { id: c.id, codigo: c.codigo }).then(function(j){
      if (!j.ok) throw new Error(j.error === 'ya tiene conductor' ? 'La carrera ya tiene una unidad asignada y no se puede cancelar por aquí. Pide al cliente que se comunique con la central.' : 'No se pudo cancelar la carrera en el sistema.');
      return canReal(i);
    });
  };

  // ---------- Avisos de verdad: el bot pregunta cada pocos segundos cómo va la carrera ----------
  function auto(t, extra){ S.msgs.push(Object.assign({ de: 'auto', t: Date.now(), texto: t }, extra || {})); }
  function enCamino(k){   // mismo texto que el aviso del panel
    var l = ['*AutoAmigo está en camino*', 'Unidad *' + (k.unidad || '') + '* · ' + (k.nombre || '')];
    if (k.placa || k.vehiculo) l.push((k.placa ? 'Placa *' + k.placa + '*' : '') + (k.placa && k.vehiculo ? ' · ' : '') + (k.vehiculo || ''));
    if (k.minutos) l.push('Llega en unos *' + k.minutos + ' minutos*.');
    return l.join('\n');
  }
  function aplicar(c, j){
    var antes = JSON.stringify([c.estado, c.llego]), k = j.conductor || {};
    if (k.nombre) c.cond = [k.unidad || '', k.nombre || '', k.placa || '', k.vehiculo || ''];
    if (j.estado === 'aceptada' && c.estado !== 'aceptada') { c.estado = 'aceptada'; c.llego = false; auto(enCamino(k)); }
    if (j.estado === 'aceptada' && j.avisos && j.avisos.llego && !c.llego) { c.llego = true; auto(AVISO_LLEGO(c)); }
    if (j.estado === 'ejecucion' && c.estado !== 'viaje') { c.estado = 'viaje'; auto(AVISO_VIAJE); }
    if (j.estado === 'finalizada' && c.estado !== 'fin') {
      c.estado = 'fin'; c.totalC = j.totalC || 0;
      auto('Gracias por viajar con AutoAmigo 🙌\nTotal de tu carrera: *' + dinero(c.totalC) + '*\n¡Que tengas un excelente día!');
      auto(AVISO_CALIFICA, { t: Date.now() + 1, estrellas: true }); S.califica = { numero: c.numero };
    }
    if ((j.estado === 'cancelada' || j.estado === 'borrada') && c.estado !== 'cancelada') { c.estado = 'cancelada'; auto('Tu carrera *#' + c.numero + '* fue cancelada. Si todavía necesitas una unidad, escríbenos y con gusto te ayudamos.'); }
    if (j.estado === 'pendiente' && c.estado === 'aceptada') { c.estado = 'buscando'; c.cond = null; c.llego = false; auto('La unidad asignada no pudo continuar. Ya estamos buscando otra unidad cercana a tu ubicación.'); }
    if (JSON.stringify([c.estado, c.llego]) !== antes) pintarChat();
  }
  function revisarCarreras(){
    if (!SRV || document.hidden) return;
    S.carreras.filter(function(c){ return c.id && c.codigo && ['buscando', 'aceptada', 'viaje', 'programada'].indexOf(c.estado) >= 0; }).forEach(function(c){
      servidor('/bot/estado', { id: c.id, codigo: c.codigo }).then(function(j){ if (j && j.ok) aplicar(c, j); }, function(){ });
    });
  }
  function seguirCarreras(){ iaLista.then(revisarCarreras); setInterval(revisarCarreras, 6000); document.addEventListener('visibilitychange', revisarCarreras); }

  // ---------- Llamada por internet (ícono 📞): voz aprobada siempre igual, se deja interrumpir ----------
  var VOZ_FIJA = null;
  function vozFija(){
    if (VOZ_FIJA) return VOZ_FIJA;
    var vs = (window.speechSynthesis ? speechSynthesis.getVoices() : []).filter(function(v){ return /^es/i.test(v.lang); });
    vs.sort(function(a, b){ function p(v){ return (/google/i.test(v.name) ? 20 : 0) + (/es[-_](ec|co|mx|us|419)/i.test(v.lang) ? 2 : 0); } return p(b) - p(a); });
    return (VOZ_FIJA = vs[0] || null);
  }
  if (window.speechSynthesis) speechSynthesis.onvoiceschanged = function(){ VOZ_FIJA = null; };
  function paraDecir(t){   // siempre comas, nunca puntos: sin pausas largas (pedido del dueño)
    return String(t).replace(/([^.])\.\s+(\S)/g, function(x, a, c){ return a + ', ' + c.toLowerCase(); }).replace(/\.\s*$/, '');
  }
  var CORTAS = { no: 1, si: 1, ya: 1, ok: 1, oye: 1, aja: 1, espera: 1 }, vigia = null;
  function nuevasPalabras(txt){
    var todas = MotorLugares.norm(txt).split(' ').filter(Boolean);
    if (todas.length && todas.length <= 2 && todas.every(function(x){ return CORTAS[x]; })) return todas;
    var dicho = ' ' + (LL.diciendoTodo || []).join(' ') + ' ';
    return todas.filter(function(x){ return x.length > 2 && dicho.indexOf(' ' + x + ' ') < 0; });
  }
  function vigilar(){   // mientras el robot habla: si el cliente le habla encima, se calla y dice "sí, dime"
    if (!RecNav || vigia) return;
    try {
      var r = new RecNav(); vigia = r; r.lang = 'es-EC'; r.interimResults = true; r.continuous = true;
      r.onresult = function(e){
        for (var i = e.resultIndex; i < e.results.length; i++) {
          var t = e.results[i][0].transcript;
          if (LL.hablando && nuevasPalabras(t).length) { pararVigia(); interrumpir(); decirCorto(['Sí, dime.', 'Te escucho.', 'Dime.'][Math.floor(Math.random() * 3)]).then(function(){ setTimeout(escuchar, 150); }); return; }
        }
      };
      r.onend = function(){ vigia = null; };
      r.start();
    } catch (e) { vigia = null; }
  }
  function pararVigia(){ var r = vigia; vigia = null; if (r) try { r.onresult = null; r.abort(); } catch (e) { } }
  function decirCorto(t){
    return new Promise(function(ok){
      if (!window.speechSynthesis) return ok();
      var u = new SpeechSynthesisUtterance(t), v = vozFija(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'es-US';
      u.rate = 1.22; u.pitch = 1.15; u.volume = 0.8; var listo = false, fin = function(){ if (!listo) { listo = true; ok(); } };
      u.onend = fin; u.onerror = fin; speechSynthesis.speak(u); setTimeout(fin, 2500);
    });
  }
  function vozNavegador(t){
    return new Promise(function(ok){
      if (!window.speechSynthesis) return ok();
      var u = new SpeechSynthesisUtterance(paraDecir(t)), v = vozFija(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'es-US';
      u.rate = 1.22; u.pitch = 1.15;
      var listo = false, fin = function(){ if (!listo) { listo = true; pararVigia(); ok(); } };
      u.onstart = function(){ vigilar(); };
      u.onend = fin; u.onerror = fin; speechSynthesis.speak(u);
      setTimeout(fin, 2500 + t.length * 80);   // por si el navegador no avisa que terminó
    });
  }
  // Un "sí" o "no" suelto nunca es eco (antes se perdía el "sí" de confirmar)
  var esEcoAprobado = esEco;
  esEco = function(txt){ var w = MotorLugares.norm(txt).split(' ').filter(Boolean); if (w.length && w.length <= 2 && w.every(function(x){ return CORTAS[x]; })) return false; return esEcoAprobado(txt); };
  // Sin texto en pantalla durante la llamada (pedido del dueño): solo el estado, sin mensajes de diagnóstico
  diag = function(){ };
  estado = function(t){ var e = $('#ll-est'); if (e) e.textContent = /No te escucho|no deja|no puede|permiso/.test(t) ? t : (t === 'Conectando…' ? 'Llamando…' : 'En llamada'); };
