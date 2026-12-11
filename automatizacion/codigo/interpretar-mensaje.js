// Nodo «Interpretar el mensaje»: lee lo que entregó Telegram y decide qué es.
// No consulta la base ni aplica reglas de la clínica: solo revisa la forma del mensaje.

import { entreComillas, mensajeParaTelegram } from "./comun.js";
import { raizDeUrgencia } from "./urgencia.js";

/** Texto con el que se registra el mensaje que trae un documento: el número no se guarda en la solicitud. */
export const TEXTO_DE_VINCULACION = "Envío del documento para vincular el chat.";

const SOLO_TEXTO =
  "Por ahora solo puedo leer mensajes de texto. Escriba su solicitud o envíe /ayuda para ver cómo pedir una cita.";

/** Palabras que pueden ir antes del número del documento: «CC 90000002», «Mi cédula es 90000002». */
const ETIQUETAS_DEL_DOCUMENTO = new Set([
  "mi", "el", "es", "de", "número", "numero", "no.", "nro.", "cc", "c.c.",
  "cédula", "cedula", "documento", "doc", "identificación", "identificacion",
]);

/**
 * El documento que trae el mensaje, solo con sus dígitos, o `null` si el mensaje no es un documento.
 *
 * Lo es cuando todo el mensaje es un número, escrito con dígitos y, entre
 * ellos, puntos, espacios o guiones, y antes del número solo hay etiquetas
 * («#» y «:» también lo son). Sin los separadores debe tener de 5 a 15 dígitos.
 * Un número dentro de otra frase no cuenta: «Llamar al 3001234567» es un texto cualquiera.
 */
function leerDocumento(texto) {
  const partes = /^(\D*)(\d(?:[.\s-]*\d)*)$/.exec(texto.toLowerCase());
  if (!partes) return null;
  const [, antes, numero] = partes;
  const palabras = antes.split(/[\s#:]+/).filter((palabra) => palabra !== "");
  if (!palabras.every((palabra) => ETIQUETAS_DEL_DOCUMENTO.has(palabra))) return null;
  const documento = numero.replace(/\D/g, "");
  return documento.length >= 5 && documento.length <= 15 ? documento : null;
}

/** Verdadero si el texto es AAAA-MM-DD y ese día existe en el calendario. */
export function esFechaReal(texto) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!partes) return false;
  const [anio, mes, dia] = partes.slice(1).map(Number);
  if (anio < 1 || mes < 1 || mes > 12 || dia < 1) return false;
  const bisiesto = (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;
  const diasDelMes = [31, bisiesto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return dia <= diasDelMes[mes - 1];
}

/**
 * Revisa los datos de «/cita <mascota> <AAAA-MM-DD> <HH:MM> <motivo>».
 * Si la mascota es del dueño lo decide después «Redactar la respuesta»; si el
 * día y la hora sirven (domingos, horario, cupos) lo decide la base.
 *
 * @param {string[]} datos Las palabras que siguen al comando.
 * @returns {{ cita: object | null, problemas: string[] }}
 */
function interpretarCita([mascota, fecha, hora, ...palabras]) {
  if (hora === undefined) {
    return { cita: null, problemas: ["Faltan datos. Se necesitan la mascota, la fecha, la hora y el motivo."] };
  }
  const motivo = palabras.join(" ");
  const letras = Array.from(motivo).length;
  const problemas = [];
  if (!esFechaReal(fecha)) {
    problemas.push(`La fecha ${entreComillas(fecha)} no es válida. Escríbala como AAAA-MM-DD y revise que el día exista.`);
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) {
    problemas.push(`La hora ${entreComillas(hora)} no es válida. Escríbala como HH:MM, en formato de 24 horas.`);
  }
  if (letras === 0) {
    problemas.push("Falta el motivo de la cita, de 3 a 200 caracteres.");
  } else if (letras < 3 || letras > 200) {
    problemas.push(`El motivo debe tener entre 3 y 200 caracteres; el suyo tiene ${letras}.`);
  }
  return problemas.length > 0 ? { cita: null, problemas } : { cita: { mascota, fecha, hora, motivo }, problemas };
}

/**
 * Decide qué hacer con una actualización de Telegram.
 *
 * @param {object} actualizacion Lo que entrega el Telegram Trigger.
 * @returns {object} Siempre trae `ruta`:
 *   - `descartar`: no es un chat privado; el flujo termina sin responder.
 *   - `responder`: el mensaje no es texto; trae `chat_id` y la `respuesta`.
 *   - `atender`: es texto; trae `chat_id`, `tipo` (`urgencia`, `documento`,
 *     `ayuda`, `cita` u `otro`), el `texto` y la `intencion` con que se registra
 *     la solicitud, el `documento` si lo es, solo con sus dígitos, y la `cita`
 *     pedida o sus `problemas`. También se atiende, como `urgencia`, la foto o
 *     el archivo cuyo pie nombra una urgencia: su `texto` es el pie.
 */
export function interpretarMensaje(actualizacion) {
  const mensaje = actualizacion?.message;
  const chatId = mensaje?.chat?.id;
  if (mensaje?.chat?.type !== "private" || !Number.isSafeInteger(chatId)) {
    return { ruta: "descartar" };
  }

  const atender = (contenido) => ({ ruta: "atender", chat_id: chatId, tipo: "otro", texto: contenido, intencion: null, documento: null, cita: null, problemas: [] });
  const texto = typeof mensaje.text === "string" ? mensaje.text.trim() : "";
  if (texto === "") {
    // Una foto, un video o un archivo no traen texto, pero pueden traer un pie.
    // Solo se lee para la regla de urgencia: «mire cómo sangra» bajo una foto
    // no puede recibir un «solo leo texto». Sin urgencia, todo sigue igual.
    const pie = typeof mensaje.caption === "string" ? mensaje.caption.trim() : "";
    if (raizDeUrgencia(pie)) {
      return { ...atender(pie), tipo: "urgencia", intencion: "urgencia" };
    }
    return { ruta: "responder", ...mensajeParaTelegram(chatId, SOLO_TEXTO) };
  }

  const otro = atender(texto);
  // La urgencia se revisa antes que todo lo demás: también en un /cita o en
  // el mensaje de un chat que aún no está vinculado.
  if (raizDeUrgencia(texto)) {
    return { ...otro, tipo: "urgencia", intencion: "urgencia" };
  }

  const documento = leerDocumento(texto);
  if (documento) {
    return { ...otro, tipo: "documento", texto: TEXTO_DE_VINCULACION, documento };
  }

  const [primera, ...resto] = texto.split(/\s+/);
  // Telegram puede añadir el nombre del bot al comando: /ayuda@NombreDelBot.
  const comando = primera.toLowerCase().replace(/@\w+$/, "");
  if (comando === "/start" || comando === "/ayuda") {
    return { ...otro, tipo: "ayuda" };
  }
  if (comando === "/cita") {
    return { ...otro, tipo: "cita", intencion: "agendar_cita", ...interpretarCita(resto) };
  }
  return otro;
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input }) {
  return [{ json: interpretarMensaje($input.first().json) }];
}
