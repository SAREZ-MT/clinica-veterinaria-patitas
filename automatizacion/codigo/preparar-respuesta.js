// Nodo «Preparar la respuesta»: entrega a «Responder» lo que resolvió «Decidir
// la atención», una vez que la decisión ya quedó guardada en la base.

/**
 * @param {object} decision Lo que entregó «Decidir la atención».
 * @returns {{ chat_id: number, respuesta: string }} Lo que recibe «Responder».
 */
export function respuestaDeLaDecision(decision) {
  return { chat_id: decision.chat_id, respuesta: decision.respuesta };
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $ }) {
  return [{ json: respuestaDeLaDecision($("Decidir la atención").first().json) }];
}
