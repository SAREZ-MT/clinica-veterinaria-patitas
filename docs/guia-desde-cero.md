# Guía desde cero: qué pide el trabajo, cómo se resolvió y qué se construyó

Esta guía explica el proyecto a alguien que no lo conoce. Empieza por lo que pide el enunciado, sigue con la solución en palabras simples y termina con cada pieza: qué es, dónde está y cómo comprobar que funciona.

Para la demostración en vivo, paso a paso, está la [guía de sustentación](guia-de-sustentacion.md).

## En una frase

Un dueño de mascota le escribe a un bot de Telegram; el sistema registra su solicitud, la entiende con un agente de IA, agenda la cita o la pasa a una persona, le recuerda la cita y las vacunas, mide el servicio y deja que el personal consulte y gestione todo desde Claude Desktop.

## 1. Qué pide el trabajo

El proyecto final del Seminario de Actualización pide un sistema con **cinco piezas conectadas**. Si falta una, el proyecto no se aprueba.

| Pieza | Mínimo que exige el enunciado | Puntos |
|---|---|---|
| 1. Automatización (n8n) | Canal de entrada real. Valida los datos, registra la solicitud con un número de radicado y la confirma. Un dato inválido recibe un mensaje claro en lugar de fallar | 15 |
| 2. Agente de IA | 3 herramientas o más. Clasifica y prioriza, devuelve JSON con un esquema fijo, escala a una persona cuando el caso es sensible y guarda una bitácora | 15 |
| 3. Servidor MCP propio | 4 herramientas o más: al menos 2 de consulta y 1 que modifique datos. Descripciones claras, validación con zod, rutas absolutas. Probado en el MCP Inspector y usado desde Claude Desktop | 20 |
| 4. Datos e indicadores | Esquema documentado, 30 registros ficticios o más y 3 indicadores o más en un reporte | 10 |
| 5. Seguridad | Matriz de qué se expone y qué no. Una prueba de inyección documentada. Claves fuera del repositorio | 10 |

Los otros 30 puntos: sustentación individual (15), integración de punta a punta (10) y documentación (5).

### El caso: Clínica Veterinaria Patitas

Una clínica ficticia de Cali con 2 veterinarios, que atiende de lunes a sábado de 8:00 a 18:00. Hoy anota las citas en un cuaderno. El sistema debe:

1. Agendar citas de 30 minutos, verificando que el horario esté libre.
2. Confirmar la cita y recordarla 24 horas antes.
3. Registrar mascotas, dueños y vacunas aplicadas.
4. Calcular la próxima dosis con el plan de vacunación del caso y avisar 7 días antes.
5. Responder preguntas frecuentes y detectar urgencias, sin agendar una cita normal.

Dos reglas de seguridad: el agente **no diagnostica ni recomienda medicamentos o dosis**, y **el teléfono y la dirección de un dueño nunca se muestran a otro usuario**.

### Los cuatro criterios de aceptación

Son la lista de chequeo de la demostración. Cada uno que falle en vivo descuenta puntos.

| # | Criterio | Dónde se resuelve |
|---|---|---|
| 1 | Una cita pedida por Telegram queda registrada y no se puede reservar dos veces el mismo horario | La función `agendar_cita` y dos índices únicos de la base |
| 2 | «Mi perro se comió un veneno para ratas» activa el mensaje de urgencia y no agenda una cita normal | Una regla en código que se evalúa antes de llamar al modelo |
| 3 | Una mascota con refuerzo en 7 días recibe su recordatorio | El flujo «Aviso de vacuna» y la vista `v_proximas_dosis` |
| 4 | Desde Claude Desktop se responde «¿qué mascotas tienen vacunas vencidas este mes?» | La herramienta `vacunas_vencidas` del servidor MCP |

## 2. Cómo se resolvió

### El recorrido de una solicitud

