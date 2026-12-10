#!/usr/bin/env bash
# Abre o cierra el túnel HTTPS público hacia el n8n local.
#
# Telegram solo entrega los mensajes del bot a direcciones HTTPS públicas.
# Este script levanta un túnel de Cloudflare (no requiere cuenta), toma la
# dirección que le asignan y reinicia n8n con esa dirección en WEBHOOK_URL.
#
# Uso: scripts/tunel.sh iniciar | apagar | estado
#
# Mientras el túnel está abierto queda publicado todo n8n, no solo los
# webhooks. La evaluación y las pruebas están en scripts/README.md.
set -euo pipefail

cd "$(dirname "$0")/.."

# Archivo donde se guarda WEBHOOK_URL. Docker Compose lee siempre el .env de la
# raíz del repositorio; la variable existe para que las pruebas trabajen sobre
# un archivo temporal y nunca toquen el .env real.
ARCHIVO_ENV="${ARCHIVO_ENV:-.env}"
URL_LOCAL="http://localhost:5678/"

# Reemplaza la línea WEBHOOK_URL del archivo .env y conserva las demás.
guardar_webhook_url() {
  local url="$1"
  local temporal
  temporal="$(mktemp)"
  if [ -f "$ARCHIVO_ENV" ]; then
    grep -v '^WEBHOOK_URL=' "$ARCHIVO_ENV" > "$temporal" || true
  fi
  printf 'WEBHOOK_URL=%s\n' "$url" >> "$temporal"
  mv "$temporal" "$ARCHIVO_ENV"
}

# Forma de una dirección de túnel rápido.
PATRON_DIRECCION='https://[a-z0-9-]+\.trycloudflare\.com'
# Renglón con el que cloudflared anuncia la dirección asignada: va sola, entre
# las barras de un recuadro.
#   ... INF |  https://palabras-al-azar.trycloudflare.com      |
PATRON_ANUNCIO="[|][[:space:]]+${PATRON_DIRECCION}[[:space:]]+[|][[:space:]]*\$"

# Busca en los registros del túnel la dirección pública asignada.
#
# Solo vale la del anuncio. La dirección del servicio de Cloudflare
# (https://api.trycloudflare.com/tunnel) tiene la misma terminación, pero
# aparece dentro de los mensajes de error y nunca sola en el recuadro.
leer_url_tunel() {
  docker compose --profile tunel logs --no-color tunel 2>&1 \
    | grep -E "$PATRON_ANUNCIO" \
    | grep -Eo "$PATRON_DIRECCION" \
    | tail -n 1 || true
}

# Termina «iniciar» cuando el túnel no entregó su dirección: muestra el motivo,
# borra el contenedor del túnel y sale con código 1. No toca el archivo .env ni
# n8n, así que no queda un túnel abierto que n8n no esté usando.
terminar_sin_direccion() {
  # El motivo está en los registros. Se leen antes de borrar el contenedor,
  # porque se borran con él.
  local ultimos
  ultimos="$(docker compose --profile tunel logs --no-color tunel 2>&1 | tail -n 10 || true)"

  echo "No se obtuvo la dirección del túnel. Últimos renglones de sus registros:" >&2
  printf '%s\n' "${ultimos:-(el túnel no escribió nada)}" | sed 's/^/    /' >&2

  # Cloudflare limita cuántos túneles rápidos se piden en poco tiempo.
  case "$ultimos" in
    *"status 429"*)
      echo "Cloudflare se negó a crear el túnel porque recibió demasiadas solicitudes (error 429)." >&2
      echo "Espere unos minutos y repita: scripts/tunel.sh iniciar" >&2
      ;;
  esac

  if docker compose --profile tunel rm --stop --force tunel; then
    echo "El contenedor del túnel se detuvo y se borró. La dirección guardada y n8n no cambiaron." >&2
  else
    echo "No se pudo detener el túnel: n8n puede seguir visible desde internet." >&2
    echo "Ciérrelo con: scripts/tunel.sh apagar" >&2
  fi
  exit 1
}

iniciar() {
  # Se recrea el contenedor para que sus registros solo tengan la dirección nueva.
  docker compose --profile tunel up -d --force-recreate tunel

  local url=""
  for _ in $(seq 1 30); do
    url="$(leer_url_tunel)"
    [ -n "$url" ] && break
    sleep 2
  done

  if [ -z "$url" ]; then
    terminar_sin_direccion
  fi

  guardar_webhook_url "${url}/"
  docker compose up -d n8n

  echo "Túnel activo: ${url}"
  echo "Si el bot no responde, desactive y vuelva a activar el flujo en n8n"
  echo "para que registre el webhook con la dirección nueva."
}

apagar() {
  # Primero el archivo: si algo falla después, la dirección pública ya no queda
  # guardada y el siguiente arranque de n8n usa la local.
  guardar_webhook_url "$URL_LOCAL"

  if ! docker compose --profile tunel rm --stop --force tunel; then
    echo "No se pudo detener el túnel: n8n puede seguir visible desde internet." >&2
    echo "La dirección local ya quedó guardada. Repita: scripts/tunel.sh apagar" >&2
    exit 1
  fi

  docker compose up -d n8n
  echo "Túnel cerrado. n8n vuelve a ser solo local: ${URL_LOCAL}"
}

estado() {
  # Se le pregunta a Docker si el contenedor del túnel está corriendo. Los
  # registros no sirven para saberlo: se conservan después de que se detiene.
  local contenedores
  if ! contenedores="$(docker compose --profile tunel ps --status running --quiet tunel 2>/dev/null)"; then
    # Sin respuesta de Docker no se puede decir que no hay túnel.
    echo "No se pudo consultar a Docker: no se sabe si hay un túnel activo." >&2
    echo "Compruebe que Docker esté en ejecución. Para ver el motivo: docker compose --profile tunel ps tunel" >&2
    exit 1
  fi

  if [ -z "$contenedores" ]; then
    echo "No hay túnel activo."
    return
  fi

  local url
  url="$(leer_url_tunel)"
  if [ -n "$url" ]; then
    echo "Túnel activo: ${url}"
  else
    echo "El contenedor del túnel está corriendo, pero todavía no tiene una dirección asignada."
    echo "Revise: docker compose --profile tunel logs tunel"
  fi
}

case "${1:-}" in
  iniciar) iniciar ;;
  apagar) apagar ;;
  estado) estado ;;
  *)
    echo "Uso: scripts/tunel.sh iniciar | apagar | estado" >&2
    exit 2
    ;;
esac
