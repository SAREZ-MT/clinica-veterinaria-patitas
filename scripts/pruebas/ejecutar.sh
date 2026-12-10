#!/usr/bin/env bash
#
# Pruebas del túnel: scripts/tunel.sh y la imagen del túnel en docker-compose.yml.
#
# Qué hace:
#   1. Crea un directorio temporal y, para cada prueba, copia allí scripts/tunel.sh
#      dentro de una carpeta que imita la raíz del repositorio.
#   2. Pone primero en PATH los sustitutos de «docker» y «sleep» de esta carpeta.
#   3. Ejecuta cada prueba con un archivo de entorno temporal propio.
#   4. Borra el directorio temporal al terminar, también cuando algo falla.
#
# No necesita Docker ni red, no abre ningún túnel y nunca lee ni escribe el
# archivo .env del repositorio: el script se ejecuta desde la copia temporal.
#
# Uso:
#   bash scripts/pruebas/ejecutar.sh              una línea por prueba
#   DETALLE=1 bash scripts/pruebas/ejecutar.sh    muestra además cada comprobación
#
# Termina con código 0 si todo pasó y con 1 si algo falló.

set -u

DIR_PRUEBAS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIR_REPO="$(cd "$DIR_PRUEBAS/../.." && pwd)"
GUION="$DIR_REPO/scripts/tunel.sh"
COMPOSE="$DIR_REPO/docker-compose.yml"

URL_LOCAL="http://localhost:5678/"
# Dirección de ejemplo: la que anuncia registros/tunel-creado.txt.
URL_TUNEL="https://clinica-patitas-prueba-uno.trycloudflare.com"
# La más reciente de las dos que anuncia registros/dos-anuncios.txt.
URL_TUNEL_RECIENTE="https://clinica-patitas-prueba-dos.trycloudflare.com"

# Lo que «iniciar» escribe cuando se queda sin dirección: antes y después de los
# renglones de los registros, y cuando Cloudflare responde 429.
SIN_DIRECCION="No se obtuvo la dirección del túnel. Últimos renglones de sus registros:"
TUNEL_BORRADO="El contenedor del túnel se detuvo y se borró. La dirección guardada y n8n no cambiaron."
DEMASIADAS_SOLICITUDES="$(printf '%s\n' \
  "Cloudflare se negó a crear el túnel porque recibió demasiadas solicitudes (error 429)." \
  "Espere unos minutos y repita: scripts/tunel.sh iniciar")"

# Estado de la prueba en curso.
NOMBRE=""               # nombre que se muestra en la línea de resultado
CASO=""                 # directorio temporal de la prueba
ARCHIVO_ENV_PRUEBA=""   # archivo de entorno de la prueba
CODIGO=""               # código de salida de la última ejecución del script
SALIDA=""               # lo que el script escribió en la salida estándar
ERRORES=""              # lo que el script escribió en la salida de errores
comprobaciones=0
aciertos=""
fallos=""

total=0
fallidas=0

# --- 1. Requisitos y directorio temporal --------------------------------------

for archivo in "$GUION" "$COMPOSE" "$DIR_PRUEBAS/docker-falso.sh" "$DIR_PRUEBAS/sleep-falso.sh"; do
  if [ ! -f "$archivo" ]; then
    echo "Falta el archivo $archivo. No se ejecutó ninguna prueba."
    exit 1
  fi
done

if ! TEMPORAL="$(mktemp -d "${TMPDIR:-/tmp}/pruebas-tunel.XXXXXX")"; then
  echo "No se pudo crear el directorio temporal. No se ejecutó ninguna prueba."
  exit 1
fi

# El directorio temporal se borra siempre al salir.
trap 'rm -rf "$TEMPORAL"' EXIT
trap 'exit 130' INT TERM

# Los sustitutos se instalan con el nombre del programa que reemplazan.
mkdir "$TEMPORAL/bin"
cp "$DIR_PRUEBAS/docker-falso.sh" "$TEMPORAL/bin/docker"
cp "$DIR_PRUEBAS/sleep-falso.sh" "$TEMPORAL/bin/sleep"
chmod +x "$TEMPORAL/bin/docker" "$TEMPORAL/bin/sleep"

# --- 2. Escenario de cada prueba ----------------------------------------------

