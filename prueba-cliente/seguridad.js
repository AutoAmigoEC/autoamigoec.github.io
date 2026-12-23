/* AutoAmigo Cliente · Seguridad (cuidar a los conductores)
 *
 * 1) Crear cuenta (rápido, para no perder clientes): datos + número de cédula válido + foto de la cédula + foto de su cara.
 *    Dos toques del botón redondo: cada foto se revisa sola apenas se toma. La cara tiene que coincidir con la de la cédula.
 *    Esa cédula queda como la referencia para siempre: no se vuelve a pedir.
 * 2) Antes de pedir, si el viaje es de riesgo (de noche, zona de riesgo, cuenta nueva o celular nuevo):
 *    selfie rápida, comparada con la cara de SU cédula y la de su registro.
 * 3) La cuenta queda atada a este celular: en otro teléfono se vuelve a pedir la cara.
 * 4) Términos: el dueño de la cuenta es responsable de lo que pase con ella.
 */
(function () {
  var $ = function (s) { return document.querySelector(s); };
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function leer(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }

  var CFG = { nocheDesde: 19, nocheHasta: 6, viajesParaConfiar: 3 };
  var UMBRAL = 0.5, UMBRAL_CEDULA = 0.62;
  // Solo en el link de prueba: lo que el panel de controles fuerza
  var PRUEBA = { hora: null, celularNuevo: false, zona: false };

  // ---------- Reconocimiento de cara (gratis, dentro del teléfono) ----------
  var FA = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/';
  var cargaFA = null;
  function cargarFA() {
    if (cargaFA) return cargaFA;
    cargaFA = new Promise(function (ok, mal) {
      if (window.faceapi) return ok();
      var s = document.createElement('script'); s.src = FA + 'dist/face-api.js'; s.onload = ok; s.onerror = mal; document.head.appendChild(s);
    }).then(function () {
      return Promise.all([faceapi.nets.tinyFaceDetector.loadFromUri(FA + 'model/'), faceapi.nets.faceLandmark68Net.loadFromUri(FA + 'model/'), faceapi.nets.faceRecognitionNet.loadFromUri(FA + 'model/')]);
    }).catch(function (e) { cargaFA = null; throw e; });
    return cargaFA;
  }
  function leerCara(c) { return faceapi.detectSingleFace(c, new faceapi.TinyFaceDetectorOptions({ inputSize: 512, scoreThreshold: 0.35 })).withFaceLandmarks().withFaceDescriptor(); }
  function distancia(a, b) { var s = 0; for (var i = 0; i < 128; i++) s += (a[i] - b[i]) * (a[i] - b[i]); return Math.sqrt(s); }

  // ---------- Cédula de Ecuador: dígito verificador ----------
  function cedulaValida(c) {
    if (!/^\d{10}$/.test(c)) return false;
    var prov = +c.slice(0, 2); if (!((prov >= 1 && prov <= 24) || prov === 30)) return false;
    if (+c[2] > 5) return false;
    var s = 0;
    for (var i = 0; i < 9; i++) { var n = +c[i] * (i % 2 ? 1 : 2); s += n > 9 ? n - 9 : n; }
    return (10 - s % 10) % 10 === +c[9];
  }

  // ---------- Servidor de revisión ----------
  var URL_SRV = null;
  function servidor() {
    if (URL_SRV) return Promise.resolve(URL_SRV);
    return fetch('../app/servidor.json?v=' + Date.now()).then(function (r) { return r.json(); }).then(function (s) { URL_SRV = String(s && s.url || '').replace(/\/+$/, ''); if (!/^https:\/\//.test(URL_SRV)) throw new Error('srv'); return URL_SRV; });
  }
  function llamar(ruta, cuerpo) {
    return servidor().then(function (u) { return fetch(u + '/' + ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }); })
      .then(function (r) { return r.json(); }).then(function (j) { if (!j) throw new Error('No se pudo.'); if (!j.ok && !j.corregir) throw new Error(j.error || 'No se pudo.'); return j; });
  }
  // Código del teléfono (para "Restringir"): en la app lo dará el teléfono; en el navegador, una marca guardada + rasgos del equipo
  function sha(s) {
    try { return crypto.subtle.digest('SHA-256', new TextEncoder().encode('AutoAmigo|' + s)).then(function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('').slice(0, 32); }); }
    catch (e) { return Promise.resolve(''); }
  }
  function equipo() {
    var e = {};
    try { if (window.AndroidCliente && AndroidCliente.equipo) e = JSON.parse(AndroidCliente.equipo()) || {}; } catch (er) { e = {}; }
    var marca = null;
    try { marca = localStorage.getItem('aa_eq'); if (!marca) { var a = new Uint32Array(4); crypto.getRandomValues(a); marca = Array.prototype.map.call(a, function (x) { return x.toString(16); }).join(''); localStorage.setItem('aa_eq', marca); } } catch (er) { }
    var rasgos = [navigator.userAgent, navigator.language, screen.width + 'x' + screen.height + 'x' + (window.devicePixelRatio || 1), navigator.hardwareConcurrency || '', navigator.deviceMemory || '', (Intl.DateTimeFormat().resolvedOptions().timeZone || '')].join('|');
    return Promise.all([marca ? sha('l:' + marca) : Promise.resolve(''), sha('f:' + rasgos)]).then(function (x) { if (x[0]) e.l = x[0]; if (x[1]) e.f = x[1]; return e; }, function () { return e; });
  }

  // ---------- Celular de esta cuenta ----------
  function idCelular() {
    var id = leer('aac_celular', null);
    if (!id) { id = Date.now().toString(36) + Math.random().toString(36).slice(2, 10); guardar('aac_celular', id); }
    return PRUEBA.celularNuevo ? id + '-nuevo' : id;
  }

  // ---------- Cámara a pantalla completa ----------
  var C = { video: null, stream: null, frente: null };
  function abrirCam(frente) {
    if (!C.video) { C.video = document.createElement('video'); C.video.setAttribute('playsinline', ''); C.video.muted = true; C.video.autoplay = true; }
    C.video.classList.toggle('espejo', !!frente);
    if (C.stream && C.frente === frente) return Promise.resolve();
    cerrarCam(); C.frente = frente;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { G.error = 'Tu teléfono no permite usar la cámara aquí.'; pintar(); return Promise.reject(); }
    return navigator.mediaDevices.getUserMedia({ video: { facingMode: frente ? 'user' : { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then(function (s) { if (!G.paso) { s.getTracks().forEach(function (t) { t.stop(); }); return; } C.stream = s; C.video.srcObject = s; G.error = ''; return C.video.play().catch(function () { }); })
      .catch(function (e) { G.error = 'Activa el permiso de la cámara para continuar.'; if (e && /NotAllowed|Security|Permission/i.test(e.name || '')) G.sinCam = true; pintar(); throw e; });
  }
  function cerrarCam() { if (C.stream) C.stream.getTracks().forEach(function (t) { t.stop(); }); C.stream = null; C.frente = null; }
  // La foto sale derecha (como la cámara del teléfono), aunque la vista de la cámara de adelante se vea como espejo
  function cuadro(ancho, calidad, fuente) {
    var v = fuente || C.video, w0 = v.videoWidth || v.width, h0 = v.videoHeight || v.height;
    var w = Math.min(ancho, w0), h = Math.round(w * h0 / w0), c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(v, 0, 0, w, h);
    return { c: c, url: function () { return c.toDataURL('image/jpeg', calidad); } };
  }
  function montarCam() { var cam = $('#scam'); if (cam && C.video && C.video.parentNode !== cam) cam.insertBefore(C.video, cam.firstChild); }
  function camaraHTML(o) {
    var foto = o.foto ? '<img class="vfoto" src="' + o.foto + '">' : '';
    var abajo = o.abajo || (G.analizando ? '<div class="vcf-espera"></div><b class="vcf-txt">' + esc(G.analizando) + '</b>'
      : '<button class="disparo" data-s="' + o.disparo + '" aria-label="Tomar foto"></button>' +
        (o.saltar ? '<button class="vcf-saltar" data-s="saltar" data-a="' + o.saltar + '">Aprobar y seguir (prueba)</button>' : ''));
    return '<div class="vcf" id="scam">' + foto + (o.marco ? '<div class="vcf-marco"></div>' : '') +
      '<div class="vcf-top">' + (G.analizando || !o.titulo ? '<span></span>' : '<div class="vcf-tit">' + (o.paso ? '<small>' + esc(o.paso) + '</small>' : '') + '<b>' + esc(o.titulo) + '</b>' + (o.ayuda ? '<span>' + esc(o.ayuda) + '</span>' : '') + '</div>') +
      (/^(cancelarPedido|atras)$/.test(o.cerrar || 'atras') ? '<button class="vcf-x" data-s="' + (o.cerrar || 'atras') + '"' : '<button class="vcf-x" data-s="ir" data-a="' + o.cerrar + '"') + ' aria-label="Cerrar">✕</button></div>' +
      (o.indica ? '<div class="vcf-indica" id="sindica">' + esc(o.indica) + '</div>' : '') +
      (G.error ? '<div class="vcf-error">' + esc(G.error) + '</div>' : '') +
      '<div class="vcf-bot">' + abajo + '</div></div>';
  }

  // ---------- Estado ----------
  var G = { paso: null, d: {}, fotos: {}, prev: null, analizando: '', error: '', fallos: 0, al: null, viaje: null, motivos: [] };
  function ir(p) {
    G.paso = p; G.prev = null; G.error = ''; G.analizando = '';
    if (p === 'selfie') { G.primera = !!G.camNormal || !(G.perfil && G.perfil.fidListo); }
    if (p === 'selfie' && !G.primera) { G.fid = { estado: 'buscar', txt: 'Mira a la pantalla', buenos: 0, ocupado: false, t0: Date.now() }; cargarFA().catch(function () { }); }
    pintar();
    if (p === 'selfie' && !G.primera) vigilar();
  }
  function cerrar() { G.paso = null; pintar(); }

  function tarjeta(cuerpo, titulo, atras) {
    return '<div class="scab">' + (atras ? '<button class="satras" data-s="ir" data-a="' + atras + '" aria-label="Atrás">‹</button>' : '<span></span>') + '<b>' + esc(titulo || '') + '</b><span></span></div><div class="scuerpo">' + cuerpo + '</div>';
  }
  function pintar() {
    var el = $('#seg'); if (!el) return;
    if (!G.paso) { el.hidden = true; el.innerHTML = ''; el.__h = ''; cerrarCam(); return; }
    el.hidden = false;
    var p = G.paso, h = '', cam = null, d = G.d;
    var err = G.error ? '<div class="smotivo">' + esc(G.error) + '</div>' : '';
    if (p === 'bienvenida') {
      el.className = 'seg azul';
      h = '<div class="sbien"><div class="logo">Auto<span>Amigo</span></div><p class="lema">Pide tu unidad en segundos, con conductores verificados.</p>' +
        '<button class="sbtn rojo" data-s="ir" data-a="datos">Crear mi cuenta</button>' +
        '<button class="sbtn claro" data-s="entrar">Ya tengo cuenta</button></div>';
    } else if (p === 'datos') {
      el.className = 'seg';
      h = tarjeta('<h2>Tus datos</h2><p>Escríbelos tal como salen en tu cédula.</p>' + err +
        '<label class="slbl" for="s-nombre">Nombre y apellido</label><input class="sent" id="s-nombre" autocomplete="name" value="' + esc(d.nombre || '') + '" placeholder="Ej. Ana María Ruiz">' +
        '<label class="slbl" for="s-cedula">Número de cédula</label><input class="sent" id="s-cedula" inputmode="numeric" maxlength="10" value="' + esc(d.cedula || '') + '" placeholder="10 dígitos">' +
        '<label class="slbl" for="s-tel">Número de celular</label><input class="sent" id="s-tel" inputmode="tel" maxlength="10" autocomplete="tel" value="' + esc(d.tel || '') + '" placeholder="Ej. 0991234567">' +
        '<button class="sbtn" data-s="datosOk">' + (d.corrigiendo ? 'Corregir y continuar' : 'Continuar') + '</button>' +
        '<button class="sbtn claro" data-s="seguirPrueba">Seguir (prueba)</button>', 'Crear mi cuenta', 'bienvenida');
    } else if (p === 'cedula') {
      el.className = 'seg negro';
      cam = G.prev ? null : false;
      h = camaraHTML({ paso: 'Paso 1 de 2', titulo: 'Frente de tu cédula', ayuda: 'Ponla dentro del recuadro, que se vea tu foto. Sin reflejos.', marco: !G.prev, foto: G.prev, cerrar: 'datos', disparo: 'fotoCedula', saltar: 'cedula' });
    } else if (p === 'cara') {
      el.className = 'seg negro';
      cam = G.prev ? null : true;
      h = camaraHTML({ paso: 'Paso 2 de 2', titulo: 'Tu foto', ayuda: 'Mira de frente, con buena luz, sin gafas, sin gorra.', foto: G.prev, cerrar: 'datos', disparo: 'fotoCara', saltar: 'cara' });
    } else if (p === 'noCoincide') {
      el.className = 'seg';
      h = tarjeta('<div class="sgrande mal">✕</div><h2 class="c">Tu cara no coincide con la de tu cédula</h2>' +
        '<p class="c">Ponte de frente a una luz, sin gafas, sin gorra. Revisa también que la foto de la cédula se vea clara.</p>' +
        '<button class="sbtn" data-s="ir" data-a="cara">Tomar mi foto otra vez</button>' +
        '<button class="sbtn claro" data-s="ir" data-a="cedula">Tomar la cédula otra vez</button>', 'Crear mi cuenta', 'datos');
    } else if (p === 'terminos') {
      el.className = 'seg';
      h = tarjeta((G.d.noCoincide || G.saltado ? '' : '<div class="sok">✓ Tu cara coincide con la de tu cédula</div>') + '<h2>Último paso</h2>' +
        '<div class="slista"><div><b>Tu cuenta es personal</b><p>No la prestes. Si alguien más va a viajar, pídelo con la opción "Para otra persona".</p></div>' +
        '<div><b>Eres responsable de tu cuenta</b><p>Si tu cuenta se usa para hacerle daño a un conductor, tus datos se entregarán a la Policía.</p></div>' +
        '<div><b>Tu cuenta queda en este celular</b><p>Si entras desde otro teléfono, te pediremos tu cara otra vez.</p></div>' +
        '<div><b>A veces te pediremos tu cara</b><p>En viajes de noche o a zonas de riesgo, una foto rápida antes de pedir, que se compara con tu cédula.</p></div>' +
        '<div><b>Revisamos los antecedentes</b><p>Para cuidar a los conductores, AutoAmigo revisa los antecedentes de cada cuenta en los registros públicos.</p></div></div>' +
        '<label class="sacepto"><input type="checkbox" id="s-acepto"' + (G.d.acepto ? ' checked' : '') + '> Acepto las condiciones de uso, que AutoAmigo guarde mi cédula y mi cara solo para verificar que soy yo, y autorizo a AutoAmigo a verificar mis antecedentes en los registros públicos (Policía, Función Judicial y Fiscalía).</label>' + err +
        (G.creando ? '<button class="sbtn rojo" disabled>Creando tu cuenta…</button>' : '<button class="sbtn rojo" data-s="crear">Crear mi cuenta</button>'), 'Crear mi cuenta', 'cara');
    } else if (p === 'revision') {
      el.className = 'seg';
      h = tarjeta('<div class="sgrande espera"></div><h2 class="c">Estamos revisando tu cuenta</h2>' +
        '<p class="c">Te avisaremos pronto.</p>', 'Cuenta en revisión');
    } else if (p === 'suspendido') {
      el.className = 'seg';
      h = tarjeta('<div class="sgrande mal">!</div><h2 class="c">Tu cuenta está suspendida</h2>' +
        '<p class="c">Comunícate con AutoAmigo.</p>', 'Cuenta suspendida');
    } else if (p === 'entrar') {
      el.className = 'seg';
      h = tarjeta('<h2>Entrar a mi cuenta</h2><p>Escribe tu cédula y tu celular.</p>' + err +
        '<label class="slbl" for="s-ecedula">Número de cédula</label><input class="sent" id="s-ecedula" inputmode="numeric" maxlength="10">' +
        '<label class="slbl" for="s-etel">Número de celular</label><input class="sent" id="s-etel" inputmode="tel" maxlength="10">' +
        '<button class="sbtn" data-s="entrarOk">Entrar</button>', 'Ya tengo cuenta', 'bienvenida');
    } else if (p === 'selfieIntro') {
      el.className = 'seg';
      var txt = { noche: 'Es de noche', zona: 'Zona de riesgo', nueva: 'Tu cuenta es nueva', celular: 'Estás en un celular nuevo' };
      h = tarjeta('<div class="sgrande" style="background:var(--navy)">🛡️</div><h2 class="c">Una foto rápida</h2>' +
        '<p class="c">Confirmamos que eres tú para proteger a nuestros conductores. Son 5 segundos.</p>' +
        (G.motivos.length ? '<div class="schips">' + G.motivos.map(function (m) { return '<span>' + txt[m] + '</span>'; }).join('') + '</div>' : '') +
        '<button class="sbtn" data-s="ir" data-a="selfie">Tomar mi foto</button><button class="sbtn claro" data-s="cancelarPedido">Ahora no</button>', '');
    } else if (p === 'selfie' && G.primera) {
      // Primera vez: la cámara de siempre (se ve su cara y toca el botón)
      el.className = 'seg negro';
      cam = G.prev ? null : true;
      h = camaraHTML({ foto: G.prev, disparo: 'fotoSelfie', cerrar: 'cancelarPedido' });
    } else if (p === 'selfieOk' && G.primera) {
      el.className = 'seg negro';
      h = camaraHTML({ titulo: '✓ Eres cliente', ayuda: 'Tu cara coincide con la de tu cédula.', foto: G.vista,
        abajo: '<button class="sbtn verde" data-s="seguirPedido">Pedir AutoAmigo</button>', cerrar: 'cancelarPedido' });
    } else if (p === 'selfieRev') {
      // Primera vez, después de tocar el botón: no se muestra la foto; la cámara se cierra y sale el cuadro del Face ID revisando
      el.className = 'seg fidvelo';
      h = '<div class="fid"><div class="fid-icono buscar" id="fidico">' + ICONO_FID + '</div><b class="fid-txt">Revisando…</b></div>';
    } else if (p === 'selfie') {
      // Un cuadro pequeño encima de la app (el mapa se ve borroso detrás), como Apple Pay
      el.className = 'seg fidvelo';
      cam = (G.fid.fallo && !G.fid.re) ? null : true;   // en "Cara no reconocida" la cámara se apaga; al Reintentar se vuelve a prender
      // Pedido del dueño 23-dic-2026: igual que el Face ID del banco: un cuadrito con el ícono, sin textos; aprueba rápido y sigue solo.
      // Si no se reconoce la cara: el cuadro crece y dice "Cara no reconocida" con Reintentar y Cancelar (colores de AutoAmigo).
      h = G.fid.fallo
        ? fidCuadroFallo(G.fid.re ? '<div class="fid-icono ' + G.fid.estado + '" id="fidico">' + ICONO_FID + '</div>' : '<div class="fid-icono falla">' + ICONO_FID + '</div>', G.fid.re ? 'Face ID' : 'Cara no reconocida')
        : '<div class="fid mini" id="scam"><div class="fid-icono ' + G.fid.estado + '" id="fidico">' + ICONO_FID + '</div><b class="fid-nombre">Face ID</b>' +
          (G.error ? '<p class="fid-error">' + esc(G.error) + '</p>' : '') + '</div>';
    } else if (p === 'selfieOk' && G.fid.re) {
      // Aprobado al reintentar: igual que el banco, el ✓ sale dentro del mismo cuadro grande
      el.className = 'seg fidvelo';
      h = fidCuadroFallo('<div class="fid-icono ok">' + ICONO_OK + '</div>', 'Face ID');
    } else if (p === 'selfieOk') {
      el.className = 'seg fidvelo';
      h = '<div class="fid mini"><div class="fid-icono ok">' + ICONO_OK + '</div><b class="fid-nombre">Face ID</b></div>';
    } else if (p === 'selfieMal') {
      el.className = 'seg';
      h = tarjeta('<div class="sgrande mal">✕</div><h2 class="c">Solo el dueño de la cuenta puede pedir el viaje.</h2>' +
        '<button class="sbtn" data-s="ir" data-a="selfie">Intentar otra vez</button><button class="sbtn claro" data-s="cancelarPedido">Cancelar</button>', '');
    }
    if (G.sinCam && cam !== null) { el.className = 'seg fidvelo'; h = avisoSinCamara(); cam = null; }
    if (el.__h !== h) { var foco = document.activeElement && document.activeElement.id, val = foco && $('#' + foco) ? $('#' + foco).value : null; el.innerHTML = h; el.__h = h; if (foco && $('#' + foco) && val != null) { $('#' + foco).value = val; $('#' + foco).focus(); } }
    if (cam !== null) { abrirCam(cam).then(montarCam, function () { }); montarCam(); } else cerrarCam();
  }
  // Pedido del dueño 23-dic-2026: si el cliente no da permiso a la cámara, un aviso grande que explica que es por su seguridad
  function avisoSinCamara() {
    var ios = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    return '<div class="fid fallo sincam"><div class="fid-icono"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.8l1.5-2h6.4l1.5 2h1.8A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.6"/></svg></div>' +
      '<div class="fid-fallo-txt"><b>Tienes la cámara desactivada</b><span>Actívala en los ajustes de tu ' + (ios ? 'iPhone' : 'Android') + '. Por tu seguridad, necesitamos la cámara ' + (/^(cedula|cara)$/.test(G.paso) ? 'para tomar la foto de tu cédula y de tu cara.' : 'para confirmar que eres tú.') + '</span></div>' +
      '<p class="sincam-nota" hidden>En la app publicada, este botón abre directo los ajustes de la cámara.</p>' +
      '<button class="sbtn fid-re" data-s="abrirAjustes">Abrir ajustes</button>' +   // sin "Ya la activé": al volver de los ajustes sigue solo (pedido del dueño 23-dic-2026)
      '<button class="sbtn fid-cancel" data-s="cancelarPedido">Cancelar</button></div>';   // Cancelar también en botón con cuadro (pedido del dueño)
  }

  // ---------- Verificación tipo Face ID (antes de pedir) ----------
  var ICONO_FID = '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">' +
    '<g class="fc"><path d="M8 30V18a10 10 0 0 1 10-10h12"/><path d="M70 8h12a10 10 0 0 1 10 10v12"/><path d="M92 70v12a10 10 0 0 1-10 10H70"/><path d="M30 92H18A10 10 0 0 1 8 82V70"/></g>' +
    '<g class="fcara"><g class="fojos"><path d="M34 36v8"/><path d="M66 36v8"/></g><path class="fnariz" d="M50 36v20h-5"/><path class="fboca" d="M37 68q13 10 26 0"/></g>' +
    '</svg><div class="fan"><i class="fr1"></i><i class="fr2"></i></div>';   // los anillos son de HTML (giran en la tarjeta de video: siempre fluidos)
  var ICONO_OK = '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><circle cx="50" cy="50" r="38" stroke-width="11" opacity=".22"/><circle cx="50" cy="50" r="38" stroke-width="4.5"/><path class="fcheck" stroke-width="5" d="M33 51l12 12 23-25"/></svg>';
  G.fid = { estado: 'buscar', txt: 'Mira a la pantalla', buenos: 0, ocupado: false };
  function fidPoner(estado, txt) {
    G.fid.estado = estado; G.fid.txt = txt;
    var i = $('#fidico'), x = $('#fidtxt'); if (i) i.className = 'fid-icono ' + estado; if (x) x.textContent = txt;
  }
  function luzDe(v, box) {
    try { var c = document.createElement('canvas'); c.width = c.height = 24; var g = c.getContext('2d'); g.drawImage(v, box.x, box.y, box.width, box.height, 0, 0, 24, 24);
      var d = g.getImageData(0, 0, 24, 24).data, s = 0; for (var i = 0; i < d.length; i += 4) s += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; return s / (d.length / 4); } catch (e) { return 128; }
  }
  // Mira la cámara (sin mostrarla) varias veces por segundo; cuando la cara está bien, toma la foto sola
  function vigilar() {
    if (G.paso !== 'selfie' || G.primera) return;
    if (G.fid.fallo && !G.fid.re) return;
    if (Date.now() - G.fid.t0 > 5000 && G.fid.estado !== 'revisando') { fidFallo(); return; }   // como el banco: si no la reconoce rápido, "Cara no reconocida"
    var v = C.video;
    if (G.fid.ocupado || !window.faceapi || !faceapi.nets.tinyFaceDetector.isLoaded || !v || !v.videoWidth) { if (!G.fid.ocupado) G.fid.t0 = Date.now(); setTimeout(vigilar, 250); return; }   // los 5 s cuentan desde que la cámara y el reconocimiento están listos
    G.fid.ocupado = true;
    faceapi.detectSingleFace(v, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 })).then(function (r) {
      G.fid.ocupado = false;
      if (G.paso !== 'selfie') return;
      var vw = v.videoWidth, vh = v.videoHeight, txt = '';
      if (!r) txt = 'Mira a la pantalla';
      else {
        var bx = r.box, ancho = bx.width / Math.min(vw, vh), cx = (bx.x + bx.width / 2) / vw - 0.5, cy = (bx.y + bx.height / 2) / vh - 0.5;
        if (ancho < 0.28) txt = 'Acércate un poco';
        else if (ancho > 0.8) txt = 'Aléjate un poco';
        else if (Math.abs(cx) > 0.18 || Math.abs(cy) > 0.2) txt = 'Pon tu cara en el centro';
        else if (luzDe(v, bx) < 60) txt = 'Busca más luz';
      }
      if (txt) { G.fid.buenos = 0; fidPoner('buscar', txt); setTimeout(vigilar, 150); return; }
      revisarFid(cuadro(960, 0.85));
    }, function () { G.fid.ocupado = false; setTimeout(vigilar, 400); });
  }
  // Los anillos se ven girando al menos 1,3 s (como Apple), aunque la revisión sea más rápida
  function aprobado(t0, paso) {
    setTimeout(function () {
      if (G.paso !== paso) return; G.primera = false; ir('selfieOk');
      if (paso === 'selfie') setTimeout(function () { if (G.paso !== 'selfieOk') return; var ok2 = G.al; cerrar(); if (ok2) ok2(G.perfil); }, 900);   // como el banco: con el ✓ sigue solo
    }, Math.max(0, (paso === 'selfie' ? 700 : 1300) - (Date.now() - t0)));
  }
  // Cuadro grande del "Cara no reconocida": al Reintentar se queda el mismo cuadro y adentro el ícono vuelve a revisar (como el banco)
  function fidCuadroFallo(icono, titulo) {
    return '<div class="fid fallo" id="scam">' + icono + '<div class="fid-fallo-txt"><b>' + titulo + '</b><span>Reintentar</span></div>' +
      '<button class="sbtn fid-re" data-s="fidReintentar">Reintentar</button><button class="sbtn fid-cancel" data-s="cancelarPedido">Cancelar</button></div>';
  }
  function fidFallo() {   // "Cara no reconocida" (la cámara se apaga; Reintentar la vuelve a abrir)
    G.fid.fallo = true; G.fid.re = false; G.fid.ocupado = false;
    try { navigator.vibrate && navigator.vibrate([60, 80, 60]); } catch (e) { }
    pintar();
  }
  function revisarFid(f) {
    fidPoner('revisando', 'Revisando…'); var t0 = Date.now();
    new Promise(function (ok) { setTimeout(ok, 80); }).then(function () { return leerCara(f.c); }).then(function (r) {
      if (G.paso !== 'selfie') return;
      if (!r) { G.fid.buenos = 0; fidPoner('buscar', ''); setTimeout(vigilar, 150); return; }
      var desc = Array.prototype.slice.call(r.descriptor), pf = G.perfil;
      if (!pf.descriptor) { pf.descriptor = desc; guardar('aac_cuenta', pf); }   // cuenta de prueba aprobada sin cara: esta queda como su cara
      var ok = distancia(desc, pf.descriptor) <= UMBRAL && (!pf.descCedula || distancia(desc, pf.descCedula) <= UMBRAL_CEDULA);
      if (!ok) {
        if (pf.srv) llamar('cliente/intento', { id: pf.srv.id, token: pf.srv.token, foto: cuadro(640, 0.8, f.c).url() }).catch(function () { });
        fidFallo(); return;
      }
      if (pf.celular !== idCelular()) { pf.celular = idCelular(); guardar('aac_cuenta', pf); }   // celular nuevo: ya quedó verificado
      try { navigator.vibrate && navigator.vibrate(40); } catch (e) { }
      aprobado(t0, 'selfie');
    }, function () { G.fid.buenos = 0; fidPoner('buscar', 'Revisa tu internet'); setTimeout(vigilar, 1500); });
  }

  // ---------- Riesgo del viaje ----------
  function horaAhora() { return PRUEBA.hora != null ? PRUEBA.hora : new Date().getHours(); }
  function esNoche() { var h = horaAhora(); return h >= CFG.nocheDesde || h < CFG.nocheHasta; }
  function enZonaRiesgo(v) { return !!PRUEBA.zona; }   // la central marca las zonas en el panel
  function motivos(v, perfil, nViajes) {
    var m = [];
    if (esNoche()) m.push('noche');
    if (enZonaRiesgo(v)) m.push('zona');
    if (nViajes < CFG.viajesParaConfiar) m.push('nueva');
    if (perfil && perfil.celular !== idCelular()) m.push('celular');
    return m;
  }

  // Al volver de los ajustes del celular: si ya activó la cámara, sigue solo
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !G.sinCam || !G.paso) return;
    G.sinCam = false; G.error = ''; if (G.fid) { G.fid.t0 = Date.now(); G.fid.ocupado = false; } pintar(); if (G.paso === 'selfie' && !G.primera) vigilar();
  });

  // ---------- Clics ----------
  document.addEventListener('click', function (e) {
    var b = e.target.closest('#seg [data-s]'); if (!b) return;
    var a = b.getAttribute('data-s');
    if (a === 'ir') { ir(b.getAttribute('data-a')); return; }
    if (a === 'atras') { ir('datos'); return; }
    if (a === 'repetir') { G.prev = null; G.error = ''; pintar(); return; }
    // Solo en la prueba: sigue como si hubiera llenado sus datos (usa los que escribió si están bien)
    if (a === 'seguirPrueba') {
      var n0 = $('#s-nombre').value.trim().replace(/\s+/g, ' '), c0 = $('#s-cedula').value.replace(/\D/g, ''), t0 = $('#s-tel').value.replace(/\D/g, '');
      G.d.nombre = n0.split(' ').length > 1 ? n0 : 'Cliente de Prueba';
      G.d.cedula = cedulaValida(c0) ? c0 : '0926687856';
      G.d.tel = /^09\d{8}$/.test(t0) ? t0 : '0991234567';
      ir('cedula'); return;
    }
    if (a === 'datosOk') {
      var n = $('#s-nombre').value.trim().replace(/\s+/g, ' '), c = $('#s-cedula').value.replace(/\D/g, ''), t = $('#s-tel').value.replace(/\D/g, '');
      G.d.nombre = n; G.d.cedula = c; G.d.tel = t;
      if (n.split(' ').length < 2) { G.error = 'Escribe tu nombre y tu apellido.'; pintar(); return; }
      if (!cedulaValida(c)) { G.error = 'Ese número de cédula no es válido. Revísalo.'; pintar(); return; }
      if (!/^09\d{8}$/.test(t)) { G.error = 'Escribe tu celular de 10 dígitos (empieza con 09).'; pintar(); return; }
      var bloq = leer('aac_bloqueados', []);
      if (bloq.indexOf(c) >= 0 || bloq.indexOf(t) >= 0) { G.error = 'No puedes crear una cuenta con estos datos. Comunícate con la central.'; pintar(); return; }
      if (G.d.corrigiendo && G.fotos.cara && G.fotos.cedula) { G.d.corrigiendo = false; ir('terminos'); return; }   // ya tiene las fotos: solo corrigió lo escrito
      ir('cedula'); return;
    }
    if (a === 'fotoCedula') {
      if (!C.video || !C.video.videoWidth || G.analizando) return;
      var fc = cuadro(1280, 0.85); G.prev = fc.url(); G.analizando = 'Revisando tu cédula…'; G.error = ''; pintar();
      cargarFA().then(function () { return leerCara(fc.c); }).then(function (r) {
        G.analizando = '';
        if (!r) { G.prev = null; G.error = 'No se ve bien la foto de tu cédula. Acércala, con buena luz y sin reflejos, y toma otra.'; pintar(); return; }
        G.fotos.descCedula = Array.prototype.slice.call(r.descriptor); G.fotos.cedula = cuadro(900, 0.8, fc.c).url();
        ir('cara');
      }).catch(function () { G.analizando = ''; G.prev = null; G.error = 'No se pudo revisar la foto. Revisa tu internet.'; pintar(); });
      return;
    }
    if (a === 'fotoCara') {
      if (!C.video || !C.video.videoWidth || G.analizando) return;
      var fr = cuadro(1600, 0.92); G.prev = fr.url(); G.analizando = 'Revisando tu foto…'; pintar();
      cargarFA().then(function () { return leerCara(fr.c); }).then(function (r) {
        G.analizando = '';
        if (!r) { G.prev = null; G.error = 'No se ve bien tu cara. Ponte de frente a una luz, sin gafas, sin gorra, y toma otra.'; pintar(); return; }
        var desc = Array.prototype.slice.call(r.descriptor);
        G.d.parecido = G.fotos.descCedula ? Math.round(distancia(desc, G.fotos.descCedula) * 1000) / 1000 : 0;
        // Encuadre y luz (como la foto del conductor). Si sale mal 2 veces, se usa igual.
        var enc = window.AAEncuadre ? AAEncuadre.arreglar(fr.url()) : Promise.resolve({ ok: true, foto: cuadro(480, 0.8, fr.c).url() });
        return enc.then(function (e) {
          if (!e.ok && G.fallosFoto < 1) { G.fallosFoto++; G.prev = null; G.error = e.motivo; pintar(); return; }
          G.fallosFoto = 0;
          // Su cara no coincide con la de la cédula: puede repetir una vez; si vuelve a fallar, sigue y la central lo revisa
          if (G.d.parecido > UMBRAL_CEDULA && G.fallos < 1) { G.fallos++; ir('noCoincide'); return; }
          G.d.noCoincide = G.d.parecido > UMBRAL_CEDULA;
          G.fotos.descriptor = desc; G.fotos.cara = e.ok ? e.foto : cuadro(800, 0.85, fr.c).url();
          ir('terminos');
        }, function () { G.fotos.descriptor = desc; G.fotos.cara = cuadro(800, 0.85, fr.c).url(); G.d.noCoincide = G.d.parecido > UMBRAL_CEDULA; ir('terminos'); });
      }).catch(function () { G.analizando = ''; G.prev = null; G.error = 'No se pudo revisar la foto. Revisa tu internet.'; pintar(); });
      return;
    }
    // Solo en la prueba: salta la foto de la cédula o de la cara
    if (a === 'saltar') {
      G.saltado = true;
      if (b.getAttribute('data-a') === 'cedula') { G.fotos.descCedula = null; G.fotos.cedula = null; ir('cara'); }
      else { G.d.parecido = 0; G.d.noCoincide = false; ir('terminos'); }
      return;
    }
    if (a === 'crear') {
      if (G.creando) return;
      if (!$('#s-acepto').checked) { G.error = 'Para crear tu cuenta tienes que aceptar las condiciones.'; pintar(); return; }
      if (G.saltado || !G.fotos.cedula || !G.fotos.cara) {   // prueba sin fotos: la cuenta queda solo en este celular (no llega al panel)
        var pp = { nombre: G.d.nombre, cedula: G.d.cedula, tel: G.d.tel, descriptor: G.fotos.descriptor || null, descCedula: G.fotos.descCedula || null, fotoCedula: G.fotos.cedula || null,
          foto: G.fotos.cara || null, celular: idCelular(), creado: Date.now(), acepto: Date.now(), prueba: true, estado: 'aprobado' };
        guardar('aac_cuenta', pp); var al0 = G.al; cerrar(); if (al0) al0(pp); return;
      }
      G.d.acepto = true; G.creando = true; G.error = ''; pintar();
      equipo().then(function (eq) {
        return llamar('cliente/registro', { v: 1, prueba: true, equipo: eq, datos: { nombre: G.d.nombre, cedula: G.d.cedula, tel: G.d.tel },
          fotos: { cedula: G.fotos.cedula, cara: G.fotos.cara }, desc: { cara: G.fotos.descriptor, cedula: G.fotos.descCedula }, parecido: G.d.parecido });
      }).then(function (r) {
        G.creando = false;
        if (r.corregir) { G.d.corrigiendo = true; ir('datos'); G.error = r.error; pintar(); return; }   // solo lo que escribió: lo corrige él
        var perfil = { nombre: G.d.nombre, cedula: G.d.cedula, tel: G.d.tel, descriptor: G.fotos.descriptor, descCedula: G.fotos.descCedula, fotoCedula: G.fotos.cedula, parecido: G.d.parecido, foto: G.fotos.cara,
          celular: idCelular(), creado: Date.now(), acepto: Date.now(), srv: { id: r.id, token: r.token }, estado: r.estado };
        guardar('aac_cuenta', perfil);
        if (r.estado !== 'aprobado') { G.perfil = perfil; esperar(perfil, G.al); return; }   // no sabe por qué: solo "Estamos revisando tu cuenta"
        var al = G.al; cerrar(); if (al) al(perfil);
      }, function (er) { G.creando = false; G.error = /fetch|network|srv/i.test(er.message) ? 'No se pudo crear tu cuenta. Revisa tu internet e intenta otra vez.' : er.message; pintar(); });
      return;
    }
    if (a === 'entrar') { ir('entrar'); return; }
    if (a === 'entrarOk') {
      var cu = leer('aac_cuenta', null), ce = $('#s-ecedula').value.replace(/\D/g, ''), te = $('#s-etel').value.replace(/\D/g, '');
      if (!cu || cu.cedula !== ce || cu.tel !== te) { G.error = 'No encontramos una cuenta con esos datos. Revisa o crea una cuenta nueva.'; pintar(); return; }
      var al2 = G.al; cerrar(); AASeg.verificar(cu, al2); return;   // si es otro celular, se pedirá la cara al pedir
    }
    if (a === 'fotoSelfie') {
      if (!C.video || !C.video.videoWidth || G.analizando) return;
      var f = cuadro(960, 0.85);
      ir('selfieRev'); var t0 = Date.now(); setTimeout(function () { var i = $('#fidico'); if (i && G.paso === 'selfieRev') i.className = 'fid-icono revisando'; }, 60);   // la cámara se cierra y sale el cuadro del Face ID con "Revisando…" (no se muestra la foto)
      var otraVez = function (txt) { if (G.paso !== 'selfieRev') return; ir('selfie'); G.error = txt; pintar(); };
      cargarFA().then(function () { return new Promise(function (ok) { setTimeout(ok, 140); }); }).then(function () { return leerCara(f.c); }).then(function (r) {
        if (G.paso !== 'selfieRev') return;
        if (!r) { otraVez('No se ve bien tu cara. Ponte de frente a una luz y toma otra.'); return; }
        var desc = Array.prototype.slice.call(r.descriptor), pf = G.perfil;
        if (!pf.descriptor) { pf.descriptor = desc; guardar('aac_cuenta', pf); }   // cuenta de prueba aprobada sin cara: esta foto queda como su cara
        var ok = distancia(desc, pf.descriptor) <= UMBRAL && (!pf.descCedula || distancia(desc, pf.descCedula) <= UMBRAL_CEDULA);
        if (!ok) {
          if (pf.srv) llamar('cliente/intento', { id: pf.srv.id, token: pf.srv.token, foto: cuadro(640, 0.8, f.c).url() }).catch(function () { });
          try { navigator.vibrate && navigator.vibrate([60, 80, 60]); } catch (e) { }
          ir('selfieMal'); return;
        }
        if (pf.celular !== idCelular()) { pf.celular = idCelular(); }   // celular nuevo: ya quedó verificado
        pf.fidListo = true; guardar('aac_cuenta', pf);
        try { navigator.vibrate && navigator.vibrate(40); } catch (e) { }
        aprobado(t0, 'selfieRev');   // el mismo cuadro del Face ID: ✓ Eres cliente + Pedir AutoAmigo
      }).catch(function () { otraVez('No se pudo revisar la foto. Revisa tu internet.'); });
      return;
    }
    if (a === 'seguirPedido') { var ok2 = G.al; cerrar(); if (ok2) ok2(G.perfil); return; }
    if (a === 'cancelarPedido') { cerrar(); return; }
    if (a === 'abrirAjustes') {
      // En la app publicada (App Store / Play Store) el puente nativo abre directo los ajustes de AutoAmigo (permisos).
      // En la página web de prueba no se puede: se avisa.
      var nat = window.AutoAmigoNativo;
      if (nat && typeof nat.abrirAjustes === 'function') { try { nat.abrirAjustes(); } catch (er) { } }
      else { var n = $('#seg .sincam-nota'); if (n) n.hidden = false; }
      return;
    }
    if (a === 'camReintentar') { G.sinCam = false; G.error = ''; if (G.fid) { G.fid.t0 = Date.now(); G.fid.ocupado = false; } pintar(); if (G.paso === 'selfie' && !G.primera) vigilar(); return; }
    if (a === 'fidReintentar') {   // se reintenta ahí mismo, sin volver al cuadrito
      if (G.fid.re) return;
      G.error = ''; G.fid = { estado: 'buscar', txt: '', buenos: 0, ocupado: false, t0: Date.now(), fallo: true, re: true };
      pintar(); vigilar(); return;
    }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 's-cedula' || e.target.id === 's-tel' || e.target.id === 's-ecedula' || e.target.id === 's-etel') e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10);
  });

  // ---------- Estado de la cuenta en el servidor ----------
  var espera = null;
  function estadoSrv(perfil) {
    if (!perfil || !perfil.srv || perfil.forzado) return Promise.resolve(perfil && perfil.estado || 'aprobado');
    return llamar('cliente/estado', { id: perfil.srv.id, token: perfil.srv.token }).then(function (r) {
      if (r.estado !== perfil.estado) { perfil.estado = r.estado; var g = leer('aac_cuenta', null); if (g && g.srv && g.srv.id === perfil.srv.id) { g.estado = r.estado; guardar('aac_cuenta', g); } }
      return r.estado;
    }, function () { return perfil.estado || 'aprobado'; });   // sin internet: lo último que se sabe
  }
  // Muestra "Estamos revisando tu cuenta" (o suspendida) y vuelve a mirar cada minuto; cuando la aprueban, sigue sola
  function esperar(perfil, al) {
    G.perfil = perfil; G.al = al; ir(perfil.estado === 'suspendido' ? 'suspendido' : 'revision');
    clearInterval(espera);
    espera = setInterval(function () {
      if (G.paso !== 'revision' && G.paso !== 'suspendido') { clearInterval(espera); return; }
      estadoSrv(perfil).then(function (e) {
        if (e === 'aprobado') { clearInterval(espera); var f = G.al; cerrar(); if (f) f(perfil); return; }
        var p = e === 'suspendido' ? 'suspendido' : 'revision'; if (G.paso !== p) ir(p);
      });
    }, 60000);
  }

  // ---------- Lo que usa la app ----------
  window.AASeg = {
    registro: function (al) { G.al = al; G.d = {}; G.fotos = {}; G.saltado = false; G.fallos = 0; G.fallosFoto = 0; G.creando = false; if (window.AAEncuadre) AAEncuadre.cargar().catch(function () { }); ir('bienvenida'); cargarFA().catch(function () { }); },   // se carga mientras llena sus datos
    // Antes de pedir: si el viaje es de riesgo, selfie. Si viaja otra persona, no se permite de noche ni en zona de riesgo.
    // Al abrir la app: si la cuenta está en revisión o suspendida, no puede pedir viajes
    verificar: function (perfil, ok) {
      if (!perfil) return;
      estadoSrv(perfil).then(function (e) { if (e === 'aprobado') { if (ok) ok(perfil); } else esperar(perfil, ok); });
    },
    antesDePedir: function (v, perfil, nViajes, ok) {
      if (perfil && perfil.srv && !perfil.forzado) {
        estadoSrv(perfil).then(function (e) { if (e !== 'aprobado') { esperar(perfil, null); return; } seguir(); });
        return;
      }
      seguir();
      function seguir() {
      var m = motivos(v, perfil, nViajes);
      G.perfil = perfil; G.motivos = m; G.al = ok; G.vista = null; G.camNormal = false;
      // Siempre se verifica antes de pedir (pedido del dueño, 26-nov-2026): la 1ª vez la foto normal, después el Face ID.
      // Los motivos (noche, zona, cuenta nueva, celular nuevo) solo se muestran como etiquetas en la 1ª vez.
      cargarFA().catch(function () { });
      ir(perfil && perfil.fidListo ? 'selfie' : 'selfieIntro');
      }
    },
    paraOtraPermitido: function (v) { if (esNoche()) return 'De noche solo puede pedir el dueño de la cuenta.'; if (enZonaRiesgo(v)) return 'En zonas de riesgo solo puede pedir el dueño de la cuenta.'; return ''; },
    motivos: motivos, esNoche: esNoche, cedulaValida: cedulaValida, prueba: PRUEBA,
    cuenta: function () { return leer('aac_cuenta', null); },
    atras: function () { if (!G.paso) return false; cerrar(); return true; },
    // Solo en el link de prueba: muestra una pantalla para verla (revisión, suspendida, selfie de otra persona)
    // Solo en el link de prueba: avanza un paso del registro como si lo hubiera llenado
    seguirPrueba: function () {
      var clic = function (s, a) { var b = document.createElement('button'); b.setAttribute('data-s', s); if (a) b.setAttribute('data-a', a); $('#seg .scuerpo, #seg .vcf, #seg .sbien').appendChild(b); b.click(); if (b.parentNode) b.parentNode.removeChild(b); };
      if (G.paso === 'bienvenida') { ir('datos'); return true; }
      if (G.paso === 'datos') { clic('seguirPrueba'); return true; }
      if (G.paso === 'cedula') { clic('saltar', 'cedula'); return true; }
      if (G.paso === 'cara' || G.paso === 'noCoincide') { clic('saltar', 'cara'); return true; }
      if (G.paso === 'terminos') { var c = $('#s-acepto'); if (c) c.checked = true; clic('crear'); return true; }
      return false;
    },
    simular: function (paso, al) { G.perfil = leer('aac_cuenta', null);
      if (paso === 'fid' && G.perfil) { G.perfil.fidListo = true; guardar('aac_cuenta', G.perfil); paso = 'selfie'; }
      if (paso === 'selfieIntro' && G.perfil) { G.perfil.fidListo = false; guardar('aac_cuenta', G.perfil); } G.al = al || null; clearInterval(espera); ir(paso); },
    // Solo en el link de prueba: aprueba la verificación que esté en pantalla y sigue (sin crear la cuenta otra vez)
    aprobarPrueba: function () {
      if (!G.paso) return false;
      var al = G.al;
      if (['selfieIntro', 'selfie', 'selfieRev', 'selfieOk', 'selfieMal'].indexOf(G.paso) >= 0) { cerrar(); if (al) al(G.perfil); return true; }
      if (G.paso === 'revision' || G.paso === 'suspendido') {   // solo la prueba: la deja aprobada en este teléfono
        var pr = leer('aac_cuenta', null) || G.perfil; if (pr) { pr.estado = 'aprobado'; pr.forzado = true; guardar('aac_cuenta', pr); }
        clearInterval(espera); cerrar(); if (al) al(pr); return true;
      }
      var perfil = { nombre: G.d.nombre && G.d.nombre.split(' ').length > 1 ? G.d.nombre : 'Cliente de Prueba', cedula: cedulaValida(G.d.cedula || '') ? G.d.cedula : '0926687856',
        tel: /^09\d{8}$/.test(G.d.tel || '') ? G.d.tel : '0991234567', descriptor: G.fotos.descriptor || null, descCedula: G.fotos.descCedula || null,
        fotoCedula: G.fotos.cedula || null, foto: G.fotos.cara || null, celular: idCelular(), creado: Date.now(), acepto: Date.now(), prueba: true };
      guardar('aac_cuenta', perfil); cerrar(); if (al) al(perfil); return true;
    }
  };
})();
