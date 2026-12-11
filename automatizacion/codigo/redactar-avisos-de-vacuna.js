// Nodo «Redactar los avisos» del flujo del aviso de vacuna: escribe el mensaje
// de cada dosis que toca dentro de los próximos 7 días.
// La fecha la calculó la base con el plan de vacunación; aquí solo se escribe.

import { CLINICA, mensajesPendientes } from "./recordatorio.js";

/** Cómo se le nombra al dueño cada vacuna del plan. En la base van sin tildes ni espacios. */
const NOMBRE_DE_LA_VACUNA = {
  multiple: "múltiple",
  rabia: "rabia",
  triple_felina: "triple felina",
};

/** El nombre de una vacuna para el mensaje. Una que no esté en la lista sale como en la base, con espacios. */
export function nombreDeLaVacuna(vacuna) {
  return NOMBRE_DE_LA_VACUNA[vacuna] ?? String(vacuna).replaceAll("_", " ");
}

/**
 * @param {object} dosis La fila de «Registrar los avisos».
 * @param {string} dosis.mascota El nombre de la mascota.
 * @param {string} dosis.id_mascota
 * @param {string} dosis.vacuna El nombre de la vacuna en el plan.
 * @param {string} dosis.fecha AAAA-MM-DD: el día en que toca la próxima dosis.
 * @returns {string} El texto sin escapar.
 */
export function textoDelAviso({ mascota, id_mascota, vacuna, fecha }) {
  return [
    `Aviso de vacunación de la ${CLINICA}.`,
    "",
    `Mascota: ${mascota} (${id_mascota})`,
    `Vacuna: ${nombreDeLaVacuna(vacuna)}`,
    `Fecha de la próxima dosis: ${fecha}`,
    "",
    "Para pedir la cita, escriba por este chat.",
  ].join("\n");
}

/** Un mensaje por cada aviso de vacuna pendiente. */
export function avisosDeVacuna(filas) {
  return mensajesPendientes(filas, textoDelAviso);
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input }) {
  return avisosDeVacuna($input.all().map((elemento) => elemento.json)).map((json) => ({ json }));
}
