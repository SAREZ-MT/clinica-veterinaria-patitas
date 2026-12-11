# Herramientas del agente

El agente tiene cinco herramientas. Cada una es un nodo **Postgres Tool** del flujo [`automatizacion/flujos/solicitudes.json`](../automatizacion/flujos/solicitudes.json), conectado al nodo **Agente**, que ejecuta una sola consulta de [`automatizacion/consultas/`](../automatizacion/consultas/). El modelo ve el nombre del nodo, su descripción y los datos que debe escribir.

| Herramienta | Qué hace | Datos que escribe el modelo | Datos que fija el flujo |
|---|---|---|---|
| `consultar_disponibilidad` | Horarios libres de una fecha | `fecha` | Ninguno |
| `agendar_cita` | Reserva una cita para una mascota del dueño que escribe | `mascota`, `fecha`, `hora`, `motivo` | El radicado de la solicitud |
| `consultar_preguntas_frecuentes` | Busca horarios, precios y preparación para cirugía | `tema` | Ninguno |
| `consultar_vacunas` | Vacunas aplicadas y próximas de las mascotas del dueño que escribe | `mascota` | El dueño del chat |
| `escalar_a_persona` | Avisa al personal y marca la solicitud como escalada | `motivo` | El radicado de la solicitud |

## Tres reglas que cumplen todas

1. **El dueño lo fija el flujo, no el modelo.** El dueño y el radicado salen de los nodos «Identificar al dueño» y «Registrar la solicitud». El modelo no tiene un dato con el que elegir otro dueño u otra solicitud, y si lo escribe de todos modos, la herramienta no lo lee.
2. **No fallan por lo que escriba el modelo, con una excepción.** Una fecha que no existe, una mascota ajena o un dato vacío devuelven una fila con un `mensaje` que el modelo puede leer y explicar. La excepción es un dato que traiga el carácter nulo (`\u0000`): PostgreSQL no lo admite en un texto y la herramienta falla, sin cambiar nada en la base. Ese fallo, igual que uno de la base, lo recibe el flujo como dato: la solicitud se escala y quien escribió recibe la respuesta neutra.
3. **No devuelven el documento, el teléfono ni la dirección de nadie.** Las consultas no leen esas columnas.

## `consultar_disponibilidad`

Consulta: [`herramienta-consultar-disponibilidad.sql`](../automatizacion/consultas/herramienta-consultar-disponibilidad.sql). Usa la función `disponibilidad` de la base, que ya aplica domingos, horario, cupos y fechas pasadas.

| Dato | Quién lo pone | Descripción que ve el modelo |
|---|---|---|
| `fecha` | Modelo | Fecha que se consulta, con formato AAAA-MM-DD |

Devuelve una fila:

```json
{ "fecha": "2027-01-18", "mensaje": "Horas libres de esa fecha. Cada cita dura 30 minutos.", "horas_libres": ["08:00", "08:30", "09:00"] }
```

| Situación | `mensaje` | `horas_libres` |
|---|---|---|
| La fecha tiene horarios | `Horas libres de esa fecha. Cada cita dura 30 minutos.` | Las horas, en orden |
| Domingo, fecha pasada o día lleno | `No hay horarios libres en esa fecha.` | Vacío |
| El texto no es una fecha real | `La fecha no es válida. Debe ser una fecha real con el formato AAAA-MM-DD.` | Vacío |

## `agendar_cita`

