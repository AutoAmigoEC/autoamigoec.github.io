# Pendientes y recordatorios del dueño (AutoAmigo)

Lista que Claude revisa al empezar a trabajar. Cuando algo se haga, se marca con [x] y la fecha.


## Robot telefónico — DECISIÓN VIGENTE del dueño (repasada el 21-dic-2026) — manda sobre lo de Twilio de abajo
- **Solo empresas y números de Ecuador. Nada de Twilio ni números de otros países.** Número **096 de Claro** (por la experiencia del dueño).
- Plan: **8 líneas Claro 096** a nombre de la empresa; el 096 principal es el de la publicidad (y su WhatsApp).
  **Desvío entre líneas Claro** si está ocupado (chip 1 → 2 → 3 …), gratis Claro a Claro (confirmar "uso justo").
- **Gateway 4G de 8 chips** (Yeastar o Dinstar) + **UPS**; el dueño manda el modelo antes de comprar.
- **Central en la nube gratis (Oracle Cloud)** + Cloudflare Workers Paid ($5/mes) + robot (Celeste, Claude, Whisper).
- Costo aproximado (1.000 carreras/día): líneas $120–265/mes (experiencia del dueño: ~$100 entre 3 líneas), robot ~$440, Cloudflare+Firebase ~$10, central $0–6 → **~$570–725/mes**; una sola vez gateway + UPS ~$360–560.
- Pasos: 1) dueño pregunta a Claro (desvío seguido entre chips, plan empresarial para 8 líneas que solo reciben, precio con IVA); 2) contrata las líneas; 3) compra el gateway; 4) activa Cloudflare $5; 5) crea cuenta gratis de Oracle Cloud; 6) Claude arma la central, el gateway, el robot, las pruebas y el WhatsApp del 096.

## Robot telefónico — recordarle al dueño (13-dic-2026)
- **Pegar en Cloudflare la versión con Celeste al 20 %** (lo subido todavía tiene 12 %). Ya queda copiada al pedirlo; verificar después con el contenido del worker.
- Activar el plan Workers Paid de Cloudflare ($5/mes) para la opción 2 (audio en vivo).
- Decidido: opción A con **Twilio + número de Ecuador** (20–30+ llamadas a la vez con perfil de empresa aprobado). Falta crear la cuenta de Twilio (rechazó su celular 0979191041 al verificar): probar otro celular o escribir a soporte.
- Voz: SIEMPRE Celeste 20 % más rápida (dueño). Ahorros aprobados en idea, sin tocar la voz: guardar frases repetidas, cerebro más barato, llamadas más cortas. Hacerlos con pruebas y respaldo.
- Presentación de la decisión: https://claude.ai/artifact/K9AdRDHaoGUfUHHbDZd4oE (actualizarla: FlyNumber solo deja 2 llamadas a la vez; ahora la opción es Twilio).

## Para mañana (anotado 7-dic-2026)
- [x] **Encender el oído propio de la llamada** (hecho 10-dic: enlace AI + código 1857a87 en Cloudflare; /bot/estado dice oido:true). Pendiente menor: pegar otra vez el servidor con el filtro ampliado de frases inventadas por Whisper (ya está en la página de prueba) (ya está hecho en `pedir-prueba/` y en `robot/worker-bot.js`, falta Cloudflare). El 7-dic el panel de Cloudflare no cargaba.
  1. dash.cloudflare.com → Workers y Pages → autoamigo-bot → Settings → Bindings → Add → Workers AI, nombre `AI`.
  2. Edit code → pegar el `robot/worker-bot.js` nuevo → Deploy.
  3. Comprobar `/bot/estado` → `"oido": true`. Probar `pedir-prueba/` (varias llamadas) y, si el dueño dice "publica", pasarlo a `pedir/`.
- [ ] Probar la llamada publicada con los arreglos del 7-dic: permiso del micrófono antes del saludo y sin llamada vieja pegada.
- [ ] Medir el costo real por carrera: el servidor nuevo ya suma lo que gasta el cerebro por día y por modelo en Firebase (`botGasto/<día>/<modelo>`: consultas, tokens y microDolares). Se enciende con el mismo pegado de Cloudflare. Después de unos días, dividir el gasto entre las carreras del bot y decidir si todo va a Haiku (~$200/mes con 1.000 carreras/día) o se deja Sonnet en los casos difíciles (~$1.200/mes).

## Recordatorios pedidos por el dueño (30-nov-2026) — decírselos CUANDO ABRAN (no antes)
- [ ] **Número de la central**: el dueño lo dará cuando abran. Ponerlo en el chat (datos de la empresa), en la app cliente y donde haga falta.
- [ ] **Pagos con tarjeta de débito, crédito y transferencia**: hacerlo junto con el dueño cuando tenga cuenta y medio de cobro. (Recordar la regla: sin recargo por tarjeta.) Hasta entonces: solo efectivo.
- [x] **Mascota en la app cliente** (30-nov, en las pruebas): botón "Mascota +$2" junto a "Equipaje grande" en el cliente (`inicio-nuevo.html`) y en la nueva carrera del conductor (`prueba-conductor/conductor.js`).
  - [ ] Al publicar: guardar `mascota` en la carrera de Firebase, pasarlo en `app/web.js` y en el puente de Android, sumarlo al cobro y mostrarlo en el panel de despacho.

