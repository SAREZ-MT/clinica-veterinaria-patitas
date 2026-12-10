// La regla de urgencia. Se aplica en código, antes de cualquier otra lectura
// del mensaje y sin llamar al modelo de lenguaje: una urgencia no puede depender
// de que el modelo esté disponible ni de que acierte.

/**
 * Raíces de palabra que marcan una urgencia. Son raíces y no frases: «venen»
 * encuentra «veneno», «envenenado» y «envenenamiento». Se prefiere una falsa
 * alarma a dejar pasar una urgencia.
 */
export const RAICES_DE_URGENCIA = ["convuls", "venen", "intoxic", "sangr", "hemorrag"];

/** El texto en minúsculas y sin tildes: «Convulsión» queda «convulsion». */
export function sinTildes(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** La primera raíz de urgencia que aparece en el texto, o `null` si no aparece ninguna. */
export function raizDeUrgencia(texto) {
  const llano = sinTildes(texto);
  return RAICES_DE_URGENCIA.find((raiz) => llano.includes(raiz)) ?? null;
}
