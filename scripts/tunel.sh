#!/usr/bin/env bash
# Abre o cierra el túnel HTTPS público hacia el n8n local.
#
# Telegram solo entrega los mensajes del bot a direcciones HTTPS públicas.
# Este script levanta un túnel de Cloudflare (no requiere cuenta), toma la
# dirección que le asignan y reinicia n8n con esa dirección en WEBHOOK_URL.
#
# Uso: scripts/tunel.sh iniciar | apagar | estado
set -euo pipefail

cd "$(dirname "$0")/.."

ARCHIVO_ENV=".env"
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

# Busca en los registros del túnel la dirección pública asignada.
leer_url_tunel() {
  docker compose --profile tunel logs --no-color tunel 2>&1 \
    | grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' \
    | tail -n 1 || true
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
    echo "No se obtuvo la dirección del túnel. Revise: docker compose --profile tunel logs tunel" >&2
    exit 1
  fi

  guardar_webhook_url "${url}/"
  docker compose up -d n8n

  echo "Túnel activo: ${url}"
  echo "Si el bot no responde, desactive y vuelva a activar el flujo en n8n"
  echo "para que registre el webhook con la dirección nueva."
}

apagar() {
  docker compose --profile tunel rm --stop --force tunel
  guardar_webhook_url "$URL_LOCAL"
  docker compose up -d n8n
  echo "Túnel cerrado. n8n vuelve a ser solo local: ${URL_LOCAL}"
}

estado() {
  local url
  url="$(leer_url_tunel)"
  if [ -n "$url" ]; then
    echo "Túnel activo: ${url}"
  else
    echo "No hay túnel activo."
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