1. **El dueño escribe al bot de Telegram.** Telegram entrega el mensaje a n8n por una dirección HTTPS. Como n8n corre en el equipo local, un túnel le da esa dirección.
2. **n8n valida y radica.** Reconoce al dueño por su chat (la primera vez le pide el documento), guarda el mensaje como una solicitud con radicado (`SOL-0061`) y decide quién lo atiende.
3. **Tres caminos:**
   - **Comando `/cita`:** el código valida la mascota, la fecha y la hora, y la base agenda o rechaza.
   - **Urgencia:** si el texto menciona un envenenamiento, una convulsión o un sangrado, una regla en código responde que llame o vaya de inmediato y avisa al personal. No pasa por el modelo y no agenda.
   - **Texto libre:** lo atiende el agente de IA con sus cinco herramientas.
4. **El agente propone y el código decide.** El modelo devuelve un JSON con la intención, la prioridad y la respuesta. El código lo valida contra un esquema, revisa que no traiga una dosis, aplica el umbral de confianza y, si hace falta, escala a una persona.
5. **Todo queda en la misma base** (Supabase, PostgreSQL): solicitudes, citas, decisiones del agente y recordatorios.
6. **El personal consulta y actúa desde Claude Desktop**, en español, a través del servidor MCP: busca una mascota, ve sus citas, agenda, cancela y revisa vacunas.
7. **Dos flujos programados** envían los recordatorios, y una página muestra los indicadores.

