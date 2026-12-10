#!/usr/bin/env bash
#
# Sustituto de «docker» para las pruebas de scripts/tunel.sh.
#
# No habla con Docker ni con la red. Anota cada llamada y responde según los
# archivos del directorio del escenario, cuya ruta llega en PRUEBA_DIR:
#
#   llamadas              cada llamada recibida, una por renglón (lo escribe este sustituto)
#   registros             lo que imprime «docker compose ... logs tunel»
#   contenedor            estado del contenedor del túnel: «running» o «exited».
#                         Si el archivo no existe, el contenedor no existe.
#                         «docker compose ... rm tunel» borra este archivo y el de
#                         registros, como Docker borra el contenedor con sus registros.
#   falla                 subcomando de Compose que debe fallar, por ejemplo «rm»
#   env-al-reiniciar-n8n  copia del archivo de entorno de la prueba, tomada en el
#                         momento en que se reinicia n8n (lo escribe este sustituto)
#
# Una llamada que scripts/tunel.sh no debería hacer termina con código 64 y
# queda anotada, para que la prueba la detecte.

set -u

LLAMADA="$*"

no_prevista() {
  echo "docker-falso: llamada no prevista: docker $LLAMADA" >&2
  exit 64
}

if [ -z "${PRUEBA_DIR:-}" ] || [ ! -d "$PRUEBA_DIR" ]; then
  echo "docker-falso: falta el directorio del escenario (PRUEBA_DIR)." >&2
  exit 64
fi

echo "$LLAMADA" >> "$PRUEBA_DIR/llamadas"

# Forma esperada: compose [--profile <perfil>] <subcomando> [opciones] <servicio>
[ "${1:-}" = "compose" ] || no_prevista
shift
if [ "${1:-}" = "--profile" ]; then
  [ "$#" -ge 2 ] || no_prevista
  shift 2
fi
[ "$#" -ge 2 ] || no_prevista

subcomando="$1"
shift

# El servicio es siempre el último argumento.
servicio=""
for servicio in "$@"; do :; done

if [ -f "$PRUEBA_DIR/falla" ] && [ "$(cat "$PRUEBA_DIR/falla")" = "$subcomando" ]; then
  exit 1
fi

# Responde a «ps» como Compose: sin opciones solo cuenta el contenedor que
# corre; con --all, cualquiera; con --status, el que esté en ese estado.
listar_contenedor() {
  local estado="" filtro="running" previo="" argumento
  if [ -f "$PRUEBA_DIR/contenedor" ]; then
    estado="$(cat "$PRUEBA_DIR/contenedor")"
  fi
  for argumento in "$@"; do
    case "$argumento" in
      -a | --all) filtro="" ;;
    esac
    if [ "$previo" = "--status" ]; then
      filtro="$argumento"
    fi
    previo="$argumento"
  done
  if [ -n "$estado" ] && { [ -z "$filtro" ] || [ "$filtro" = "$estado" ]; }; then
    echo "0123456789ab"
  fi
}

case "$subcomando $servicio" in
  "up tunel")
    ;;
  "rm tunel")
    # Como en Docker: al borrar el contenedor desaparecen también sus registros.
    rm -f "$PRUEBA_DIR/contenedor" "$PRUEBA_DIR/registros"
    ;;
  "up n8n")
    # Deja constancia de qué dirección tenía guardada el archivo al reiniciar n8n.
    if [ -n "${PRUEBA_ARCHIVO_ENV:-}" ] && [ -f "$PRUEBA_ARCHIVO_ENV" ]; then
      cp "$PRUEBA_ARCHIVO_ENV" "$PRUEBA_DIR/env-al-reiniciar-n8n"
    fi
    ;;
  "logs tunel")
    if [ -f "$PRUEBA_DIR/registros" ]; then
      cat "$PRUEBA_DIR/registros"
    fi
    ;;
  "ps tunel")
    listar_contenedor "$@"
    ;;
  *)
    no_prevista
    ;;
esac

exit 0