# Contenido del archivo de entorno antes de que el script lo toque.
#   $1  valor de WEBHOOK_URL
env_inicial() {
  printf '%s\n' \
    '# Archivo de entorno de prueba: no contiene claves reales.' \
    "WEBHOOK_URL=$1" \
    'DATABASE_URL=valor-de-prueba' \
    'TELEGRAM_BOT_TOKEN=valor-de-prueba'
}

# Contenido esperado después de que el script guarda una dirección: las demás
# líneas quedan intactas y WEBHOOK_URL pasa al final.
#   $1  valor de WEBHOOK_URL
env_guardado() {
  printf '%s\n' \
    '# Archivo de entorno de prueba: no contiene claves reales.' \
    'DATABASE_URL=valor-de-prueba' \
    'TELEGRAM_BOT_TOKEN=valor-de-prueba' \
    "WEBHOOK_URL=$1"
}

escribir_env() {
  env_inicial "$1" > "$ARCHIVO_ENV_PRUEBA"
}

# Lo que cloudflared dejó escrito: un archivo de registros/, sin la extensión.
usar_registros() {
  cp "$DIR_PRUEBAS/registros/$1.txt" "$CASO/escenario/registros"
}

# Los renglones de un archivo de registros/, con la sangría con que los muestra el script.
renglones_de() {
  sed 's/^/    /' "$DIR_PRUEBAS/registros/$1.txt"
}

# Estado del contenedor del túnel: «running» o «exited».
contenedor_del_tunel() {
  printf '%s\n' "$1" > "$CASO/escenario/contenedor"
}

# Hace que «docker compose <subcomando>» termine con error.
docker_falla_en() {
  printf '%s\n' "$1" > "$CASO/escenario/falla"
}

# Ejecuta la copia de scripts/tunel.sh con el subcomando indicado.
# PATH solo tiene los sustitutos y los programas del sistema: el Docker real
# queda fuera de alcance.
ejecutar_tunel() {
  PATH="$TEMPORAL/bin:/usr/bin:/bin" \
  TMPDIR="$CASO/tmp" \
  ARCHIVO_ENV="$ARCHIVO_ENV_PRUEBA" \
  PRUEBA_DIR="$CASO/escenario" \
  PRUEBA_ARCHIVO_ENV="$ARCHIVO_ENV_PRUEBA" \
    "$CASO/repo/scripts/tunel.sh" "$@" > "$CASO/salida" 2> "$CASO/errores"
  CODIGO=$?
  SALIDA="$(cat "$CASO/salida")"
  ERRORES="$(cat "$CASO/errores")"
}

# Llamadas a Docker que cambian algo (levantar o borrar contenedores), en orden.
# Las consultas («logs», «ps») no se listan.
cambios_en_docker() {
  if [ -f "$CASO/escenario/llamadas" ]; then
    grep -E '^compose (--profile [a-z0-9]+ )?(up|rm) ' "$CASO/escenario/llamadas" || true
  fi
}

# Dirección que tenía guardada el archivo de entorno cuando se reinició n8n.
direccion_al_reiniciar_n8n() {
  if [ -f "$CASO/escenario/env-al-reiniciar-n8n" ]; then
    grep '^WEBHOOK_URL=' "$CASO/escenario/env-al-reiniciar-n8n" || true
  else
    echo "(n8n no se reinició)"
  fi
}

