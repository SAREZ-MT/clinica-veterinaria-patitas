#!/usr/bin/env bash
#
# Pruebas de la base de datos de la clínica.
#
# Qué hace:
#   1. Levanta un PostgreSQL 15 desechable en Docker, sin puerto publicado y sin volumen.
#   2. Aplica datos/esquema.sql y después datos/datos-de-prueba.sql.
#   3. Copia datos/migraciones y datos/indicadores.sql al contenedor, para las
#      pruebas que los leen.
#   4. Ejecuta cada archivo datos/pruebas/NN-nombre.sql, en orden.
#   5. Borra el contenedor al terminar, también cuando algo falla.
#
# Uso:
#   bash datos/pruebas/ejecutar.sh              una línea por archivo de prueba
#   DETALLE=1 bash datos/pruebas/ejecutar.sh    muestra además cada comprobación
#
# Solo necesita Docker: la base se alcanza con «docker exec ... psql».
# Termina con código 0 si todo pasó y con 1 si algo falló.

set -u

IMAGEN="postgres:15-alpine"
BASE="clinica"
# Nombre único: el número de proceso y la hora evitan choques entre ejecuciones.
CONTENEDOR="clinica-pruebas-$$-$(date +%s)"

DIR_PRUEBAS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIR_DATOS="$(dirname "$DIR_PRUEBAS")"

# Lo que psql escribió en la última ejecución (avisos y errores).
SALIDA=""

# Borra el contenedor. Se ejecuta siempre al salir, por el «trap» de abajo.
limpiar() {
  docker rm --force --volumes "$CONTENEDOR" >/dev/null 2>&1
}
trap limpiar EXIT
trap 'exit 130' INT TERM

# Ejecuta un archivo SQL dentro del contenedor y guarda en SALIDA lo que psql escribió.
#   $1  archivo SQL
#   $2  nivel de detalle de los errores: «default» o «terse» (una línea por error)
# ON_ERROR_STOP=1 hace que psql se detenga en el primer error y devuelva un código distinto de 0.
ejecutar_sql() {
  SALIDA="$(docker exec --interactive "$CONTENEDOR" \
    psql --username postgres --dbname "$BASE" --no-psqlrc --quiet \
         --set ON_ERROR_STOP=1 --set VERBOSITY="$2" \
         --output /dev/null --file - < "$1" 2>&1)"
}

# Muestra SALIDA con sangría. psql llama «<stdin>» al archivo; se cambia por su nombre.
mostrar_salida() {
  printf '%s\n' "$SALIDA" | sed -e "s|<stdin>|$1|" -e 's/^/        /'
}

# Aplica un archivo del que dependen todas las pruebas. Si falla, no tiene sentido seguir.
preparar() {
  local archivo="$1" etiqueta="$2"
  if [ ! -f "$archivo" ]; then
    echo "FALLÓ   $etiqueta (el archivo no existe)"
    echo "Resultado: no se pudo preparar la base; no se ejecutó ninguna prueba."
    exit 1
  fi
  if ejecutar_sql "$archivo" default; then
    echo "OK      $etiqueta"
  else
    echo "FALLÓ   $etiqueta"
    mostrar_salida "$etiqueta"
    echo "Resultado: no se pudo preparar la base; no se ejecutó ninguna prueba."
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

# --- 2. Base de datos desechable ---------------------------------------------

echo "Iniciando PostgreSQL 15 desechable ($CONTENEDOR)..."

# --tmpfs deja los datos en memoria: no se crea ningún volumen.
# No se publica ningún puerto, así que la base no es alcanzable desde fuera del
# contenedor; por eso basta el acceso sin contraseña («trust») y no hay clave que guardar.
if ! docker run --detach --pull never \
      --name "$CONTENEDOR" \
      --tmpfs /var/lib/postgresql/data \
      --env POSTGRES_DB="$BASE" \
      --env POSTGRES_HOST_AUTH_METHOD=trust \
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

# --- 3. Esquema, datos y funciones de apoyo ----------------------------------

preparar "$DIR_DATOS/esquema.sql" "esquema.sql"
preparar "$DIR_DATOS/datos-de-prueba.sql" "datos-de-prueba.sql"
preparar "$DIR_PRUEBAS/utilidades.sql" "pruebas/utilidades.sql"

# La prueba de migraciones lee los scripts con «\i /migraciones/...», y psql
# corre dentro del contenedor: por eso la carpeta se copia allá.
if [ -d "$DIR_DATOS/migraciones" ]; then
  if ! docker cp "$DIR_DATOS/migraciones" "$CONTENEDOR:/migraciones" >/dev/null 2>&1; then
    echo "No se pudo copiar datos/migraciones al contenedor de pruebas."
    exit 1
  fi
fi

# La prueba de los indicadores lee las consultas de datos/indicadores.sql, y
# por la misma razón el archivo se copia al contenedor.
if [ -f "$DIR_DATOS/indicadores.sql" ]; then
  if ! docker cp "$DIR_DATOS/indicadores.sql" "$CONTENEDOR:/indicadores.sql" >/dev/null 2>&1; then
    echo "No se pudo copiar datos/indicadores.sql al contenedor de pruebas."
    exit 1
  fi
fi

# --- 4. Pruebas --------------------------------------------------------------

total=0
fallidas=0

for archivo in "$DIR_PRUEBAS"/[0-9][0-9]-*.sql; do
  [ -f "$archivo" ] || continue
  nombre="$(basename "$archivo")"
  total=$((total + 1))

  if ejecutar_sql "$archivo" terse; then
    # Cada comprobación que pasa deja un aviso «ok: ...».
    comprobaciones="$(printf '%s\n' "$SALIDA" | grep -c 'NOTICE:  ok: ')"
    if [ "$comprobaciones" -eq 0 ]; then
      # Un archivo que no comprueba nada no puede darse por bueno.
      fallidas=$((fallidas + 1))
      echo "FALLÓ   $nombre (no ejecutó ninguna comprobación)"
    else
      echo "OK      $nombre ($comprobaciones comprobaciones)"
      if [ "${DETALLE:-0}" = "1" ]; then
        printf '%s\n' "$SALIDA" | sed -n 's/^.*NOTICE:  ok: /        ok: /p'
      fi
    fi
  else
    fallidas=$((fallidas + 1))
    echo "FALLÓ   $nombre"
    # Se muestra solo lo que explica el fallo, sin las comprobaciones que sí pasaron.
    SALIDA="$(printf '%s\n' "$SALIDA" | grep -v 'NOTICE:  ok: ')"
    mostrar_salida "$nombre"
  fi
done

# --- 5. Resumen --------------------------------------------------------------

if [ "$total" -eq 0 ]; then
  echo "Resultado: no se encontró ningún archivo de prueba en $DIR_PRUEBAS."
  exit 1
fi
if [ "$fallidas" -gt 0 ]; then
  echo "Resultado: $((total - fallidas)) de $total archivos de prueba pasaron; fallaron $fallidas."
  exit 1
fi
echo "Resultado: $total de $total archivos de prueba pasaron."
exit 0
