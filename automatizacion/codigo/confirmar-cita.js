// Nodo «Confirmar la cita»: la base agendó la cita; se le confirma al dueño.

import { mensajeParaTelegram } from "./comun.js";
import { textoDeLaConfirmacion } from "./confirmacion.js";

/**
 * @param {object} pedido Lo que entregó «Redactar la respuesta»: el chat, el radicado y la cita pedida.
 * @param {object} fila La fila de «Agendar la cita»: `id_cita` y `veterinario`.
 */
export function confirmarCita(pedido, fila) {
  if (!fila?.id_cita) throw new Error("La base no devolvió la cita agendada.");
  const { id_mascota, mascota, fecha, hora } = pedido.cita;
  return mensajeParaTelegram(
    pedido.chat_id,
    textoDeLaConfirmacion({ radicado: pedido.radicado, id_cita: fila.id_cita, mascota, id_mascota, fecha, hora, veterinario: fila.veterinario }),
  );
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input, $ }) {
  return [{ json: confirmarCita($("Redactar la respuesta").first().json, $input.first().json) }];
}
