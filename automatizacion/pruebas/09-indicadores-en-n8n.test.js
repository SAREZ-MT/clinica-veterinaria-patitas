// El reporte de indicadores, tal como está en el repositorio, dentro de un n8n
// desechable de la versión del proyecto: n8n importa el flujo y lo publica, y
// una petición GET a /webhook/indicadores devuelve la página.
//
// Los números de la página se comparan con dos cosas:
//   - lo que devuelven las cuatro consultas de datos/indicadores.sql, leídas
//     del archivo y ejecutadas aquí contra la misma base;
//   - conteos hechos a mano sobre filas que este archivo inserta en semanas
//     donde no hay nada más: un lunes futuro sin citas y enero de 2020.
// Que las consultas coinciden con un conteo a mano sobre los datos de prueba
// lo comprueba datos/pruebas/14-indicadores.sql.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { paginaDeIndicadores } from "../codigo/armar-indicadores.js";
import { consultasConNombre } from "../construir.js";
import { RUTA_INDICADORES, abrirBase, abrirN8n, lunesLibres, prepararYLimpiar } from "./apoyo.js";

const SIN_DATOS = "sin datos";
/** Cómo nombra la página cada tipo de recordatorio. */
const TIPO_DE_RECORDATORIO = {
  cita_24h: "Recordatorio de cita (24 horas antes)",
  vacuna_7d: "Aviso de vacuna (7 días antes)",
};

let base;
let n8n;
/** Un lunes futuro sin citas: las cuatro de la prueba son las únicas de su semana. */
let lunes;
let citasDeLaPrueba = [];
let recordatoriosDeLaPrueba = [];
/** Lo que respondió n8n y la hora de la clínica justo antes y justo después de pedir la página. */
let pagina;
let antes;
let despues;
/** Lo que devuelve cada consulta de datos/indicadores.sql, por su nombre. */
const resultado = {};

const horaDeLaClinica = async () => (await base.filas("select to_char(ahora(), 'YYYY-MM-DD HH24:MI') as hora"))[0].hora;

prepararYLimpiar(
  async () => {
    base = abrirBase();
    [lunes] = await lunesLibres(base, 1);

    // Cuatro citas de Luna (M-001) en ese lunes, una en cada estado: tres no están canceladas.
    for (const [hora, estado] of [["08:00", "programada"], ["08:30", "atendida"], ["09:00", "no_asistio"], ["09:30", "cancelada"]]) {
      const [{ id_cita }] = await base.filas(
        `insert into citas (id_mascota, veterinario_id, fecha, hora, motivo, estado, canal)
         values ('M-001', 1, $1, $2, 'Control general', $3, 'telegram') returning id_cita`,
        [lunes, hora, estado],
      );
      citasDeLaPrueba.push(id_cita);
    }
    // Cuatro recordatorios de enero de 2020. La semana es la de la clínica: el
    // aviso de vacuna salió el lunes 6 a las 02:00 UTC, que en Cali todavía era
    // el domingo 5, de la semana del lunes 30 de diciembre. El último no se envió.
    const recordatorios = [
      ["cita_24h", citasDeLaPrueba[0], null, "2020-01-08 12:00:00-05"],
      ["cita_24h", citasDeLaPrueba[1], null, "2020-01-09 12:00:00-05"],
      ["vacuna_7d", null, "rabia", "2020-01-06 02:00:00+00"],
      ["cita_24h", citasDeLaPrueba[2], null, null],
    ];
    for (const [tipo, idCita, vacuna, enviadoEn] of recordatorios) {
      const [{ id }] = await base.filas(
        `insert into recordatorios (tipo, dueno_id, id_mascota, id_cita, vacuna, fecha_objetivo, enviado_en)
         select $1, m.dueno_id, m.id_mascota, $2, $3, date '2020-01-10', $4::timestamptz
           from mascotas m where m.id_mascota = 'M-001'
         returning id`,
        [tipo, idCita, vacuna, enviadoEn],
      );
      recordatoriosDeLaPrueba.push(id);
    }

    n8n = await abrirN8n();
    await n8n.publicarYArrancar(await n8n.importar(RUTA_INDICADORES));
    antes = await horaDeLaClinica();
    pagina = await n8n.pedir("/webhook/indicadores");
    despues = await horaDeLaClinica();

    for (const [nombre, consulta] of Object.entries(consultasConNombre("../datos/indicadores.sql"))) {
      resultado[nombre] = await base.filas(consulta);
    }
  },
  async () => {
    await n8n?.cerrar();
    await base?.filas("delete from recordatorios where id = any($1)", [recordatoriosDeLaPrueba]);
    await base?.filas("delete from citas where id_cita = any($1)", [citasDeLaPrueba]);
    await base?.cerrar();
  },
);

