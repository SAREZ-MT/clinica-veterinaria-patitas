// Nodo «Preparar los avisos»: un mensaje por cada chat registrado como personal
// de la clínica, solo cuando la solicitud quedó escalada. Lo decide el flujo
// con lo que quedó guardado, no el modelo.

/**
 * @param {object} decision Lo que entregó «Decidir la atención»: trae el texto del `aviso`.
 * @param {object} fila La fila de «Registrar la decisión»: `escalada` y los chats del `personal`.
 * @returns {{ chat_id: number, respuesta: string }[]} Vacío si no hay a quién avisar.
 */
export function avisosParaElPersonal(decision, fila) {
  if (!decision?.aviso || fila?.escalada !== true || !Array.isArray(fila.personal)) return [];
  return fila.personal.map((chat) => ({ chat_id: chat, respuesta: decision.aviso }));
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input, $ }) {
  return avisosParaElPersonal($("Decidir la atención").first().json, $input.first()?.json).map((json) => ({ json }));
}
