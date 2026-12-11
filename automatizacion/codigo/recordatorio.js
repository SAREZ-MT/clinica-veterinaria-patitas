// Lo que comparten los dos flujos de recordatorios: el de cita y el de vacuna.
// «construir.js» copia este archivo dentro de los nodos que lo importan.

import { mensajeParaTelegram } from "./comun.js";

/** El nombre con que la clínica se presenta: estos mensajes llegan sin que el dueño haya escrito antes. */
export const CLINICA = "Clínica Veterinaria Patitas";

/**
 * Un mensaje por cada recordatorio pendiente que devolvió la consulta.
 *
 * Cuando no hay ninguno pendiente, el nodo de Postgres no entrega una fila
 * sino un elemento que solo dice que la sentencia se ejecutó. Ese elemento no
 * trae recordatorio ni chat, y aquí se descarta: no se le escribe a nadie.
 *
 * @param {object[]} filas Lo que entregó la consulta: `id_recordatorio`, `chat_id` y los datos del mensaje.
 * @param {(fila: object) => string} redactar El texto del mensaje, sin escapar.
 * @returns {{ id_recordatorio: string, chat_id: string, respuesta: string }[]}
 *   Lo que recibe el nodo de Telegram, con el identificador que después se marca como enviado.
 */
export function mensajesPendientes(filas, redactar) {
  return filas
    .filter((fila) => fila?.id_recordatorio && fila.chat_id)
    .map((fila) => ({ id_recordatorio: fila.id_recordatorio, ...mensajeParaTelegram(fila.chat_id, redactar(fila)) }));
}
