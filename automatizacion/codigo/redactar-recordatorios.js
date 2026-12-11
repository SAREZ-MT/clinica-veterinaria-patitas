// Nodo «Redactar los recordatorios» del flujo del recordatorio de cita: escribe
// el mensaje de cada cita que empieza dentro de las próximas 24 horas.
// Los datos vienen de la base; aquí no se calcula ninguna fecha.

import { CLINICA, mensajesPendientes } from "./recordatorio.js";

/**
 * @param {object} cita La fila de «Registrar los recordatorios».
 * @param {string} cita.id_cita
 * @param {string} cita.mascota El nombre de la mascota.
 * @param {string} cita.id_mascota
 * @param {string} cita.fecha AAAA-MM-DD.
 * @param {string} cita.hora HH:MM.
 * @param {string} cita.veterinario El nombre del veterinario que la atiende.
 * @returns {string} El texto sin escapar.
 */
export function textoDelRecordatorio({ id_cita, mascota, id_mascota, fecha, hora, veterinario }) {
  return [
    `Le recordamos la cita de su mascota en la ${CLINICA}.`,
    "",
    `Cita: ${id_cita}`,
    `Mascota: ${mascota} (${id_mascota})`,
    `Fecha: ${fecha}`,
    `Hora: ${hora}`,
    `Veterinario: ${veterinario}`,
    "",
    "Si no puede asistir, escriba por este chat y una persona de la clínica le dará seguimiento.",
  ].join("\n");
}

/** Un mensaje por cada recordatorio de cita pendiente. */
export function recordatoriosDeCita(filas) {
  return mensajesPendientes(filas, textoDelRecordatorio);
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input }) {
  return recordatoriosDeCita($input.all().map((elemento) => elemento.json)).map((json) => ({ json }));
}
