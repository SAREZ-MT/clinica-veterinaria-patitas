#!/usr/bin/env bash
#
# Pruebas del flujo de solicitudes por Telegram y de su agente.
#
# Qué hace:
#   1. Levanta un PostgreSQL 15 desechable en Docker, sin volumen.
#   2. Aplica datos/esquema.sql y después datos/datos-de-prueba.sql.
#   3. Ejecuta las pruebas de Node. Las de la conversación abren además un n8n
#      desechable, de la misma versión del proyecto, que ejecuta el flujo real
#      contra esa base, con un Telegram y un modelo de lenguaje de mentira.
#   4. Borra los contenedores al terminar, también cuando algo falla.
#
# Uso (desde la carpeta automatizacion):
#   npm test
#   npm test -- --test-name-pattern="domingo"    solo las pruebas que coincidan
#
# Necesita Docker, las imágenes postgres:15-alpine y n8nio/n8n:2.4.6, y haber
# ejecutado «npm install». Nunca toca Supabase, el n8n del proyecto, Telegram
# ni un modelo de lenguaje real.
# Termina con código 0 si todo pasó y con 1 si algo falló.

set -u

IMAGEN="postgres:15-alpine"
IMAGEN_N8N="n8nio/n8n:2.4.6"
BASE="clinica"
# Nombres únicos: el número de proceso y la hora evitan choques entre ejecuciones.
CONTENEDOR="clinica-pruebas-flujo-$$-$(date +%s)"
CONTENEDOR_N8N="clinica-pruebas-n8n-$$-$(date +%s)"

DIR_PRUEBAS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIR_AUTOMATIZACION="$(dirname "$DIR_PRUEBAS")"
DIR_DATOS="$(dirname "$DIR_AUTOMATIZACION")/datos"

# Borra los contenedores. Se ejecuta siempre al salir, por el «trap» de abajo.
# El de n8n lo crea y lo borra la prueba de la conversación; aquí se borra por
# si la ejecución se interrumpió a la mitad.
limpiar() {
  docker rm --force --volumes "$CONTENEDOR_N8N" "$CONTENEDOR" >/dev/null 2>&1
}
trap limpiar EXIT
trap 'exit 130' INT TERM

# Aplica un archivo SQL dentro del contenedor. Si falla, no tiene sentido seguir.
preparar() {
  local archivo="$1" salida
  if ! salida="$(docker exec --interactive "$CONTENEDOR" \
        psql --username postgres --dbname "$BASE" --no-psqlrc --quiet \
             --set ON_ERROR_STOP=1 --output /dev/null --file - < "$archivo" 2>&1)"; then
    echo "No se pudo aplicar $(basename "$archivo"):"
    printf '%s\n' "$salida" | sed 's/^/        /'
    exit 1
  fi
}

# --- 1. Requisitos -----------------------------------------------------------

if ! docker info >/dev/null 2>&1; then
  echo "Docker no está disponible. Inicie Docker y vuelva a intentar."
  exit 1
fi
for imagen in "$IMAGEN" "$IMAGEN_N8N"; do
  if ! docker image inspect "$imagen" >/dev/null 2>&1; then
    echo "Falta la imagen $imagen. Descárguela una vez con: docker pull $imagen"
    exit 1
  fi
done
if [ ! -d "$DIR_AUTOMATIZACION/node_modules" ]; then
  echo "Faltan las dependencias. Ejecute «npm install» en la carpeta automatizacion."
  exit 1
fi

# --- 2. Base de datos desechable ---------------------------------------------

echo "Iniciando PostgreSQL 15 desechable ($CONTENEDOR)..."

# Las pruebas corren fuera del contenedor, así que la base necesita un puerto.
# Se publica solo en 127.0.0.1, en un puerto libre que elige Docker, y con una
# clave al azar que vive lo que dura esta ejecución.
CLAVE="pruebas$$${RANDOM}${RANDOM}${RANDOM}"

# --tmpfs deja los datos en memoria: no se crea ningún volumen.
if ! docker run --detach --pull never \
      --name "$CONTENEDOR" \
      --tmpfs /var/lib/postgresql/data \
      --publish 127.0.0.1::5432 \
      --env POSTGRES_DB="$BASE" \
      --env POSTGRES_PASSWORD="$CLAVE" \
      "$IMAGEN" >/dev/null; then
  echo "No se pudo crear el contenedor de pruebas."
  exit 1
fi

# Espera hasta 30 segundos a que el servidor acepte conexiones.
# Se pregunta por TCP (127.0.0.1) porque el servidor temporal que la imagen usa
# mientras se inicializa solo escucha por socket: así no se confunde con el definitivo.
listo=0
intento=0
while [ "$intento" -lt 30 ]; do
  if docker exec "$CONTENEDOR" pg_isready --host 127.0.0.1 --username postgres --dbname "$BASE" --quiet 2>/dev/null; then
    listo=1
    break
  fi
  intento=$((intento + 1))
  sleep 1
done
if [ "$listo" -ne 1 ]; then
  echo "PostgreSQL no respondió en 30 segundos. Últimas líneas del contenedor:"
  docker logs --tail 20 "$CONTENEDOR" 2>&1 | sed 's/^/        /'
  exit 1
fi

preparar "$DIR_DATOS/esquema.sql"
preparar "$DIR_DATOS/datos-de-prueba.sql"

# «docker port» responde «127.0.0.1:49153»; el puerto es lo que va tras los dos puntos.
PUERTO="$(docker port "$CONTENEDOR" 5432/tcp | head -n 1 | sed 's/.*://')"
if [ -z "$PUERTO" ]; then
  echo "No se pudo averiguar el puerto de la base de pruebas."
  exit 1
fi

# --- 3. Pruebas --------------------------------------------------------------

# Los archivos comparten la base, así que se ejecutan uno tras otro.
# El n8n desechable entra a la red del contenedor de la base: la encuentra en
# 127.0.0.1:5432 sin publicar nada más. Por eso las pruebas reciben los nombres
# de los dos contenedores y la imagen.
cd "$DIR_AUTOMATIZACION" || exit 1
DATABASE_URL="postgresql://postgres:$CLAVE@127.0.0.1:$PUERTO/$BASE" \
CONTENEDOR_BASE="$CONTENEDOR" \
CONTENEDOR_N8N="$CONTENEDOR_N8N" \
IMAGEN_N8N="$IMAGEN_N8N" \
  node --test --test-concurrency=1 "$@" pruebas/*.test.js
