# Reglas del dueño de AutoAmigo (leer antes de tocar cualquier cosa)

## 1. El mapa del conductor está protegido (el dueño lo llama "el revisador")
El 25-nov-2026 el dueño aprobó el mapa del conductor tal como está en la prueba
`prueba-conductor/app.html` (versión a2f74ed). Eso incluye:
el zoom y des-zoom, los efectos, cómo sigue al carro, cómo gira la flecha y el mapa,
Ir y Salir, la línea azul, la vista de la recogida, el cuadro de abajo y sus animaciones,
lo que pasa al volver de otra app y cómo empieza cada carrera.

- **Nunca se edita ese código** por iniciativa propia, ni para "mejorarlo", ni de paso al hacer otro cambio.
- Solo se cambia **exactamente** lo que el dueño pida, y nada más alrededor.
- Antes de cada commit que toque `prueba-conductor/app.html`, `app/conductor.js` o `app/conductor.html` se corre el revisador:
  `python3 herramientas/mapa_protegido.py`
  - Si dice `CAMBIÓ` en algo que el dueño no pidió: se deshace con git y no se publica.
  - Si el dueño pidió ese cambio exacto: se guarda la nueva huella con `--guardar` en el mismo commit
    y se le dice qué parte protegida cambió.
- La versión aprobada queda guardada en GitHub en la rama `mapa-aprobado-2026-11-25` (commit a2f74ed),
  para volver exactamente a ella si algo se daña.
- Al publicar a la app real (`app/conductor.js`), se copia el comportamiento aprobado tal cual.

## 1c. Cómo está armada la prueba del conductor (desde el 26-nov-2026, pedido del dueño: "que el simulador y la app publicada sean iguales")
- `prueba-conductor/app.html` es la MISMA pantalla que `app/conductor.html`; usa sus propias copias de `conductor.js`, `turno.js` y `perfil.js`.
- `prueba-conductor/sim.js` reemplaza a la central (Firebase) y al GPS: inventa carreras, mueve el carro y tiene los controles de la prueba.
- Publicar = copiar `prueba-conductor/conductor.js`, `turno.js` y `perfil.js` a `app/` (y subir el `?v=`). No se copia `sim.js`.
- El revisador protege `prueba-conductor/conductor.js` con la misma lista que `app/conductor.js`.

## 1b. El mapa del cliente también está protegido por el revisador
El 26-nov-2026 el dueño pidió que el mapa del cliente (`prueba-cliente/app.html`) quede protegido igual que el del conductor:
desde "Tu viaje" (antes de pedir) hasta finalizar — encuadres, motor de cámara, Iniciar/Salir, agrandar/minimizar,
seguir al taxi, línea azul, volver de otra app y cómo empieza cada viaje.
- Mismas reglas: no se toca por iniciativa propia; solo exactamente lo que el dueño pida; se corre el revisador antes de cada commit.
- Al cambiar algo del cliente, revisar que no afecte otras pantallas del cliente (ya pasó: un margen puesto en la regla general cambió todas las vistas).

## 1d. La pantalla de inicio nueva del cliente también está protegida (27-nov-2026)
`prueba-cliente/inicio-nuevo.html` es la versión que se va a publicar (el dueño la aprobó en la versión bc92709; 27-nov: lugares arriba y recogida/destino abajo, pedido del dueño).
El revisador protege su mapa (igual al de `app.html`), la pantalla de inicio (`pintarInicio`), sus estilos
(`.x-…`, la barra de abajo) y la foto del carro de "Pide a tu manera" (`img/atajos/viaje-dibujo.jpg`).
Mismas reglas: no se toca por iniciativa propia; solo exactamente lo que el dueño pida.

## 1e. Regla del dueño sobre costos (29-nov-2026)
- **Siempre buscar la manera de que todo salga 100% gratis.**
- Si un servicio pagado parece necesario, primero investigar cómo hacerlo nosotros mismos gratis
  (servidor propio en un plan gratuito, guardar datos propios para no depender de servicios externos, etc.)
  y proponer esa opción al dueño antes que la pagada.