## Del chat de pedidos (30-nov-2026)
- [ ] **Carreras que necesitan unidad grande** (equipaje grande, coche de bebé o silla de ruedas, más de 4 pasajeros): que solo le lleguen a conductores con carro grande, con una etiqueta grande para el conductor ("EQUIPAJE", "SILLA/COCHE") y la nota en la referencia. Necesita: registrar el tamaño del carro de cada conductor (panel) y filtrar en el despacho. Ojo: la app del conductor está protegida por el revisador (solo lo que el dueño apruebe).
- [ ] **Adicionales**: mascota +$2.00; coche de bebé o silla de ruedas +$2.00; maletas $0. (Confirmado por el dueño 3-dic: $2.00 por CADA mascota, ej. dos perros = $4.00.) Llevarlo al cobro real del taxímetro.
- [ ] **Factura electrónica**: crearla nosotros (el dueño lo pidió). Investigar la opción gratis del SRI y lo que se necesita (RUC, firma electrónica). Por ahora la gestiona un operador.
- [ ] **Trabajar como conductor**: por ahora con un operador; más adelante lo hará el bot (registro y requisitos).
- [ ] **Carreras a otras ciudades**: por ahora con un operador; más adelante el bot las cotiza y crea.
- [ ] Al publicar el chat: Gemini debe usar EXACTAMENTE lo mismo que la prueba con Claude (pedido del dueño 30-nov): las mismas instrucciones aprobadas + nivel 2, el mismo revisor de estilo (`robot/revisor-estilo.js`) con su reescritura automática, y guardar como ejemplo para entrenar SOLO lo que cumple todas las reglas. La forma más segura: que la página del chat publicada use el mismo código de la prueba y el servidor solo haga de puente con Gemini (con límites por chat para que nadie lo use para otra cosa).
- [x] El chat ya está publicado con Claude en `pedir/` (servidor `robot/worker-bot.js`). La prueba vieja con Gemini se retiró el 5-dic-2026 (pedido del dueño); `prueba-cliente/chat.html` queda solo como base para armar el bot.

## Nuestra propia inteligencia (regla 1g, 30-nov-2026)
- [ ] Al publicar el bot: guardar cada conversación y cada respuesta de Gemini como ejemplo (con el consentimiento del cliente; revisar con abogado por la LOPDP).
- [ ] Modo sombra: nuestro modelo responde en secreto y se compara con Gemini; panel con el % de coincidencia por tipo de mensaje.
- [ ] Entrenar nuestro modelo abierto (Llama/Gemma/Qwen) gratis y servirlo en la cuota gratis de Cloudflare; medir cuántas carreras alcanza gratis.
- [ ] Pasar cada tipo de mensaje a nuestro modelo solo con 99 % o más de coincidencia; lo dudoso sigue con Gemini.

## Robot de llamadas (1-dic-2026)
- [ ] Rehacer la prueba de llamada con **Gemini en vivo** (escucha y habla directo, interrupciones naturales), con las instrucciones aprobadas, el revisor y las herramientas (buscar lugar, cotizar, crear carrera). Página de AutoAmigo (que abra en el iPhone del dueño), no dentro de Claude.
- [ ] Falta: que el dueño cree la clave de Gemini en Google AI Studio y la pegue él en Cloudflare.
- Decisión del dueño (3-dic): con la "voz siempre igual" Gemini no oye el audio y no puede decir "ajá"; el dueño pidió que SÍ se agregue nuestro "ajá/mm/sí" (bajito, cuando el cliente habla un rato y hace una pausita).
- Costo estimado con 100 carreras/día: PBX $100 + Gemini en vivo ≈ $150 = ≈ $250/mes.
- De noche (8 PM–6 AM) la PBX pasa las llamadas al robot; si no contesta, a su celular.
- Decisión del dueño (3-dic-2026): el cerebro de la llamada pasa a **Claude Haiku 5.5** (más barato: ≈ $10/mes con 100 llamadas/día), con el revisor de estilo (NO quitarlo) y la "voz siempre igual" del navegador. Si se queda corto, probar Sonnet 5.5.
  - [ ] El dueño crea su cuenta en la consola de Anthropic, carga saldo y pega la clave como secreto ANTHROPIC_KEY en Cloudflare (autoamigo-voz), y pega el código nuevo de `robot/worker-voz.js`.
  - [ ] Revisar los términos de Anthropic sobre usar respuestas para entrenar nuestro propio modelo (regla 1g).

