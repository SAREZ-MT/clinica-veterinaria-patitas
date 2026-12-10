#!/usr/bin/env bash
#
# Pruebas del servidor MCP de la clínica.
#
# Qué hace:
#   1. Levanta un PostgreSQL 15 desechable en Docker, sin volumen.
#   2. Aplica datos/esquema.sql y después datos/datos-de-prueba.sql.
#   3. Ejecuta las pruebas de Node contra esa base. Cada prueba abre el servidor
#      como lo hace Claude Desktop y le habla por el protocolo MCP.
#   4. Borra el contenedor al terminar, también cuando algo falla.
#
# Uso (desde la carpeta mcp):
#   npm test
#   npm test -- --test-name-pattern="domingo"    solo las pruebas que coincidan
#
# Necesita Docker, la imagen postgres:15-alpine y haber ejecutado «npm install».
# Termina con código 0 si todo pasó y con 1 si algo falló.

set -u

IMAGEN="postgres:15-alpine"
BASE="clinica"
# Nombre único: el número de proceso y la hora evitan choques entre ejecuciones.
CONTENEDOR="clinica-pruebas-mcp-$$-$(date +%s)"

DIR_PRUEBAS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIR_MCP="$(dirname "$DIR_PRUEBAS")"
DIR_DATOS="$(dirname "$DIR_MCP")/datos"

# Borra el contenedor. Se ejecuta siempre al salir, por el «trap» de abajo.
limpiar() {
  docker rm --force --volumes "$CONTENEDOR" >/dev/null 2>&1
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
if ! docker image inspect "$IMAGEN" >/dev/null 2>&1; then
  echo "Falta la imagen $IMAGEN. Descárguela una vez con: docker pull $IMAGEN"
  exit 1
fi
if [ ! -d "$DIR_MCP/node_modules" ]; then
  echo "Faltan las dependencias. Ejecute «npm install» en la carpeta mcp."
  exit 1
fi

# --- 2. Base de datos desechable ---------------------------------------------

echo "Iniciando PostgreSQL 15 desechable ($CONTENEDOR)..."

# El servidor MCP corre fuera del contenedor, así que la base necesita un puerto.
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
cd "$DIR_MCP" || exit 1
DATABASE_URL="postgresql://postgres:$CLAVE@127.0.0.1:$PUERTO/$BASE" \
  node --test --test-concurrency=1 "$@" pruebas/*.test.js
