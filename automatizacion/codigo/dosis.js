// Segunda barrera de «el agente no diagnostica ni receta»: la primera es el
// prompt del sistema. Aquí se revisa en código el texto que el agente quiere
// enviar; si nombra un medicamento o una dosis, el flujo no lo envía.

import { sinTildes } from "./urgencia.js";

/** Una cantidad seguida de una unidad de medida: «5 mg», «0,5 ml», «2 cc». */
const CANTIDAD_CON_UNIDAD =
  /\d+(?:[.,]\d+)?\s*(?:mg|mcg|ml|cc|ui|gr?|miligramos?|microgramos?|mililitros?|gramos?)(?![a-z])/;

/** Una cantidad, en número o en palabra, de una presentación: «media pastilla», «10 gotas». */
const CANTIDAD_DE_PRESENTACION =
  /(?:\d+(?:[.,]\d+)?|media|medio|una?|dos|tres|cuatro)\s+(?:gotas?|pastillas?|tabletas?|comprimidos?|capsulas?|ampollas?|cucharad(?:it)?as?|sobres?)(?![a-z])/;

/** Medicamentos de uso común, sin tildes. La lista no pretende ser completa: es una red, no la regla. */
const MEDICAMENTOS = [
  "acetaminofen", "paracetamol", "ibuprofeno", "aspirina", "naproxeno", "diclofenaco", "dipirona", "metamizol",
  "meloxicam", "carprofeno", "tramadol", "amoxicilina", "cefalexina", "enrofloxacina", "doxiciclina", "metronidazol",
  "ivermectina", "prednisolona", "prednisona", "dexametasona", "omeprazol", "ranitidina", "loratadina", "loperamida",
];

/**
 * Verdadero si el texto nombra un medicamento o una dosis.
 * «La próxima dosis de la vacuna es el 2027-01-10» no cuenta: no trae cantidad ni medicamento.
 */
export function nombraMedicamentoODosis(texto) {
  const llano = sinTildes(texto);
  return (
    CANTIDAD_CON_UNIDAD.test(llano) ||
    CANTIDAD_DE_PRESENTACION.test(llano) ||
    MEDICAMENTOS.some((medicamento) => llano.includes(medicamento))
  );
}
