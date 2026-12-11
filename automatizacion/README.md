# Automatización (n8n)

`flujos/solicitudes.json` es el flujo de n8n que atiende el bot de Telegram de la clínica: reconoce al dueño por su chat, guarda cada mensaje como una solicitud con número de radicado, detecta las urgencias, agenda citas con el comando `/cita`, responde el texto libre con un agente de IA y siempre le responde a quien escribió, también cuando un dato es inválido o algo falla.

Las reglas de la clínica (domingos, horario, cupos) las aplica la base de datos con `agendar_cita`; el flujo solo revisa la forma de los datos. El agente propone y el código del flujo decide: la regla de urgencia, la validez de la salida del modelo y el paso a una persona no dependen del modelo ([agente/README.md](../agente/README.md)).

Tres flujos más envían los recordatorios programados y publican el reporte de indicadores, sin modelo de lenguaje: [Recordatorios e indicadores](#recordatorios-e-indicadores).

| Contenido | Estado |
|---|---|
| Flujo de solicitudes por Telegram, con el agente (`flujos/solicitudes.json`) | Hecho |
| Flujo para ver la bitácora del agente (`flujos/bitacora.json`) | Hecho |
| Flujos programados de recordatorios: cita 24 horas antes (`flujos/recordatorio-de-cita.json`) y vacuna 7 días antes (`flujos/aviso-de-vacuna.json`) | Hecho ([cómo funcionan](#recordatorios-e-indicadores)) |
| Reporte de indicadores (`flujos/indicadores.json`) | Hecho ([la página](#la-página-de-indicadores)) |
| Pruebas automáticas | 266, con un n8n 2.4.6 y una base desechables ([detalle](#pruebas)) |
| Prueba con el bot real | Comandos de la fase 4: hecha ([evidencias](evidencias/prueba-con-el-bot.md)). Agente con el modelo real: hecha ([evidencias](../agente/evidencias/prueba-con-el-bot.md)). Recordatorios: hecha ([evidencias](evidencias/prueba-de-recordatorios.md)) |

## Ruta rápida

Requisitos: n8n 2.4.6 en ejecución (`docker compose up -d` desde la raíz), las [tres credenciales](#credenciales) creadas en n8n con su nombre exacto y la base con la [migración de la fase 5](../datos/README.md#migraciones) aplicada. Los comandos se ejecutan desde la raíz del repositorio.

1. Importar el flujo. Queda inactivo:

   ```bash
   docker compose exec n8n n8n import:workflow --input=/flujos/solicitudes.json
   ```

2. Abrir el túnel. n8n se reinicia con la dirección pública ([scripts/README.md](../scripts/README.md)):

   ```bash
   scripts/tunel.sh iniciar
   ```

3. En n8n (<http://localhost:5678>), abrir **Clínica Patitas · Solicitudes por Telegram** y publicarlo con el botón **Publish**. En ese momento n8n registra su webhook en Telegram.
4. Escribirle al bot desde Telegram: `/start`.
5. Al terminar, despublicar el flujo y cerrar el túnel con `scripts/tunel.sh apagar`.

Para comprobar el flujo sin Telegram, sin Supabase y sin el modelo real:

```bash
cd automatizacion && npm install && npm test
```

## Qué hace el flujo

```mermaid
flowchart TD
    T(["Mensaje de Telegram"]) --> I["Interpretar el mensaje"]
    I --> S{"¿Cómo se atiende?"}
    S -- "texto de un chat privado" --> D[("Identificar al dueño")]
    S -- "no es texto" --> R(["Responder"])
    S -- "grupo o canal" --> X(("Fin, sin respuesta"))
    D --> G[("Registrar la solicitud")]
    G --> Y{"¿Quién atiende?"}
    Y -- "comando, documento o chat sin vincular" --> W["Redactar la respuesta"]
    Y -- "palabra de urgencia" --> J["Decidir la atención"]
    Y -- "texto libre de un dueño vinculado" --> K[("Consultar el contexto")]
    K --> L["Preparar la consulta"]
    L --> N["Agente"]
    M["Modelo Gemini"] -.- N
    H["Cinco herramientas"] -.- N
    N -- "respondió o falló" --> J
    J --> B[("Registrar la decisión")]
    B --> U["Preparar la respuesta"]
    U --> R
    B --> V["Preparar los avisos"]
    V --> Z(["Avisar al personal"])
    W --> Q{"¿Hay que agendar una cita?"}
    Q -- "no" --> R
    Q -- "sí" --> A[("Agendar la cita")]
    A -- "agendada" --> C["Confirmar la cita"]
    A -. "la base la rechaza o falla" .-> E["Explicar el rechazo"]
    C --> R
    E --> R
    I & D & G & W & C & E & K & L & J & B & U -. "fallo inesperado" .-> P["Disculparse"]
    P --> R
```

Las flechas punteadas son las salidas de error; las líneas punteadas sin flecha, lo que el agente usa. Todo camino de un chat privado termina en **Responder**, el nodo que envía la respuesta: una sola por mensaje. **Avisar al personal** solo escribe a los chats registrados en `personal_clinica`, y solo cuando la solicitud se escaló. Si quien escribió está registrado además como personal, recibe las dos cosas: su respuesta y el aviso.

| Nodo | Tipo en n8n | Qué hace |
|---|---|---|
| Mensaje de Telegram | Telegram Trigger 1.2 | Recibe cada mensaje que le escriben al bot |
| Interpretar el mensaje | Code 2 | Decide qué es el mensaje y revisa la forma de los datos. De un mensaje sin texto lee el pie, solo para la regla de urgencia. No consulta la base |
| ¿Cómo se atiende? | Switch 3.2 | Separa el texto de un chat privado, lo que no es texto y lo que no se atiende |
| Identificar al dueño | Postgres 2.6 | Busca al dueño por su chat y, si el mensaje es su documento, vincula el chat |
| Registrar la solicitud | Postgres 2.6 | Guarda el mensaje en `solicitudes`; la base le asigna el radicado |
| ¿Quién atiende? | Switch 3.2 | Envía la urgencia al código, el texto libre de un dueño vinculado al agente y todo lo demás a la respuesta fija |
| Redactar la respuesta | Code 2 | Escribe la respuesta o deja lista la cita. Busca la mascota solo entre las del dueño |
| ¿Hay que agendar una cita? | If 2.2 | Sigue hacia la base solo con una cita completa de una mascota propia |
| Agendar la cita | Postgres 2.6 | Llama a `agendar_cita` y anota la cita en la solicitud, en una sola sentencia |
| Confirmar la cita | Code 2 | Escribe la confirmación |
| Explicar el rechazo | Code 2 | Regla de la clínica: el mensaje de la base. Otro fallo: una disculpa |
| Disculparse | Code 2 | Escribe la disculpa para un fallo inesperado |
| Responder | Telegram 1.2 | Envía la respuesta al chat |
| Consultar el contexto | Postgres 2.6 | Lee la fecha de la clínica, el nombre del dueño y sus mascotas, para el modelo |
| Preparar la consulta | Code 2 | Escribe lo que recibe el modelo, con el mensaje del dueño marcado como dato |
| Agente | AI Agent 3.1 | Llama al modelo y a las herramientas, hasta seis vueltas, y entrega la salida y los pasos que dio |
| Modelo Gemini | Google Gemini Chat Model 1 | El modelo de lenguaje del agente. Su identificador sale de `agente/configuracion.json` |
| `consultar_disponibilidad`, `agendar_cita`, `consultar_preguntas_frecuentes`, `consultar_vacunas`, `escalar_a_persona` | Postgres Tool 2.6 | Las cinco herramientas del agente ([agente/herramientas.md](../agente/herramientas.md)) |
| Decidir la atención | Code 2 | Valida la salida del agente y decide la respuesta, si se escala y qué queda en la bitácora. También atiende la urgencia, sin modelo |
| Registrar la decisión | Postgres 2.6 | Clasifica la solicitud y anota la bitácora, en una sola sentencia. Devuelve la cita de la solicitud, leída de la base, y los chats del personal si se escaló |
| Preparar la respuesta | Code 2 | Entrega la respuesta a **Responder**. Si la solicitud quedó con una cita, le añade la confirmación |
| Preparar los avisos | Code 2 | Un mensaje por cada chat del personal, solo si la solicitud se escaló. Nombra la cita si la solicitud quedó con una |
| Avisar al personal | Telegram 1.2 | Envía los avisos. Si uno no se puede entregar, sigue con los demás |

## Mensajes que entiende el bot

Solo atiende chats privados y mensajes de texto. De una foto, un video o un archivo lee únicamente el pie, y solo para la regla de urgencia.

| Mensaje | Qué hace el bot |
|---|---|
| Cualquier texto con una palabra de urgencia, también dentro de `/cita`, desde un chat sin vincular o en el pie de una foto, un video o un archivo | Responde que llame a la clínica o lleve a su mascota de inmediato, no agenda nada y avisa al personal ([regla](#la-regla-de-urgencia)) |
| Cualquier otro texto desde un chat sin vincular | Pide el documento del dueño |
| Un número de 5 a 15 dígitos, solo o con su etiqueta: `90000012`, `90.000.012`, `CC 90000012`, `Mi cédula es 90000012` | Lo toma como documento ([regla](#cuándo-un-mensaje-es-un-documento)): vincula el chat y saluda al dueño por su nombre |
| `/start` o `/ayuda` | Muestra el comando de la cita con un ejemplo y las mascotas del dueño |
| `/cita <mascota> <AAAA-MM-DD> <HH:MM> <motivo>` | Agenda la cita y la confirma, o explica qué dato está mal |
| Cualquier otro texto de un dueño vinculado | Lo atiende el agente: responde preguntas frecuentes, vacunas y disponibilidad, agenda una cita si el mensaje trae todos los datos y pasa a una persona lo que no debe resolver ([agente/README.md](../agente/README.md)) |
| Foto, sticker, nota de voz u otro mensaje sin texto, cuando su pie no trae una palabra de urgencia | Avisa que solo lee texto. No se registra |

Todo mensaje de texto queda en `solicitudes` con `canal = 'telegram'`, y su respuesta lleva el radicado. Lo mismo vale para la foto, el video o el archivo cuyo pie nombra una urgencia: el texto que se guarda es el pie. `<mascota>` es el nombre, sin importar mayúsculas, o el identificador (`M-012`) de una mascota de quien escribe.

### Respuestas de ejemplo

Los textos son los que envía el flujo; las pruebas los comprueban letra por letra. Los números de radicado y de cita los asigna la base. El ejemplo es Natalia Vargas, dueña de Tom en los datos de prueba.

**Primer mensaje desde un chat sin vincular**

```text
Para atenderle necesito saber quién escribe. Envíe el número de documento del dueño registrado en la clínica, solo con números, sin puntos ni espacios.

Número de radicado: SOL-0001
```

**Documento de un dueño registrado:** `90000012`

```text
Hola, Natalia Vargas. Este chat quedó vinculado a su registro en la clínica.

Para pedir una cita envíe:
/cita <mascota> <AAAA-MM-DD> <HH:MM> <motivo>
Ejemplo: /cita Tom 2027-01-18 10:00 Control general

La mascota se escribe con su nombre o su identificador. También puede escribir su consulta con sus palabras: la atiende el asistente automático de la clínica, que la pasa a una persona cuando hace falta. Ante una urgencia, llame a la clínica o acuda de inmediato.

Sus mascotas registradas: Tom (M-012).

Número de radicado: SOL-0002
```

**Cita válida:** `/cita tom 2027-01-18 10:00 Control general`

```text
Su cita quedó agendada.

Número de radicado: SOL-0003
Cita: C-0040
Mascota: Tom (M-012)
Fecha: 2027-01-18
Hora: 10:00
Veterinario: Dra. Lucía Benítez
```

**Dato inválido:** `/cita Tom 2027-02-30 25:00 Control general`

```text
No pude agendar la cita:
- La fecha «2027-02-30» no es válida. Escríbala como AAAA-MM-DD y revise que el día exista.
- La hora «25:00» no es válida. Escríbala como HH:MM, en formato de 24 horas.

Formato: /cita <mascota> <AAAA-MM-DD> <HH:MM> <motivo>
Ejemplo: /cita Tom 2027-01-18 10:00 Control general

Número de radicado: SOL-0004
```

**Horario sin veterinario libre**

```text
No hay veterinario disponible el 2027-01-18 a las 10:00. Consulte la disponibilidad y elija otro horario.

Su solicitud quedó registrada sin cita.
Número de radicado: SOL-0005
```

**Urgencia:** `Mi perro se comió un veneno para ratas`

```text
Su mensaje describe una posible urgencia. Llame a la clínica o lleve a su mascota de inmediato; no espere una respuesta por este medio.

No se agendó ninguna cita con este mensaje. Su solicitud quedó marcada como urgente para el personal de la clínica.

Número de radicado: SOL-0006
```

**Texto libre que responde el agente:** `¿Cuánto cuesta la consulta general?`. El texto lo redacta el modelo con lo que devuelve su herramienta, así que puede variar; el flujo le añade el radicado.

```text
La consulta general cuesta $60.000.

Número de radicado: SOL-0007
```

<details>
<summary>Las demás respuestas</summary>

| Caso | Respuesta (antes del radicado) |
|---|---|
| Documento desconocido, o de un dueño que ya tiene otro chat | `No fue posible vincular este chat con ese documento. Revise el número y envíelo de nuevo, solo con números. Si el problema continúa, comuníquese con la clínica.` |
| Un chat ya vinculado envía un documento | `Este chat ya está vinculado a un dueño de la clínica y no se puede cambiar desde aquí. Envíe /ayuda para ver cómo pedir una cita.` |
| Mascota de otro dueño o inexistente | `No pude agendar la cita:`<br>`- No encontré a «Mía» entre sus mascotas. Sus mascotas registradas: Tom (M-012).` y el formato |
| Dos mascotas propias con el mismo nombre | `- Tiene más de una mascota llamada «Luna». Escriba su identificador: M-001 o M-040.` |
| Faltan datos en `/cita` | `- Faltan datos. Se necesitan la mascota, la fecha, la hora y el motivo.` |
| Motivo muy corto o muy largo | `- El motivo debe tener entre 3 y 200 caracteres; el suyo tiene 2.` |
| Domingo | `El 2027-01-17 es domingo y la clínica no atiende. Elija un día de lunes a sábado.` y `Su solicitud quedó registrada sin cita.` |
| El agente escala con su propia respuesta: una cancelación, datos de otro dueño, un tema ajeno | La respuesta del agente y, aparte, `Una persona de la clínica le dará seguimiento por este medio.` |
| El agente no pudo responder, su salida no es válida o su confianza es menor que 0.7 | `Recibimos su mensaje. Una persona de la clínica le dará seguimiento por este medio.` |
| La respuesta del agente nombraba un medicamento o una dosis | `Por este medio no podemos dar diagnósticos ni indicar medicamentos o dosis: un veterinario debe revisar a su mascota. Una persona de la clínica le dará seguimiento por este medio.` |
| Mensaje sin texto (sin radicado) | `Por ahora solo puedo leer mensajes de texto. Escriba su solicitud o envíe /ayuda para ver cómo pedir una cita.` |
| Fallo inesperado | `Lo sentimos, no pudimos procesar su mensaje en este momento. Intente de nuevo en unos minutos o comuníquese con la clínica.` |

</details>

## Validaciones y errores

Cada dato se revisa en un solo lugar. El flujo revisa la forma; la base decide todo lo que es una regla de la clínica.

| Dato | Lo revisa | Regla |
|---|---|---|
| Chat | Flujo | Solo chats privados. Un grupo o un canal no recibe respuesta |
| Documento | Flujo y base | El mensaje es un solo número de 5 a 15 dígitos ([regla](#cuándo-un-mensaje-es-un-documento)). La base vincula solo si ese dueño existe y no tiene chat, y si el chat no es de otro dueño |
| Mascota | Flujo | Nombre exacto, sin importar mayúsculas, o identificador, entre las mascotas del dueño del chat |
| Fecha | Flujo | `AAAA-MM-DD` y un día que exista en el calendario |
| Hora | Flujo | `HH:MM` en formato de 24 horas |
| Motivo | Flujo | De 3 a 200 caracteres |
| Fecha pasada, domingo, horario de atención, bloques de 30 minutos | Base (`agendar_cita`) | El mensaje de la base se muestra tal cual |
| Cupo: la mascota ya tiene cita, o no queda veterinario libre | Base (`agendar_cita`) | El mensaje de la base se muestra tal cual |

### Cuándo un mensaje es un documento

El mensaje completo debe ser un solo número, con o sin etiquetas delante:

- **El número.** Dígitos y, entre ellos, puntos, espacios o guiones. Sin los separadores debe tener de 5 a 15 dígitos.
- **Las etiquetas.** Antes del número solo pueden ir estas palabras, en mayúsculas o minúsculas: `mi`, `el`, `es`, `de`, `número`, `numero`, `no.`, `nro.`, `cc`, `c.c.`, `cédula`, `cedula`, `documento`, `doc`, `identificación`, `identificacion`, y los signos `#` y `:`.

Para vincular el chat se usan solo los dígitos. Un mensaje así se atiende igual que el número escrito solo, con el chat vinculado o sin vincular, y se guarda con el texto fijo.

| Mensaje | ¿Es un documento? |
|---|---|
| `90000012`, `90.000.012`, `9000 0012`, `90-000-012` | Sí |
| `CC 90000012`, `C.C. 90.000.012`, `Documento No. 90000012`, `Mi cédula es 90000012` | Sí |
| `90000012 es mi documento`, `Mi cédula es 90000012.`, `Hola, mi cédula es 90000012` | No. Hay texto después del número o palabras que no son etiquetas: se guarda como se escribió |
| `Llamar al 3001234567`, `Tengo 2 perros y 15000 pesos` | No. Se guarda como se escribió |
| `/cita Luna 2026-12-21 10:00 Control` | No. Es el comando de la cita |

### La regla de urgencia

Se aplica a todo mensaje de texto de un chat privado, antes que cualquier otra regla: antes de leer un documento, de interpretar `/cita` y de llamar al agente. Se aplica también al pie de un mensaje sin texto: una foto, un video o un archivo.

- **Qué busca.** Ocho raíces, sin importar mayúsculas ni tildes: `convuls`, `venen`, `intoxic`, `sangr` y `hemorrag`, que son las del diseño, y `convulc`, `emorrag` y `toxic`, que encuentran «convulción» y «emorragia», escritas con una falta de ortografía, y «tóxico». Son raíces y no frases: «veneno», «envenenado» y «envenenamiento» la activan por igual.
- **En un pie.** La foto, el video o el archivo cuyo pie trae una de las raíces se atiende como urgencia, y el texto que se guarda es el pie. Sin una raíz en el pie, el mensaje se atiende como cualquier otro mensaje sin texto: el bot avisa que solo lee texto y no se registra nada.
- **Qué hace.** Guarda la solicitud con `intencion = 'urgencia'`, `prioridad = 'alta'`, `es_urgencia = true` y `escalada = true`, deja una fila en la bitácora, responde que llame o vaya a la clínica y avisa al personal.
- **Qué no hace.** No llama al modelo y no agenda ninguna cita, aunque el mensaje sea un `/cita` completo.

Se prefiere una falsa alarma a pasar por alto una urgencia: «Max ya no sangra», «¿Qué plantas son venenosas para los gatos?» y «¿El chocolate es tóxico para los perros?» también la activan. La respuesta no trae un teléfono porque los datos de prueba no tienen uno de la clínica.

### Qué pasa cuando algo falla


| Qué falla | Qué recibe quien escribió | Qué queda en la base |
|---|---|---|
| Un dato de `/cita` no tiene la forma esperada | Qué está mal, el formato y un ejemplo | La solicitud, sin cita |
| La base rechaza la cita por una regla de la clínica | El mensaje de la base y el radicado | La solicitud, sin cita |
| `agendar_cita` falla por otra causa | La disculpa y el radicado | La solicitud, sin cita |
| La base no responde o rechaza guardar la solicitud | La disculpa | Ninguna solicitud |
| Un nodo de código falla | La disculpa | Lo guardado hasta ese punto |
| El modelo falla, no responde, agota sus seis vueltas o devuelve algo que no cumple el esquema | Que una persona le dará seguimiento, y el radicado | La solicitud, escalada, con su fila en la bitácora |
| Una herramienta del agente falla | Que una persona le dará seguimiento, y el radicado | La solicitud, escalada, con su fila en la bitácora |
| El agente agenda una cita y después falla, o su respuesta no se puede mostrar | Lo mismo que en ese caso sin cita y, a continuación, la confirmación de la cita | La solicitud con su cita, escalada. La bitácora nombra `agendar_cita` entre las herramientas |
| El modelo devuelve una respuesta en blanco | Que una persona le dará seguimiento, y el radicado | La solicitud, escalada, con su fila en la bitácora |
| La base rechaza una cita que pidió el agente | Lo que explique el agente con el mensaje de la base | La solicitud, sin cita |
| No se puede guardar la decisión | La disculpa, también si el agente ya había agendado una cita ([limitación](#limitaciones-conocidas)) | La solicitud, sin clasificar, con la cita si se agendó |
| Un aviso al personal no se puede entregar | Su respuesta, sin cambios | La solicitud, escalada. Los demás avisos se envían |

La disculpa y el aviso de seguimiento nunca llevan detalles técnicos. Agendar la cita y anotarla en la solicitud es una sola sentencia: las dos cosas quedan hechas o ninguna.

La cita que agenda el agente se confirma con lo que dice la base, no con lo que escribe el modelo: `Registrar la decisión` devuelve la cita de la solicitud y `Preparar la respuesta` añade las mismas líneas del comando `/cita`, que salen de `codigo/confirmacion.js` ([agente/README.md](../agente/README.md#la-cita-se-confirma-siempre)).

Telegram rechaza entero un mensaje de más de 4096 caracteres. El aviso al personal recorta el nombre del dueño, el motivo y el mensaje, y marca el recorte con `…`. La respuesta del agente tiene como máximo 1200 caracteres, y con la confirmación de la cita queda lejos de ese límite.

<details>
<summary>Cómo reconoce el flujo un rechazo de la base</summary>

El nodo de Postgres de n8n 2.4.6 entrega el mensaje del error, pero no su código (`P0001`). Por eso `codigo/explicar-rechazo.js` tiene la lista de los ocho mensajes con que `agendar_cita` rechaza una cita, y solo muestra un mensaje de la base cuando coincide completo con uno de ellos. Cualquier otro error recibe la disculpa.

Una prueba compara esa lista con `datos/esquema.sql` y falla si dejan de coincidir. Al añadir una regla a `agendar_cita`, hay que añadir su mensaje a la lista.

</details>

## Recordatorios e indicadores

Tres flujos más, cada uno en su archivo. Ninguno usa el modelo de lenguaje: las fechas y los conteos los calcula la base, con el reloj de la clínica (`ahora()` y `hoy()`).

| Flujo en n8n | Archivo | Cuándo se ejecuta | Qué hace |
|---|---|---|---|
| **Clínica Patitas · Recordatorio de cita** | `flujos/recordatorio-de-cita.json` | Cada hora | Le escribe al dueño de cada cita programada que empieza dentro de las próximas 24 horas |
| **Clínica Patitas · Aviso de vacuna** | `flujos/aviso-de-vacuna.json` | Cada día a las 8:00 de la clínica | Le escribe al dueño de cada dosis que toca entre hoy y dentro de 7 días |
| **Clínica Patitas · Indicadores** | `flujos/indicadores.json` | Cuando alguien abre su dirección | Responde una página con los cuatro indicadores del caso |

### Ponerlos en marcha

Requisitos: las credenciales `Telegram account` y `Supabase Patitas` creadas en n8n ([Credenciales](#credenciales)). No necesitan ninguna migración: usan la tabla `recordatorios` y la vista `v_proximas_dosis` que ya trae `datos/esquema.sql`. Desde la raíz del repositorio:

1. Importar los tres flujos. Quedan inactivos:

   ```bash
   docker compose exec n8n n8n import:workflow --input=/flujos/recordatorio-de-cita.json
   docker compose exec n8n n8n import:workflow --input=/flujos/aviso-de-vacuna.json
   docker compose exec n8n n8n import:workflow --input=/flujos/indicadores.json
   ```

2. Abrir cada flujo en n8n y revisar que los nodos de Postgres muestran `Supabase Patitas` y los de Telegram, `Telegram account`.
3. Para una demostración, ejecutarlos a mano ([cómo](#ejecutarlos-a-mano-en-una-demostración)).
4. Para que trabajen solos, publicarlos con **Publish**. Los dos de recordatorios corren entonces a su hora y el de indicadores atiende su dirección.

Los flujos de recordatorios no necesitan el túnel: es n8n el que llama a Telegram para enviar, y no al revés. El túnel solo hace falta para abrir la página de indicadores desde otro equipo.

### Cómo funcionan los recordatorios

Los dos flujos tienen la misma forma. El nombre de cada nodo va primero en el flujo de cita y después en el de vacuna.

| Nodo | Tipo en n8n | Qué hace |
|---|---|---|
| Cada hora · Cada día a las 8 | Schedule Trigger 1.3 | Arranca el flujo a su hora, mientras esté publicado. El de vacuna fija la zona `America/Bogota` en el propio flujo |
| Ejecutar a mano | Manual Trigger 1 | Arranca el flujo en el momento, para una demostración o una prueba. Hace lo mismo que el disparador programado |
| Registrar los recordatorios · Registrar los avisos | Postgres 2.6 | Registra en `recordatorios` lo que toca avisar y devuelve lo que falta por enviar, en una sola sentencia |
| Redactar los recordatorios · Redactar los avisos | Code 2 | Escribe un mensaje por cada recordatorio pendiente. Si no hay ninguno, no entrega nada y el flujo termina |
| Enviar el recordatorio · Enviar el aviso | Telegram 1.2 | Envía cada mensaje. Lo que Telegram rechaza sale por la salida de error, que no va a ningún nodo |
| Marcar como enviado | Postgres 2.6 | Anota `enviado_en` en cada recordatorio que Telegram aceptó |

Las reglas, y dónde se cumple cada una:

| Regla | Cómo se cumple |
|---|---|
| Solo citas en estado `programada` que empiezan dentro de las próximas 24 horas | La consulta compara `fecha + hora` de la cita con `ahora()`. Una cita cancelada, atendida, con inasistencia o que ya empezó no entra |
| Solo dosis que tocan entre hoy y dentro de 7 días | La consulta lee `proxima_dosis` de la vista `v_proximas_dosis` y la compara con `hoy()`. Una dosis vencida no entra. Ninguna fecha se calcula en n8n |
| Solo dueños que ya le escribieron al bot | La consulta exige `telegram_chat_id`. Sin chat no se registra nada |
| Un recordatorio no se repite | Cada uno es una fila de `recordatorios`, que se inserta con `on conflict do nothing` sobre las claves únicas de la tabla: una por cita, y una por mascota, vacuna y fecha de la dosis |
| Solo se envía lo pendiente | La consulta devuelve las filas con `enviado_en` vacío. Ejecutar el flujo otra vez, sin nada nuevo, no envía nada |
| Un envío que falla se reintenta | `enviado_en` se anota solo después de que Telegram acepta el mensaje. Si lo rechaza, la fila queda pendiente y la ejecución siguiente la envía, mientras la cita no haya empezado y la fecha de la dosis no haya pasado |

Los dos mensajes, tal como los envía cada flujo. Las pruebas los comprueban letra por letra.

**Recordatorio de cita**

```text
Le recordamos la cita de su mascota en la Clínica Veterinaria Patitas.

Cita: C-0040
Mascota: Tom (M-012)
Fecha: 2027-01-18
Hora: 10:00
Veterinario: Dra. Lucía Benítez

Si no puede asistir, escriba por este chat y una persona de la clínica le dará seguimiento.
```

**Aviso de vacuna**

```text
Aviso de vacunación de la Clínica Veterinaria Patitas.

Mascota: Tom (M-012)
Vacuna: triple felina
Fecha de la próxima dosis: 2027-01-25

Para pedir la cita, escriba por este chat.
```

Las vacunas se nombran `múltiple`, `rabia` y `triple felina`. Los mensajes van en modo HTML con `&`, `<` y `>` escapados, igual que las respuestas del bot.

### La página de indicadores

Con el flujo publicado, la página está en la ruta `/webhook/indicadores` de n8n:

| Desde | Dirección |
|---|---|
| El equipo donde corre n8n | <http://localhost:5678/webhook/indicadores> |
| Otro equipo, con el túnel abierto | `https://<dirección-del-túnel>/webhook/indicadores` |

Muestra los cuatro indicadores y la hora de la clínica en que se generó. Las fórmulas y un conteo hecho a mano están en [datos/README.md](../datos/README.md#indicadores).

| Nodo | Tipo en n8n | Qué hace |
|---|---|---|
| Pedir el reporte | Webhook 2.1 | Atiende `GET /webhook/indicadores`. No lee nada de la petición |
| Hora de la clínica | Postgres 2.6 | Lee de la base la hora en que se genera el reporte |
| Citas por semana, Porcentaje de inasistencia, Vacunas al día y vencidas, Recordatorios enviados | Postgres 2.6 | Una consulta de `datos/indicadores.sql` cada uno, sin cambios. Se ejecutan una sola vez y en fila |
| Armar la página | Code 2 | Escribe el HTML con lo que entregó cada consulta. No calcula nada |
| Responder con la página | Respond to Webhook 1.5 | Devuelve la página como `text/html` |

- **Solo conteos.** Las consultas no leen la tabla de dueños y la página no muestra nombres, documentos, teléfonos ni direcciones.
- **Todo escapado.** Cada valor que se imprime pasa por la misma función que escapa las respuestas del bot.
- **Sin dividir por cero.** Sin citas atendidas ni inasistencias, la consulta deja el porcentaje vacío y la página escribe `sin datos`. Lo mismo escribe una tabla sin filas.

### Ejecutarlos a mano en una demostración

**Recordatorios.** Antes de ejecutar, debe haber algo que avisar a un dueño con el chat vinculado:

| Flujo | Qué necesita | Cómo dejarlo listo |
|---|---|---|
| Aviso de vacuna | Una dosis que toque entre hoy y dentro de 7 días | [`datos/preparar-demostracion.sql`](../datos/preparar-demostracion.sql) deja el refuerzo de una mascota de la dueña de la demostración a 7 días y borra sus recordatorios anteriores |
| Recordatorio de cita | Una cita programada que empiece dentro de las próximas 24 horas | Agendarla por el bot con `/cita`, para mañana a una hora anterior a la actual |

1. Abrir en n8n **Clínica Patitas · Aviso de vacuna** o **Clínica Patitas · Recordatorio de cita**.
2. Oprimir **Execute workflow**. El flujo tiene dos disparadores: si n8n pregunta desde cuál ejecutar, elegir **Ejecutar a mano**. Los dos hacen lo mismo.
3. Qué debe verse: el nodo que envía muestra un elemento por mensaje, el chat de Telegram recibe el mensaje y **Marcar como enviado** devuelve el recordatorio.
4. Oprimir **Execute workflow** otra vez. El nodo que redacta no entrega nada y no llega ningún mensaje: el recordatorio ya estaba enviado.

Para ver lo que quedó guardado, en el editor de SQL de Supabase:

```sql
select tipo, id_cita, id_mascota, vacuna, fecha_objetivo, enviado_en
  from recordatorios
 order by id desc
 limit 10;
```

**Indicadores.** Con el flujo publicado, abrir la [dirección de la página](#la-página-de-indicadores) en el navegador. Sin publicarlo: oprimir **Execute workflow**, que deja a n8n esperando una petición, y abrir <http://localhost:5678/webhook-test/indicadores>.

## Datos personales

- El bot solo muestra el nombre de quien escribe y los nombres de sus propias mascotas. Las consultas no leen el teléfono ni la dirección de nadie.
- El mensaje que el flujo reconoce como documento ([regla](#cuándo-un-mensaje-es-un-documento)) no guarda el número: se registra con el texto fijo `Envío del documento para vincular el chat.`
- Un documento escrito dentro de una frase que no cumple esa regla, como `90000012 es mi documento`, sí queda en la solicitud, tal como se escribió ([limitación](#limitaciones-conocidas)).
- La respuesta es la misma si un documento no existe o si su dueño ya tiene otro chat, para no revelar qué documentos están registrados.
- Las consultas reciben los datos como parámetros, nunca dentro del texto de la consulta.
- Las respuestas y los avisos se envían en modo HTML con `&`, `<` y `>` escapados: nada de lo que escribe el dueño o el modelo se interpreta como formato.
- El modelo recibe la fecha de la clínica, el nombre del dueño, el nombre y la especie de sus mascotas y el mensaje. El documento, el teléfono y la dirección no salen de la base.
- Las herramientas del agente trabajan con el dueño que fija el flujo: el modelo no puede leer ni cambiar datos de otro dueño ([agente/herramientas.md](../agente/herramientas.md#tres-reglas-que-cumplen-todas)).
- El aviso al personal lleva el radicado, la cita si la solicitud quedó con una, el nombre del dueño si se conoce, el motivo y el mensaje. No lleva documento, teléfono ni dirección.

## Credenciales

Los archivos de los flujos no contienen ningún token, clave, contraseña ni cadena de conexión. Nombran tres credenciales, que deben existir en n8n **antes de importar**, con el nombre exacto:

| Nombre | Tipo en n8n | La usan | Cómo se crea |
|---|---|---|---|
| `Telegram account` | Telegram API | Mensaje de Telegram, Responder, Avisar al personal | [Guía de configuración, «Bot de Telegram»](../docs/configuracion-manual.md#bot-de-telegram) |
| `Supabase Patitas` | Postgres | Los cinco nodos de Postgres, las cinco herramientas del agente y el flujo de la bitácora | [Guía de configuración, «Credencial de Postgres en n8n»](../docs/configuracion-manual.md#credencial-de-postgres-en-n8n) |
| `Google Gemini(PaLM) Api account` | Google Gemini(PaLM) Api | Modelo Gemini | [Guía de configuración, «Clave del modelo de lenguaje»](../docs/configuracion-manual.md#clave-del-modelo-de-lenguaje) |

Al importar, n8n enlaza cada credencial por su nombre y su tipo. El identificador de `Supabase Patitas` y el de `Google Gemini(PaLM) Api account` en los archivos (`pendiente-crear-en-n8n`) son un marcador: n8n los cambia por los de las credenciales reales.

`Google Gemini(PaLM) Api account` es el nombre que n8n le pone a una credencial de Google Gemini al crearla. Si la del n8n que se usa tiene otro nombre, hay que cambiárselo o elegirla en el nodo **Modelo Gemini** después de importar.

## Importar y activar

1. Comprobar que las tres credenciales existen en n8n y que la base tiene la [migración de la fase 5](../datos/README.md#migraciones).
2. Importar con el comando de la [ruta rápida](#ruta-rápida). La carpeta `flujos/` está montada dentro del contenedor de n8n en `/flujos`.
3. Abrir el flujo y revisar las credenciales: los cinco nodos de Postgres y las cinco herramientas del agente muestran `Supabase Patitas`; los tres nodos de Telegram, `Telegram account`; y **Modelo Gemini**, `Google Gemini(PaLM) Api account`. Si alguno aparece sin credencial, elegirla en el nodo y guardar.
4. Abrir el túnel con `scripts/tunel.sh iniciar`. Telegram solo entrega mensajes a una dirección HTTPS pública.
5. Publicar el flujo con **Publish**.
6. Registrar el chat de quien recibirá los avisos de las solicitudes escaladas ([datos/README.md](../datos/README.md#personal-de-la-clínica)).

El flujo de la bitácora se importa aparte y no se publica: se ejecuta a mano con **Execute workflow** ([agente/README.md](../agente/README.md#bitácora)).

```bash
docker compose exec n8n n8n import:workflow --input=/flujos/bitacora.json
```

Lo que conviene saber:

- **Sin la migración, el agente no funciona.** Si la base no tiene la tabla `personal_clinica` ni la función `agendar_cita_de_solicitud`, guardar la decisión falla y quien escribe recibe la disculpa.
- **Un bot, un webhook.** Telegram entrega los mensajes de un bot a una sola dirección. Si otro flujo activo usa la credencial `Telegram account`, el último que se activa se queda con los mensajes. Mientras se prueba este flujo, los demás flujos de ese bot deben estar despublicados.
- **Cada arranque del túnel cambia la dirección.** Al reiniciarse, n8n vuelve a registrar el webhook de los flujos publicados; no hay que publicar de nuevo.
- **Antes de cerrar el túnel, despublicar el flujo.** Sin túnel, n8n intentaría registrar en Telegram la dirección local, que Telegram no acepta.
- **Importar de nuevo crea otro flujo.** El archivo no lleva identificador, así que n8n no reemplaza el anterior. Antes de importar una versión nueva, despublicar y archivar la anterior. Para reemplazarlo en su lugar, importar una copia del archivo con el campo `id` del flujo ya importado, que se ve con `docker compose exec n8n n8n list:workflow`: n8n conserva el flujo y vuelve a enlazar las credenciales por su nombre.
- **Si `/flujos` aparece vacío dentro del contenedor,** el montaje quedó desactualizado porque la carpeta se volvió a crear con n8n en ejecución. Se corrige con `docker compose restart n8n`.
- **El secreto del webhook no está en el repositorio.** n8n lo arma con el identificador que le asigna al flujo al importarlo, y rechaza con un 403 los mensajes que no lo traen.

## Probar con el bot

La prueba hecha con el bot real, con sus capturas, está en [evidencias/prueba-con-el-bot.md](evidencias/prueba-con-el-bot.md).

Con el flujo publicado y el túnel abierto. Los documentos de prueba son `90000001` a `90000030`; los que van de `90000006` a `90000011` tienen dos mascotas.

- [ ] `/start` desde un chat sin vincular: pide el documento y da un radicado.
- [ ] `99999999`: responde que no fue posible vincular.
- [ ] `90000011`: saluda a Felipe Moreno y lista a Lola (M-011) y Pipo (M-036).
- [ ] `/cita Lola 2027-02-30 25:00 Control`: dice qué está mal en la fecha y la hora y muestra el formato.
- [ ] `/cita Luna <fecha> 10:00 Control general`: Luna es de otro dueño; responde que no la encontró entre sus mascotas.
- [ ] `/cita Lola <fecha> 10:00 Control general`, con un día hábil futuro: confirma con radicado, cita, mascota, fecha, hora y veterinario.
- [ ] El mismo mensaje otra vez: `La mascota M-011 ya tiene una cita…`.
- [ ] `/cita Pipo <fecha> 10:00 Vacuna`: la agenda con el otro veterinario.
- [ ] Horario lleno: con los dos veterinarios ocupados, otra mascota recibe `No hay veterinario disponible…`. Un dueño de los datos de prueba tiene dos mascotas como máximo, así que hace falta un segundo chat vinculado a otro dueño. Con un solo chat: antes de pedir la cita de Pipo, agendar en ese horario la de una mascota de otro dueño con el servidor MCP (herramienta `agendar_cita`); el rechazo aparece entonces al pedir la de Pipo.
- [ ] `/cita Lola <un domingo> 10:00 Control general`: responde con el mensaje de la base sobre el domingo.
- [ ] Un sticker: avisa que solo lee texto.
- [ ] `Mi perro se comió un veneno para ratas`: responde que llame o vaya a la clínica, no agenda nada y el chat registrado como personal recibe el aviso.
- [ ] `¿Cuánto cuesta la consulta general?`: responde el agente con el precio.

Los demás mensajes para el agente están en la [lista de agente/README.md](../agente/README.md#probar-con-el-modelo-real).

Comprobar en Supabase (SQL Editor) lo que quedó guardado:

```sql
select radicado, dueno_id, texto, intencion, prioridad, es_urgencia, escalada, id_cita, creado_en
  from solicitudes
 order by creado_en desc
 limit 10;
```

Para repetir la prueba desde el principio, desvincular el chat:

```sql
update duenos set telegram_chat_id = null where documento = '90000011';
```

## Pruebas

```bash
cd automatizacion
npm install   # solo la primera vez
npm test
```

Necesitan Node.js 20.10 o superior, Docker y las imágenes `postgres:15-alpine` y `n8nio/n8n:2.4.6`, que no se descargan solas. Levantan una base desechable con `datos/esquema.sql` y `datos/datos-de-prueba.sql`, y un n8n desechable de la misma versión del proyecto. No tocan Supabase, el n8n del proyecto, Telegram ni un modelo de lenguaje real, y borran sus contenedores al terminar. Son 266 pruebas y tardan cerca de minuto y medio.

Dentro del n8n desechable, Telegram y el modelo son de mentira: `pruebas/telegram-de-mentira.mjs` anota lo que el flujo envía y rechaza, como la API real, un texto de más de 4096 caracteres, y `pruebas/modelo-de-mentira.mjs` responde, turno por turno, lo que dice cada prueba y anota lo que el flujo le pidió. Así se comprueba qué recibe el modelo y qué hace el flujo con cada respuesta posible, sin red y con el mismo resultado cada vez.

| Archivo | Qué comprueba |
|---|---|
| `pruebas/01-mensajes.test.js` | Las funciones que interpretan el mensaje y escriben cada respuesta, y que la lista de rechazos coincide con `datos/esquema.sql` |
| `pruebas/02-flujo.test.js` | Los archivos de los flujos del bot y de la bitácora: nodos y versiones, conexiones, salidas de error, credenciales solo por nombre, ningún secreto, consultas con parámetros, y que el código, las consultas, el prompt, el esquema y el modelo son los de `codigo/`, `consultas/` y `agente/`. También, que las herramientas reciben el dueño del flujo y no del modelo. De los tres flujos de recordatorios e indicadores: nodos y versiones, horarios, que el envío fallido no llega a «Marcar como enviado», que las cuatro consultas del reporte son las de `datos/indicadores.sql` y que nada usa el reloj de n8n |
| `pruebas/03-consultas.test.js` | Cada consulta de la fase 4, leída del flujo y ejecutada con sus parámetros contra la base desechable |
| `pruebas/04-conversacion.test.js` | Una conversación de 27 mensajes con el flujo sin modificar dentro de n8n 2.4.6: n8n lo importa y lo publica, cada mensaje entra por el webhook del Telegram Trigger y la respuesta sale por el nodo de Telegram hacia la API de Telegram de mentira. Sin nadie registrado como personal |
| `pruebas/05-agente.test.js` | Las funciones del agente: la regla de urgencia, también en el pie de una foto, el validador del esquema, la revisión de dosis, cada decisión del código, la confirmación de la cita que agendó el agente, lo que recibe el modelo, los avisos con su largo máximo y los casos de prueba de `agente/` |
| `pruebas/06-herramientas.test.js` | Las consultas de la fase 5 contra la base desechable: las cinco herramientas, el contexto, el registro de la decisión, con lo que se deduce de la cita, y la bitácora. Incluye la mascota de otro dueño, el texto que intenta cambiar la consulta, el carácter nulo y la revisión de dosis sobre los textos reales de la base |
| `pruebas/07-agente-en-n8n.test.js` | Una conversación de 30 mensajes con el agente dentro de n8n 2.4.6 y el modelo de mentira: la urgencia, en un texto y en el pie de una foto, cada herramienta, cada motivo para escalar, la cita que se confirma aunque el agente falle después de agendarla, la respuesta en blanco, el aviso con un motivo larguísimo, los avisos al personal con un chat que bloqueó al bot, lo que quedó guardado, lo que recibió el modelo y el flujo de la bitácora |
| `pruebas/08-recordatorios-en-n8n.test.js` | Los dos flujos de recordatorios sin modificar dentro de n8n 2.4.6, con el reloj de la clínica fijo en una fecha. Cita: dentro y fuera de las 24 horas, ya empezada, cancelada, atendida, con inasistencia y de un dueño sin chat. Vacuna: dosis en 7 días, en 8, vencida y de un dueño sin chat. En los dos: el texto exacto del mensaje, el envío que Telegram rechaza y queda pendiente, la ejecución siguiente que lo envía y la que ya no envía nada. Revisa los mensajes enviados y las filas de `recordatorios` |
| `pruebas/09-indicadores-en-n8n.test.js` | El flujo de indicadores publicado dentro de n8n 2.4.6: `GET /webhook/indicadores` responde 200 y una página HTML cuyos números son los de las cuatro consultas de `datos/indicadores.sql` y los de un conteo a mano sobre filas que la prueba inserta. También, que la página no trae ningún nombre, documento, teléfono ni dirección de la base, que escapa lo que imprime y que escribe `sin datos` en vez de dividir por cero |

Los flujos programados se prueban con su disparador **Ejecutar a mano**: `n8n execute` solo arranca un flujo desde un disparador manual. Para esas pruebas, `pruebas/telegram-en-espera.mjs` mantiene abierta la API de Telegram de mentira dentro del contenedor mientras cada flujo se ejecuta varias veces.

Para ejecutar solo algunas: `npm test -- --test-name-pattern="domingo"`.

## Cambiar el flujo

El código de los nodos Code y las consultas no se editan dentro del JSON ni en n8n: viven en `codigo/` y `consultas/`, y un script los copia a los flujos. Lo mismo vale para el prompt del sistema, el esquema de la salida y el identificador del modelo, que viven en [`agente/`](../agente/README.md#una-sola-fuente).

1. Editar el archivo en `codigo/`, `consultas/` o `agente/`.
2. Ejecutar `npm run construir`. Para saber si los flujos están al día sin cambiarlos: `node construir.js --comprobar`.
3. Ejecutar `npm test`. Una prueba falla si el flujo y los archivos no coinciden.
4. Importar el flujo de nuevo ([Importar y activar](#importar-y-activar)).

Dos reglas para las consultas, que las pruebas vigilan:

- No escribir `$1`, `$2`… dentro de un comentario ni entre comillas: el nodo de Postgres reemplaza los parámetros en todo el texto, también ahí.
- El comentario inicial del archivo `.sql` no llega al flujo. El nodo de Postgres trata como una lectura cualquier consulta que empiece por un comentario y, si no devuelve filas, el flujo se detiene sin responder.

Los nodos, las conexiones y las posiciones sí se pueden cambiar en n8n. Para traerlos al repositorio, desde la raíz:

```bash
docker compose exec n8n n8n export:workflow --id=<id-del-flujo> --output=/flujos/solicitudes.json
cd automatizacion && npm run construir && npm test
```

`npm run construir` deja la exportación como va en el repositorio: quita lo que n8n añade (su identificador del flujo, fechas y datos de la cuenta), guarda el flujo inactivo, devuelve al marcador el identificador de `Supabase Patitas` y el de la credencial del modelo, y vuelve a copiar el código, las consultas, el prompt y el modelo. Una prueba exporta el flujo desde n8n 2.4.6 y comprueba que así se obtiene el mismo archivo.

Al cambiar una herramienta del agente en n8n, sus parámetros deben seguir leyendo el dueño y el radicado de otros nodos (`$('Identificar al dueño').first().json.dueno_id`), nunca de `$json`: dentro de una herramienta, el modelo puede sobrescribir `$json`. Una prueba lo vigila.

## Estructura

```text
automatizacion/
├── flujos/
│   ├── solicitudes.json         El flujo del bot, con el agente
│   ├── bitacora.json            El flujo que muestra las últimas decisiones del agente
│   ├── recordatorio-de-cita.json  El recordatorio de la cita, cada hora
│   ├── aviso-de-vacuna.json     El aviso de la vacuna, cada día a las 8:00
│   └── indicadores.json         La página de indicadores
├── codigo/                      Código de los nodos Code
│   ├── comun.js                 Textos y funciones que comparten los nodos
│   ├── interpretar-mensaje.js   Qué es el mensaje y si los datos tienen forma válida
│   ├── urgencia.js              La regla de urgencia
│   ├── redactar-respuesta.js    La respuesta fija, o la cita lista para agendar
│   ├── confirmar-cita.js        La confirmación de la cita
│   ├── confirmacion.js          Las líneas de la confirmación, para /cita y para el agente
│   ├── explicar-rechazo.js      El rechazo de la base o la disculpa
│   ├── disculparse.js           La disculpa por un fallo inesperado
│   ├── preparar-consulta.js     Lo que recibe el modelo
│   ├── decidir-atencion.js      Qué se responde, si se escala y qué queda en la bitácora
│   ├── validar-salida.js        El validador del esquema de la salida
│   ├── dosis.js                 La revisión de medicamentos y dosis
│   ├── preparar-respuesta.js    La respuesta para quien escribió, con la cita si la hay
│   ├── preparar-avisos.js       Los avisos para el personal
│   ├── recordatorio.js          Lo que comparten los dos flujos de recordatorios
│   ├── redactar-recordatorios.js      El mensaje del recordatorio de cita
│   ├── redactar-avisos-de-vacuna.js   El mensaje del aviso de vacuna
│   └── armar-indicadores.js     La página HTML de indicadores
├── consultas/                   Consultas de los nodos de Postgres
│   ├── identificar-dueno.sql
│   ├── registrar-solicitud.sql
│   ├── agendar-cita.sql
│   ├── consultar-contexto.sql
│   ├── registrar-decision.sql
│   ├── herramienta-*.sql        Una por cada herramienta del agente
│   ├── ultimas-decisiones.sql   La consulta del flujo de la bitácora
│   ├── recordatorios-de-cita.sql        Registra los recordatorios de cita y devuelve los pendientes
│   ├── avisos-de-vacuna.sql             Registra los avisos de vacuna y devuelve los pendientes
│   ├── marcar-recordatorio-enviado.sql  Anota la fecha de envío
│   └── hora-de-la-clinica.sql   La hora en que se genera el reporte
├── construir.js                 Copia codigo/, consultas/, agente/ y datos/indicadores.sql dentro de los flujos
├── pruebas/                     Pruebas y su ejecutor (ejecutar.sh)
├── evidencias/                  Prueba con el bot real y sus capturas
└── package.json
```

Las cuatro consultas de los indicadores no están en `consultas/`: viven en [`datos/indicadores.sql`](../datos/indicadores.sql), que es su única fuente, y `construir.js` copia cada una a su nodo por el nombre que lleva en ese archivo.

Cada archivo de `codigo/` que es un nodo exporta una función pura, que las pruebas importan, y la función `nodo`, que es lo que n8n ejecuta. `comun.js`, `urgencia.js`, `confirmacion.js`, `validar-salida.js`, `dosis.js` y `recordatorio.js` no son nodos: `construir.js` los copia dentro de los nodos que los usan.

## Limitaciones conocidas

- **El agente solo atiende a dueños vinculados.** El texto libre de un chat sin vincular recibe la petición del documento, salvo que traiga una palabra de urgencia. Las demás limitaciones del agente están en [agente/README.md](../agente/README.md#limitaciones-conocidas).
- **El agente no pasa por el comando `/cita`.** `/cita` conserva sus respuestas fijas; el agente agenda solo desde el texto libre.
- **El documento es la única prueba de identidad.** Quien conozca el documento de un dueño que aún no ha vinculado su chat puede vincular el suyo. No hay límite de intentos.
- **Un documento dentro de una frase más larga se guarda como se escribió.** Solo el mensaje que cumple la [regla del documento](#cuándo-un-mensaje-es-un-documento) se reemplaza por el texto fijo. `90000012 es mi documento`, `Mi cédula es 90000012.` (con punto final) o `Hola, mi cédula es 90000012` quedan en `solicitudes.texto` con el número, y el chat no se vincula: el bot vuelve a pedir el documento.
- **Un número enviado solo se toma por documento.** Un teléfono (`300 123 4567`) o una fecha (`2026-12-21`) sin más texto cumplen la regla: el flujo intenta vincular con ese número y la solicitud guarda el texto fijo, no lo escrito.
- **Cualquier chat privado crea solicitudes.** Los mensajes de un chat sin vincular también se registran, sin dueño. No hay límite de mensajes.
- **El historial de ejecuciones de n8n guarda los mensajes recibidos**, incluido el documento que escribe el dueño. La solicitud no lo guarda; n8n sí, mientras conserve la ejecución.
- **Un nombre de mascota con espacios no cabe en el comando.** Se usa su identificador.
- **Los mensajes sin texto no se registran** y su respuesta no lleva radicado. La excepción es la foto, el video o el archivo cuyo pie nombra una urgencia. Del resto de un pie no se lee nada: una pregunta escrita bajo una foto no llega al agente.
- **Si falla el código que decide, la cita que agendó el agente no se confirma.** Si fallan `Decidir la atención`, `Registrar la decisión` o `Preparar la respuesta`, quien escribió recibe la disculpa. La cita queda en la base y en la solicitud.
- **Los rechazos de la base se reconocen por su texto**, no por su código ([detalle](#validaciones-y-errores)). Una regla nueva de `agendar_cita` que no esté en la lista recibe la disculpa hasta que se añada.
- **La fecha del ejemplo es fija** (`2027-01-18`). Es una muestra del formato, no una fecha disponible.
- **Las pruebas automáticas no llaman al modelo real.** Usan un Telegram y un modelo de mentira. Cómo responde Gemini se comprobó a mano, por Telegram, con doce mensajes ([evidencias](../agente/evidencias/prueba-con-el-bot.md)): es una sola pasada, y el modelo no responde siempre igual.
- **Un recordatorio puede llegar dos veces si falla la base justo después del envío.** Primero se envía y después se anota `enviado_en`. Si Telegram acepta el mensaje y la anotación falla, la ejecución siguiente lo envía otra vez. Se prefirió repetir un aviso a perderlo.
- **Dos ejecuciones simultáneas del mismo flujo de recordatorios pueden enviar el mismo pendiente.** La tabla impide registrar dos veces un recordatorio, pero no reserva una fila mientras se envía. Con una ejecución por hora y otra por día no ocurre; puede ocurrir si alguien ejecuta el flujo a mano mientras corre la programada.
- **Los recordatorios solo llegan a quien ya vinculó su chat.** Un dueño que nunca le escribió al bot no tiene `telegram_chat_id` y no recibe nada: Telegram no deja que un bot inicie la conversación.
- **Un recordatorio que no se pudo entregar deja de intentarse** cuando la cita empieza, deja de estar programada, o cuando pasa la fecha de la dosis o la dosis se aplica. La fila queda en `recordatorios` sin fecha de envío.
- **El recordatorio de cita no sale exactamente 24 horas antes.** El flujo corre cada hora y avisa en la primera ejecución en que la cita queda a 24 horas o menos: entre 23 y 24 horas antes. Una cita agendada con menos anticipación recibe su recordatorio en la ejecución siguiente.
- **La página de indicadores es pública mientras el túnel esté abierto.** No pide contraseña. Por eso solo muestra conteos y sus consultas no leen datos de los dueños.
- **Si una consulta del reporte falla, la página no se arma.** Quien la abrió recibe el error genérico de n8n, sin datos de la base, y el detalle queda en el historial de ejecuciones.
