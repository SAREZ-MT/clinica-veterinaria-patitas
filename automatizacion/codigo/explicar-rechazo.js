// Nodo «Explicar el rechazo»: «Agendar la cita» falló. Si fue una regla de la
// clínica, se responde con el mensaje de la base; si fue otra cosa, con una disculpa.

import { DISCULPA, lineaDeRadicado, mensajeParaTelegram } from "./comun.js";

/**
 * Mensajes con los que la función agendar_cita rechaza una cita, copiados de
 * datos/esquema.sql. «%» es el dato que la base pone en cada caso.
 *
 * Por qué una lista: el nodo de Postgres de n8n 2.4.6 entrega el mensaje del
 * error, pero no su código (SQLSTATE P0001). La lista es lo que permite saber
 * que un mensaje es una regla de la clínica y se puede mostrar. Una prueba
 * falla si deja de coincidir con el esquema.
 */
export const RECHAZOS_DE_AGENDAR_CITA = [
  "La mascota % no existe.",
  "La fecha % ya pasó. Elija una fecha de hoy en adelante.",
  "La hora % de hoy ya pasó. Elija una hora posterior u otra fecha.",
  "El % es domingo y la clínica no atiende. Elija un día de lunes a sábado.",
  "La hora % está fuera del horario de atención. La primera cita es a las 08:00 y la última a las 17:30.",
  "La hora % no es válida. Las citas duran 30 minutos y empiezan en punto o a la media hora, por ejemplo 10:00 o 10:30.",
  "La mascota % ya tiene una cita el % a las %.",
  "No hay veterinario disponible el % a las %. Consulte la disponibilidad y elija otro horario.",
];

/** Verdadero si el mensaje es, completo, uno de los rechazos de agendar_cita. */
export function esRechazoDeLaBase(mensaje) {
  return RECHAZOS_DE_AGENDAR_CITA.some((plantilla) => {
    // Cada «%» es un identificador, una fecha o una hora: un dato sin espacios.
    const forma = plantilla.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("%", "\\S+");
    return new RegExp(`^${forma}$`).test(mensaje);
  });
}

/**
 * @param {object} pedido Lo que entregó «Redactar la respuesta»: el chat y el radicado.
 * @param {object} fallo Lo que entrega la salida de error de «Agendar la cita»; `message` es el mensaje de la base.
 */
export function explicarRechazo(pedido, fallo) {
  const radicado = lineaDeRadicado(pedido.radicado);
  const mensaje = typeof fallo?.message === "string" ? fallo.message.trim() : "";
  const texto = esRechazoDeLaBase(mensaje)
    ? `${mensaje}\n\nSu solicitud quedó registrada sin cita.\n${radicado}`
    : `${DISCULPA}\n\n${radicado}`;
  return mensajeParaTelegram(pedido.chat_id, texto);
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input, $ }) {
  return [{ json: explicarRechazo($("Redactar la respuesta").first().json, $input.first().json) }];
}
