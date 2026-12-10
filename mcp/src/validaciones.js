// Validaciones de entrada con zod. Cada herramienta arma su esquema con estas piezas.
// Si una entrada no cumple, el SDK responde con el mensaje y la base no se consulta.

import { z } from "zod";

// Mensajes propios de zod en español: por ejemplo, cuando llega un número donde va un texto.
z.config(z.locales.es());

const DIAS = "Los días deben ser un número entero entre 1 y 90.";

/** Dice si un texto AAAA-MM-DD es un día que existe: descarta el 30 de febrero o el mes 13. */
function existeEnElCalendario(texto) {
  const [anio, mes, dia] = texto.split("-").map(Number);
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return (
    fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia
  );
}

export const fecha = z
  .string()
  .trim()
  // «abort» evita que, con el formato mal, se sume además el aviso del calendario.
  .regex(/^\d{4}-\d{2}-\d{2}$/, {
    error: "La fecha debe tener el formato AAAA-MM-DD, por ejemplo 2026-12-21.",
    abort: true,
  })
  .refine(existeEnElCalendario, "Esa fecha no existe en el calendario.");

export const mes = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "El mes debe tener el formato AAAA-MM, por ejemplo 2026-12.");

export const dias = z.number({ error: DIAS }).int(DIAS).min(1, DIAS).max(90, DIAS);

export const termino = z
  .string()
  .trim()
  .min(2, "Escriba al menos 2 caracteres para buscar.")
  .max(60, "El término de búsqueda admite hasta 60 caracteres.");

export const mascota = z
  .string()
  .trim()
  .min(2, "Indique el identificador de la mascota (por ejemplo, M-001) o su nombre.")
  .max(60, "El nombre de la mascota admite hasta 60 caracteres.");
