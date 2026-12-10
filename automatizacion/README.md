# Automatización (n8n)

`flujos/solicitudes.json` es el flujo de n8n que atiende el bot de Telegram de la clínica: reconoce al dueño por su chat, guarda cada mensaje como una solicitud con número de radicado, agenda citas con el comando `/cita` y siempre le responde a quien escribió, también cuando un dato es inválido o algo falla.

No llama a ningún modelo de lenguaje. Las reglas de la clínica (domingos, horario, cupos) las aplica la base de datos con `agendar_cita`; el flujo solo revisa la forma de los datos.

| Contenido | Estado |
|---|---|
| Flujo de solicitudes por Telegram (`flujos/solicitudes.json`) | Hecho, con 100 pruebas automáticas |
| Prueba con el bot real | Pendiente: la ejecuta el autor ([lista](#probar-con-el-bot)) |
| Flujos programados de recordatorios (cita 24 h, vacuna 7 días) | Pendiente · fase 6 |

## Ruta rápida

Requisitos: n8n 2.4.6 en ejecución (`docker compose up -d` desde la raíz) y las [dos credenciales](#credenciales) creadas en n8n con su nombre exacto. Los comandos se ejecutan desde la raíz del repositorio.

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

Para comprobar el flujo sin Telegram ni Supabase:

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
    G --> W["Redactar la respuesta"]
    W --> Q{"¿Hay que agendar una cita?"}
    Q -- "no" --> R
    Q -- "sí" --> A[("Agendar la cita")]
    A -- "agendada" --> C["Confirmar la cita"]
    A -. "la base la rechaza o falla" .-> E["Explicar el rechazo"]
    C --> R
    E --> R
    I & D & G & W & C & E -. "fallo inesperado" .-> P["Disculparse"]
    P --> R
```

Las líneas punteadas son las salidas de error. Todo camino de un chat privado termina en **Responder**, el único nodo que envía mensajes.

| Nodo | Tipo en n8n | Qué hace |
|---|---|---|
| Mensaje de Telegram | Telegram Trigger 1.2 | Recibe cada mensaje que le escriben al bot |
| Interpretar el mensaje | Code 2 | Decide qué es el mensaje y revisa la forma de los datos. No consulta la base |
| ¿Cómo se atiende? | Switch 3.2 | Separa el texto de un chat privado, lo que no es texto y lo que no se atiende |
| Identificar al dueño | Postgres 2.6 | Busca al dueño por su chat y, si el mensaje es su documento, vincula el chat |
| Registrar la solicitud | Postgres 2.6 | Guarda el mensaje en `solicitudes`; la base le asigna el radicado |
| Redactar la respuesta | Code 2 | Escribe la respuesta o deja lista la cita. Busca la mascota solo entre las del dueño |
| ¿Hay que agendar una cita? | If 2.2 | Sigue hacia la base solo con una cita completa de una mascota propia |
| Agendar la cita | Postgres 2.6 | Llama a `agendar_cita` y anota la cita en la solicitud, en una sola sentencia |
| Confirmar la cita | Code 2 | Escribe la confirmación |
| Explicar el rechazo | Code 2 | Regla de la clínica: el mensaje de la base. Otro fallo: una disculpa |
| Disculparse | Code 2 | Escribe la disculpa para un fallo inesperado |
| Responder | Telegram 1.2 | Envía la respuesta al chat |

## Mensajes que entiende el bot

Solo atiende chats privados y mensajes de texto.

| Mensaje | Qué hace el bot |
|---|---|
| Cualquier texto desde un chat sin vincular | Pide el documento del dueño |
| Un número de 5 a 15 dígitos, solo o con su etiqueta: `90000012`, `90.000.012`, `CC 90000012`, `Mi cédula es 90000012` | Lo toma como documento ([regla](#cuándo-un-mensaje-es-un-documento)): vincula el chat y saluda al dueño por su nombre |
| `/start` o `/ayuda` | Muestra el comando de la cita con un ejemplo y las mascotas del dueño |
| `/cita <mascota> <AAAA-MM-DD> <HH:MM> <motivo>` | Agenda la cita y la confirma, o explica qué dato está mal |
| Cualquier otro texto | Lo registra y avisa que responde el personal de la clínica |
| Foto, sticker, nota de voz u otro mensaje sin texto | Avisa que solo lee texto. No se registra |

Todo mensaje de texto queda en `solicitudes` con `canal = 'telegram'`, y su respuesta lleva el radicado. `<mascota>` es el nombre, sin importar mayúsculas, o el identificador (`M-012`) de una mascota de quien escribe.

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

La mascota se escribe con su nombre o su identificador. Cualquier otro mensaje queda registrado y lo responde el personal de la clínica.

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
| Otro texto | `Recibimos su mensaje. El personal de la clínica le responderá por este medio.` |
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

### Qué pasa cuando algo falla


| Qué falla | Qué recibe quien escribió | Qué queda en la base |
|---|---|---|
| Un dato de `/cita` no tiene la forma esperada | Qué está mal, el formato y un ejemplo | La solicitud, sin cita |
| La base rechaza la cita por una regla de la clínica | El mensaje de la base y el radicado | La solicitud, sin cita |
| `agendar_cita` falla por otra causa | La disculpa y el radicado | La solicitud, sin cita |
| La base no responde o rechaza guardar la solicitud | La disculpa | Ninguna solicitud |
| Un nodo de código falla | La disculpa | Lo guardado hasta ese punto |

La disculpa nunca lleva detalles técnicos. Agendar la cita y anotarla en la solicitud es una sola sentencia: las dos cosas quedan hechas o ninguna.

<details>
<summary>Cómo reconoce el flujo un rechazo de la base</summary>

El nodo de Postgres de n8n 2.4.6 entrega el mensaje del error, pero no su código (`P0001`). Por eso `codigo/explicar-rechazo.js` tiene la lista de los ocho mensajes con que `agendar_cita` rechaza una cita, y solo muestra un mensaje de la base cuando coincide completo con uno de ellos. Cualquier otro error recibe la disculpa.

Una prueba compara esa lista con `datos/esquema.sql` y falla si dejan de coincidir. Al añadir una regla a `agendar_cita`, hay que añadir su mensaje a la lista.

</details>

## Datos personales

- El bot solo muestra el nombre de quien escribe y los nombres de sus propias mascotas. Las consultas no leen el teléfono ni la dirección de nadie.
- El mensaje que el flujo reconoce como documento ([regla](#cuándo-un-mensaje-es-un-documento)) no guarda el número: se registra con el texto fijo `Envío del documento para vincular el chat.`
- Un documento escrito dentro de una frase que no cumple esa regla, como `90000012 es mi documento`, sí queda en la solicitud, tal como se escribió ([limitación](#limitaciones-conocidas)).
- La respuesta es la misma si un documento no existe o si su dueño ya tiene otro chat, para no revelar qué documentos están registrados.
- Las consultas reciben los datos como parámetros, nunca dentro del texto de la consulta.
- Las respuestas se envían en modo HTML con `&`, `<` y `>` escapados: nada de lo que escribe el dueño se interpreta como formato.

## Credenciales

El archivo no contiene ningún token, contraseña ni cadena de conexión. Nombra dos credenciales, que deben existir en n8n **antes de importar**, con el nombre exacto:

| Nombre | Tipo en n8n | La usan | Cómo se crea |
|---|---|---|---|
| `Telegram account` | Telegram API | Mensaje de Telegram, Responder | [Guía de configuración, «Bot de Telegram»](../docs/configuracion-manual.md#bot-de-telegram) |
| `Supabase Patitas` | Postgres | Identificar al dueño, Registrar la solicitud, Agendar la cita | [Guía de configuración](../docs/configuracion-manual.md) |

Al importar, n8n enlaza cada credencial por su nombre y su tipo. El identificador de `Supabase Patitas` en el archivo (`pendiente-crear-en-n8n`) es un marcador: n8n lo cambia por el de la credencial real.

## Importar y activar

1. Comprobar que las dos credenciales existen en n8n.
2. Importar con el comando de la [ruta rápida](#ruta-rápida). La carpeta `flujos/` está montada dentro del contenedor de n8n en `/flujos`.
3. Abrir el flujo y revisar que los tres nodos de Postgres muestren `Supabase Patitas` y los dos de Telegram, `Telegram account`. Si alguno aparece sin credencial, elegirla en el nodo y guardar.
4. Abrir el túnel con `scripts/tunel.sh iniciar`. Telegram solo entrega mensajes a una dirección HTTPS pública.
5. Publicar el flujo con **Publish**.

Lo que conviene saber:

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

Comprobar en Supabase (SQL Editor) lo que quedó guardado:

```sql
select radicado, dueno_id, texto, intencion, id_cita, creado_en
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

Necesitan Docker y las imágenes `postgres:15-alpine` y `n8nio/n8n:2.4.6`, que no se descargan solas. Levantan una base desechable con `datos/esquema.sql` y `datos/datos-de-prueba.sql`, y un n8n desechable de la misma versión del proyecto. No tocan Supabase, el n8n del proyecto ni Telegram, y borran sus contenedores al terminar. Tardan unos 15 segundos.

| Archivo | Qué comprueba |
|---|---|
| `pruebas/01-mensajes.test.js` | Las funciones que interpretan el mensaje y escriben cada respuesta, y que la lista de rechazos coincide con `datos/esquema.sql` |
| `pruebas/02-flujo.test.js` | El archivo del flujo: nodos y versiones, conexiones, salidas de error, credenciales solo por nombre, ningún secreto, consultas con parámetros, y que el código y las consultas son los de `codigo/` y `consultas/` |
| `pruebas/03-consultas.test.js` | Cada consulta, leída del flujo y ejecutada con sus parámetros contra la base desechable |
| `pruebas/04-conversacion.test.js` | Una conversación de 27 mensajes con el flujo sin modificar dentro de n8n 2.4.6: n8n lo importa y lo publica, cada mensaje entra por el webhook del Telegram Trigger y la respuesta sale por el nodo de Telegram hacia una API de Telegram de mentira (`pruebas/telegram-de-mentira.mjs`) |

Para ejecutar solo algunas: `npm test -- --test-name-pattern="domingo"`.

## Cambiar el flujo

El código de los nodos Code y las consultas no se editan dentro del JSON ni en n8n: viven en `codigo/` y `consultas/`, y un script los copia al flujo.

1. Editar el archivo en `codigo/` o `consultas/`.
2. Ejecutar `npm run construir`.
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

`npm run construir` deja la exportación como va en el repositorio: quita lo que n8n añade (su identificador del flujo, fechas y datos de la cuenta), guarda el flujo inactivo, devuelve el identificador de `Supabase Patitas` al marcador y vuelve a copiar el código y las consultas. Una prueba exporta el flujo desde n8n 2.4.6 y comprueba que así se obtiene el mismo archivo.

## Estructura

```text
automatizacion/
├── flujos/solicitudes.json      El flujo que se importa en n8n
├── codigo/                      Código de los nodos Code
│   ├── comun.js                 Textos y funciones que comparten los nodos
│   ├── interpretar-mensaje.js   Qué es el mensaje y si los datos tienen forma válida
│   ├── redactar-respuesta.js    La respuesta, o la cita lista para agendar
│   ├── confirmar-cita.js        La confirmación de la cita
│   ├── explicar-rechazo.js      El rechazo de la base o la disculpa
│   └── disculparse.js           La disculpa por un fallo inesperado
├── consultas/                   Consultas de los nodos de Postgres
│   ├── identificar-dueno.sql
│   ├── registrar-solicitud.sql
│   └── agendar-cita.sql
├── construir.js                 Copia codigo/ y consultas/ dentro del flujo
├── pruebas/                     Pruebas y su ejecutor (ejecutar.sh)
├── evidencias/                  Prueba con el bot real y sus capturas
└── package.json
```

Cada archivo de `codigo/` exporta una función pura, que las pruebas importan, y la función `nodo`, que es lo que n8n ejecuta.

## Limitaciones conocidas

- **Solo entiende el comando `/cita`.** El texto libre se registra y lo responde el personal. Interpretarlo y detectar urgencias es trabajo del agente de la fase 5.
- **El documento es la única prueba de identidad.** Quien conozca el documento de un dueño que aún no ha vinculado su chat puede vincular el suyo. No hay límite de intentos.
- **Un documento dentro de una frase más larga se guarda como se escribió.** Solo el mensaje que cumple la [regla del documento](#cuándo-un-mensaje-es-un-documento) se reemplaza por el texto fijo. `90000012 es mi documento`, `Mi cédula es 90000012.` (con punto final) o `Hola, mi cédula es 90000012` quedan en `solicitudes.texto` con el número, y el chat no se vincula: el bot vuelve a pedir el documento.
- **Un número enviado solo se toma por documento.** Un teléfono (`300 123 4567`) o una fecha (`2026-12-21`) sin más texto cumplen la regla: el flujo intenta vincular con ese número y la solicitud guarda el texto fijo, no lo escrito.
- **Cualquier chat privado crea solicitudes.** Los mensajes de un chat sin vincular también se registran, sin dueño. No hay límite de mensajes.
- **El historial de ejecuciones de n8n guarda los mensajes recibidos**, incluido el documento que escribe el dueño. La solicitud no lo guarda; n8n sí, mientras conserve la ejecución.
- **Un nombre de mascota con espacios no cabe en el comando.** Se usa su identificador.
- **Los mensajes sin texto no se registran** y su respuesta no lleva radicado.
- **Los rechazos de la base se reconocen por su texto**, no por su código ([detalle](#validaciones-y-errores)). Una regla nueva de `agendar_cita` que no esté en la lista recibe la disculpa hasta que se añada.
- **La fecha del ejemplo es fija** (`2027-01-18`). Es una muestra del formato, no una fecha disponible.
- **No se ha probado todavía con el bot real.** Las pruebas usan una API de Telegram de mentira: falta ver el registro del webhook en Telegram y cómo se muestran los mensajes en la aplicación.