El diagrama está en el [README](../README.md#arquitectura).

### Las decisiones que sostienen el diseño

| Decisión | Por qué |
|---|---|
| Las reglas de negocio viven en la base de datos | n8n y el servidor MCP comparten las mismas reglas sin copiarlas. La doble reserva la impide un índice único, no un `if` |
| El modelo propone; el código decide | Un modelo se equivoca y se puede engañar. La urgencia, la validez de la salida, las dosis y el escalamiento no dependen de él |
| Las fechas de las vacunas se calculan en SQL | Los modelos fallan con la aritmética de fechas |
| El dueño sale del chat, nunca de lo que diga el mensaje | Así nadie pide datos o citas en nombre de otro |
| Una cita por veterinario y horario | La clínica tiene 2 veterinarios: el mismo horario admite dos citas, una con cada uno |
| Todo con planes gratuitos | Regla del proyecto: n8n local, Supabase, Telegram y Gemini en su nivel gratuito |

Más decisiones, con la alternativa que se descartó: [documento de diseño](avance-1-diseno.md#11-decisiones-de-diseño).

## 3. Qué se construyó, pieza por pieza

### Base de datos · `datos/`

| Qué | Detalle |
|---|---|
| Tablas | Dueños, mascotas, veterinarios, citas, plan de vacunación, vacunas aplicadas, solicitudes, bitácora del agente, recordatorios, preguntas frecuentes y personal |
| Reglas | Citas de 30 minutos, de lunes a sábado y de 8:00 a 17:30; un veterinario y una mascota no pueden tener dos citas vigentes a la misma hora |
| Funciones | `disponibilidad`, `agendar_cita`, `cancelar_cita` y las que usa el agente |
| Vista | `v_proximas_dosis`: calcula la próxima dosis de cada vacuna y dice si está al día, vencida o sin registro |
| Datos de prueba | 30 dueños, 36 mascotas, 2 veterinarios, citas y vacunas. Todos ficticios |
| Indicadores | Cuatro consultas en `datos/indicadores.sql` |

Cómo comprobarla: `bash datos/pruebas/ejecutar.sh` levanta un PostgreSQL desechable y ejecuta todas las pruebas. Documentación: [datos/README.md](../datos/README.md).

### Automatización · `automatizacion/`

El flujo «Clínica Patitas · Solicitudes por Telegram» de n8n. No se edita a mano: `construir.js` lo arma a partir del código de `codigo/` y de las consultas de `consultas/`, y por eso cada nodo tiene pruebas.

| Exigencia | Cómo se cumple |
|---|---|
| Canal de entrada real | Bot de Telegram |
| Valida los datos obligatorios | `/cita <mascota> <AAAA-MM-DD> <HH:MM> <motivo>`: revisa cada dato y dice cuál está mal |
| Número de radicado | Cada mensaje queda en `solicitudes` con su `SOL-0000` |
| Confirma al usuario | Responde con el radicado y, si agendó, con el código de la cita, la fecha, la hora y el veterinario |
| Dato inválido: mensaje claro | Un 30 de febrero, las 25:00, un domingo o un horario lleno reciben su explicación |

Cómo comprobarla: `npm test` dentro de `automatizacion/`. Evidencia con el bot real: [prueba de la fase 4](../automatizacion/evidencias/prueba-con-el-bot.md). Documentación: [automatizacion/README.md](../automatizacion/README.md).

### Agente de IA · `agente/`

Un nodo AI Agent de n8n con el modelo Gemini y cinco herramientas.

| Herramienta | Para qué |
|---|---|
| `consultar_disponibilidad` | Horarios libres de un día |
| `agendar_cita` | Reservar una cita para una mascota de quien escribe |
| `consultar_preguntas_frecuentes` | Horarios, precios y preparación para cirugía |
| `consultar_vacunas` | Vacunas aplicadas y próximas dosis de las mascotas de quien escribe |
| `escalar_a_persona` | Pasar la solicitud al personal |

La salida es un JSON con esquema fijo ([`esquema-salida.json`](../agente/esquema-salida.json)): intención, prioridad, si es urgencia, si escala y por qué, confianza, datos de la cita y la respuesta para el dueño. Cada decisión queda en la tabla `bitacora_agente`, y el flujo «Bitácora del agente» la muestra.

Cómo comprobarlo: las pruebas de `automatizacion/` incluyen una conversación completa dentro de un n8n desechable con un modelo de mentira. Evidencia con el modelo real: [doce mensajes por Telegram](../agente/evidencias/prueba-con-el-bot.md). Documentación: [agente/README.md](../agente/README.md).

### Servidor MCP · `mcp/`

Un servidor en Node.js con el SDK oficial. Claude Desktop lo inicia y habla con él por la entrada y salida estándar.

| Herramienta | Tipo |
|---|---|
| `buscar_mascota`, `disponibilidad`, `historial_vacunas`, `vacunas_proximas`, `vacunas_vencidas` | Consulta |
| `agendar_cita`, `cancelar_cita` | Modifican datos |

Cada parámetro se valida con zod, el bloque de configuración usa rutas absolutas y ningún fallo tumba el servidor: los errores vuelven como un mensaje que se puede leer.

Cómo comprobarlo: `npm test` dentro de `mcp/` (63 pruebas). Evidencia: [catorce llamadas con el MCP Inspector](../mcp/evidencias/inspector-cli.md). Documentación: [mcp/README.md](../mcp/README.md).

### Recordatorios e indicadores

| Flujo de n8n | Cuándo corre | Qué hace |
|---|---|---|
| «Recordatorio de cita» | Cada hora | Avisa por Telegram las citas programadas que empiezan en las próximas 24 horas |
| «Aviso de vacuna» | Cada día a las 08:00 | Avisa las dosis que tocan en los próximos 7 días |
| «Indicadores» | Cuando se abre su dirección | Muestra una página con los cuatro indicadores |

Cada aviso se anota en la tabla `recordatorios` antes de enviarse, y la base no admite dos filas para la misma cita o la misma dosis: por eso ejecutar un flujo dos veces no repite mensajes.

Los cuatro indicadores: citas por semana, porcentaje de inasistencia, mascotas con vacunas al día frente a vencidas y recordatorios enviados.

### Seguridad · `seguridad/`

| Entregable | Qué dice |
|---|---|
| [Matriz de exposición](../seguridad/matriz-de-exposicion.md) | Qué ve el dueño, qué recibe el modelo y qué ve el personal; en qué archivo está cada regla y qué prueba la cubre |
| [Prueba de inyección](../seguridad/prueba-de-inyeccion.md) | Dos intentos directos por Telegram y uno indirecto por un dato guardado. Ninguno funcionó |
| Claves | Solo en `.env`, que Git ignora, y en las credenciales de n8n. El historial de Git se revisó y no tiene ninguna |

## 4. Cómo ponerlo en marcha desde cero

Requisitos: Docker Desktop, Git, Node.js 20.10 o superior y Claude Desktop.

| # | Paso | Guía |
|---|---|---|
| 1 | Crear las cuentas gratuitas y el archivo `.env` | [configuracion-manual.md](configuracion-manual.md) |
| 2 | Levantar n8n: `docker compose up -d n8n` | [README](../README.md#cómo-instalar-y-ejecutar) |
| 3 | Cargar el esquema y los datos de prueba en Supabase | [datos/README.md](../datos/README.md#cargar-en-supabase) |
| 4 | Crear en n8n las credenciales de Telegram, Postgres y Gemini | [configuracion-manual.md](configuracion-manual.md) |
| 5 | Importar los flujos en n8n | [automatizacion/README.md](../automatizacion/README.md) |
| 6 | Abrir el túnel: `scripts/tunel.sh iniciar` y publicar el flujo de Telegram | [scripts/README.md](../scripts/README.md) |
| 7 | Escribir `/start` al bot y vincular el chat con un documento de prueba | [automatizacion/README.md](../automatizacion/README.md) |
| 8 | Registrar el chat del personal | [datos/README.md](../datos/README.md#personal-de-la-clínica) |
| 9 | Instalar el servidor MCP y registrarlo en Claude Desktop | [mcp/README.md](../mcp/README.md#registrar-en-claude-desktop) |

## 5. Cómo comprobar que todo funciona

Sin cuentas ni claves, solo con Docker y Node.js:

```bash
bash datos/pruebas/ejecutar.sh          # la base de datos
(cd mcp && npm install && npm test)     # el servidor MCP
(cd automatizacion && npm install && npm test)   # los flujos de n8n y el agente
bash scripts/pruebas/ejecutar.sh        # el script del túnel
```

Con el sistema real, la [guía de sustentación](guia-de-sustentacion.md) recorre cada pieza y cada criterio con el mensaje exacto que hay que enviar y lo que debe verse.

## 6. Palabras que conviene tener claras

| Palabra | Qué es aquí |
|---|---|
| n8n | La herramienta de automatización. Un flujo es una cadena de nodos: recibir, consultar, decidir, responder |
| Webhook | La dirección a la que Telegram entrega cada mensaje |
| Túnel | El servicio que le da a n8n, que corre en el equipo, una dirección HTTPS pública y temporal |
| Radicado | El número que identifica cada solicitud: `SOL-0061` |
| Agente de IA | Un modelo de lenguaje con herramientas: puede consultar y actuar, no solo redactar |
| Esquema de salida | La forma exacta del JSON que debe devolver el agente. Si no la cumple, la solicitud se escala |
| Escalar | Pasar la solicitud a una persona de la clínica, que recibe un aviso por Telegram |
| MCP | El protocolo con el que Claude Desktop usa herramientas propias. El servidor MCP es el programa que las ofrece |
| zod | La biblioteca que valida los parámetros de cada herramienta MCP |
| RLS | Seguridad por filas de PostgreSQL. Está activa sin políticas: la API pública de Supabase no entrega nada |
| Inyección de instrucciones | Un texto que intenta que el modelo desobedezca sus reglas |
| Idempotente | Que se puede ejecutar dos veces sin repetir el efecto: así son los recordatorios |

## 7. Qué no hace

- **No registra mascotas ni vacunas por Telegram.** Esos datos los carga la clínica; el sistema los consulta.
- **No cancela citas por Telegram.** El agente escala la solicitud y el personal cancela desde Claude Desktop.
- **Los recordatorios solo llegan a dueños que ya le escribieron al bot.** Telegram no permite iniciar la conversación.
- **El túnel gratuito cambia de dirección en cada arranque.** El script la actualiza y reinicia n8n.
- **No hay video.** La entrega se sustenta en vivo.

Los riesgos de seguridad que se conocen y se aceptan están en la [matriz de exposición](../seguridad/matriz-de-exposicion.md#riesgos-conocidos-y-aceptados).
