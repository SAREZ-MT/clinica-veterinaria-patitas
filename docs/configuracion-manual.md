# Guía de configuración manual

Estos pasos necesitan cuentas personales, así que solo puede hacerlos el autor. Cada uno indica qué hacer, dónde guardar la clave y cómo comprobar que quedó bien.

> **Regla única para las claves:** nunca se pegan en un chat, en un commit ni en una captura. Van en el archivo `.env` o en las credenciales de n8n.

## Ruta rápida

| Orden | Paso | Se necesita para |
|---|---|---|
| 1 | [GitHub](#github): crear el repositorio vacío y subir el trabajo | Subir los avances |
| 2 | [Variables de entorno](#variables-de-entorno): crear el archivo `.env` | Fase 2 |
| 3 | [Supabase](#supabase): crear el proyecto y copiar la conexión | Fase 2 |
| 4 | [Bot de Telegram](#bot-de-telegram): crear el bot y guardar el token en `.env` y en n8n | Fase 4 |
| 5 | [Clave del modelo de lenguaje](#clave-del-modelo-de-lenguaje): guardarla en n8n | Fase 5 |
| 6 | [Claude Desktop](#claude-desktop): registrar el servidor MCP | Fase 3 |
| 7 | [Credencial de Postgres en n8n](#credencial-de-postgres-en-n8n): crear `Supabase Patitas` | Fase 4 |
| 8 | [Base de datos de la fase 5](#base-de-datos-de-la-fase-5): aplicar la migración y registrar al personal | Fase 5 |
| — | [Túnel](#túnel): se abre solo para probar el bot | Fase 4 |

## GitHub

1. Entrar a <https://github.com/new>.
2. Escribir el nombre del repositorio, por ejemplo `clinica-veterinaria-patitas`.
3. Elegir si será privado (con el docente como colaborador) o público.
4. Dejar **sin marcar** las opciones de agregar README, `.gitignore` y licencia. El repositorio debe quedar vacío para que el primer envío no sea rechazado.
5. Crear el repositorio y copiar su dirección (HTTPS o SSH, la que se use normalmente en el equipo).
6. Conectar el repositorio local y subir el trabajo. Antes hay que integrar la rama de trabajo en `main`:

   ```bash
   git switch main
   git merge feat/setup-avance-1
   git remote add origin <dirección-del-repositorio>
   git push -u origin main
   ```

Comprobar: al recargar la página del repositorio en GitHub deben verse el README y las carpetas.

## Variables de entorno

Crear en la raíz del repositorio un archivo llamado `.env` con este contenido:

```dotenv
# Dirección pública de n8n para los webhooks de Telegram.
# La escribe scripts/tunel.sh; no hace falta editarla a mano.
WEBHOOK_URL=http://localhost:5678/

# Conexión a Supabase (Session pooler). La usan el servidor MCP y los scripts de datos.
DATABASE_URL=

# Token del bot de Telegram, el que entrega @BotFather.
# n8n lo guarda aparte, como credencial; aquí sirve para los comandos de diagnóstico.
TELEGRAM_BOT_TOKEN=
```

Cada valor se pega justo después del signo `=`, sin espacios ni comillas.

La clave del modelo de lenguaje no va en este archivo: se guarda como credencial cifrada dentro de n8n, que es quien llama al modelo.

Comprobar que Git lo ignora. El comando debe responder `.env`:

```bash
git check-ignore .env
```

## Supabase

1. Entrar a <https://supabase.com> e iniciar sesión.
2. Crear un proyecto nuevo:
   - **Nombre:** `clinica-patitas`.
   - **Contraseña de la base:** generar una solo con letras y números. Los símbolos `@ : / # $` rompen la cadena de conexión.
   - **Región:** la más cercana disponible.
3. Esperar a que el proyecto termine de crearse.
4. Pulsar **Connect**, elegir **Session pooler** y copiar la cadena de conexión.
5. Reemplazar en la cadena el marcador de la contraseña por la contraseña real.
6. Pegar el resultado en `.env` como valor de `DATABASE_URL`.

Se usa *Session pooler* y no la conexión directa porque la directa solo funciona por IPv6, y Docker y muchas redes domésticas trabajan por IPv4.

Comprobar desde la raíz del repositorio. Debe mostrar la fecha y hora del servidor:

```bash
set -a; source .env; set +a
psql "$DATABASE_URL" -c "select now();"
```

## Bot de Telegram

1. En Telegram, abrir el chat con **@BotFather** (el que tiene la marca de verificado).
2. Enviar `/newbot`.
3. Escribir el nombre visible del bot, por ejemplo `Clínica Patitas`.
4. Escribir el nombre de usuario. Debe ser único y terminar en `bot`, por ejemplo `patitas_cali_bot`.
5. BotFather responde con el **token**. Es una clave: no se comparte.
6. Pegar el token en `.env` como valor de `TELEGRAM_BOT_TOKEN`.
7. Guardarlo también en n8n (<http://localhost:5678>): en la pestaña **Credentials**, crear una credencial, buscar **Telegram API** y pegar el token en *Access Token*.
8. Enviar cualquier mensaje al bot recién creado. Telegram solo deja que un bot le escriba a quien ya le habló, y ese chat servirá también como «personal de la clínica» para los avisos.

Comprobar: al guardar la credencial, n8n debe indicar que la conexión fue exitosa.

## Clave del modelo de lenguaje

La clave se guarda como credencial cifrada dentro de n8n, que es quien llama al modelo. No va en `.env`.

El agente usa Google Gemini. El flujo busca la credencial por su nombre, que debe ser exactamente `Google Gemini(PaLM) Api account`: es el nombre que n8n le pone por defecto, y el n8n del curso ya la tiene. Una clave de Groq sirve como segundo proveedor de respaldo, pero el flujo no la usa. Las dos opciones tienen nivel gratuito; conviene confirmar en la página del proveedor que la clave no quede asociada a un medio de pago.

| Opción | Dónde se crea la clave | Credencial en n8n |
|---|---|---|
| Google Gemini | <https://aistudio.google.com>, opción para obtener una clave de API | Google Gemini(PaLM) Api, con el nombre `Google Gemini(PaLM) Api account` |
| Groq (respaldo, opcional) | <https://console.groq.com>, sección de claves de API | Groq |

Pasos:

1. Crear la clave en Google AI Studio.
2. En n8n (<http://localhost:5678>), en la pestaña **Credentials**, crear una credencial, buscar **Google Gemini(PaLM) Api** y pegar la clave en *API Key*. No cambiar el nombre que n8n propone.
3. Guardar.

Comprobar: n8n debe indicar que la conexión fue exitosa.

## Credencial de Postgres en n8n

El flujo de Telegram lee y escribe en Supabase con una credencial de n8n de tipo **Postgres**. Debe llamarse exactamente `Supabase Patitas`: el archivo del flujo la nombra y n8n la enlaza por ese nombre al importar. Se crea antes de importar el flujo.

1. En n8n, abrir **Credentials**, **Add credential** y elegir **Postgres**.
2. Completar con los datos de la cadena *Session pooler* de Supabase:

   | Campo | Valor |
   |---|---|
   | Host | El servidor, que termina en `pooler.supabase.com` |
   | Database | `postgres` |
   | User | El usuario completo, con el punto: `postgres.xxxx` |
   | Password | La clave de la base |
   | Port | `5432` |
   | Ignore SSL Issues | Activado |
   | SSH Tunnel | Apagado |

3. Cambiar el nombre de la credencial a `Supabase Patitas` y guardar.

Comprobar: al guardar, n8n informa que la conexión funcionó.

**Ignore SSL Issues** va activado porque Supabase firma su certificado con una autoridad propia y n8n 2.4.6 no tiene dónde cargarla. La conexión sigue cifrada, pero no comprueba la identidad del servidor; queda anotado para la fase de seguridad.

La usan tres nodos del flujo: «Identificar al dueño», «Registrar la solicitud» y «Agendar la cita».

## Base de datos de la fase 5

La fase 5 agrega a la base una tabla y tres funciones. La base de Supabase ya estaba cargada, así que se le aplica una migración, una sola vez. Una base nueva no la necesita.

1. Aplicar la migración con los comandos de [datos/README.md](../datos/README.md#migraciones).
2. Registrar el chat que recibirá los avisos de las solicitudes escaladas, con la sentencia de [datos/README.md](../datos/README.md#personal-de-la-clínica). El chat debe haberse vinculado antes con el bot.

Comprobar: `select count(*) from personal_clinica;` debe responder 1 o más. Sin nadie registrado, el agente funciona igual, pero nadie recibe los avisos.

## Túnel

No hay que instalar nada ni crear cuenta. El túnel corre como un contenedor de Docker y se maneja con un script:

```bash
scripts/tunel.sh iniciar   # abre el túnel y configura n8n
scripts/tunel.sh estado    # dice si el túnel está abierto y muestra su dirección
scripts/tunel.sh apagar    # cierra el túnel
```

Lo que conviene saber:

- La primera vez descarga la imagen del túnel, `cloudflare/cloudflared:2026.12.0`. La versión es fija; para cambiarla, ver [scripts/README.md](../scripts/README.md).
- Cada arranque entrega una dirección nueva. El script la guarda en `.env` y reinicia n8n.
- Mientras el túnel esté abierto, todo n8n es visible desde internet, no solo los webhooks: el editor y la API quedan protegidos por el inicio de sesión de n8n. Se abre solo cuando se necesita Telegram y se cierra al terminar con `scripts/tunel.sh apagar`.
- `estado` responde `Túnel activo` solo si el contenedor del túnel está corriendo.

Si la dirección cambiante llega a ser un problema el día de la demostración, la alternativa es un servicio con dirección fija, como ngrok. Requiere crear una cuenta, y hay que revisar que su plan gratuito aún incluya dirección fija.

## Claude Desktop

El servidor MCP de la clínica se registra en el archivo de configuración de Claude Desktop, con rutas absolutas.

1. Instalar las dependencias del servidor, una sola vez:

   ```bash
   cd mcp && npm install
   ```

2. Imprimir el bloque con las rutas de este equipo:

   ```bash
   node configuracion-claude.js
   ```

3. En Claude Desktop, abrir **Configuración**, **Desarrollador**, **Editar configuración**.
4. Pegar el bloque en ese archivo. Si ya tiene una sección `mcpServers`, agregar dentro de ella solo la entrada `clinica-patitas`.
5. Cerrar Claude Desktop por completo y abrirlo de nuevo.

El bloque no lleva ninguna clave: le indica a Node que lea `DATABASE_URL` del archivo `.env`.

Comprobar: al preguntar «¿Qué mascotas tienen vacunas vencidas este mes?», Claude Desktop usa la herramienta `vacunas_vencidas` y responde con la lista.

Las herramientas, las frases de prueba y el MCP Inspector están en [mcp/README.md](../mcp/README.md).

## Lista de chequeo

- [ ] El repositorio existe en GitHub y tiene el trabajo subido.
- [ ] El archivo `.env` existe y Git lo ignora.
- [ ] `psql` se conecta a Supabase con `DATABASE_URL`.
- [ ] El bot de Telegram existe y su token está en `.env` y en la credencial **Telegram API** de n8n.
- [ ] El autor le envió un mensaje al bot.
- [ ] n8n tiene la credencial del modelo de lenguaje, con el nombre `Google Gemini(PaLM) Api account`.
- [ ] n8n tiene la credencial de Postgres `Supabase Patitas` y su prueba de conexión pasa.
- [ ] La base tiene la migración de la fase 5 y al menos un chat en `personal_clinica`.
- [ ] Claude Desktop muestra el servidor `clinica-patitas` y responde la pregunta de las vacunas vencidas.