- Si de verdad no hay forma gratis, decirlo con honestidad, con el costo exacto y la opción más barata.

## 1f. Recordatorios del dueño
- Al empezar a trabajar, revisar `PENDIENTES.md` y recordarle al dueño lo que toque (número de la central, pagos con tarjeta, mascota en la app, etc.).

## 1g-bis. Cerebro: Claude en todo (5-dic-2026, pedido del dueño)
- Todo usa **Claude** (bot que escribe, robot de llamadas y sus pruebas) en lugar de Gemini.
- **Única excepción:** el verificador de turnos (foto del conductor: camisa, gorra, carro) sigue con Gemini gratis.
- Donde la regla 1g dice "Gemini", ahora se entiende "Claude" (modo sombra, respaldo y comparación).

## 1g. Regla del dueño sobre nuestra propia inteligencia artificial (30-nov-2026)
- **Objetivo:** que nuestra propia inteligencia (modelo abierto entrenado con nuestras conversaciones) sea **igual que Gemini** en todo lo de AutoAmigo,
  y que hable **exactamente con nuestra forma de hablar aprobada** (la del robot aprobado: de tú, formal, "unidad" nunca "taxi", los textos fijos aprobados).
- El cliente **no debe notar el cambio** cuando se deje de usar Gemini:
  - desde el día que se publique el bot, guardar cada conversación y cada respuesta de Gemini como ejemplo de entrenamiento;
  - "modo sombra": nuestro modelo responde en secreto y se compara con Gemini;
  - un tipo de mensaje pasa a nuestro modelo solo cuando coincide en el 99 % o más; si no está seguro, responde Gemini sin que se note.
- **La forma de hablar aprobada es ley para nuestra inteligencia** (pedido del dueño 30-nov): está escrita en `robot/estilo-aprobado.md` y la revisa automáticamente `robot/revisor-estilo.js`. Nuestro modelo se entrena SOLO con respuestas que cumplen esas reglas, y en el modo sombra una respuesta que rompa alguna regla no se envía (responde Gemini).
- **Meta final del dueño (30-nov): tener NUESTRO PROPIO TODO y dejar de depender de otras empresas** — cerebro, oído (voz a texto) y voz (texto a voz), también para el robot que contestará llamadas por la PBX. Se usan modelos abiertos que nosotros controlamos (no se crean desde cero), entrenados con nuestros datos; Gemini u otros solo mientras tanto y como respaldo.
- Siempre buscando que sea gratis (regla 1e): entrenar en un plan gratis (p. ej. Google Colab) y usar la cuota gratis de Cloudflare; si algo cuesta, decir el costo exacto antes.

## 1h. Revisador sobre TODO el trabajo (4-dic-2026, pedido del dueño: "ponle revisador a todo nuestro trabajo hecho y mantenerlo siempre así")
- `herramientas/mapa_protegido.py` guarda además la huella de CADA archivo del proyecto (panel, apps, bot, llamada, servidores, herramientas, imágenes).
  No revisa lo que se regenera solo (`mapas/paquetes/`) ni `PENDIENTES.md`.
- En el otro repositorio (`autoamigo`: app Android del conductor, reglas de Firebase, robot aprobado) hace lo mismo `herramientas/revisador.py`.
- Antes de cada commit corre solo (gancho `.githooks/pre-commit`; en un clon nuevo: `git config core.hooksPath .githooks`).
- Si dice `CAMBIÓ` en algo que el dueño no pidió: se deshace con git. Si el dueño pidió ese cambio exacto: `--guardar` en el mismo commit y se le dice qué cambió.

## 2. Otras reglas que siguen vigentes
- Los cambios van primero a la prueba; a la app real solo cuando el dueño dice "publica".
- "Déjalo como antes" = volver exactamente con git.
- "Dime antes de hacer" = explicar el plan y esperar.
- Si se está editando la app del conductor, no se toca la del cliente (y al revés).
- Todo en español.
