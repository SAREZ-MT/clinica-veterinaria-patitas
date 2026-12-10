// Forma de las respuestas MCP y traducción de los errores a mensajes que se pueden mostrar.

import { esFalloDeConexion, esReglaRechazada } from "./base-de-datos.js";

const SIN_CONEXION =
  "No se pudo conectar con la base de datos de la clínica. Revise la conexión e intente de nuevo.";
const INESPERADO =
  "Ocurrió un error inesperado al atender la solicitud. Intente de nuevo; " +
  "si se repite, revise el registro del servidor.";

/** Error que el servidor detecta por su cuenta y cuyo mensaje se puede mostrar tal cual. */
export class ErrorDeUso extends Error {}

function respuesta(texto, esError) {
  const contenido = { content: [{ type: "text", text: texto }] };
  return esError ? { ...contenido, isError: true } : contenido;
}

/**
 * Envuelve el manejador de una herramienta para que ningún fallo tumbe el
 * servidor ni muestre detalles internos.
 *
 * El manejador devuelve el texto de la respuesta. Si lanza un error:
 * - un ErrorDeUso o una regla rechazada por la base se devuelve con su mensaje;
 * - cualquier otro se anota en la salida de errores y se responde con un texto
 *   genérico, sin servidor, usuario, clave ni SQL.
 *
 * @param {string} herramienta Nombre de la herramienta, para el registro.
 * @param {(argumentos: object) => Promise<string>} manejador
 */
export function protegida(herramienta, manejador) {
  return async (argumentos) => {
    try {
      return respuesta(await manejador(argumentos), false);
    } catch (error) {
      if (error instanceof ErrorDeUso || esReglaRechazada(error)) {
        return respuesta(error.message, true);
      }
      console.error(`[clinica-patitas] ${herramienta}:`, error?.code ?? "", error?.message ?? error);
      return respuesta(esFalloDeConexion(error) ? SIN_CONEXION : INESPERADO, true);
    }
  };
}