# Imagen del servicio «tunel» en docker-compose.yml.
imagen_del_tunel() {
  awk '
    /^  tunel:[[:space:]]*$/ { dentro = 1; next }
    dentro && /^  [^ #]/     { dentro = 0 }
    dentro && /^    image:/  { print $2; exit }
  ' "$COMPOSE"
}

# --- 3. Comprobaciones --------------------------------------------------------

sangrar() {
  sed 's/^/            /'
}

anotar_acierto() {
  aciertos="${aciertos}        ok: $1"$'\n'
}

#   $1  qué se comprobaba   $2  lo esperado   $3  lo obtenido
anotar_fallo() {
  fallos="${fallos}        no se cumple: $1"$'\n'
  fallos="${fallos}          se esperaba:"$'\n'"$(printf '%s\n' "$2" | sangrar)"$'\n'
  fallos="${fallos}          se obtuvo:"$'\n'"$(printf '%s\n' "$3" | sangrar)"$'\n'
}

#   $1  qué se comprueba   $2  valor esperado   $3  valor obtenido
comprobar_igual() {
  comprobaciones=$((comprobaciones + 1))
  if [ "$2" = "$3" ]; then
    anotar_acierto "$1"
  else
    anotar_fallo "$1" "$2" "$3"
  fi
}

#   $1  qué se comprueba   $2  expresión regular extendida   $3  texto
comprobar_coincide() {
  comprobaciones=$((comprobaciones + 1))
  if printf '%s\n' "$3" | grep -Eq -- "$2"; then
    anotar_acierto "$1"
  else
    anotar_fallo "$1" "un texto con la forma $2" "$3"
  fi
}

# El script solo puede escribir en el archivo que recibe en ARCHIVO_ENV.
comprobar_que_no_crea_otro_env() {
  comprobaciones=$((comprobaciones + 1))
  if [ ! -e "$CASO/repo/.env" ]; then
    anotar_acierto "no crea un .env junto al script"
  else
    anotar_fallo "no crea un .env junto al script" "que no exista $CASO/repo/.env" "existe"
  fi
}

# Lo que cumple «estado» en cualquier situación: solo consulta.
comprobar_que_estado_solo_consulta() {
  comprobar_igual "termina con código 0" "0" "$CODIGO"
  comprobar_igual "no escribe errores" "" "$ERRORES"
  comprobar_igual "no levanta ni borra contenedores" "" "$(cambios_en_docker)"
  comprobar_que_no_crea_otro_env
}

# Abre una prueba con un escenario limpio: copia del script, archivo de entorno
# con la dirección local, ningún contenedor y ningún registro.
#   $1  nombre de la prueba
empezar_prueba() {
  total=$((total + 1))
  NOMBRE="$1"
  comprobaciones=0
  aciertos=""
  fallos=""
  CODIGO=""
  SALIDA=""
  ERRORES=""

  CASO="$TEMPORAL/caso-$total"
  mkdir -p "$CASO/repo/scripts" "$CASO/escenario" "$CASO/tmp"
  cp -p "$GUION" "$CASO/repo/scripts/tunel.sh"
  ARCHIVO_ENV_PRUEBA="$CASO/entorno"
  escribir_env "$URL_LOCAL"
}

# Cierra la prueba en curso y escribe su línea de resultado.
terminar_prueba() {
  if [ -n "$fallos" ]; then
    fallidas=$((fallidas + 1))
    echo "FALLÓ   $NOMBRE"
    printf '%s' "$fallos"
  elif [ "$comprobaciones" -eq 0 ]; then
    # Una prueba que no comprueba nada no puede darse por buena.
    fallidas=$((fallidas + 1))
    echo "FALLÓ   $NOMBRE (no ejecutó ninguna comprobación)"
  else
    if [ "$comprobaciones" -eq 1 ]; then
      echo "OK      $NOMBRE (1 comprobación)"
    else
      echo "OK      $NOMBRE ($comprobaciones comprobaciones)"
    fi
    if [ "${DETALLE:-0}" = "1" ]; then
      printf '%s' "$aciertos"
    fi
  fi
}

# --- 4. Pruebas ---------------------------------------------------------------
#
# Los archivos de registros/ reproducen lo que escribe cloudflared 2026.12.0,
# con el prefijo que añade «docker compose logs». Se armaron a partir de su
# código fuente (cmd/cloudflared/tunnel/quick_tunnel.go y
# cmd/cloudflared/cliutil/logger.go): no son capturas de un túnel real.
# La excepción es demasiadas-solicitudes.txt: sus dos últimos renglones son los
# que dejó cloudflared en la primera ejecución real, el 2026-12-10.

# Comportamiento que ya existía: «iniciar» guarda la dirección pública y reinicia n8n.
empezar_prueba "iniciar: guarda la dirección asignada y reinicia n8n"
usar_registros tunel-creado

ejecutar_tunel iniciar

comprobar_igual "termina con código 0" "0" "$CODIGO"
comprobar_igual "anuncia la dirección asignada" \
  "$(printf '%s\n' \
    "Túnel activo: $URL_TUNEL" \
    "Si el bot no responde, desactive y vuelva a activar el flujo en n8n" \
    "para que registre el webhook con la dirección nueva.")" \
  "$SALIDA"
comprobar_igual "no escribe errores" "" "$ERRORES"
comprobar_igual "guarda la dirección pública y conserva las demás líneas" \
  "$(env_guardado "$URL_TUNEL/")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_igual "levanta el túnel y después reinicia n8n" \
  "$(printf '%s\n' \
    "compose --profile tunel up -d --force-recreate tunel" \
    "compose up -d n8n")" \
  "$(cambios_en_docker)"
comprobar_igual "n8n se reinicia con la dirección pública ya guardada" \
  "WEBHOOK_URL=$URL_TUNEL/" "$(direccion_al_reiniciar_n8n)"
comprobar_que_no_crea_otro_env
terminar_prueba

# Punto 1: la dirección del servicio de Cloudflare que aparece en un mensaje de
# error no es la del túnel.
empezar_prueba "iniciar: descarta la dirección del servicio de Cloudflare"
usar_registros error-del-servicio

ejecutar_tunel iniciar

comprobar_igual "termina con código 1" "1" "$CODIGO"
comprobar_igual "no anuncia ningún túnel" "" "$SALIDA"
comprobar_igual "muestra como motivo los renglones de los registros, sin hablar de solicitudes" \
  "$(printf '%s\n' "$SIN_DIRECCION" "$(renglones_de error-del-servicio)" "$TUNEL_BORRADO")" \
  "$ERRORES"
comprobar_igual "deja el archivo de entorno como estaba" \
  "$(env_inicial "$URL_LOCAL")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_igual "levanta el túnel y después lo borra" \
  "$(printf '%s\n' \
    "compose --profile tunel up -d --force-recreate tunel" \
    "compose --profile tunel rm --stop --force tunel")" \
  "$(cambios_en_docker)"
comprobar_igual "no reinicia n8n" "(n8n no se reinició)" "$(direccion_al_reiniciar_n8n)"
comprobar_que_no_crea_otro_env
terminar_prueba

# Los registros de un contenedor que arrancó dos veces conservan los dos
# anuncios: la dirección del túnel es la del más reciente.
empezar_prueba "iniciar: con dos direcciones anunciadas, toma la más reciente"
usar_registros dos-anuncios

ejecutar_tunel iniciar

comprobar_igual "termina con código 0" "0" "$CODIGO"
comprobar_igual "anuncia la dirección más reciente" \
  "$(printf '%s\n' \
    "Túnel activo: $URL_TUNEL_RECIENTE" \
    "Si el bot no responde, desactive y vuelva a activar el flujo en n8n" \
    "para que registre el webhook con la dirección nueva.")" \
  "$SALIDA"
comprobar_igual "no escribe errores" "" "$ERRORES"
comprobar_igual "guarda la dirección más reciente y conserva las demás líneas" \
  "$(env_guardado "$URL_TUNEL_RECIENTE/")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_igual "levanta el túnel y después reinicia n8n" \
  "$(printf '%s\n' \
    "compose --profile tunel up -d --force-recreate tunel" \
    "compose up -d n8n")" \
  "$(cambios_en_docker)"
comprobar_igual "n8n se reinicia con la dirección más reciente ya guardada" \
  "WEBHOOK_URL=$URL_TUNEL_RECIENTE/" "$(direccion_al_reiniciar_n8n)"
comprobar_que_no_crea_otro_env
terminar_prueba

# Primera ejecución real: Cloudflare respondió 429, el contenedor terminó y el
# script solo decía que revisaran los registros.
empezar_prueba "iniciar: explica el rechazo de Cloudflare por demasiadas solicitudes y borra el túnel"
usar_registros demasiadas-solicitudes
contenedor_del_tunel exited

ejecutar_tunel iniciar

comprobar_igual "termina con código 1" "1" "$CODIGO"
comprobar_igual "no anuncia ningún túnel" "" "$SALIDA"
comprobar_igual "muestra los renglones de los registros, explica el 429 y pide esperar" \
  "$(printf '%s\n' "$SIN_DIRECCION" "$(renglones_de demasiadas-solicitudes)" "$DEMASIADAS_SOLICITUDES" "$TUNEL_BORRADO")" \
  "$ERRORES"
comprobar_igual "deja el archivo de entorno como estaba" \
  "$(env_inicial "$URL_LOCAL")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_igual "levanta el túnel y después lo borra" \
  "$(printf '%s\n' \
    "compose --profile tunel up -d --force-recreate tunel" \
    "compose --profile tunel rm --stop --force tunel")" \
  "$(cambios_en_docker)"
comprobar_igual "no reinicia n8n" "(n8n no se reinició)" "$(direccion_al_reiniciar_n8n)"
comprobar_que_no_crea_otro_env
terminar_prueba

# El motivo son los últimos renglones, no los registros enteros.
empezar_prueba "iniciar: de unos registros largos muestra solo los últimos diez renglones"
# Doce renglones numerados y, al final, el del error: trece en total.
{
  for numero in 1 2 3 4 5 6 7 8 9 10 11 12; do
    echo "tunel-1  | 2026-12-10T15:04:01Z INF renglón $numero"
  done
  tail -n 1 "$DIR_PRUEBAS/registros/error-del-servicio.txt"
} > "$CASO/escenario/registros"

ejecutar_tunel iniciar

comprobar_igual "termina con código 1" "1" "$CODIGO"
comprobar_igual "muestra del renglón 4 al del error" \
  "$(printf '%s\n' \
    "$SIN_DIRECCION" \
    "$(for numero in 4 5 6 7 8 9 10 11 12; do echo "    tunel-1  | 2026-12-10T15:04:01Z INF renglón $numero"; done)" \
    "$(renglones_de error-del-servicio | tail -n 1)" \
    "$TUNEL_BORRADO")" \
  "$ERRORES"
terminar_prueba

# Si el túnel no se puede borrar, puede quedar abierto sin que n8n lo use.
empezar_prueba "iniciar: si no puede borrar el túnel, avisa que puede seguir abierto"
docker_falla_en rm

ejecutar_tunel iniciar

comprobar_igual "termina con código 1" "1" "$CODIGO"
comprobar_igual "no anuncia ningún túnel" "" "$SALIDA"
comprobar_igual "dice que no hay registros y cómo cerrar el túnel" \
  "$(printf '%s\n' \
    "$SIN_DIRECCION" \
    "    (el túnel no escribió nada)" \
    "No se pudo detener el túnel: n8n puede seguir visible desde internet." \
    "Ciérrelo con: scripts/tunel.sh apagar")" \
  "$ERRORES"
comprobar_igual "deja el archivo de entorno como estaba" \
  "$(env_inicial "$URL_LOCAL")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_igual "levanta el túnel e intenta borrarlo" \
  "$(printf '%s\n' \
    "compose --profile tunel up -d --force-recreate tunel" \
    "compose --profile tunel rm --stop --force tunel")" \
  "$(cambios_en_docker)"
comprobar_igual "no reinicia n8n" "(n8n no se reinició)" "$(direccion_al_reiniciar_n8n)"
comprobar_que_no_crea_otro_env
terminar_prueba

# Comportamiento que ya existía: «apagar» deja la dirección local y reinicia n8n.
empezar_prueba "apagar: deja la dirección local y reinicia n8n"
escribir_env "$URL_TUNEL/"
usar_registros tunel-creado
contenedor_del_tunel running

ejecutar_tunel apagar

comprobar_igual "termina con código 0" "0" "$CODIGO"
comprobar_igual "informa que el túnel quedó cerrado" \
  "Túnel cerrado. n8n vuelve a ser solo local: $URL_LOCAL" "$SALIDA"
comprobar_igual "no escribe errores" "" "$ERRORES"
comprobar_igual "guarda la dirección local y conserva las demás líneas" \
  "$(env_guardado "$URL_LOCAL")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_igual "borra el túnel y después reinicia n8n" \
  "$(printf '%s\n' \
    "compose --profile tunel rm --stop --force tunel" \
    "compose up -d n8n")" \
  "$(cambios_en_docker)"
comprobar_igual "n8n se reinicia con la dirección local ya guardada" \
  "WEBHOOK_URL=$URL_LOCAL" "$(direccion_al_reiniciar_n8n)"
comprobar_que_no_crea_otro_env
terminar_prueba

# Punto 3: si «apagar» falla a la mitad, el archivo ya tiene la dirección local.
empezar_prueba "apagar: restaura la dirección local antes de detener el túnel"
escribir_env "$URL_TUNEL/"
usar_registros tunel-creado
contenedor_del_tunel running
docker_falla_en rm

ejecutar_tunel apagar

comprobar_igual "termina con código 1" "1" "$CODIGO"
comprobar_igual "no dice que el túnel quedó cerrado" "" "$SALIDA"
comprobar_igual "explica qué falló y qué quedó hecho" \
  "$(printf '%s\n' \
    "No se pudo detener el túnel: n8n puede seguir visible desde internet." \
    "La dirección local ya quedó guardada. Repita: scripts/tunel.sh apagar")" \
  "$ERRORES"
comprobar_igual "el archivo de entorno ya tiene la dirección local" \
  "$(env_guardado "$URL_LOCAL")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_igual "intenta borrar el túnel y no reinicia n8n" \
  "compose --profile tunel rm --stop --force tunel" "$(cambios_en_docker)"
comprobar_que_no_crea_otro_env
terminar_prueba

# Comportamiento que ya existía: «estado» sin túnel y sin registros.
empezar_prueba "estado: sin nada corriendo, no hay túnel activo"

ejecutar_tunel estado

comprobar_igual "informa que no hay túnel" "No hay túnel activo." "$SALIDA"
comprobar_igual "deja el archivo de entorno como estaba" \
  "$(env_inicial "$URL_LOCAL")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_que_estado_solo_consulta
terminar_prueba

# Comportamiento que ya existía: «estado» con el túnel abierto muestra su dirección.
empezar_prueba "estado: con el túnel corriendo, muestra su dirección"
escribir_env "$URL_TUNEL/"
usar_registros tunel-creado
contenedor_del_tunel running

ejecutar_tunel estado

comprobar_igual "muestra la dirección asignada" "Túnel activo: $URL_TUNEL" "$SALIDA"
comprobar_igual "deja el archivo de entorno como estaba" \
  "$(env_inicial "$URL_TUNEL/")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_que_estado_solo_consulta
terminar_prueba

# Punto 2: los registros de un contenedor detenido siguen mostrando la dirección,
# pero el túnel ya no está activo.
empezar_prueba "estado: con el contenedor detenido, no hay túnel activo"
escribir_env "$URL_TUNEL/"
usar_registros tunel-creado
contenedor_del_tunel exited

ejecutar_tunel estado

comprobar_igual "informa que no hay túnel" "No hay túnel activo." "$SALIDA"
comprobar_igual "deja el archivo de entorno como estaba" \
  "$(env_inicial "$URL_TUNEL/")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_que_estado_solo_consulta
terminar_prueba

# Punto 1, visto desde «estado»: con el contenedor corriendo y solo el mensaje
# de error en los registros, no hay dirección que mostrar.
empezar_prueba "estado: no toma por túnel la dirección del servicio de Cloudflare"
usar_registros error-del-servicio
contenedor_del_tunel running

ejecutar_tunel estado

comprobar_igual "avisa que el túnel aún no tiene dirección" \
  "$(printf '%s\n' \
    "El contenedor del túnel está corriendo, pero todavía no tiene una dirección asignada." \
    "Revise: docker compose --profile tunel logs tunel")" \
  "$SALIDA"
comprobar_igual "deja el archivo de entorno como estaba" \
  "$(env_inicial "$URL_LOCAL")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_que_estado_solo_consulta
terminar_prueba

# Si Docker no responde no se sabe si hay túnel: no se puede decir que no lo hay.
empezar_prueba "estado: si Docker no responde, lo dice y termina con error"
escribir_env "$URL_TUNEL/"
usar_registros tunel-creado
contenedor_del_tunel running
docker_falla_en ps

ejecutar_tunel estado

comprobar_igual "termina con código 1" "1" "$CODIGO"
comprobar_igual "no dice que hay túnel ni que no lo hay" "" "$SALIDA"
comprobar_igual "explica que no pudo consultar a Docker" \
  "$(printf '%s\n' \
    "No se pudo consultar a Docker: no se sabe si hay un túnel activo." \
    "Compruebe que Docker esté en ejecución. Para ver el motivo: docker compose --profile tunel ps tunel")" \
  "$ERRORES"
comprobar_igual "deja el archivo de entorno como estaba" \
  "$(env_inicial "$URL_TUNEL/")" "$(cat "$ARCHIVO_ENV_PRUEBA")"
comprobar_igual "no levanta ni borra contenedores" "" "$(cambios_en_docker)"
comprobar_que_no_crea_otro_env
terminar_prueba

# Punto 4: la imagen del túnel tiene una versión exacta, no «latest».
empezar_prueba "docker-compose.yml: la imagen del túnel tiene una versión exacta"
comprobar_coincide "la imagen es cloudflare/cloudflared con una versión de tres números" \
  '^cloudflare/cloudflared:[0-9]+\.[0-9]+\.[0-9]+$' "$(imagen_del_tunel)"
terminar_prueba

# --- 5. Resumen ---------------------------------------------------------------

if [ "$fallidas" -gt 0 ]; then
  echo "Resultado: $((total - fallidas)) de $total pruebas pasaron; fallaron $fallidas."
  exit 1
fi
echo "Resultado: $total de $total pruebas pasaron."
exit 0
