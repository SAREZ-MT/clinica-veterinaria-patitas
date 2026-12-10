// Nodo «Redactar la respuesta»: con el mensaje, el dueño del chat y el radicado,
// escribe la respuesta o deja lista la cita para que la base la agende.
// Solo usa el nombre del dueño y los nombres de sus propias mascotas.
//
// Atiende lo que tiene una respuesta fija: los comandos, el documento y el chat
// sin vincular. Una urgencia y el texto libre de un dueño no pasan por aquí: el
// nodo «¿Quién atiende?» los envía a la regla de urgencia y al agente.

import { FORMATO_CITA, ejemploDeCita, entreComillas, formatoYEjemplo, lineaDeRadicado, mensajeParaTelegram } from "./comun.js";

const PEDIR_DOCUMENTO =
  "Para atenderle necesito saber quién escribe. Envíe el número de documento del dueño registrado en la clínica, solo con números, sin puntos ni espacios.";

// El mismo texto si el documento no existe o si su dueño ya tiene otro chat:
// así la respuesta no revela si un documento está registrado.
const NO_VINCULADO =
  "No fue posible vincular este chat con ese documento. Revise el número y envíelo de nuevo, solo con números. " +
  "Si el problema continúa, comuníquese con la clínica.";

const YA_VINCULADO =
  "Este chat ya está vinculado a un dueño de la clínica y no se puede cambiar desde aquí. Envíe /ayuda para ver cómo pedir una cita.";

/** «Luna (M-001), Toby (M-005) y Max (M-006)». */
function enumerar(partes, ultimoNexo) {
  return partes.length < 2 ? partes.join("") : `${partes.slice(0, -1).join(", ")} ${ultimoNexo} ${partes.at(-1)}`;
}

function lineaDeMascotas(mascotas) {
  if (mascotas.length === 0) {
    return "No tiene mascotas registradas. Comuníquese con la clínica para registrarlas.";
  }
  return `Sus mascotas registradas: ${enumerar(mascotas.map((mascota) => `${mascota.nombre} (${mascota.id_mascota})`), "y")}.`;
}

function ayuda(mascota) {
  return (
    `Para pedir una cita envíe:\n${FORMATO_CITA}\nEjemplo: ${ejemploDeCita(mascota)}\n\n` +
    "La mascota se escribe con su nombre o su identificador. También puede escribir su consulta con sus palabras: la atiende el asistente automático de la clínica, que la pasa a una persona cuando hace falta. Ante una urgencia, llame a la clínica o acuda de inmediato."
  );
}

function citaSinAgendar(problemas, mascota) {
  return `No pude agendar la cita:\n${problemas.map((problema) => `- ${problema}`).join("\n")}\n\n${formatoYEjemplo(mascota)}`;
}

/** Las mascotas del dueño que coinciden con lo escrito: el nombre exacto, sin importar mayúsculas, o el identificador. */
function buscarMascota(mascotas, termino) {
  const buscado = termino.toLowerCase();
  return mascotas.filter((mascota) => mascota.nombre.toLowerCase() === buscado || mascota.id_mascota.toLowerCase() === buscado);
}

/** Respuesta para un chat que todavía no tiene dueño: siempre termina pidiendo el documento. */
function paraChatSinVincular(mensaje) {
  if (mensaje.tipo === "documento") return { texto: NO_VINCULADO };
  if (mensaje.tipo === "ayuda") return { texto: `${ayuda()}\n\n${PEDIR_DOCUMENTO}` };
  return { texto: PEDIR_DOCUMENTO };
}

/** Respuesta para el dueño del chat, o la cita lista para agendar. */
function paraElDueno(mensaje, dueno) {
  const { mascotas } = dueno;
  const propias = `${ayuda(mascotas[0])}\n\n${lineaDeMascotas(mascotas)}`;

  if (mensaje.tipo === "documento") {
    return { texto: dueno.recien_vinculado ? `Hola, ${dueno.nombre}. Este chat quedó vinculado a su registro en la clínica.\n\n${propias}` : YA_VINCULADO };
  }
  if (mensaje.tipo === "ayuda") return { texto: propias };
  if (mensaje.tipo !== "cita") throw new Error("El texto libre de un dueño lo atiende el agente, no este nodo.");
  if (!mensaje.cita) return { texto: citaSinAgendar(mensaje.problemas, mascotas[0]) };

  const { mascota: termino, fecha, hora, motivo } = mensaje.cita;
  const encontradas = buscarMascota(mascotas, termino);
  if (encontradas.length === 1) {
    const [{ id_mascota, nombre }] = encontradas;
    return { cita: { id_mascota, mascota: nombre, fecha, hora, motivo } };
  }
  const problema =
    encontradas.length === 0
      ? `No encontré a ${entreComillas(termino)} entre sus mascotas. ${lineaDeMascotas(mascotas)}`
      : `Tiene más de una mascota llamada ${entreComillas(termino)}. Escriba su identificador: ${enumerar(encontradas.map((mascota) => mascota.id_mascota), "o")}.`;
  return { texto: citaSinAgendar([problema], mascotas[0]) };
}

/**
 * @param {object} mensaje Lo que entregó «Interpretar el mensaje».
 * @param {object} filaDueno La fila de «Identificar al dueño»; sin `dueno_id` si el chat no está vinculado.
 * @param {string} radicado El radicado que la base le dio a la solicitud.
 * @returns {{ chat_id: number, respuesta: string | null, agendar: boolean, radicado: string, cita: object | null }}
 *   Con `agendar` en falso, `respuesta` es lo que se envía. Con `agendar` en
 *   verdadero, `cita` trae lo que necesita la base y la respuesta se escribe después.
 */
export function redactarRespuesta(mensaje, filaDueno, radicado) {
  if (mensaje.tipo === "urgencia") throw new Error("Una urgencia la atiende la regla de urgencia, no este nodo.");
  const { texto, cita = null } = filaDueno?.dueno_id ? paraElDueno(mensaje, filaDueno) : paraChatSinVincular(mensaje);
  if (cita) {
    return { chat_id: mensaje.chat_id, respuesta: null, agendar: true, radicado, cita };
  }
  return { ...mensajeParaTelegram(mensaje.chat_id, `${texto}\n\n${lineaDeRadicado(radicado)}`), agendar: false, radicado, cita };
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input, $ }) {
  const { radicado } = $input.first().json;
  if (!radicado) throw new Error("La base no devolvió el radicado de la solicitud.");
  return [{ json: redactarRespuesta($("Interpretar el mensaje").first().json, $("Identificar al dueño").first().json, radicado) }];
}
