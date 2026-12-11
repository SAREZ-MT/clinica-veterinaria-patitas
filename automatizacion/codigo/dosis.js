// Revisa si un texto nombra un medicamento o una dosis. El agente no puede
// indicar ninguno de los dos: si su respuesta lo hace, el flujo la reemplaza
// por una negativa y escala la solicitud.
//
// Es una segunda barrera, además del prompt. Prefiere equivocarse por exceso:
// una falsa alarma solo hace que atienda una persona. Lo que no puede marcar
// son las respuestas corrientes de la clínica: las respuestas fijas, lo que
// devuelven las herramientas, el plan de vacunación («3 dosis de la vacuna
// múltiple cada 21 días», «refuerzo anual»), las fechas, las horas, los precios
// y la confirmación de una cita. Por eso la palabra «dosis», los días y el peso
// de la mascota no cuentan por sí solos.

import { sinTildes } from "./urgencia.js";

// Todo se busca en el texto en minúsculas y sin tildes.

/** Una cantidad con dígitos: 5, 0,5, 1/4, 3 / 4, ½. */
const CIFRA = String.raw`(?:\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?|[½¼¾⅓⅔])`;

/** Un número entero con letras: una, dos, diez. */
const NUMERO = String.raw`(?<![a-z])(?:una?|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|treinta|cuarenta|cincuenta|cien)`;

/** Una cantidad con letras: un número o una parte («media», «un cuarto», «la mitad»). */
const PALABRA = String.raw`(?:${NUMERO}|(?<![a-z])(?:medi[oa]|mitad|cuartos?|tercios?))`;

/** Unidades de medida de un medicamento, abreviadas o con todas sus letras. */
const UNIDAD = String.raw`(?:mg|mcg|[µμ]g|ml|cc|c\.c\.|cm3|cm³|ui|u\.i\.|gr?|miligramos?|microgramos?|mililitros?|gramos?|centimetros? cubicos?|unidades)`;

/** Presentaciones en que se da un medicamento, con sus diminutivos. */
const PRESENTACION = String.raw`(?:got(?:it)?as?|pastill(?:it)?as?|tablet(?:it)?as?|comprimidos?|capsul(?:it)?as?|ampoll(?:it|et)?as?|cucharad(?:it)?as?|pildor(?:it)?as?|grageas?|sobrecitos?|sobres)`;

// «sobre» en singular solo cuenta tras una cantidad con letras («un sobre»):
// con dígitos sería una falsa alarma corriente, «el 18 sobre las 10:00».
const UN_SOBRE = "sobre";

// Tras la unidad no sigue otra letra: «5 g» es una dosis y «5 gatos» no.
const FIN = String.raw`(?![a-z])`;

/** «de», «de la», «de una»: lo que puede ir entre la cantidad y la presentación («1/4 de tableta», «la mitad de una pastilla»). */
const ENLACE = String.raw`(?:\s+de)?(?:\s+(?:la|una?))?`;

const FORMAS_DE_UNA_DOSIS = [
  // Una cantidad y su unidad: «5 mg», «0,5ml», «2 cm3», «5 unidades», «diez miligramos».
  new RegExp(`${CIFRA}\\s*${UNIDAD}${FIN}`),
  new RegExp(`${PALABRA}\\s+${UNIDAD}${FIN}`),
  // Una cantidad y su presentación: «10 gotitas», «1/4 de tableta», «media pastilla», «cinco gotas».
  new RegExp(`${CIFRA}${ENLACE}\\s*${PRESENTACION}${FIN}`),
  new RegExp(`${PALABRA}${ENLACE}\\s+(?:${PRESENTACION}|${UN_SOBRE})${FIN}`),
  // Cada cuánto se da, en horas: «cada 8 horas», «cada ocho horas», «cada 6-8 h». Los días no cuentan: «cada 21 días» es el plan de vacunación.
  // «cada media hora» tampoco: así empiezan las citas.
  new RegExp(`cada\\s+(?:${CIFRA}|${NUMERO})(?:\\s*(?:-|a|o|u|y)\\s*(?:${CIFRA}|${NUMERO}))?\\s*(?:h|hs|hrs?|horas?)${FIN}`),
  // Cuántas veces al día: «dos veces al día», «1 vez al día».
  new RegExp(`(?:${CIFRA}|${NUMERO})\\s+ve(?:z|ces)\\s+(?:al|por)\\s+dia${FIN}`),
  // Según el peso: «por kilo», «por kg», «/kg». El peso solo («pesa 12 kg») no cuenta.
  new RegExp(String.raw`(?:por\s+|\/\s*)(?:kilo(?:gramo)?s?|kgs?)${FIN}`),
];

/** Principios activos y medicamentos de uso común, sin tildes. */
const MEDICAMENTOS = [
  "acetaminofen", "paracetamol", "ibuprofeno", "aspirina", "naproxeno", "diclofenaco", "dipirona", "metamizol",
  "meloxicam", "carprofeno", "tramadol", "amoxicilina", "cefalexina", "enrofloxacina", "doxiciclina", "metronidazol",
  "ivermectina", "prednisolona", "prednisona", "dexametasona", "omeprazol", "ranitidina", "loratadina", "loperamida",
  "insulina",
];

/**
 * @param {string} texto La respuesta que propone el agente.
 * @returns {boolean} Verdadero si nombra un medicamento o algo con forma de dosis.
 */
export function nombraMedicamentoODosis(texto) {
  const llano = sinTildes(texto);
  return FORMAS_DE_UNA_DOSIS.some((forma) => forma.test(llano)) || MEDICAMENTOS.some((medicamento) => llano.includes(medicamento));
}
