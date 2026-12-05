  // =====================================================================================================
  // NIVEL 2 (pedido del dueño 30-nov-2026): responde casi cualquier cosa sin cambiar la forma de hablar aprobada.
  // Conocimiento de la empresa, programar carreras, pedir para otra persona, tiempos de viaje, cambios durante
  // la carrera, objetos olvidados y reclamos, lugares cercanos, recordar al cliente y dos niveles de inteligencia.
  // =====================================================================================================
  // Datos de la empresa. "PENDIENTE" = el dueño todavía no lo confirmó: el bot NO lo inventa, dice que la central le confirma.
  var EMPRESA = {
    'Servicio': 'unidades de transporte (taxis) en Guayaquil, Samborondón, Daule (La Aurora), Durán y vía a la costa',
    'Horario': 'atendemos las 24 horas, todos los días',
    'Número de la central': 'todavía no se publica: si lo piden, di que por ahora la central atiende por este mismo chat',
    'Formas de pago': 'por el momento solo efectivo; próximamente tarjeta de débito, crédito y transferencia (todavía NO se aceptan)',
    'Tarifa': 'taxímetro: arranque $0.50, $0.05 cada 100 metros ($0.50 por km), $0.05 cada 30 segundos de espera o tráfico detenido; carrera mínima $2.50',
    'Carreras a otras ciudades (Salinas, Playas, Machala, etc.)': 'sí se hacen, pero por ahora las coordina un operador: usa pasar_a_operador y di que un operador le escribirá por este mismo chat',
    'Mascotas': 'sí; se suman $2.00 por CADA mascota (ej. dos perros = $4.00)',
    'Equipaje grande (maletas)': 'sí, sin costo adicional; se envía una unidad grande',
    'Coche de bebé o silla de ruedas': 'sí, se suman $2.00 a la carrera y se envía una unidad grande',
    'Niños solos': 'no se llevan niños sin un adulto',
    'Unidades grandes (más de 4 pasajeros)': 'sí hay; se piden igual, indicando cuántos pasajeros son',
    'Factura': 'por ahora la gestiona un operador: usa pasar_a_operador con los datos que dé (nombre o razón social, cédula o RUC, correo) y di que un operador le escribirá por este chat',
    'Seguridad': 'los conductores están registrados y verificados por AutoAmigo; cada carrera queda registrada con la unidad, la placa y el conductor',
    'Trabajar como conductor': 'debe comunicarse con un operador: usa pasar_a_operador y di que un operador le escribirá por este chat',
    'Objetos olvidados': 'se registra el reporte y la central contacta al conductor de esa carrera',
    'Reclamos': 'se registra el reporte y la central lo revisa y contacta al cliente'
  };
  function textoEmpresa(){ return Object.keys(EMPRESA).map(function(k){ return '- ' + k + ': ' + EMPRESA[k]; }).join('\n'); }

  // Lo que recordamos del cliente (en la app real: por su link; aquí: en este teléfono, aunque empiece otra conversación)
  try { S.perfil = S.perfil || JSON.parse(localStorage.getItem('aa_perfil') || 'null') || { lugares: {} }; } catch (e) { S.perfil = S.perfil || { lugares: {} }; }
  function guardarPerfil(){ try { localStorage.setItem('aa_perfil', JSON.stringify(S.perfil)); } catch (e) { } }
  S.reportes = S.reportes || [];

  function fechaLarga(){
    var d = new Date(), dias = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'], meses = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
    return dias[d.getDay()] + ' ' + d.getDate() + ' de ' + meses[d.getMonth()] + ' de ' + d.getFullYear() + ', ' + hora();
  }
  function textoExtra(){
    var pf = S.perfil || {}, lug = Object.keys(pf.lugares || {}).map(function(k){ return k + ' = ' + pf.lugares[k]; });
    var prog = S.carreras.filter(function(c){ return c.estado === 'programada'; }).map(function(c){ return '#' + c.numero + ' programada para ' + c.programada + ' (' + c.origen + (c.destino ? ' → ' + c.destino : '') + ')'; });
    return [
      '',
      'DATOS DE AUTOAMIGO (usa SOLO esto para preguntas de la empresa; si un dato dice PENDIENTE, NO lo inventes: di que la central se lo confirmará por este mismo chat):',
      textoEmpresa(),
      '',
      'HOY ES ' + fechaLarga() + ' (hora de Guayaquil).',
      'LO QUE SABEMOS DEL CLIENTE: ' + (pf.nombre ? 'se llama ' + pf.nombre + '. ' : 'no sabemos su nombre. ') + (lug.length ? 'Lugares guardados: ' + lug.join('; ') + '. Si dice "mi casa", "mi trabajo", etc., usa esos lugares.' : 'No tiene lugares guardados.') +
        (prog.length ? ' Carreras programadas: ' + prog.join('; ') + '.' : ''),
      '',
      'MÁS COSAS QUE PUEDES HACER (con las herramientas):',
      '- PROGRAMAR: si pide la unidad para más tarde u otro día ("mañana a las 5 am"), en mostrar_resumen llena "programada_para" con la fecha y hora exactas en palabras (ej. "martes 1 de diciembre, 05:00"). Si no dice la hora exacta, pregúntala.',
      '- EXTRAS DE LA CARRERA: pregunta solo si el cliente lo menciona. En mostrar_resumen marca "mascota" (+$2.00), "coche_o_silla" si lleva coche de bebé o silla de ruedas (+$2.00 y unidad grande), "equipaje" si lleva maletas grandes (sin costo, unidad grande) y "pasajeros" si son más de 4 (unidad grande). Al cotizar, si ya sabes que lleva mascota o coche/silla, di que al valor del taxímetro se suman $2.00 por cada uno.',
      '- SI EL CLIENTE PREGUNTA POR UNA MASCOTA ("¿cuánto cuesta llevar un perro?", "¿puedo ir con mi gato?"): responde PRIMERO eso, directo: sí puede llevarla y se suman $2.00 por cada mascota al valor del taxímetro (si ya tienes el valor estimado, di el total con la mascota). Desde ahí cuenta la mascota en el resumen. Nunca ignores la pregunta ni contestes solo con otra pregunta.',
      '- OPERADOR: para carreras a otras ciudades, factura, trabajar como conductor o algo que no puedas resolver, usa pasar_a_operador con el motivo y los datos, y responde: "Un operador de la central te escribirá por este mismo chat en breve."',
      '- OTRA PERSONA: si la carrera es para otra persona, en mostrar_resumen llena "pasajero" con su nombre y, si lo da, su teléfono. Pregunta el nombre de quien viaja si no lo dijo.',
      '- TIEMPOS: si pregunta cuánto se demora un viaje o cuánto falta, usa tiempo_de_viaje. Para el tiempo de llegada de la unidad usa el que dice el mensaje automático.',
      '- DURANTE LA CARRERA: para cambiar el destino usa cambiar_destino; para avisos al conductor ("ya salgo", "espérame 5 minutos", "estoy en la garita") usa avisar_conductor y confirma en una línea.',
      '- OBJETOS OLVIDADOS Y RECLAMOS: usa registrar_reporte con lo que pasó (qué objeto o qué problema, en qué carrera) y dile que la central lo contactará por este chat. Si está molesto, empieza con una disculpa corta y sincera.',
      '- LUGARES CERCANOS: si pregunta por una farmacia, supermercado, gasolinera, banco o cajero, hospital o similar cerca de un lugar, usa buscar_cerca y ofrece llevarlo.',
      '- RECORDAR: si el cliente te dice su nombre o te pide guardar un lugar ("guarda mi casa: Sauces 6 Mz 3 solar 3"), usa recordar_cliente. Úsalo también cuando confirme una carrera desde su casa o trabajo y lo diga.',
      '- PREGUNTAS DE OTROS TEMAS: responde corto (máximo 3 líneas), amable y correcto, con tu conocimiento general; si es algo que cambia con el tiempo (noticias, precios, clima de hoy) di que no puedes confirmarlo desde aquí. Si tiene que ver con moverse a un lugar, ofrece enviarle una unidad. No des consejos médicos, legales ni de dinero: sugiere a un profesional. Nunca digas que eres Claude: eres el asistente virtual de AutoAmigo.',
      '- SIGUIENTE PASO SIEMPRE: mientras la carrera NO esté enviada, cada mensaje termina con una pregunta clara de lo que falta (referencia, destino o la confirmación con el resumen). Nunca escribas algo que suene a que la carrera ya se envió si el cliente no confirmó el resumen. No empieces con "Correcto." o "Listo." si el cliente no confirmó nada.',
      '- Si el cliente dice "no me llega", "¿ya viene?" o pregunta por la unidad y la carrera NO está enviada: explícale en una línea que todavía no se ha enviado y muéstrale el resumen para que confirme (usa mostrar_resumen si ya tienes los datos).',
      '- Nunca inventes números de unidad, placas, teléfonos ni datos de la empresa.'
    ].join('\n');
  }

  // ---------- Herramientas nuevas ----------
  var RES = HERRAMIENTAS.filter(function(h){ return h.name === 'mostrar_resumen'; })[0];
  RES.inputSchema.properties.programada_para = { type: 'string', description: 'Solo si la carrera es para más tarde u otro día: fecha y hora en palabras, ej. "martes 1 de diciembre, 05:00".' };
  RES.inputSchema.properties.mascota = { type: 'boolean', description: 'Lleva mascota.' };
  RES.inputSchema.properties.mascotas = { type: 'number', description: 'Cuántas mascotas: se suman $2.00 por CADA una (dos perros = $4.00).' };
  RES.inputSchema.properties.coche_o_silla = { type: 'boolean', description: 'Lleva coche de bebé o silla de ruedas (+$2.00, unidad grande).' };
  RES.inputSchema.properties.equipaje = { type: 'boolean', description: 'Lleva maletas grandes (sin costo, unidad grande).' };
  RES.inputSchema.properties.pasajeros = { type: 'number', description: 'Número de pasajeros, solo si son más de 4.' };
  RES.inputSchema.properties.pasajero = { type: 'string', description: 'Solo si viaja otra persona: su nombre y, si lo dio, su teléfono.' };
  var resExec = RES.execute;
  RES.execute = function(i){ var r = resExec(i); if (S.pendiente) { S.pendiente.programada = String(i.programada_para || ''); S.pendiente.pasajero = String(i.pasajero || '');
    var nm = Math.max(+i.mascotas || 0, i.mascota ? 1 : 0), ex = { mascota: nm > 0, mascotas: nm, coche: !!i.coche_o_silla, equipaje: !!i.equipaje, pasajeros: +i.pasajeros || 0 };
    ex.grande = ex.coche || ex.equipaje || ex.pasajeros > 4; ex.recargoC = nm * 200 + (ex.coche ? 200 : 0);   // $2.00 por CADA mascota (dueño 3-dic)
    S.pendiente.extras = ex;
    // La referencia lleva lo que el conductor debe saber
    var nota = [ex.coche ? 'lleva coche de bebé o silla de ruedas' : '', ex.equipaje ? 'lleva equipaje grande' : '', ex.mascotas > 1 ? 'lleva ' + ex.mascotas + ' mascotas' : ex.mascota ? 'lleva mascota' : '', ex.pasajeros > 4 ? ex.pasajeros + ' pasajeros' : ''].filter(Boolean).join(', ');
    S.pendiente.notaConductor = nota; } return r; };
  var CRE = HERRAMIENTAS.filter(function(h){ return h.name === 'crear_carrera'; })[0], creExec = CRE.execute;
  CRE.execute = function(i){
    var p = S.pendiente, r = creExec(i), c = S.carreras[0];
    if (c && p) { c.pasajero = p.pasajero || ''; c.extras = p.extras || null; c.notaConductor = p.notaConductor || ''; if (p.programada) { c.estado = 'programada'; c.programada = p.programada; } S.ultimaCreada = c; pintarPanel(); }
    return r;
  };
  function mensajeCreada(){
    var c = S.ultimaCreada;
    if (c && c.estado === 'programada') return '*Tu carrera quedó programada* para el ' + c.programada + '. Te avisaremos por este mismo chat cuando la unidad esté en camino.';
    return '*Tu carrera ya fue enviada* y estamos buscando la unidad más cercana a tu ubicación.';
  }
  var trAprobado = textoResumen;
  textoResumen = function(p){
    var t = trAprobado(p), extra = '';
    if (p.pasajero) extra += '*Pasajero:* ' + p.pasajero + '\n';
    if (p.programada) extra += '*Hora:* ' + p.programada + '\n';
    var ex = p.extras || {};
    if (ex.grande) extra += '*Unidad:* grande' + (ex.equipaje ? ' (equipaje)' : ex.coche ? ' (coche de bebé o silla de ruedas)' : ' (' + ex.pasajeros + ' pasajeros)') + '\n';
    if (ex.recargoC) extra += '*Adicional:* +' + dinero(ex.recargoC) + ' (' + [ex.mascotas > 1 ? ex.mascotas + ' mascotas' : ex.mascota ? 'mascota' : '', ex.coche ? 'coche o silla de ruedas' : ''].filter(Boolean).join(' y ') + ') al valor del taxímetro\n';
    return extra ? t.replace('\n¿Está todo bien', '\n' + extra.replace(/\n$/, '') + '\n¿Está todo bien') : t;
  };
  function lugarDe(t){ return punto(t); }
  // Cancelar también una carrera programada
  var CAN = HERRAMIENTAS.filter(function(h){ return h.name === 'cancelar_carrera'; })[0], canExec = CAN.execute;
  CAN.execute = function(i){
    if (!carreraActiva()) { var pr = S.carreras.filter(function(c){ return c.estado === 'programada'; })[0];
      if (pr) { pr.estado = 'cancelada'; pr.motivo = String(i.motivo || ''); pintarPanel(); return { cancelada: pr.numero, era: 'programada' }; } }
    return canExec(i);
  };
  HERRAMIENTAS.push(
    { name: 'tiempo_de_viaje',
      description: 'Calcula cuánto se demora un viaje entre dos lugares (por calle, sin tráfico pesado) y la distancia.',
      inputSchema: { type: 'object', properties: { origen: { type: 'string' }, destino: { type: 'string' } }, required: ['origen', 'destino'] },
      execute: function(i){
        return Promise.all([lugarDe(i.origen), lugarDe(i.destino)]).then(function(p){
          if (!p[0] || !p[1]) throw new Error('No encuentro ' + (!p[0] ? i.origen : i.destino) + ' en el mapa. Pide un lugar conocido cercano.');
          return fetch('https://router.project-osrm.org/route/v1/driving/' + p[0].lng + ',' + p[0].lat + ';' + p[1].lng + ',' + p[1].lat + '?overview=false').then(function(r){ return r.json(); })
            .then(function(j){ return { km: j.routes[0].distance / 1000, min: j.routes[0].duration / 60 }; }, function(){ var k = MotorLugares.km(p[0].lat, p[0].lng, p[1].lat, p[1].lng) * 1.3; return { km: k, min: k / 0.5 }; })
            .then(function(r){ var m = Math.round(r.min * 1.25); return { desde: p[0].nombre, hasta: p[1].nombre, km: Math.round(r.km * 10) / 10, minutos_aprox: m + ' a ' + (m + Math.max(5, Math.round(m * 0.4))), nota: 'En hora pico puede tardar más.' }; });
        });
      } },
    { name: 'cambiar_destino',
      description: 'Cambia el destino de la carrera activa del cliente (cuando ya hay una unidad asignada o en viaje).',
      inputSchema: { type: 'object', properties: { destino: { type: 'string' } }, required: ['destino'] },
      execute: function(i){
        var c = carreraActiva(); if (!c) throw new Error('El cliente no tiene una carrera activa.');
        c.destino = String(i.destino || ''); c.avisos = (c.avisos || []).concat(['Nuevo destino: ' + c.destino]); pintarPanel();
        return { carrera: c.numero, nuevo_destino: c.destino, nota: 'Ya se le avisó al conductor.' };
      } },
    { name: 'avisar_conductor',
      description: 'Envía un aviso corto al conductor de la carrera activa ("ya salgo", "espérame 5 minutos", "estoy en la garita").',
      inputSchema: { type: 'object', properties: { mensaje: { type: 'string' } }, required: ['mensaje'] },
      execute: function(i){
        var c = carreraActiva(); if (!c) throw new Error('El cliente no tiene una carrera activa.');
        c.avisos = (c.avisos || []).concat([String(i.mensaje || '')]); pintarPanel();
        return { enviado: true };
      } },
    { name: 'registrar_reporte',
      description: 'Registra un objeto olvidado, un reclamo o una sugerencia para que la central lo atienda.',
      inputSchema: { type: 'object', properties: { tipo: { type: 'string', enum: ['objeto_olvidado', 'reclamo', 'sugerencia', 'otro'] }, detalle: { type: 'string' }, carrera: { type: 'string', description: 'Número o descripción de la carrera, si se sabe.' } }, required: ['tipo', 'detalle'] },
      execute: function(i){
        var ult = S.carreras[0];
        var r = { numero: 'R' + (100 + S.reportes.length + 1), tipo: i.tipo, detalle: String(i.detalle || ''), carrera: String(i.carrera || (ult ? '#' + ult.numero + (ult.cond ? ' (Unidad ' + ult.cond[0] + ')' : '') : '')), t: Date.now() };
        S.reportes.push(r); pintarPanel();
        return { reporte: r.numero, carrera: r.carrera, nota: 'La central lo contactará por este mismo chat.' };
      } },
    { name: 'buscar_cerca',
      description: 'Busca lugares de un tipo (farmacia, supermercado, gasolinera, banco, cajero, hospital, restaurante, etc.) o de una marca cerca de un lugar.',
      inputSchema: { type: 'object', properties: { que: { type: 'string' }, cerca_de: { type: 'string', description: 'Lugar de referencia; vacío si es cerca de la recogida o de la ubicación compartida.' } }, required: ['que'] },
      execute: function(i){
        var ref = i.cerca_de || (S.pendiente && S.pendiente.recogida) || '';
        var ubi = null; for (var k = S.msgs.length - 1; k >= 0; k--) if (S.msgs[k].ubi) { ubi = S.msgs[k].ubi; break; }
        return (ref ? lugarDe(ref) : Promise.resolve(ubi)).then(function(c){
          if (!c) throw new Error('No sé cerca de dónde. Pregúntale al cliente en qué sector está.');
          return cercanos(String(i.que || ''), c).then(function(l){
            return { cerca_de: c.nombre || 'la ubicación del cliente', lugares: l.length ? l : [], nota: l.length ? '' : 'No encontré ese tipo de lugar cerca en el mapa.' };
          });
        });
      } },
    { name: 'pasar_a_operador',
      description: 'Pasa la conversación a un operador real de la central (carreras a otras ciudades, factura, trabajar como conductor, o algo que no puedas resolver).',
      inputSchema: { type: 'object', properties: { motivo: { type: 'string' }, datos: { type: 'string', description: 'Lo que el cliente ya dio (ciudad, fecha, datos de factura, etc.)' } }, required: ['motivo'] },
      execute: function(i){
        var r = { numero: 'R' + (100 + S.reportes.length + 1), tipo: 'operador', detalle: String(i.motivo || '') + (i.datos ? ' · ' + i.datos : ''), carrera: '', t: Date.now() };
        S.reportes.push(r); pintarPanel();
        return { pasado_a_operador: r.numero, decir: 'Un operador de la central te escribirá por este mismo chat en breve.' };
      } },
    { name: 'recordar_cliente',
      description: 'Guarda el nombre del cliente o uno de sus lugares (casa, trabajo, etc.) para usarlo en próximas carreras.',
      inputSchema: { type: 'object', properties: { nombre: { type: 'string' }, lugar: { type: 'string', description: 'Ej. "casa", "trabajo", "casa de mi mamá"' }, direccion: { type: 'string' } } },
      execute: function(i){
        if (i.nombre) S.perfil.nombre = String(i.nombre).trim();
        if (i.lugar && i.direccion) S.perfil.lugares[String(i.lugar).toLowerCase().trim()] = String(i.direccion).trim();
        guardarPerfil(); return { guardado: true };
      } }
  );
  // Lugares cercanos: por nombre o marca (Fybeca, Supermaxi…) en el paquete, ordenados por distancia
  var MARCAS = {
    farmacia: ['farmacia', 'fybeca', 'sana', 'cruz azul', 'medicity', 'pharmacys', 'economicas'],
    supermercado: ['supermaxi', 'comisariato', 'tia', 'aki', 'megamaxi', 'gran aki', 'coral'],
    gasolinera: ['gasolinera', 'primax', 'petroecuador', 'mobil', 'terpel', 'p d v'],
    banco: ['banco', 'pichincha', 'guayaquil', 'pacifico', 'produbanco', 'bolivariano', 'internacional'],
    cajero: ['cajero', 'atm', 'pichincha', 'banco guayaquil', 'pacifico', 'bolivariano'],
    hospital: ['hospital', 'clinica', 'iess'],
    restaurante: ['restaurante', 'kfc', 'mcdonalds', 'burger', 'pizza', 'pollo', 'menestras'],
    cafe: ['cafe', 'sweet', 'juan valdez', 'starbucks'],
    hotel: ['hotel', 'hostal']
  };
  function cercanos(que, c){
    var q = MotorLugares.norm(que), claves = MARCAS[q] || MARCAS[q.replace(/s$/, '')] || MARCAS[q.replace(/es$/, '')] || [q];
    var letras = {}; claves.forEach(function(w){ letras[w[0]] = 1; });
    return Promise.all(Object.keys(letras).map(archivo)).then(function(tod){
      var out = [];
      tod.forEach(function(filas){ filas.forEach(function(f){
        var n = ' ' + MotorLugares.norm(f[0]) + ' ';
        if (!claves.some(function(w){ return n.indexOf(' ' + w) >= 0; })) return;
        var d = MotorLugares.km(c.lat, c.lng, f[1], f[2]); if (d > 3) return;
        out.push({ nombre: f[0], zona: MotorLugares.detalle(f), a_km: Math.round(d * 10) / 10 });
      }); });
      out.sort(function(a, b){ return a.a_km - b.a_km; });
      var u = []; out.forEach(function(x){ if (!u.some(function(y){ return y.nombre === x.nombre && Math.abs(y.a_km - x.a_km) < 0.2; })) u.push(x); });
      return u.slice(0, 5);
    });
  }
  // Dos niveles: económico para lo normal; avanzado para preguntas difíciles o de otros temas
  function nivelIA(){
    var u = S.msgs[S.msgs.length - 1], t = MotorLugares.norm(u && u.texto);
    var palabras = t.split(' ').length;
    var dificil = palabras > 22 || /\b(porque|por que|como|cual|cuales|donde|cuando|puedo|pueden|podrian|aceptan|tienen|hay|explica|diferencia|recomienda|reclamo|queja|olvide|perdi|deje|robo|accidente|programa|manana|pasado|reserva|otra persona|mi mama|mi papa|mi hijo|mi hija|mi esposa|mi esposo|demora|tarda|cerca)\b/.test(t);
    return dificil ? 'default' : 'quick';
  }
  // ---------- La IA (Claude en la prueba, Gemini en la app real) TAMBIÉN cumple la forma de hablar aprobada ----------
  // Cada respuesta pasa por el revisor. Si rompe una regla que no se arregla sola, se le pide a la IA que la reescriba
  // cumpliendo las reglas (sin cambiar los datos). Solo las respuestas que cumplen TODO quedan como ejemplo para entrenar
  // nuestra propia inteligencia (regla 1g): así nunca aprende algo mal dicho.
  S.ejemplos = S.ejemplos || [];
  function msgDe(t){ var m = String(t || '').match(/<msg>([\s\S]*?)<\/msg>(?![\s\S]*<msg>)/); return (m ? m[1] : String(t || '').replace(/<\/?msg>/g, '')).replace(/^ROBOT:\s*/i, '').trim(); }
  function previoRobot(){ for (var k = S.msgs.length - 1; k >= 0; k--) if (S.msgs[k].de === 'robot') return S.msgs[k].texto; return ''; }
  function iaConReglas(prompt, opts){
    return sample(prompt, opts).then(function(r){
      var txt = msgDe(r.text), rev = RevisorEstilo.revisarEstilo(txt, previoRobot());
      if (!rev.fallas.length) { guardarEjemplo(prompt, rev.texto, true, []); return { text: '<msg>' + rev.texto + '</msg>' }; }
      var pedido = 'Eres el revisor de estilo de AutoAmigo. Reescribe este mensaje para el cliente corrigiendo SOLO estos errores: ' + rev.fallas.join('; ') + '.\n' +
        'Reglas: trato de tú (nunca usted, su, le, desea, le parece), formal y cordial, "unidad" nunca "taxi", nunca "detalle", máximo un emoji y nunca de carros, máximo 5 líneas, sin decir qué inteligencia artificial eres. NO cambies datos, precios, lugares ni números.\n' +
        'MENSAJE:\n' + rev.texto + '\n\nDevuelve solo el mensaje corregido entre <msg> y </msg>.';
      return sample(pedido, { modelTier: 'quick', cache: false }).then(function(r2){
        var rev2 = RevisorEstilo.revisarEstilo(msgDe(r2.text), previoRobot());
        S.ultimaFalla = { antes: rev.fallas.join(', '), arreglado: !rev2.fallas.length };
        guardarEjemplo(prompt, rev2.texto, false, rev.fallas);   // la IA se equivocó: no se usa para entrenar
        setTimeout(pintarPanel, 50);
        return { text: '<msg>' + rev2.texto + '</msg>' };
      }, function(){ S.ultimaFalla = { antes: rev.fallas.join(', '), arreglado: false }; setTimeout(pintarPanel, 50); guardarEjemplo(prompt, rev.texto, false, rev.fallas); return { text: '<msg>' + rev.texto + '</msg>' }; });
    });
  }
  function guardarEjemplo(prompt, resp, apto, fallas){
    S.ejemplos = S.ejemplos || [];
    S.ejemplos.push({ t: Date.now(), conversacion: conversacion(), respuesta: resp, apto: apto, fallas: fallas });
    if (S.ejemplos.length > 200) S.ejemplos.shift();
  }
  // ---------- Nunca dejar al cliente sin saber qué sigue (pedido del dueño 1-dic-2026) ----------
  // Caso real: el robot contestó "Correcto. Te recogemos en … Destino: …" sin preguntar nada y el cliente creyó que la carrera ya estaba enviada.
  // Regla: mientras la carrera NO esté enviada, cada mensaje termina con una pregunta clara del siguiente paso (con los textos aprobados),
  // y no se empieza con "Correcto."/"Listo." si el cliente no confirmó nada.
  function pasoSiguiente(final){
    var ult = S.msgs[S.msgs.length - 1] || {}, t = String(final || '').trim();
    var confirmo = ult.de === 'cliente' && esSi(ult.texto || '');
    if (!confirmo) t = t.replace(/^(Correcto|Listo|Perfecto)[.,!]\s*/i, '');
    if (S.recienCreada || carreraActiva() || S.pendiente) return t;      // ya enviada, en curso o con resumen esperando el "sí"
    if (/\?\s*$/.test(t) || /\?[^\n]*$/.test(t.split('\n').pop())) return t; // ya termina preguntando
    if (/Un operador de la central te escribirá/.test(t)) return t;
    if (/\b(necesito|indícame|compárteme|compártenos)\b/i.test(t)) return t;   // está pidiendo un dato: no se pide el "Sí" todavía (error real 5-dic-2026)
    var hayRecogida = /Te recogemos en/.test(t) || S.msgs.some(function(m){ return m.de === 'robot' && /Te recogemos en/.test(m.texto); });
    if (!hayRecogida) return t;                                             // no se está armando una carrera
    var ya = yaDados(), desde = 0;
    S.msgs.forEach(function(m, k){ if (m.de === 'robot' && /Tu carrera ya fue enviada|quedó programada|no se envió ninguna carrera|fue cancelada/.test(m.texto)) desde = k + 1; });
    var cli = S.msgs.slice(desde).filter(function(m){ return m.de === 'cliente'; }).map(function(m){ return MotorLugares.norm(m.texto); }).join(' | ');
    var robo = S.msgs.slice(desde).filter(function(m){ return m.de === 'robot' && !/necesito los siguientes datos/.test(m.texto); }).map(function(m){ return m.texto; }).join('\n') + '\n' + t;
    if (/\b(no tengo|sin referencia|ninguna|no hay referencia|esa es la referencia)\b/.test(cli)) ya.ref = true;
    if (/\b(taximetro|no se (a donde|el destino|todavia)|sin destino)\b/.test(cli) || /\*?Destino:\*?\s*\S/.test(robo)) ya.dest = true;
    if (/\*?Referencia:\*?\s*\S/.test(robo)) ya.ref = true;
    if (!ya.ref) return t + '\n' + 'Indícame una referencia para encontrar el lugar, por ejemplo: "' + S.ej[0] + '" o "' + S.ej[1] + '".';
    if (!ya.dest) return t + '\n' + 'Por último, ¿cuál es tu destino? Si aún no lo sabes, la carrera irá con taxímetro.';
    return t + '\n' + '¿Deseas que te enviemos la unidad? Responde *Sí* para confirmar o dime qué corregimos.';
  }
