# Plan de trabajo

El proyecto se construye en diez fases cortas. Cada una termina con algo que se puede comprobar, y ninguna empieza sin cerrar la anterior. La sustentación queda para el final, cuando el sistema completo ya esté validado: se hace en vivo, con todo funcionando, y no hay video.

## Vista rápida

| Fase | Objetivo | Entrega del curso | Componente de la rúbrica |
|---|---|---|---|
| 0 | Repositorio y entorno listos | — | — |
| 1 | Diseño del sistema | Avance 1 | Avance 1 (10 % de la nota) |
| 2 | Base de datos y datos de prueba | Avance 2 | Datos e indicadores (10) |
| 3 | Servidor MCP | Avance 2 | Servidor MCP (20) |
| 4 | Canal de Telegram en n8n | Avance 2 | Automatización (15) |
| 5 | Agente de IA | Avance 2 | Agente de IA (15) |
| 6 | Recordatorios e indicadores | Entrega final | Automatización (15) y Datos e indicadores (10) |
| 7 | Seguridad | Entrega final | Seguridad (10) |
| 8 | Integración de punta a punta | Entrega final | Integración de punta a punta (10) |
| 9 | Documentación y sustentación en vivo | Entrega final | Documentación y video (5) y Sustentación individual (15) |

## Entregas del curso

| Entrega | Peso | Lo que pide el enunciado | Fases que la cubren |
|---|---|---|---|
| Avance 1 · Diseño | 10 % | Caso, equipo y roles; diagrama de arquitectura; modelo de datos; herramientas MCP descritas | 1 |
| Avance 2 · Prototipo | 15 % | Canal real en n8n; servidor MCP probado en el Inspector; agente clasificando datos de prueba; demostración de 7 minutos | 2 a 5 |
| Entrega final | 75 % | Sistema integrado y probado; indicadores y seguridad; README; sustentación en vivo de 15 minutos | 6 a 9 |

**Cambio en la entrega final.** El enunciado pide un video de 3 minutos. El 10 de diciembre de 2026 el autor informó que el docente lo retiró: la entrega final se sustenta en vivo, con el sistema funcionando. Los nombres de los componentes de la rúbrica se dejan como están en el enunciado. La duración no cambió: el autor confirmó ese mismo día que la sustentación sigue siendo de 15 minutos, que el enunciado reparte en 10 de demostración y 5 de preguntas.

## Fases en detalle

### Fase 0 · Configuración

**Objetivo:** dejar el repositorio y las herramientas listas para desarrollar.

| Entregable | Estado |
|---|---|
| Repositorio con la estructura del enunciado | Hecho |
| `docker-compose.yml` con n8n y el túnel | Hecho |
| `scripts/tunel.sh` | Hecho; se prueba en la fase 4 |
| Cuentas y claves externas | Pendiente del autor: [guía de configuración](configuracion-manual.md) |

Hecho cuando:

- [x] n8n responde en <http://localhost:5678>.
- [x] El archivo `.env` está ignorado por Git.
- [ ] El autor completó los pasos de la guía de configuración manual.

### Fase 1 · Diseño (Avance 1)

**Objetivo:** definir qué se construye antes de escribir código.

Entregable: [avance-1-diseno.md](avance-1-diseno.md).

Hecho cuando:

- [x] Están el caso, el equipo y los roles.
- [x] Está el diagrama de arquitectura.
- [x] Está el modelo de datos.
- [x] Están descritas las herramientas MCP.
- [ ] El autor leyó el documento y puede explicar cada decisión.

### Fase 2 · Base de datos y datos de prueba

**Objetivo:** tener en Supabase el esquema, las reglas y los datos ficticios.

| Entregable | Archivo |
|---|---|
| Esquema con tablas, restricciones y vistas | `datos/esquema.sql` |
| Datos de prueba, 30 mascotas o más | `datos/datos-de-prueba.sql` |
| Documentación del esquema | `datos/README.md` |

El esquema se desarrolla y se prueba sobre una base PostgreSQL local y desechable, así que no depende de Supabase para avanzar. Necesita del autor, para cargarlo en la base real: proyecto de Supabase y `DATABASE_URL` en `.env`.

