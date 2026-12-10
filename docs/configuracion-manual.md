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
| — | [Túnel](#túnel): no requiere nada todavía | Fase 4 |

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

El n8n del curso ya tiene una credencial de Google Gemini. También sirve una clave de Groq. Las dos opciones tienen nivel gratuito; conviene confirmar en la página del proveedor que la clave no quede asociada a un medio de pago. Cuál usa el agente se define en la fase 5.

| Opción | Dónde se crea la clave | Credencial en n8n |
|---|---|---|
| Google Gemini | <https://aistudio.google.com>, opción para obtener una clave de API | Google Gemini |
| Groq | <https://console.groq.com>, sección de claves de API | Groq |

Pasos:

1. Crear la clave en el proveedor elegido.
2. En n8n (<http://localhost:5678>), en la pestaña **Credentials**, crear una credencial, buscar el nombre de la tabla (**Groq** o **Google Gemini**) y pegar la clave en *API Key*.
3. Guardar.

Comprobar: n8n debe indicar que la conexión fue exitosa.

## Túnel

No hay que instalar nada ni crear cuenta. El túnel corre como un contenedor de Docker y se maneja con un script:

```bash
scripts/tunel.sh iniciar   # abre el túnel y configura n8n
scripts/tunel.sh estado    # muestra la dirección pública
scripts/tunel.sh apagar    # cierra el túnel
```

Lo que conviene saber:

- La primera vez descarga la imagen del túnel.
- Cada arranque entrega una dirección nueva. El script la guarda en `.env` y reinicia n8n.
- Mientras el túnel esté abierto, n8n es visible desde internet, protegido por su inicio de sesión. Se abre solo cuando se necesita Telegram.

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
- [ ] n8n tiene la credencial del modelo de lenguaje (Groq o Google Gemini).
- [ ] Claude Desktop muestra el servidor `clinica-patitas` y responde la pregunta de las vacunas vencidas.
