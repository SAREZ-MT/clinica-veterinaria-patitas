// Comprueba que la salida del agente cumpla el esquema fijo de
// agente/esquema-salida.json. Lo hace el código del flujo y no el modelo: una
// salida que no cumple nunca se le muestra a quien escribió.

import ESQUEMA_DE_SALIDA from "../../agente/esquema-salida.json" with { type: "json" };

/** El tipo de un valor con los nombres que usa el esquema. */
function tipoDe(valor) {
  if (valor === null) return "null";
  if (Array.isArray(valor)) return "array";
  return typeof valor;
}

/**
 * Los incumplimientos de un valor frente a un esquema, uno por línea y con el
 * nombre del campo. Entiende lo que usa esquema-salida.json: `type`, `enum`,
 * `required`, `properties`, `additionalProperties: false`, `minimum`,
 * `maximum`, `minLength`, `maxLength` y `pattern`.
 *
 * @param {unknown} valor
 * @param {object} esquema
 * @param {string} [campo] Nombre del campo, para el mensaje: «datos.fecha».
 * @returns {string[]} Vacío si el valor cumple.
 */
export function incumplimientos(valor, esquema, campo = "la salida") {
  const tipo = tipoDe(valor);
  const admitidos = [esquema.type].flat();
  if (!admitidos.includes(tipo)) {
    return [`${campo}: debe ser de tipo ${admitidos.join(" o ")} y es ${tipo}.`];
  }

  const errores = [];
  if (esquema.enum && !esquema.enum.includes(valor)) {
    errores.push(`${campo}: «${valor}» no es uno de los valores permitidos (${esquema.enum.join(", ")}).`);
  }
  if (tipo === "number") {
    if (!Number.isFinite(valor) || valor < (esquema.minimum ?? -Infinity) || valor > (esquema.maximum ?? Infinity)) {
      errores.push(`${campo}: debe estar entre ${esquema.minimum} y ${esquema.maximum}.`);
    }
  }
  if (tipo === "string") {
    const letras = Array.from(valor).length;
    if (letras < (esquema.minLength ?? 0) || letras > (esquema.maxLength ?? Infinity)) {
      errores.push(`${campo}: debe tener entre ${esquema.minLength ?? 0} y ${esquema.maxLength} caracteres; tiene ${letras}.`);
    } else if (esquema.pattern !== undefined && !new RegExp(esquema.pattern, "u").test(valor)) {
      // `pattern` busca en cualquier parte del texto, como en JSON Schema: «\S» pide
      // al menos un carácter que no sea un espacio. Solo se mira si el largo es
      // válido: de un texto vacío ya se dijo lo que tiene.
      errores.push(`${campo}: no tiene la forma que pide el esquema (${esquema.pattern}).`);
    }
  }
  if (tipo === "object") {
    const propiedades = esquema.properties ?? {};
    const dentro = (nombre) => (campo === "la salida" ? nombre : `${campo}.${nombre}`);
    for (const nombre of esquema.required ?? []) {
      if (!Object.hasOwn(valor, nombre)) errores.push(`${dentro(nombre)}: falta.`);
    }
    for (const [nombre, contenido] of Object.entries(valor)) {
      if (Object.hasOwn(propiedades, nombre)) {
        errores.push(...incumplimientos(contenido, propiedades[nombre], dentro(nombre)));
      } else if (esquema.additionalProperties === false) {
        errores.push(`${dentro(nombre)}: no está en el esquema.`);
      }
    }
  }
  return errores;
}

/**
 * Lee el texto final del agente.
 *
 * @param {unknown} texto Lo que devolvió el agente. Se acepta el JSON solo o
 *   dentro de un bloque de código, que es como algunos modelos lo entregan.
 * @returns {{ salida: object | null, errores: string[] }} La salida si cumple
 *   el esquema; si no, `null` y el motivo.
 */
export function leerSalida(texto) {
  if (typeof texto !== "string") {
    return { salida: null, errores: ["El agente no devolvió texto."] };
  }
  const bloque = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/.exec(texto.trim());
  const json = bloque ? bloque[1] : texto;
  let valor;
  try {
    valor = JSON.parse(json);
  } catch {
    // El modelo real dejó a veces un salto de línea en medio de un nombre de
    // campo: «"escal\nar": true». Un salto de línea suelto nunca es válido
    // dentro de un texto JSON y fuera de él no significa nada, así que quitarlo
    // no cambia una salida válida. Lo que resulte se valida igual contra el
    // esquema.
    try {
      valor = JSON.parse(json.replace(/[\r\n]+/g, ""));
    } catch {
      return { salida: null, errores: ["La salida no es JSON."] };
    }
  }
  const errores = incumplimientos(valor, ESQUEMA_DE_SALIDA);
  return errores.length > 0 ? { salida: null, errores } : { salida: valor, errores };
}
