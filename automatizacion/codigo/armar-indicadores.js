// Nodo «Armar la página» del flujo de indicadores: escribe la página HTML del
// reporte con lo que devolvieron las cuatro consultas de datos/indicadores.sql.
//
// Aquí no se calcula nada: ni conteos, ni porcentajes, ni fechas. Los números
// vienen de la base y la hora, del reloj de la clínica. La página solo muestra
// conteos: no recibe nombres, documentos, teléfonos ni direcciones.

import { escaparHtml } from "./comun.js";

/** Lo que se escribe cuando un indicador no tiene con qué calcularse. */
const SIN_DATOS = "sin datos";

/** Cómo nombra la página cada tipo de recordatorio. */
const TIPO_DE_RECORDATORIO = {
  cita_24h: "Recordatorio de cita (24 horas antes)",
  vacuna_7d: "Aviso de vacuna (7 días antes)",
};

const ESTILO = [
  "body { font-family: system-ui, sans-serif; margin: 2rem auto; padding: 0 1rem; width: min(46rem, 100%); color: #1f2933; }",
  "h1 { font-size: 1.6rem; }",
  "h2 { font-size: 1.15rem; margin-top: 2rem; }",
  "p { color: #52606d; }",
  "table { border-collapse: collapse; width: 100%; }",
  "th, td { border: 1px solid #cbd2d9; padding: 0.4rem 0.6rem; text-align: left; }",
  "th { background: #f5f7fa; }",
].join("\n");

/** ¿Tiene el dato un valor? Un campo vacío de la base o un elemento sin ese campo no lo tienen. */
const hay = (valor) => valor !== null && valor !== undefined;

/** Un valor de la base como texto de la página. Todo lo que se imprime pasa por aquí. */
const texto = (valor) => (hay(valor) ? escaparHtml(valor) : SIN_DATOS);

/** Un porcentaje con coma decimal. La base ya lo entrega redondeado a un decimal. */
const porcentaje = (valor) => (hay(valor) ? `${escaparHtml(String(valor).replace(".", ","))} %` : SIN_DATOS);

/**
 * Una tabla con sus títulos. Sin filas, una sola celda dice que no hay datos.
 *
 * @param {string[]} titulos
 * @param {string[][]} filas Las celdas, ya escapadas.
 */
function tabla(titulos, filas) {
  const cuerpo = filas.length > 0
    ? filas.map((celdas) => `<tr>${celdas.map((celda) => `<td>${celda}</td>`).join("")}</tr>`)
    : [`<tr><td colspan="${titulos.length}">${SIN_DATOS}</td></tr>`];
  return [
    "<table>",
    `<thead><tr>${titulos.map((titulo) => `<th>${titulo}</th>`).join("")}</tr></thead>`,
    "<tbody>",
    ...cuerpo,
    "</tbody>",
    "</table>",
  ].join("\n");
}

/** Una sección de la página: el indicador, cómo se calcula y su tabla. */
function seccion(id, titulo, formula, contenido) {
  return [`<section id="${id}">`, `<h2>${titulo}</h2>`, `<p>${formula}</p>`, contenido, "</section>"].join("\n");
}

/**
 * La página del reporte.
 *
 * Cuando una consulta no devuelve filas, n8n entrega en su lugar un elemento
 * vacío: por eso solo cuentan como filas los elementos que traen su primer campo.
 *
 * @param {object} datos
 * @param {string} [datos.generado_en] La hora de la clínica, AAAA-MM-DD HH:MM.
 * @param {{ semana: string, citas: number }[]} [datos.citasPorSemana]
 * @param {{ atendidas: number, no_asistio: number, porcentaje_inasistencia: string | null }} [datos.inasistencia]
 * @param {{ al_dia: number, con_vencidas: number }} [datos.vacunas]
 * @param {{ semana: string, tipo: string, enviados: number }[]} [datos.recordatorios]
 * @returns {string} El documento HTML completo.
 */
export function paginaDeIndicadores({ generado_en, citasPorSemana = [], inasistencia, vacunas, recordatorios = [] } = {}) {
  return [
    "<!DOCTYPE html>",
    '<html lang="es">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>Indicadores · Clínica Veterinaria Patitas</title>",
    `<style>\n${ESTILO}\n</style>`,
    "</head>",
    "<body>",
    "<h1>Indicadores de la Clínica Veterinaria Patitas</h1>",
    `<p>Hora de la clínica en que se generó: ${texto(generado_en)}.</p>`,
    seccion(
      "citas-por-semana",
      "1. Citas por semana",
      "Citas no canceladas, agrupadas por semana. Cada semana se nombra por su lunes.",
      tabla(
        ["Semana", "Citas"],
        citasPorSemana.filter((fila) => hay(fila?.semana)).map(({ semana, citas }) => [texto(semana), texto(citas)]),
      ),
    ),
    seccion(
      "inasistencia",
      "2. Porcentaje de inasistencia",
      "Inasistencias ÷ (citas atendidas + inasistencias) × 100. No cuentan las citas programadas ni las canceladas.",
      tabla(
        ["Citas atendidas", "Inasistencias", "Porcentaje de inasistencia"],
        hay(inasistencia?.atendidas)
          ? [[texto(inasistencia.atendidas), texto(inasistencia.no_asistio), porcentaje(inasistencia.porcentaje_inasistencia)]]
          : [],
      ),
    ),
    seccion(
      "vacunas",
      "3. Vacunas al día frente a vencidas",
      "Mascotas sin ninguna vacuna vencida frente a mascotas con al menos una. Una vacuna sin registro no cuenta como vencida.",
      tabla(
        ["Mascotas sin ninguna vacuna vencida", "Mascotas con al menos una vacuna vencida"],
        hay(vacunas?.al_dia) ? [[texto(vacunas.al_dia), texto(vacunas.con_vencidas)]] : [],
      ),
    ),
    seccion(
      "recordatorios",
      "4. Recordatorios enviados",
      "Mensajes que Telegram aceptó, por semana y por tipo. Cada semana se nombra por su lunes.",
      tabla(
        ["Semana", "Tipo", "Enviados"],
        recordatorios
          .filter((fila) => hay(fila?.semana))
          .map(({ semana, tipo, enviados }) => [texto(semana), texto(TIPO_DE_RECORDATORIO[tipo] ?? tipo), texto(enviados)]),
      ),
    ),
    "<p>Esta página solo muestra conteos: no incluye nombres, documentos, teléfonos ni direcciones.</p>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/** Lo que ejecuta el nodo en n8n: lee lo que entregó cada consulta, por el nombre de su nodo. */
export function nodo({ $ }) {
  const filas = (nombre) => $(nombre).all().map((elemento) => elemento.json);
  return [
    {
      json: {
        html: paginaDeIndicadores({
          generado_en: filas("Hora de la clínica")[0]?.generado_en,
          citasPorSemana: filas("Citas por semana"),
          inasistencia: filas("Porcentaje de inasistencia")[0],
          vacunas: filas("Vacunas al día y vencidas")[0],
          recordatorios: filas("Recordatorios enviados"),
        }),
      },
    },
  ];
}