Consulta: [`herramienta-agendar-cita.sql`](../automatizacion/consultas/herramienta-agendar-cita.sql). Llama a la función `agendar_cita_de_solicitud` ([datos/README.md](../datos/README.md#funciones-para-el-agente)), que agenda con `agendar_cita(..., 'telegram')` y anota la cita en la solicitud en la misma sentencia.

| Dato | Quién lo pone | Descripción que ve el modelo |
|---|---|---|
| Radicado | Flujo | No lo ve |
| `mascota` | Modelo | Nombre o identificador de la mascota del dueño que escribe |
| `fecha` | Modelo | Fecha de la cita, con formato AAAA-MM-DD |
| `hora` | Modelo | Hora de la cita, con formato HH:MM de 24 horas |
| `motivo` | Modelo | Motivo de la cita |

Devuelve una fila:

```json
{ "agendada": true, "mensaje": "Cita agendada.", "id_cita": "C-0041", "veterinario": "Dra. Lucía Benítez" }
```

Cuando no agenda, `agendada` es `false`, `id_cita` y `veterinario` quedan vacíos y `mensaje` dice por qué:

| Situación | `mensaje` |
|---|---|
| La mascota no es del dueño que escribe | `Quien escribe no tiene una mascota con ese nombre. Sus mascotas son: Canela, Max.` |
| Una regla de la clínica (domingo, horario, fecha pasada, cupo) | El mensaje de la base, por ejemplo `El 2027-01-17 es domingo y la clínica no atiende. Elija un día de lunes a sábado.` |
| La fecha, la hora o el motivo no se pueden leer | `La fecha no es válida. ...`, `La hora no es válida. ...` o `Falta el motivo de la cita.` |
| El mismo mensaje ya agendó una cita | `Esta solicitud ya tiene agendada la cita C-0041. No se agenda otra con el mismo mensaje.` |

La mascota se busca solo entre las del dueño de la solicitud: con el nombre o el identificador de la mascota de otra persona, la respuesta es la primera fila de la tabla y nombra únicamente las mascotas propias.

La confirmación que recibe quien escribió no depende de lo que el modelo haga con esta fila. Al terminar, el flujo lee la cita de la solicitud en la base y la añade a la respuesta, aunque el modelo falle después de agendar ([README.md](README.md#la-cita-se-confirma-siempre)).

## `consultar_preguntas_frecuentes`

Consulta: [`herramienta-consultar-preguntas-frecuentes.sql`](../automatizacion/consultas/herramienta-consultar-preguntas-frecuentes.sql). Lee la tabla `preguntas_frecuentes`.

| Dato | Quién lo pone | Descripción que ve el modelo |
|---|---|---|
| `tema` | Modelo | Tema de la pregunta: horarios, precios o cirugia |

Devuelve una fila con la lista de preguntas y respuestas del tema:

```json
{ "preguntas": [{ "tema": "precios", "pregunta": "¿Cuánto cuesta la consulta general?", "respuesta": "La consulta general cuesta $60.000." }] }
```

El tema se compara sin mayúsculas ni tildes. Si no es ninguno de los que existen, devuelve todas las respuestas fijas: son pocas, y así el agente no se queda sin respuesta por escribir el tema de otra forma.

## `consultar_vacunas`

Consulta: [`herramienta-consultar-vacunas.sql`](../automatizacion/consultas/herramienta-consultar-vacunas.sql). Lee la vista `v_proximas_dosis`: las fechas las calcula la base, no el modelo.

| Dato | Quién lo pone | Descripción que ve el modelo |
|---|---|---|
| Dueño | Flujo | No lo ve |
| `mascota` | Modelo | Nombre de la mascota, o vacío para todas las mascotas del dueño |

Devuelve una fila con las mascotas del dueño y sus vacunas:

```json
{
  "mascotas": [
    {
      "mascota": "Max",
      "especie": "perro",
      "vacunas": [
        { "vacuna": "multiple", "dosis_aplicadas": 3, "fecha_ultima_dosis": "2026-05-08", "proxima_dosis": "2027-05-08", "estado": "al_dia" },
        { "vacuna": "rabia", "dosis_aplicadas": 1, "fecha_ultima_dosis": "2026-05-24", "proxima_dosis": "2027-05-24", "estado": "al_dia" }
      ]
    }
  ]
}
```

El nombre sirve para elegir entre las mascotas propias, nunca para salir de ellas. Si no coincide con ninguna, por ejemplo porque es la mascota de otro dueño, devuelve todas las del dueño que escribe.

## `escalar_a_persona`

Consulta: [`herramienta-escalar-a-persona.sql`](../automatizacion/consultas/herramienta-escalar-a-persona.sql). Marca `solicitudes.escalada = true` en la solicitud del mensaje.

| Dato | Quién lo pone | Descripción que ve el modelo |
|---|---|---|
| Radicado | Flujo | No lo ve |
| `motivo` | Modelo | Motivo por el que debe atender una persona, en una frase |

Devuelve una fila:

```json
{ "resultado": "La solicitud quedó escalada: una persona de la clínica le dará seguimiento.", "motivo": "Pide datos de otro dueño." }
```

La herramienta marca la solicitud; el aviso por Telegram lo envía el flujo después, cuando la decisión ya quedó en la bitácora ([README.md](README.md#cuándo-se-escala)). Así el personal recibe un solo aviso por solicitud, con el mismo formato, también cuando quien escala es el código y no el modelo. En el aviso, el motivo se recorta a 300 caracteres.

## Lo que se comprobó en n8n 2.4.6

| Tema | Qué se observó | Qué se hizo |
|---|---|---|
| Nombre y datos de la herramienta | El modelo recibe como nombre el del nodo, y como datos, las claves de `$fromAI(...)` de sus parámetros | Los nodos se llaman como las herramientas del diseño |
| Datos del flujo dentro de una herramienta | En el agente 3.1, `$json` mezcla lo que recibió el agente con lo que escribe el modelo: el modelo podría sobrescribir `$json.dueno_id` | Los parámetros leen el dueño y el radicado de otros nodos, con `$('Nodo').first().json`, nunca de `$json` |
| Un dato que no es texto | Llega como objeto o número | Cada dato pasa por `String(... ?? '')` y la consulta lo trata como texto |
| Parámetros de la consulta | El nodo de Postgres los sustituye en el texto antes de enviarlo a la base, con comillas y escapes; no viajan aparte | Las consultas no ponen `$1` entre comillas ni en comentarios, y una prueba lo vigila. Las pruebas incluyen textos que intentan cerrar la comilla |
| Una herramienta que falla | Sin más ajustes, el fallo detiene la ejecución y nadie recibe respuesta | Las consultas no fallan por lo que escriba el modelo, salvo por el carácter nulo; los nodos siguen con el fallo como dato y el código escala la solicitud sin mostrar la respuesta del modelo |

## Cambiar una herramienta

1. Editar su consulta en `automatizacion/consultas/`.
2. Ejecutar `npm run construir` y `npm test` en `automatizacion/`.
3. Si cambia el nombre, la descripción o los datos, cambiarlos en el nodo del flujo y actualizar este documento y el prompt.

Las pruebas de cada herramienta están en [`automatizacion/pruebas/06-herramientas.test.js`](../automatizacion/pruebas/06-herramientas.test.js) (la consulta contra una base desechable) y en [`07-agente-en-n8n.test.js`](../automatizacion/pruebas/07-agente-en-n8n.test.js) (el agente llamándola dentro de n8n).