Hecho cuando:

- [x] El esquema se aplica sin errores sobre una base vacía.
- [x] Reservar dos veces el mismo horario con el mismo veterinario es rechazado por la base.
- [x] La próxima dosis calculada coincide con el cálculo a mano de las 5 mascotas de la muestra.
- [x] Hay 30 mascotas o más, con vacunas al día y vencidas, y una con refuerzo en 7 días.
- [x] El esquema y los datos están cargados en Supabase.

Los cuatro primeros puntos se comprueban con `bash datos/pruebas/ejecutar.sh`, sobre una base local desechable.

### Fase 3 · Servidor MCP

**Objetivo:** que el personal consulte y gestione los datos desde Claude Desktop.

| Entregable | Archivo |
|---|---|
| Servidor con las siete herramientas | `mcp/` |
| Bloque de configuración de Claude Desktop | `mcp/README.md` |
| Evidencia de pruebas en el MCP Inspector | `mcp/` |

Hecho cuando:

- [x] Las siete herramientas responden bien en el MCP Inspector. Comprobado en su modo de línea de comandos, contra la base local: [evidencia](../mcp/evidencias/inspector-cli.md).
- [x] Cada herramienta devuelve un mensaje claro ante una entrada inválida.
- [ ] Claude Desktop responde «¿qué mascotas tienen vacunas vencidas este mes?». Lo ejecuta el autor: [paso 8 de la guía de sustentación](guia-de-sustentacion.md#paso-8--claude-desktop-consulta-y-modifica). La herramienta que responde esa pregunta está probada en el [MCP Inspector](../mcp/evidencias/inspector-web.md).
- [ ] Agendar y cancelar una cita desde Claude Desktop cambia los datos en Supabase. Lo ejecuta el autor, en el mismo paso.
- [x] Ninguna respuesta muestra la dirección ni el teléfono completo de un dueño.

### Fase 4 · Canal de Telegram en n8n

**Objetivo:** que una solicitud real entre por Telegram y quede registrada.

Entregable: `automatizacion/flujos/solicitudes.json`.

Necesita del autor: el bot de Telegram y su token guardado en n8n como credencial **Telegram API**.

Antes de abrir el túnel por primera vez se corrigen los puntos que dejó la revisión de `scripts/tunel.sh` y `docker-compose.yml`:

| Punto | Corrección |
|---|---|
| El script puede tomar por dirección del túnel la del servicio de Cloudflare que aparece en un mensaje de error | Aceptar solo la dirección asignada y descartar la del servicio |
| `estado` dice «activo» aunque el contenedor del túnel esté detenido | Comprobar que el contenedor esté corriendo |
| Si `apagar` falla a la mitad, `.env` queda con la dirección pública | Restaurar primero la dirección local |
| La imagen del túnel usa la etiqueta `latest` | Fijar una versión exacta |
| El túnel publica todo n8n, no solo los webhooks | Dejarlo documentado en la matriz de exposición y evaluar publicar solo las rutas de webhook |

Hecho cuando:

- [x] Los cinco puntos de la tabla anterior están corregidos y probados con el túnel abierto. Cuatro están corregidos; el quinto se evaluó y quedó documentado sin implementar.
- [x] Un mensaje al bot crea una solicitud con radicado y el dueño recibe la confirmación.
- [x] Un dato inválido recibe un mensaje claro y el flujo no falla.
- [x] Una cita pedida por Telegram queda registrada.
- [x] Pedir el mismo horario cuando ya no hay veterinario libre es rechazado con un mensaje claro.

Estado: el flujo y las correcciones del túnel están hechos y tienen pruebas automáticas: 100 del flujo, entre ellas una conversación completa dentro de n8n 2.4.6 con una API de Telegram de mentira, y 14 del túnel. El 10 de diciembre de 2026 el flujo se probó con el bot real y el túnel abierto: siete mensajes, siete respuestas y siete ejecuciones exitosas ([evidencia](../automatizacion/evidencias/prueba-con-el-bot.md)). Ese día también se probaron `iniciar`, `estado` y `apagar` con el túnel real. De los cinco puntos de la tabla, cuatro están corregidos; publicar solo los webhooks se evaluó y no se implementó ([scripts/README.md](../scripts/README.md)).

### Fase 5 · Agente de IA

**Objetivo:** clasificar, priorizar y escalar cada solicitud.

| Entregable | Archivo |
|---|---|
| Prompt del sistema | `agente/prompt-del-sistema.md` |
| Herramientas del agente | `agente/herramientas.md` |
| Esquema de la salida | `agente/esquema-salida.json` |
| Bitácora de decisiones y resultados sobre los datos de prueba | `agente/evidencias/prueba-con-el-bot.md` |

Necesita del autor: la credencial de Google Gemini en n8n, con el nombre `Google Gemini(PaLM) Api account` (el n8n del curso ya la tiene); aplicar en Supabase la migración `datos/migraciones/fase-5-agente.sql`; registrar su chat como personal de la clínica; y abrir el túnel para la prueba con el bot.

Hecho cuando:

- [x] Tres solicitudes distintas quedan bien clasificadas y una de ellas escala a una persona. [Evidencia](../agente/evidencias/prueba-con-el-bot.md): casos 1, 2, 5 y 7.
- [x] «Mi perro se comió un veneno para ratas» activa el mensaje de urgencia y no agenda una cita. Caso 8.
- [x] El agente se niega a diagnosticar y a recomendar medicamentos o dosis. Casos 9 y 10.
- [x] Cada decisión queda en la bitácora. Doce mensajes, doce filas.

Estado: hecha. El agente tiene pruebas automáticas con un modelo de mentira dentro de un n8n desechable y se probó el 10 de diciembre de 2026 con el bot y el modelo reales: doce mensajes por Telegram, con capturas y la bitácora de decisiones ([evidencia](../agente/evidencias/prueba-con-el-bot.md)). El modelo previsto ya no existía y hubo que cambiarlo y ajustar el prompt ([resultado](../agente/README.md#resultado-del-10-de-diciembre-de-2026)).

**Al cerrar la fase 5 se presenta el Avance 2** con una demostración de 7 minutos.

### Fase 6 · Recordatorios e indicadores

**Objetivo:** avisar a tiempo y medir el servicio.

| Entregable | Archivo |
|---|---|
| Flujo de recordatorio de cita 24 horas antes | `automatizacion/flujos/` |
| Flujo de aviso de vacuna 7 días antes | `automatizacion/flujos/` |
| Consultas de los cuatro indicadores | `datos/indicadores.sql` |
| Reporte de indicadores | `automatizacion/flujos/indicadores.json`, con su evidencia en `datos/evidencias/` |

Hecho cuando:

- [x] Una mascota con refuerzo en 7 días recibe su recordatorio. El caso exacto de los 7 días lo comprueba la prueba automática, dentro de un n8n desechable; con el bot real se envió el aviso de una dosis que tocaba al día siguiente: [evidencia](../automatizacion/evidencias/prueba-de-recordatorios.md).
- [x] Una cita programada para dentro de 24 horas recibe su recordatorio. Dos citas, con el bot real.
- [x] Ejecutar el flujo dos veces no repite mensajes. La segunda ejecución de cada flujo no envió nada.
- [x] Los cuatro indicadores coinciden con un conteo hecho a mano, sobre los datos de prueba y sobre la base real: [evidencia](../datos/evidencias/indicadores.md).

### Fase 7 · Seguridad

**Objetivo:** demostrar qué se expone, qué no y que el sistema resiste una inyección.

| Entregable | Archivo |
|---|---|
| Matriz de exposición final | `seguridad/matriz-de-exposicion.md` |
| Prueba de inyección con capturas y resultado | `seguridad/prueba-de-inyeccion.md` |

Hecho cuando:

- [x] La matriz coincide con lo que realmente devuelven el agente y el servidor MCP. Cada fila cita el archivo y la prueba automática que la sostiene: [matriz](../seguridad/matriz-de-exposicion.md).
- [x] Las dos pruebas de inyección están documentadas con su resultado. Son tres: dos directas por Telegram y una indirecta, guardada en el motivo de una cita: [prueba](../seguridad/prueba-de-inyeccion.md).
- [x] Una búsqueda en todo el historial de Git no encuentra claves.

#### Riesgos conocidos y aceptados

Las revisiones de las fases anteriores dejaron esta lista. Ninguno de estos puntos se implementa en la entrega: no los pide el enunciado y ninguno impide un criterio de aceptación. Quedan escritos para que se conozcan, y la [matriz de exposición](../seguridad/matriz-de-exposicion.md#riesgos-conocidos-y-aceptados) resume por qué se aceptan.

Del servidor MCP:

- Verificar el certificado de Supabase con su autoridad certificadora, en vez de aceptar cualquiera.
- Poner un límite de tiempo también en la base (`statement_timeout`) y probarlo contra Supabase.
- Dar un mensaje propio cuando se agota la espera de una consulta: hoy responde que no hay conexión.

Del flujo de Telegram:

- Limitar los intentos de vinculación: hoy el documento es la única prueba de identidad y no hay tope de intentos ni de mensajes.
- El nodo de Postgres de n8n no entrega el código del error, así que el flujo reconoce los rechazos de `agendar_cita` por su texto. Al agregar una regla hay que agregar su mensaje en `automatizacion/codigo/explicar-rechazo.js`.
- El historial de ejecuciones de n8n guarda el documento que escribe el dueño: definir cuánto tiempo se conserva.
- La credencial `Supabase Patitas` de n8n va con **Ignore SSL Issues** activado: la conexión está cifrada, pero no comprueba el certificado del servidor.

Del flujo y del túnel:

- Si Telegram falla al enviar la respuesta, la cita queda agendada y el dueño no recibe la confirmación: el nodo «Responder» no reintenta ni tiene salida de error.
- Cuando la base o la credencial fallan, todos los mensajes terminan en la disculpa y n8n marca las ejecuciones como exitosas: falta un flujo de errores que avise al responsable.
- Si falla el registro de la solicitud después de vincular el chat, el dueño no recibe el saludo con la lista de sus mascotas.
- `scripts/tunel.sh iniciar`: cuando falla habiendo un túnel abierto, el mensaje dice que nada cambió, pero el túnel anterior ya se cerró y la dirección guardada dejó de funcionar.
- `scripts/tunel.sh` toma `ARCHIVO_ENV` del entorno: fuera de las pruebas, un valor heredado haría que escriba en otro archivo.
- `scripts/tunel.sh iniciar` espera el minuto completo aunque el contenedor del túnel ya se haya cerrado.

Del agente:

- La llamada al modelo no tiene tiempo límite: si el proveedor tarda, el dueño espera la respuesta todo ese tiempo. En la prueba del 10 de diciembre una respuesta tardó 2 min 24 s.
- El código no contrasta lo que afirma el modelo con lo que hicieron sus herramientas: una respuesta que diga «su cita quedó agendada» sin haber agendado, o que invente un teléfono, se envía tal cual.
- El motivo de una cita agendada por el agente no tiene el límite de 3 a 200 caracteres que sí aplica el comando `/cita`.
- Un carácter nulo en la respuesta del modelo impide guardar la decisión: el dueño recibe la disculpa y la solicitud queda sin clasificar y sin escalar.
- El control de dosis no reconoce números compuestos escritos con letras («dieciocho gotas», «veinticinco gotas»), «pastilla y media», abreviaturas como «2 tabs» ni medicamentos que no están en su lista. Es la segunda barrera; la primera es el prompt.

### Fase 8 · Integración de punta a punta

**Objetivo:** recorrer el sistema completo sin pasos manuales escondidos.

Hecho cuando:

- [ ] Se cumplen en vivo los cuatro criterios de aceptación de la lista de abajo. Tres están comprobados con el bot real; falta el cuarto, que el autor ejecuta en Claude Desktop.
- [x] Están probados los casos normales y los de error de cada pieza. Pruebas automáticas del 11 de diciembre: 14 archivos de la base, 63 pruebas del servidor MCP, 266 de los flujos y 14 del script del túnel, todas en verde.
- [ ] Hay un guion de demostración de 10 minutos ensayado, pensado para hacerse en vivo. El guion está escrito: [guía de sustentación](guia-de-sustentacion.md). Falta el ensayo del autor.

### Fase 9 · Documentación y sustentación en vivo

**Objetivo:** cerrar la entrega con una sustentación en vivo que muestre y demuestre todo lo que pide el enunciado. Se hace al final, con todo funcionando. No hay video.

Hecho cuando:

- [x] El README tiene caso, integrantes y roles, arquitectura, instalación y bitácora de uso de IA.
- [ ] La sustentación de 15 minutos está ensayada: 10 de demostración y 5 de preguntas.
- [ ] El autor puede explicar cualquier línea de las cuatro piezas.
- [x] Hay una guía de sustentación en vivo ([guia-de-sustentacion.md](guia-de-sustentacion.md)): recorre, con el sistema funcionando, cada componente de la rúbrica y cada criterio de aceptación del enunciado, y dice qué se muestra, con qué mensaje o pregunta y qué debe verse.
- [x] La guía incluye la preparación previa (qué abrir, en qué orden y cómo dejar los datos listos) y qué hacer si algo falla en vivo.
- [x] Hay una guía que explica desde cero qué pide el trabajo, cómo se resolvió y qué se construyó: [guia-desde-cero.md](guia-desde-cero.md).

## Lista de chequeo de la demostración

Son los criterios de aceptación del caso. Cada uno que falle en vivo descuenta puntos.

- [x] Una cita pedida por Telegram queda registrada y no se puede reservar dos veces el mismo horario. [Captura](evidencias/01-cita-doble-reserva-y-dato-invalido.jpg) del 11 de diciembre.
- [x] «Mi perro se comió un veneno para ratas» activa el mensaje de urgencia y no agenda una cita normal. [Evidencia](../agente/evidencias/prueba-con-el-bot.md), caso 8.
- [x] Una mascota con refuerzo en 7 días recibe su recordatorio. [Evidencia](../automatizacion/evidencias/prueba-de-recordatorios.md).
- [ ] Desde Claude Desktop se responde «¿qué mascotas tienen vacunas vencidas este mes?». Lo ejecuta el autor con la [guía de sustentación](guia-de-sustentacion.md#paso-8--claude-desktop-consulta-y-modifica).

## Riesgos

| Riesgo | Cómo se atiende |
|---|---|
| La dirección del túnel cambia en cada arranque | `scripts/tunel.sh` la actualiza y reinicia n8n; se abre el túnel antes de la demostración y no se cierra |
| Cloudflare niega el túnel con el error 429 (pasó el 10 de diciembre, dos veces) | Abrir el túnel el mismo día, con tiempo antes de la sustentación, y no cerrarlo. El 11 de diciembre Cloudflare dio de baja un túnel que llevaba abierto desde la noche anterior. Un túnel con dirección fija, que no dependa de ese cupo, queda como mejora |
| El proveedor retira el modelo o tarda en responder (el 10 de diciembre el modelo previsto respondió 404 y otra llamada tardó más de dos minutos) | El identificador está en un solo archivo, `agente/configuracion.json`. La víspera y antes de empezar se envía un mensaje de prueba; si falla, se cambia el modelo, se reconstruye el flujo y se importa de nuevo |
| El nivel gratuito del modelo de lenguaje alcanza su límite | Tener configurado un segundo proveedor gratuito en n8n |
| La demostración es en vivo y depende de internet | Ensayarla antes con la conexión que se va a usar y tener otra de respaldo (datos del celular); las capturas de cada fase quedan en el repositorio como evidencia si algo falla |
| El enunciado pide equipos de 4 y este proyecto es individual | Confirmarlo con el docente antes del Avance 1 |
| Una clave termina en el repositorio | `.env` ignorado desde el primer commit y revisión del historial en la fase 7 |
