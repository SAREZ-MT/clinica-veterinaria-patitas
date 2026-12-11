// La confirmación de una cita agendada. La usan «Confirmar la cita» (el comando
// /cita) y «Preparar la respuesta» (la cita que agendó el agente): quien escribe
// recibe las mismas líneas sin importar por dónde pidió la cita.

import { lineaDeRadicado } from "./comun.js";

/**
 * @param {object} cita
 * @param {string} cita.radicado El radicado de la solicitud que generó la cita.
 * @param {string} cita.id_cita
 * @param {string} cita.mascota El nombre de la mascota.
 * @param {string} cita.id_mascota
 * @param {string} cita.fecha AAAA-MM-DD.
 * @param {string} cita.hora HH:MM.
 * @param {string} cita.veterinario El nombre del veterinario que la atiende.
 * @returns {string} El texto sin escapar: quien lo envía lo pasa por `mensajeParaTelegram`.
 */
export function textoDeLaConfirmacion({ radicado, id_cita, mascota, id_mascota, fecha, hora, veterinario }) {
  return [
    "Su cita quedó agendada.",
    "",
    lineaDeRadicado(radicado),
    `Cita: ${id_cita}`,
    `Mascota: ${mascota} (${id_mascota})`,
    `Fecha: ${fecha}`,
    `Hora: ${hora}`,
    `Veterinario: ${veterinario}`,
  ].join("\n");
}
