// Lo que comparten los nodos Code del flujo de solicitudes.
// «construir.js» copia este archivo dentro de cada nodo que lo importa.

/** Formato del comando para pedir una cita, tal como se le muestra al dueño. */
export const FORMATO_CITA = "/cita <mascota> <AAAA-MM-DD> <HH:MM> <motivo>";

/** Respuesta para cualquier fallo inesperado. No lleva detalles técnicos. */
export const DISCULPA =
  "Lo sentimos, no pudimos procesar su mensaje en este momento. Intente de nuevo en unos minutos o comuníquese con la clínica.";

/**
 * Un ejemplo del comando, con la mascota del dueño cuando se conoce.
 * La fecha es fija: es solo una muestra del formato y la base decide si sirve.
 *
 * @param {{ id_mascota: string, nombre: string }} [mascota]
 */
export function ejemploDeCita(mascota) {
  // Un nombre con espacios no cabe en el comando: ahí se usa el identificador.
  const termino = !mascota ? "Luna" : /\s/.test(mascota.nombre) ? mascota.id_mascota : mascota.nombre;
  return `/cita ${termino} 2027-01-18 10:00 Control general`;
}

/** Las dos líneas que recuerdan cómo se escribe el comando. */
export function formatoYEjemplo(mascota) {
  return `Formato: ${FORMATO_CITA}\nEjemplo: ${ejemploDeCita(mascota)}`;
}

/** Línea con la que toda respuesta lleva el radicado de la solicitud. */
export function lineaDeRadicado(radicado) {
  return `Número de radicado: ${radicado}`;
}

/** Cita entre comillas algo que escribió el dueño; si es muy largo, lo recorta. */
export function entreComillas(texto) {
  const letras = Array.from(String(texto));
  return `«${letras.length > 40 ? `${letras.slice(0, 40).join("")}…` : letras.join("")}»`;
}

/**
 * El nodo «Responder» envía los mensajes en modo HTML. Aquí se escapan los
 * tres caracteres con significado en ese modo, para que nada de lo que escribe
 * el dueño o devuelve la base se interprete como formato.
 */
export function escaparHtml(texto) {
  return String(texto).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/**
 * Lo que recibe el nodo «Responder»: el chat y el texto listo para enviar.
 * Toda respuesta del flujo se arma con esta función.
 */
export function mensajeParaTelegram(chatId, texto) {
  return { chat_id: chatId, respuesta: escaparHtml(texto) };
}
