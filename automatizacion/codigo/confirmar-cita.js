// Nodo «Confirmar la cita»: la base agendó la cita; se le confirma al dueño.

import { lineaDeRadicado, mensajeParaTelegram } from "./comun.js";

/**
 * @param {object} pedido Lo que entregó «Redactar la respuesta»: el chat, el radicado y la cita pedida.
 * @param {object} fila La fila de «Agendar la cita»: `id_cita` y `veterinario`.
 */
export function confirmarCita(pedido, fila) {
  if (!fila?.id_cita) throw new Error("La base no devolvió la cita agendada.");
  const { id_mascota, mascota, fecha, hora } = pedido.cita;
  return mensajeParaTelegram(
    pedido.chat_id,
    [
      "Su cita quedó agendada.",
      "",
      lineaDeRadicado(pedido.radicado),
      `Cita: ${fila.id_cita}`,
      `Mascota: ${mascota} (${id_mascota})`,
      `Fecha: ${fecha}`,
      `Hora: ${hora}`,
      `Veterinario: ${fila.veterinario}`,
    ].join("\n"),
  );
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input, $ }) {
  return [{ json: confirmarCita($("Redactar la respuesta").first().json, $input.first().json) }];
}
