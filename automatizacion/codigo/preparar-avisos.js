// Nodo «Preparar los avisos»: un mensaje por cada chat registrado como personal
// de la clínica, solo cuando la solicitud quedó escalada. Lo decide el flujo
// con lo que quedó guardado, no el modelo.

import { escaparHtml } from "./comun.js";

/**
 * El aviso con la cita de la solicitud, si tiene una, en la línea que sigue al
 * título. El título lo escribe el flujo y ocupa la primera línea; lo que
 * escribió quien envió el mensaje va siempre al final, así que no puede
 * hacerse pasar por esta línea.
 */
function conLaCita(aviso, cita) {
  if (!cita?.id_cita) return aviso;
  const [titulo, ...resto] = aviso.split("\n");
  return [titulo, escaparHtml(`Cita agendada con este mensaje: ${cita.id_cita} (${cita.fecha} ${cita.hora})`), ...resto].join("\n");
}

/**
 * @param {object} decision Lo que entregó «Decidir la atención»: trae el texto del `aviso`.
 * @param {object} fila La fila de «Registrar la decisión»: `escalada`, los chats
 *   del `personal` y la `cita` de la solicitud, leída de la base, si tiene una.
 * @returns {{ chat_id: number, respuesta: string }[]} Vacío si no hay a quién avisar.
 */
export function avisosParaElPersonal(decision, fila) {
  if (!decision?.aviso || fila?.escalada !== true || !Array.isArray(fila.personal)) return [];
  const aviso = conLaCita(decision.aviso, fila.cita);
  return fila.personal.map((chat) => ({ chat_id: chat, respuesta: aviso }));
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input, $ }) {
  return avisosParaElPersonal($("Decidir la atención").first().json, $input.first()?.json).map((json) => ({ json }));
}
