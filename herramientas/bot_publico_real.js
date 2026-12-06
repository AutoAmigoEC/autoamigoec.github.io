
  // =====================================================================================================
  // LO REAL del bot publicado (4-dic-2026): ficha del cliente, carrera de verdad en Firebase, avisos reales,
  // cancelar de verdad, y la llamada por internet con la voz aprobada (siempre igual) y que se deja interrumpir.
  // (Se agrega al final del bot aprobado; usa sus mismas piezas: S, HERRAMIENTAS, punto, pintarChat, avisos aprobados…)
  // =====================================================================================================

  // ---------- Cuenta del cliente: nombre, celular y clave (pedido del dueño 6-dic-2026) ----------
  // La primera vez crea su clave (y la confirma). En ese dispositivo queda abierta. En otro dispositivo, ese número pide la clave.
  var fModo = 'nueva';
  function modoFicha(m, aviso){
    fModo = m; var nueva = m === 'nueva';
    $('#f-titulo').textContent = nueva ? 'Bienvenido/a a AutoAmigo' : 'Ingresa a tu cuenta';
    $('#f-texto').textContent = nueva ? 'Para enviarte una unidad necesitamos tu nombre, tu número de celular y una clave. Solo te los pedimos esta vez.' : 'Este número ya tiene una cuenta en AutoAmigo. Escribe tu clave para entrar.';
    $('#f-nombre-l').hidden = !nueva; $('#f-clave2-l').hidden = !nueva;
    $('#f-clave-t').textContent = nueva ? 'Crea una clave' : 'Tu clave';
    $('#f-clave').setAttribute('autocomplete', nueva ? 'new-password' : 'current-password');
    fError(aviso || '');
  }
  function fError(t){ $('#f-error').textContent = t; $('#f-error').hidden = !t; }
  function revisarFicha(){
    var p = S.perfil || {}, f = $('#ficha');
    if (p.nombre && p.tel && p.token) { f.hidden = true; return; }
    $('#f-nombre').value = p.nombre || ''; $('#f-tel').value = p.tel || ''; $('#f-clave').value = ''; $('#f-clave2').value = '';
    if (f.hidden) modoFicha('nueva'); f.hidden = false;
  }
  $('#f-cambiar').addEventListener('click', function(e){ e.preventDefault(); $('#f-tel').value = ''; modoFicha('nueva'); $('#f-tel').focus(); });
  $('#ficha-f').addEventListener('submit', function(e){
    e.preventDefault();
    var n = $('#f-nombre').value.trim().replace(/\s+/g, ' '), t = $('#f-tel').value.replace(/[^\d+]/g, ''), c = $('#f-clave').value, c2 = $('#f-clave2').value;
    if (!/^\+?\d{9,15}$/.test(t)) return fError('Escribe tu número de celular completo, por ejemplo 0991234567.');
    if (fModo === 'nueva' && !n) return fError('Escribe tu nombre.');
    if (c.length < 4) return fError('La clave debe tener al menos 4 caracteres.');
    if (fModo === 'nueva' && c !== c2) return fError('Las claves no coinciden. Escríbelas otra vez.');
    fError(''); $('#f-boton').disabled = true;
    iaLista.then(function(){
      return fModo === 'nueva' ? servidor('/bot/cuenta', { telefono: t, nombre: n, clave: c }) : servidor('/bot/entrar', { telefono: t, clave: c });
    }).then(function(j){
      $('#f-boton').disabled = false;
      if (j && j.ok) {
        S.perfil = Object.assign({}, S.perfil || {}, { nombre: j.nombre || n, tel: t, token: j.token });
        $('#f-clave').value = ''; $('#f-clave2').value = '';
        revisarFicha(); pintarChat(); traerHistorial(); return;
      }
      var e2 = j && j.error;
      if (e2 === 'existe') { modoFicha('entrar', 'Este número ya tiene una cuenta. Escribe tu clave para entrar.'); $('#f-clave').value = ''; return; }
      if (e2 === 'nueva') { modoFicha('nueva', 'Este número todavía no tiene cuenta. Crea tu clave.'); return; }
      fError(e2 === 'clave' && fModo === 'entrar' ? 'La clave no es correcta.' : e2 === 'intentos' ? 'Demasiados intentos. Espera 15 minutos y vuelve a intentar.' :
        e2 === 'limite' ? 'Demasiados intentos. Espera un momento y vuelve a intentar.' : 'No pudimos conectarnos. Intenta otra vez en un momento.');
    }, function(){ $('#f-boton').disabled = false; fError('No pudimos conectarnos. Intenta otra vez en un momento.'); });
  });
  function cuentaDatos(){ var p = S.perfil || {}; return { cuenta: p.tel || '', token: p.token || '' }; }
  function cuentaVencida(){ S.perfil = Object.assign({}, S.perfil || {}, { token: null }); revisarFicha(); }

  // ---------- Todas las carreras de ese número que están en el sistema (app, panel, llamada, bot) ----------
  S.panel = [];
  var NOMBRE_EST_PANEL = { pendiente: 'buscando conductor', aceptada: 'conductor en camino', ejecucion: 'en viaje', finalizada: 'finalizada', cancelada: 'cancelada' };
  var FUENTE = { app: 'app del cliente', bot: 'este chat', llamada: 'llamada', panel: 'la central' };
  function traerHistorial(){
    if (!SRV || !(S.perfil || {}).token) return Promise.resolve();
    return servidor('/bot/historial', cuentaDatos()).then(function(j){
      if (j && j.ok) S.panel = j.carreras || []; else if (j && j.error === 'cuenta') cuentaVencida();
    }, function(){ });
  }
  function horaCorta(ms){ var d = new Date(ms - 5 * 3600e3); return d.toISOString().slice(5, 10).split('-').reverse().join('/') + ' ' + d.toISOString().slice(11, 16); }
  function textoPanel(){
    var l = S.panel || []; if (!l.length) return '';
    return ' CARRERAS DE ESTE NÚMERO EN EL SISTEMA (todas: app del cliente, la central, llamadas y este chat; últimos 7 días; ESTA LISTA ES LA VERDAD y manda sobre lo anterior): ' + l.map(function(c){
      var k = c.conductor || {};
      return '#' + c.numero + ' ' + (c.origen || '') + (c.destino ? ' → ' + c.destino : '') + ', ' + (NOMBRE_EST_PANEL[c.estado] || c.estado) +
        (k.unidad ? ', Unidad ' + k.unidad + (k.nombre ? ' (' + k.nombre + ')' : '') + (k.placa ? ', placa ' + k.placa : '') : '') +
        (c.totalC ? ', total ' + dinero(c.totalC) : '') + (c.cliente ? ', a nombre de ' + c.cliente : '') +
        ', pedida por ' + (FUENTE[c.fuente] || c.fuente) + ' el ' + horaCorta(c.creada || Date.now());
    }).join('; ') + '. Puedes responder sobre cualquiera de ellas; las que dicen "buscando conductor" se pueden cancelar con cancelar_carrera usando su número.';
  }
  setInterval(function(){ if (!document.hidden) traerHistorial(); }, 20000);
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) traerHistorial(); });
  iaLista.then(traerHistorial);

  // ---------- Hora de una carrera programada (la IA la da en formato fijo, hora de Ecuador) ----------
  var RESr = HERRAMIENTAS.filter(function(h){ return h.name === 'mostrar_resumen'; })[0], resReal = RESr.execute;
  RESr.inputSchema.properties.programada_iso = { type: 'string', description: 'Solo si es programada: la misma fecha y hora en formato AAAA-MM-DDTHH:MM (hora de Ecuador; la fecha de hoy está en HOY ES).' };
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
      return servidor('/bot/carrera', Object.assign(cuentaDatos(), {
        cliente: c.pasajero ? String(c.pasajero).replace(/[\d+()\s-]{7,}/g, ' ').trim() : (S.perfil || {}).nombre || '',
        telefono: (c.pasajero && p.pasajeroTel) || (S.perfil || {}).tel || '', via: S.llamada ? 'llamada' : 'bot',
        recogida: { dir: c.origen, lat: o.lat, lng: o.lng },
        referencia: [c.referencia, c.notaConductor].filter(Boolean).join(' · '),
        destino: c.destino ? { dir: c.destino, lat: d && d.lat, lng: d && d.lng } : null, km: km,
        mascotas: ex.mascotas || (ex.mascota ? 1 : 0), cocheSilla: !!ex.coche, equipaje: !!ex.equipaje, pasajeros: ex.pasajeros || 0,
        notas: c.pasajero ? 'Viaja ' + c.pasajero + ' · pedida por ' + ((S.perfil || {}).nombre || '') + ' ' + ((S.perfil || {}).tel || '') : '', programadaPara: prog
      }));
    }).then(function(j){
      if (j && j.error === 'cuenta') { cuentaVencida(); throw new Error('El cliente debe ingresar con su número y su clave en la ventana que se abrió; luego que vuelva a confirmar.'); }
      if (!j || !j.ok) throw new Error(j && j.error === 'limite' ? 'demasiados pedidos seguidos' : (j && j.error) || 'sin respuesta del sistema');
      setTimeout(traerHistorial, 1500);
      return j;
    });
  }
  var CREr = HERRAMIENTAS.filter(function(h){ return h.name === 'crear_carrera'; })[0], creReal = CREr.execute;
  CREr.execute = function(i){
    if (!(S.perfil || {}).token) { revisarFicha(); throw new Error('El cliente todavía no ingresó con su número y su clave: pídele que lo haga en la ventana que se abrió y que vuelva a confirmar.'); }
    var p = S.pendiente, r = creReal(i), c = S.carreras[0];
    if (!c || !p) return r;
    S.ultimosNumeros = [];
    return crearEnServidor(c, p).then(function(j){
      c.id = j.id; c.codigo = j.codigo; c.numero = j.numero; if (j.tarifaEstimadaC) c.estimadoC = j.tarifaEstimadaC;
      S.ultimosNumeros.push(j.numero);
      var faltan = Math.min(Math.max(+p.cantidad || 1, 1), 10) - 1, cadena = Promise.resolve();
      for (var k = 0; k < faltan; k++) cadena = cadena.then(function(){
        var o = Object.assign({}, c, { id: null, codigo: null, cond: null });
        return crearEnServidor(o, p).then(function(j2){ o.id = j2.id; o.codigo = j2.codigo; o.numero = j2.numero; S.carreras.unshift(o); S.ultimosNumeros.push(j2.numero); }, function(){ });
      });
      return cadena.then(function(){ pintarChat(); return Object.assign({}, r, { numero: j.numero, numeros: S.ultimosNumeros.slice() }); });
    }, function(e){
      S.carreras.shift(); S.pendiente = p; S.recienCreada = false; S.ultimaCreada = null;
      throw new Error('La carrera NO se envió (' + (e && e.message || e) + '). Dile al cliente con amabilidad que hubo un problema y que confirme de nuevo en un momento.');
    });
  };

  // Respaldo cuando el cerebro no devuelve nada: nunca silencio (dueño 6-dic-2026)
  function respuestaDeRespaldo(){
    var u = (S.msgs.filter(function(m){ return m.de === 'cliente'; }).slice(-1)[0] || {}).texto || '';
    if (/gracias|chao|chau|adi[oó]s|hasta luego|nos vemos|vuelvo a llamar|volver[eé] a llamar|te llamo|bendiciones/i.test(u)) return 'Aquí estamos cuando nos necesites. Que tengas un excelente día.';
    return '¿Te puedo ayudar con algo más?';
  }
  // ---------- Varias carreras a la vez (pedido del dueño 5-dic-2026) ----------
  function activas(){ return S.carreras.filter(function(c){ return ['buscando', 'aceptada', 'viaje', 'programada'].indexOf(c.estado) >= 0; }); }
  var NOMBRE_ESTADO = { buscando: 'buscando conductor', aceptada: 'conductor en camino', viaje: 'en viaje', programada: 'programada' };
  function breve(c){ return '#' + c.numero + ' ' + corto(c.origen) + (c.destino ? ' → ' + corto(c.destino) : '') + ' (' + (NOMBRE_ESTADO[c.estado] || c.estado) + ')'; }
  function listaActivas(){ var a = activas(); return a.length === 1 ? 'la carrera ' + breve(a[0]) : a.length + ' carreras activas: ' + a.map(breve).join('; '); }
  var carreraActivaAprobada = carreraActiva;
  carreraActiva = function(){ if (S.elegida) { var e = S.carreras.filter(function(c){ return c.numero === S.elegida; })[0]; if (e) return e; } return carreraActivaAprobada(); };
  ['cambiar_destino', 'avisar_conductor'].forEach(function(n){
    var h = HERRAMIENTAS.filter(function(x){ return x.name === n; })[0]; if (!h) return;
    h.inputSchema.properties = h.inputSchema.properties || {};
    h.inputSchema.properties.numero = { type: 'number', description: 'Número de la carrera, si el cliente tiene varias.' };
    var orig = h.execute;
    h.execute = function(i){
      var a = activas().filter(function(c){ return c.estado !== 'programada'; });
      if (!i.numero && a.length > 1) throw new Error('El cliente tiene varias carreras: ' + a.map(breve).join('; ') + '. Pregúntale para cuál es y vuelve a usar la herramienta con "numero".');
      S.elegida = i.numero ? +i.numero : null;
      try { return orig(i); } finally { S.elegida = null; }
    };
  });
  RESr.inputSchema.properties.cantidad = { type: 'number', description: 'Cuántas unidades a la MISMA dirección (por ejemplo un grupo grande). Máximo 10. Normalmente 1.' };
  RESr.inputSchema.properties.pasajero_tel = { type: 'string', description: 'Solo si viaja otra persona: su número de celular.' };
  var resVarias = RESr.execute;
  RESr.execute = function(i){ var r = resVarias(i); if (S.pendiente) { S.pendiente.cantidad = Math.min(Math.max(+i.cantidad || 1, 1), 10); S.pendiente.pasajeroTel = String(i.pasajero_tel || '').replace(/[^\d+]/g, ''); } return r; };
  var trVarias = textoResumen;
  textoResumen = function(p){
    var t = trVarias(p);
    if (p.pasajeroTel && t.indexOf(p.pasajeroTel) < 0) t = t.replace(/(\*Pasajero:\*[^\n]*)/, '$1 · ' + p.pasajeroTel);
    if (p.cantidad > 1) t = t.replace('\n¿Está todo bien', '\n*Unidades:* ' + p.cantidad + ' (a la misma dirección)\n¿Está todo bien');
    return t;
  };
  var mcVarias = mensajeCreada;
  mensajeCreada = function(){
    var n = S.ultimosNumeros || [];
    if (n.length > 1) return '*Tus ' + n.length + ' carreras ya fueron enviadas* (' + n.map(function(x){ return '#' + x; }).join(', ') + ') y estamos buscando las unidades más cercanas a tu ubicación.';
    return mcVarias();
  };

  // ---------- Varias carreras a direcciones distintas en un solo pedido (pedido del dueño 5-dic-2026) ----------
  HERRAMIENTAS.push({ name: 'mostrar_varias',
    description: 'Guarda VARIAS carreras a direcciones distintas que el cliente envió en un solo mensaje (por ejemplo una empresa). La página arma el resumen de todas y, si el cliente responde Sí, las envía todas juntas. Úsala en vez de mostrar_resumen cuando son 2 o más carreras distintas. Sin "carreras" muestra toda la LISTA DEL PEDIDO GRANDE guardada.',
    inputSchema: { type: 'object', properties: { carreras: { type: 'array', maxItems: 30, items: { type: 'object', properties: {
      recogida: { type: 'string' }, referencia: { type: 'string' }, destino: { type: 'string', description: 'Vacío si no tiene destino (taxímetro).' },
      pasajero: { type: 'string', description: 'Nombre de quien viaja, si no es el cliente.' }, pasajero_tel: { type: 'string', description: 'Celular de quien viaja, si no es el cliente.' } }, required: ['recogida'] } } } },
    execute: function(i){
      if ((!i.carreras || !i.carreras.length) && S.listaLote.length) i = { carreras: S.listaLote.map(function(x){ return { recogida: x.recogida, referencia: x.referencia, destino: x.destino, pasajero: x.pasajero, pasajero_tel: x.pasajeroTel }; }) };
      var l = (i.carreras || []).slice(0, 30).map(function(x){ return { recogida: String(x.recogida || '').trim(), referencia: String(x.referencia || '').trim(), destino: String(x.destino || '').trim(),
        pasajero: String(x.pasajero || '').trim(), pasajeroTel: String(x.pasajero_tel || '').replace(/[^\d+]/g, '') }; }).filter(function(x){ return x.recogida; });
      if (!l.length) throw new Error('No llegó ninguna carrera con recogida.');
      S.pendienteLote = l; S.pendiente = null; S.turno.lote = true;
      return 'Resumen de ' + l.length + ' carreras guardado. La página se lo muestra al cliente para que confirme con Sí.';
    } });
  // Pedido grande que llega de a poco: la PÁGINA guarda la lista (no depende de la memoria del cerebro)
  S.listaLote = S.listaLote || [];
  function itemLote(x){ return { recogida: String(x.recogida || '').trim(), referencia: String(x.referencia || '').trim(), destino: String(x.destino || '').trim(),
    pasajero: String(x.pasajero || '').trim(), pasajeroTel: String(x.pasajero_tel || x.pasajeroTel || '').replace(/[^\d+]/g, '') }; }
  var ESQ_CARRERA = { type: 'object', properties: { recogida: { type: 'string' }, referencia: { type: 'string' }, destino: { type: 'string' }, pasajero: { type: 'string' }, pasajero_tel: { type: 'string' } }, required: ['recogida'] };
  HERRAMIENTAS.push({ name: 'agregar_a_lista', description: 'Pedido grande que el cliente manda DE A POCO: agrega una o varias carreras a la lista guardada en la página. Úsala cada vez que llegue una carrera nueva del pedido grande.',
    inputSchema: { type: 'object', properties: { carreras: { type: 'array', items: ESQ_CARRERA }, total_anunciado: { type: 'number', description: 'Cuántas dijo el cliente que serían en total, si lo dijo.' } }, required: ['carreras'] },
    execute: function(i){
      (i.carreras || []).map(itemLote).filter(function(x){ return x.recogida; }).forEach(function(x){ if (S.listaLote.length < 30) S.listaLote.push(x); });
      if (+i.total_anunciado > 0) S.totalLote = Math.min(30, +i.total_anunciado);
      return { en_lista: S.listaLote.length, total_anunciado: S.totalLote || null };
    } });
  HERRAMIENTAS.push({ name: 'quitar_de_lista', description: 'Quita una carrera de la lista del pedido grande por su posición (1 = la primera).',
    inputSchema: { type: 'object', properties: { posicion: { type: 'number' } }, required: ['posicion'] },
    execute: function(i){ var k = (+i.posicion || 0) - 1; if (k < 0 || k >= S.listaLote.length) throw new Error('No hay una carrera en esa posición.'); S.listaLote.splice(k, 1); return { en_lista: S.listaLote.length }; } });
  function textoLista(){
    var l = S.listaLote || []; if (!l.length) return '';
    return ' LISTA DEL PEDIDO GRANDE (guardada en la página, todavía NO enviada; ' + l.length + (S.totalLote ? ' de ' + S.totalLote + ' anunciadas' : '') + '): ' +
      l.map(function(x, k){ return (k + 1) + ') ' + x.recogida + (x.destino ? ' → ' + x.destino : '') + (x.pasajero ? ' (' + x.pasajero + ')' : ''); }).join('; ') + '.';
  }
  function textoLote(l){
    var t = ['📋 *Confirma tus ' + l.length + ' carreras*'];
    l.forEach(function(x, k){
      t.push('', '*Carrera ' + (k + 1) + '*', '*Recogida:* ' + x.recogida);
      if (x.referencia) t.push('*Referencia:* ' + x.referencia);
      t.push('*Destino:* ' + (x.destino || 'Sin destino (con taxímetro)'));
      if (x.pasajero || x.pasajeroTel) t.push('*Pasajero:* ' + [x.pasajero, x.pasajeroTel].filter(Boolean).join(' · '));
    });
    t.push('', '¿Está todo bien para enviar las ' + l.length + ' carreras? Responde *Sí* para confirmar o dime qué corregimos.');
    return t.join('\n');
  }
  function enviarLote(){
    var l = S.pendienteLote; if (!l) return;
    if (!(S.perfil || {}).token) { revisarFicha(); S.msgs.push({ de: 'robot', texto: 'Para enviar tus carreras necesitamos tu número de celular y tu clave. Escríbelo en la ventana que se abrió y luego responde *Sí* para confirmar de nuevo.', t: Date.now() }); pintarChat(); return; }
    S.pendienteLote = null; S.listaLote = []; S.totalLote = null; S.pensando = true; pintarChat();
    var ok = [], fallas = [], cadena = Promise.resolve();
    l.forEach(function(x, k){
      cadena = cadena.then(function(){
        var c = { numero: 0, estado: 'buscando', creada: Date.now(), cliente: x.pasajero || (S.perfil || {}).nombre || 'Cliente', origen: x.recogida, referencia: x.referencia, destino: x.destino, pasajero: x.pasajero || '' };
        return crearEnServidor(c, { extras: {}, pasajeroTel: x.pasajeroTel }).then(function(j){
          c.id = j.id; c.codigo = j.codigo; c.numero = j.numero; if (j.tarifaEstimadaC) c.estimadoC = j.tarifaEstimadaC; S.carreras.unshift(c); ok.push(j.numero);
        }, function(e){ fallas.push('Carrera ' + (k + 1) + ' (' + corto(x.recogida) + '): ' + (/ubicar/.test(e && e.message) ? 'no encontramos la dirección de recogida' : /demasiados/.test(e && e.message) ? 'se llegó al límite de carreras a esa misma dirección' : 'no se pudo enviar')); });
      });
    });
    cadena.then(function(){
      S.pensando = false;
      var t = ok.length ? '*' + (ok.length === 1 ? 'Tu carrera ya fue enviada' : 'Tus ' + ok.length + ' carreras ya fueron enviadas') + '* (' + ok.map(function(n){ return '#' + n; }).join(', ') + ') y estamos buscando las unidades más cercanas.' : '';
      if (fallas.length) t += (t ? '\n\n' : '') + 'Estas no se enviaron:\n' + fallas.join('\n') + '\nEnvíame esas de nuevo corregidas y las enviamos.';
      S.msgs.push({ de: 'robot', texto: t, t: Date.now() }); pintarChat(); pintarPanel();
    });
  }

  // ---------- Cancelar DE VERDAD (solo mientras se busca conductor); con varias carreras pregunta cuál (o todas) ----------
  var CANr = HERRAMIENTAS.filter(function(h){ return h.name === 'cancelar_carrera'; })[0], canReal = CANr.execute;
  CANr.inputSchema.properties.numero = { type: 'number', description: 'Número de la carrera a cancelar, si el cliente tiene varias.' };
  CANr.inputSchema.properties.todas = { type: 'boolean', description: 'true si el cliente quiere cancelar todas sus carreras.' };
  CANr.execute = function(i){
    var a = activas();
    var delPanel = (S.panel || []).filter(function(c){ return c.estado === 'pendiente' && !S.carreras.some(function(x){ return x.id === c.id; }); });
    if (i.numero && !a.some(function(c){ return c.numero === +i.numero; })) {
      var q = (S.panel || []).filter(function(c){ return c.numero === +i.numero; })[0];
      if (!q) throw new Error('No hay una carrera con ese número para este cliente.');
      if (q.estado !== 'pendiente') return { numero: q.numero, cancelada: false, motivo: 'ya tiene una unidad asignada o ya terminó: debe comunicarse con la central' };
      return servidor('/bot/cancelar', Object.assign(cuentaDatos(), { id: q.id })).then(function(j){ traerHistorial(); return j && j.ok ? { numero: q.numero, cancelada: true } : { numero: q.numero, cancelada: false, motivo: 'no se pudo cancelar' }; });
    }
    if (!i.numero && !a.length && delPanel.length > 1) throw new Error('El cliente tiene varias carreras buscando conductor: ' + delPanel.map(function(c){ return '#' + c.numero + ' ' + corto(c.origen) + (c.destino ? ' → ' + corto(c.destino) : ''); }).join('; ') + '. Pregúntale cuál quiere cancelar.');
    if (!i.numero && !a.length && delPanel.length === 1) return CANr.execute({ numero: delPanel[0].numero, motivo: i.motivo });
    if (!a.length || !a.some(function(c){ return c.id; })) return canReal(i);
    var obj = i.todas ? a : i.numero ? a.filter(function(c){ return c.numero === +i.numero; }) : (a.length === 1 ? a : null);
    if (!obj) throw new Error('El cliente tiene varias carreras: ' + a.map(breve).join('; ') + '. Pregúntale cuál quiere cancelar (o si todas) y vuelve a usar cancelar_carrera con "numero" o todas=true.');
    if (!obj.length) throw new Error('No hay una carrera activa con ese número. Activas: ' + a.map(breve).join('; '));
    return Promise.all(obj.map(function(c){
      if (!c.id) { c.estado = 'cancelada'; return { numero: c.numero, cancelada: true }; }
      return servidor('/bot/cancelar', { id: c.id, codigo: c.codigo }).then(function(j){
        if (j.ok) { c.estado = 'cancelada'; c.motivo = String(i.motivo || ''); return { numero: c.numero, cancelada: true }; }
        return { numero: c.numero, cancelada: false, motivo: j.error === 'ya tiene conductor' ? 'ya tiene una unidad asignada: debe comunicarse con la central' : 'no se pudo cancelar' };
      }, function(){ return { numero: c.numero, cancelada: false, motivo: 'no se pudo cancelar' }; });
    })).then(function(rs){ pintarPanel(); pintarChat(); return { resultado: rs }; });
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
    if (j.estado === 'aceptada' && c.estado !== 'aceptada') { c.estado = 'aceptada'; c.llego = false; auto(enCamino(k) + (activas().length > 1 ? '\nCarrera *#' + c.numero + '*' : '')); }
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