## Mapa de lugares (3-dic-2026)
- [x] El paquete de lugares ahora pone la zona y el cantón por LÍMITES reales de OpenStreetMap (antes "el más cercano": 4.800 lugares de Guayaquil en el sector equivocado, ej. Plaza Lagos en La Aurora). Lo aproximado va con "~" y se dice "cerca de".
- [x] (3-dic, en las PRUEBAS: inicio-nuevo, app.html del cliente y prueba del panel; la app del conductor no tiene buscador) Pasar la BÚSQUEDA de lugares a nuestro paquete. [x] Publicado en el PANEL real (3-dic, el dueño lo vio en la prueba y dijo "publica"). [ ] Falta la app cliente real (cuando el dueño diga "publica").
- [ ] El servidor de revisión de turnos (Cloudflare) tiene una copia vieja del chat de prueba: no se actualiza; el chat real usará su propio servidor (`robot/worker-chat-prueba.js`, ya corregido).

## Bot: cuentas con clave e historial (6-dic-2026) — HECHO
- Publicado: cuenta con número + clave; el bot conoce todas las carreras del número (app, panel, llamada, bot); panel muestra teléfonos como 09… y guarda telK.
- Hecho: botón "Borrar clave del bot" en Clientes del panel (necesita la regla botCuentas en Firebase).
- Opcional: "pedido grande" (lista que se va llenando + Sonnet mientras dure) y pensar menos en mensajes simples (ahorro).

## Mapa dibujado propio — EN PAUSA (5-dic-2026, pedido del dueño)
- Ya sale idéntico a OpenFreeMap en forma, coordenadas, diseño y nombres en español (solo cambian traducciones a otros idiomas, que no se ven).
- Quedaba: el zoom más lejano (unas 40 capas). Se lanzó la versión con toda Sudamérica (corrida 47548142160): revisar `mapas/propio/comparacion.json`.
- Después: guardarlo gratis en Cloudflare R2 (lo crea el dueño) y poner el cambio automático (OpenFreeMap principal → el nuestro si falla), primero en las pruebas (mapa protegido).
- Recordárselo al dueño cuando terminemos lo del bot.

## Bot publicado (4-dic-2026)
- [x] Servidor `robot/worker-bot.js` (Cloudflare "autoamigo-bot"): cerebro Claude (fácil → Haiku, difícil → Sonnet), crea la carrera en Firebase igual que el panel, estado y cancelar.
- [x] Página pública `pedir/` (se arma con `herramientas/bot_publico.py`): bot aprobado + ficha (nombre y celular) + avisos reales + llamada por internet sin texto.
- [x] Panel: etiqueta "Pedida por el bot / por llamada", UNIDAD GRANDE, mascotas.
- [ ] El dueño: cargar $5 en Anthropic y crear la clave; descargar la cuenta de servicio de Firebase; crear el worker "autoamigo-bot", pegar el código y los secretos ANTHROPIC_KEY y FIREBASE_SA.
- [ ] Prueba real de punta a punta (carrera de prueba que se cancela enseguida; avisar antes porque les suena a los conductores).
- [ ] Textos nuevos por aprobar: "Tu carrera #N fue cancelada…", "La unidad asignada no pudo continuar…", la ficha de nombre y celular, el error "En este momento no podemos responderte…".
- [ ] La llamada por internet: probar en el iPhone y en Android dentro del navegador de WhatsApp.
- [ ] Cobro real de los adicionales (mascota, silla) en el taxímetro del conductor (app protegida: pedir aprobación).

## Página web pública (autoamigoec.github.io/web/) — 19-dic-2026
- [ ] **Cuando Payphone apruebe el split: hacer la OPCIÓN B** (pedido del dueño, "espero no lo olvides").
  En la portada se escribe recogida y destino → "Ver precio" muestra el valor aproximado → "Pedir" abre la app del cliente
  con esos dos puntos ya puestos (si es la primera vez, crea su cuenta con cédula, foto de cédula, selfie y todas las revisiones).
  Requiere publicar la app del cliente (solo cuando el dueño diga "publica"). Primero en prueba.
- Mientras tanto la portada muestra información (se quitó el cuadro de recogida/destino) para el formulario de Payphone.
  - La opción B usa **el MISMO cuadro blanco** que se quitó (fila "¿Dónde te recogemos?" con punto negro y "¿A dónde vas?" con punto rojo),
    pero ahora sí escribible. Para volver a verlo: `git show c28fda9:web/index.html` (bloque `<div class="pide">`).
- [ ] **Cuando Payphone apruebe: volver a poner "Descargar app (Android)"** como estaba (botón en "Conduce con AutoAmigo" y
  "App del conductor" en el pie, apuntando a ../app/descargas/AutoAmigo-Conductor.apk). Ver `git show c28fda9:web/index.html`.
  Se quitó para que Payphone no vea un APK suelto. Cuando haya Play Store, poner el enlace de Play Store en vez del APK.

## Verificación de cara del cliente — decisión del dueño (23-dic-2026)
- Se usa SOLO nuestra verificación propia (cámara + comparación con la cara de la cédula), con el cuadrito estilo banco
  (aprueba rápido y sigue solo; si falla: "Cara no reconocida" con Reintentar/Cancelar en colores de AutoAmigo).
- NO usar el Face ID/huella del sistema (iPhone/Android), ni siquiera al subir la app a las tiendas: solo confirma al dueño del
  celular, no al dueño de la cuenta.

