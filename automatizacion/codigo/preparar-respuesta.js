// Nodo «Preparar la respuesta»: arma lo que recibe «Responder», una vez que la
// decisión ya quedó guardada en la base.
//
// Si la solicitud quedó con una cita, la respuesta la confirma siempre, con los
// datos que devolvió la base y las mismas líneas del comando /cita. No depende
// de lo que haya escrito el modelo ni de cómo terminó el agente: una cita
// agendada nunca se queda sin avisar a quien escribió.

import { mensajeParaTelegram } from "./comun.js";
import { textoDeLaConfirmacion } from "./confirmacion.js";

/** Verdadero si el texto ya trae ese identificador de cita, entero: «C-0031» no está en «C-00310». */
function nombraLaCita(texto, idCita) {
  const literal = idCita.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9])${literal}(?![0-9])`).test(texto);
}

/**
 * @param {object} decision Lo que entregó «Decidir la atención»: la `respuesta`
 *   para una solicitud sin cita y el texto que va `antes_de_la_cita` si la tiene.
 * @param {object} [fila] La fila de «Registrar la decisión». Su `cita` es la de
 *   la solicitud, leída de la base, o vacío si no tiene.
 * @returns {{ chat_id: number, respuesta: string }} Lo que recibe «Responder».
 */
export function respuestaDeLaDecision(decision, fila) {
  const cita = fila?.cita;
  // Sin cita, la respuesta es la que resolvió la decisión. También si lo que se
  // va a mostrar es la respuesta del agente y ya dice cuál es la cita: no se repite.
  if (!cita?.id_cita || nombraLaCita(decision.antes_de_la_cita, cita.id_cita)) {
    return { chat_id: decision.chat_id, respuesta: decision.respuesta };
  }
  // La confirmación trae el radicado: reemplaza a la línea final de la respuesta sin cita.
  const confirmacion = textoDeLaConfirmacion({ radicado: decision.radicado, ...cita });
  return mensajeParaTelegram(decision.chat_id, `${decision.antes_de_la_cita}\n\n${confirmacion}`);
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input, $ }) {
  return [{ json: respuestaDeLaDecision($("Decidir la atención").first().json, $input.first()?.json) }];
}