/** Las filas de la tabla de una sección de la página: el texto de cada celda. */
function tabla(html, seccion) {
  const [, contenido] = new RegExp(`<section id="${seccion}">([^]*?)</section>`).exec(html) ?? [];
  assert.ok(contenido, `la página no tiene la sección «${seccion}»`);
  const [, cuerpo] = /<tbody>([^]*?)<\/tbody>/.exec(contenido);
  return [...cuerpo.matchAll(/<tr>([^]*?)<\/tr>/g)].map(([, fila]) => [...fila.matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map(([, celda]) => celda));
}

describe("la página de indicadores en n8n", () => {
  test("GET /webhook/indicadores responde 200 con una página HTML en español que dice a qué hora de la clínica se generó", () => {
    assert.equal(pagina.estado, 200);
    assert.equal(pagina.tipo, "text/html; charset=utf-8");
    assert.match(pagina.cuerpo, /^<!DOCTYPE html>\n<html lang="es">/);
    assert.match(pagina.cuerpo, /<h1>Indicadores de la Clínica Veterinaria Patitas<\/h1>/);
    const [, generado] = /Hora de la clínica en que se generó: (\d{4}-\d{2}-\d{2} \d{2}:\d{2})\./.exec(pagina.cuerpo) ?? [];
    assert.ok(generado, "la página dice cuándo se generó");
    // La hora sale de ahora(), en la base: queda entre la de antes y la de después de pedir la página.
    assert.ok(antes <= generado && generado <= despues, `${antes} <= ${generado} <= ${despues}`);
  });

  test("citas por semana: las de la consulta, y 3 en la semana de la prueba, que tiene 4 citas y una cancelada", () => {
    const filas = tabla(pagina.cuerpo, "citas-por-semana");
    assert.deepEqual(filas, resultado.citas_por_semana.map(({ semana, citas }) => [semana, String(citas)]));
    assert.deepEqual(filas.filter(([semana]) => semana === lunes), [[lunes, "3"]]);
  });

  test("porcentaje de inasistencia: las citas atendidas, las inasistencias y el porcentaje de la consulta, con coma decimal", () => {
    const [{ atendidas, no_asistio, porcentaje_inasistencia }] = resultado.porcentaje_de_inasistencia;
    assert.deepEqual(tabla(pagina.cuerpo, "inasistencia"), [[String(atendidas), String(no_asistio), `${String(porcentaje_inasistencia).replace(".", ",")} %`]]);
    // Los datos de prueba traen 19 atendidas y 6 inasistencias; esta prueba suma una de cada una.
    assert.ok(atendidas >= 20 && no_asistio >= 7);
  });

  test("vacunas al día frente a vencidas: las dos cuentas de la consulta, que juntas son todas las mascotas", async () => {
    const [{ al_dia, con_vencidas }] = resultado.vacunas_al_dia_y_vencidas;
    assert.deepEqual(tabla(pagina.cuerpo, "vacunas"), [[String(al_dia), String(con_vencidas)]]);
    const [{ mascotas }] = await base.filas("select count(*)::integer as mascotas from mascotas");
    assert.equal(al_dia + con_vencidas, mascotas);
  });

  test("recordatorios enviados: por semana de la clínica y por tipo, sin el que no se ha enviado", () => {
    const filas = tabla(pagina.cuerpo, "recordatorios");
    assert.deepEqual(filas, resultado.recordatorios_enviados.map(({ semana, tipo, enviados }) => [semana, TIPO_DE_RECORDATORIO[tipo], String(enviados)]));
    // Conteo a mano de los cuatro recordatorios de la prueba: son los únicos anteriores a 2021.
    assert.deepEqual(filas.filter(([semana]) => semana < "2021"), [
      ["2019-12-30", TIPO_DE_RECORDATORIO.vacuna_7d, "1"],
      ["2020-01-06", TIPO_DE_RECORDATORIO.cita_24h, "2"],
    ]);
  });

  test("solo muestra conteos: ni nombres, ni documentos, ni teléfonos, ni direcciones, ni identificadores de mascotas o de citas", async () => {
    const duenos = await base.filas("select nombre, documento, telefono, direccion from duenos");
    const mascotas = await base.filas("select nombre, id_mascota from mascotas");
    const datos = [...duenos, ...mascotas].flatMap((fila) => Object.values(fila)).filter(Boolean);
    assert.ok(datos.length > 150, "se revisan los datos de todos los dueños y de todas las mascotas");
    for (const dato of datos) {
      // Como palabra completa: «Tom» no es parte de otra palabra de la página.
      assert.doesNotMatch(pagina.cuerpo, new RegExp(`(?<![\\p{L}\\d])${dato.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "u"), dato);
    }
    assert.doesNotMatch(pagina.cuerpo, /\b[MC]-\d{3,}\b|SOL-\d+/);
  });
});

describe("la página de indicadores cuando faltan datos o traen formato", () => {
  test("sin datos no divide por cero ni inventa un número: cada indicador dice «sin datos»", () => {
    const html = paginaDeIndicadores({
      generado_en: undefined,
      citasPorSemana: [],
      // Sin citas atendidas ni inasistencias la consulta deja el porcentaje vacío.
      inasistencia: { atendidas: 0, no_asistio: 0, porcentaje_inasistencia: null },
      vacunas: undefined,
      recordatorios: [],
    });
    assert.deepEqual(tabla(html, "citas-por-semana"), [[SIN_DATOS]]);
    assert.deepEqual(tabla(html, "inasistencia"), [["0", "0", SIN_DATOS]]);
    assert.deepEqual(tabla(html, "vacunas"), [[SIN_DATOS]]);
    assert.deepEqual(tabla(html, "recordatorios"), [[SIN_DATOS]]);
    assert.match(html, /Hora de la clínica en que se generó: sin datos\./);
    assert.doesNotMatch(html, /NaN|Infinity|null|undefined/);
    // El elemento vacío que n8n entrega cuando una consulta no devuelve filas tampoco es un dato.
    assert.deepEqual(tabla(paginaDeIndicadores({ citasPorSemana: [{}], recordatorios: [{}], inasistencia: {}, vacunas: {} }), "inasistencia"), [[SIN_DATOS]]);
  });

  test("escapa todo lo que imprime: un valor con formato HTML sale como texto", () => {
    const malo = "<script>alert(1)</script> & <b>";
    const html = paginaDeIndicadores({
      generado_en: malo,
      citasPorSemana: [{ semana: malo, citas: malo }],
      inasistencia: { atendidas: malo, no_asistio: malo, porcentaje_inasistencia: malo },
      vacunas: { al_dia: malo, con_vencidas: malo },
      recordatorios: [{ semana: malo, tipo: malo, enviados: malo }],
    });
    assert.doesNotMatch(html, /<script|<b>/);
    assert.equal(html.split("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b&gt;").length - 1, 11, "los once valores salen escapados");
  });
});
