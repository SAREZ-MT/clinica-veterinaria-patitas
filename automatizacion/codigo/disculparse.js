// Nodo «Disculparse»: algo falló donde no se esperaba (la base no responde, un
// error del código). Quien escribió recibe una disculpa, sin detalles técnicos.

import { DISCULPA, mensajeParaTelegram } from "./comun.js";

/**
 * @param {object} actualizacion Lo que entregó el Telegram Trigger.
 * @returns {object | null} El mensaje para «Responder», o nada si no es un chat privado.
 */
export function disculparse(actualizacion) {
  const chat = actualizacion?.message?.chat;
  return chat?.type === "private" ? mensajeParaTelegram(chat.id, DISCULPA) : null;
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $ }) {
  const disculpa = disculparse($("Mensaje de Telegram").first().json);
  return disculpa ? [{ json: disculpa }] : [];
}
