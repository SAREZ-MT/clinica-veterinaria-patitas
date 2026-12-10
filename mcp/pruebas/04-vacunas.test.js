// historial_vacunas, vacunas_proximas y vacunas_vencidas.

import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBase, abrirServidor, elementos, fechaDesdeHoy, prepararYLimpiar } from "./apoyo.js";

let base;
let servidor;
let hoy;

prepararYLimpiar(
  async () => {
    base = abrirBase();
    servidor = await abrirServidor();
    hoy = await fechaDesdeHoy(base, 0);
  },
  async () => {
    await servidor?.cerrar();
    await base?.cerrar();
  },
);

/** Dosis de la vista de próximas dosis que cumplen una condición, con la fecha como texto. */
function dosisDeLaVista(condicion, valores = []) {
  return base.filas(
    `select id_mascota, vacuna, to_char(proxima_dosis, 'YYYY-MM-DD') as fecha
       from v_proximas_dosis
      where ${condicion}`,
    valores,
  );
}

/** Comprueba que la respuesta lista exactamente las dosis esperadas, una por línea. */
function assertListaLasDosis(respuesta, esperadas) {
  assert.equal(respuesta.esError, false, respuesta.texto);
  const lineas = elementos(respuesta.texto);
  assert.equal(lineas.length, esperadas.length, respuesta.texto);
  for (const dosis of esperadas) {
    assert.ok(
      lineas.some((linea) => linea.includes(`(${dosis.id_mascota})`) && linea.includes(dosis.fecha)),
      `falta la dosis de ${dosis.id_mascota} del ${dosis.fecha}`,
    );
  }
}

// --- historial_vacunas -------------------------------------------------------

test("el historial muestra las dosis aplicadas y la próxima de cada vacuna del plan", async () => {
  const respuesta = await servidor.llamar("historial_vacunas", { mascota: "M-001" });

  assert.equal(respuesta.esError, false, respuesta.texto);
  assert.ok(respuesta.texto.includes("Luna (M-001)"), respuesta.texto);
  const lineas = elementos(respuesta.texto);
  // Datos del enunciado: Luna tiene dos dosis de múltiple y la tercera tocaba el 2025-11-02.
  assert.ok(lineas.includes("- múltiple · dosis 1 · 2025-09-21"), respuesta.texto);
  assert.ok(lineas.includes("- múltiple · dosis 2 · 2025-10-12"), respuesta.texto);
  assert.ok(lineas.includes("- múltiple · próxima dosis: 2025-11-02 · vencida"), respuesta.texto);
});

test("una vacuna del plan que nunca se registró aparece sin fecha y sin registro", async () => {
  const [pendiente] = await base.filas(
    `select id_mascota from v_proximas_dosis
      where estado = 'sin_registro' and vacuna = 'rabia' order by id_mascota limit 1`,
  );
  assert.ok(pendiente, "los datos de prueba deben traer una mascota sin registro de rabia");

  const respuesta = await servidor.llamar("historial_vacunas", { mascota: pendiente.id_mascota });

  assert.ok(
    elementos(respuesta.texto).includes("- rabia · próxima dosis: sin fecha · sin registro"),
    respuesta.texto,
  );
});

test("acepta el nombre de la mascota cuando solo una se llama así", async () => {
  const [unica] = await base.filas(
    `select min(id_mascota) as id_mascota, nombre from mascotas
      group by nombre having count(*) = 1 order by 1 limit 1`,
  );

  const respuesta = await servidor.llamar("historial_vacunas", {
    mascota: unica.nombre.toUpperCase(),
  });

  assert.equal(respuesta.esError, false, respuesta.texto);
  assert.ok(respuesta.texto.includes(`(${unica.id_mascota})`), respuesta.texto);
});

test("un nombre que comparten varias mascotas es un error que lista las candidatas", async () => {
  const [otraLuna] = await base.filas(
    `insert into mascotas (dueno_id, nombre, especie, raza, fecha_nacimiento)
     select dueno_id, 'Luna', 'gato', 'Criollo', date '2024-01-01'
       from mascotas where id_mascota = 'M-002'
     returning id_mascota`,
  );

  const respuesta = await servidor.llamar("historial_vacunas", { mascota: "Luna" });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /Hay varias mascotas con el nombre/);
  assert.ok(respuesta.texto.includes("M-001"), respuesta.texto);
  assert.ok(respuesta.texto.includes(otraLuna.id_mascota), respuesta.texto);
});

test("una comilla en el nombre de la mascota se busca como texto", async () => {
  const respuesta = await servidor.llamar("historial_vacunas", { mascota: "Lu'na" });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /No hay ninguna mascota con el nombre «Lu'na»/);
});

test("una mascota que no existe es un error que sugiere buscarla", async () => {
  const respuesta = await servidor.llamar("historial_vacunas", { mascota: "M-999" });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /No existe una mascota con el identificador M-999/);
  assert.match(respuesta.texto, /buscar_mascota/);
});

// --- vacunas_proximas --------------------------------------------------------

test("las vacunas próximas listan justo las dosis que tocan dentro del plazo", async () => {
  const esperadas = await dosisDeLaVista("proxima_dosis between hoy() and hoy() + 7");
  assert.ok(esperadas.length > 0, "los datos de prueba deben traer una dosis en los próximos 7 días");

  const respuesta = await servidor.llamar("vacunas_proximas", { dias: 7 });

  assertListaLasDosis(respuesta, esperadas);
  assert.ok(respuesta.texto.includes(`Hoy es ${hoy}`), respuesta.texto);
});

test("un plazo más largo trae más dosis, nunca las vencidas", async () => {
  const esperadas = await dosisDeLaVista("proxima_dosis between hoy() and hoy() + 90");

  const respuesta = await servidor.llamar("vacunas_proximas", { dias: 90 });

  assertListaLasDosis(respuesta, esperadas);
});

test("rechaza un plazo que no sea un número entero de 1 a 90 días", async () => {
  for (const dias of [0, 91, 7.5]) {
    const respuesta = await servidor.llamar("vacunas_proximas", { dias });

    assert.equal(respuesta.esError, true, `dias = ${dias}`);
    assert.match(respuesta.texto, /entero entre 1 y 90/);
  }
});

// --- vacunas_vencidas --------------------------------------------------------

test("sin mes lista todas las dosis vencidas y dice la fecha de hoy", async () => {
  const esperadas = await dosisDeLaVista("estado = 'vencida'");
  assert.ok(esperadas.length > 0, "los datos de prueba deben traer vacunas vencidas");

  const respuesta = await servidor.llamar("vacunas_vencidas");

  assertListaLasDosis(respuesta, esperadas);
  assert.ok(respuesta.texto.includes(`Hoy es ${hoy}`), respuesta.texto);
});

test("con el mes solo salen las dosis que vencieron en ese mes", async () => {
  // Se elige un mes que tenga vencidas, para que la prueba no dependa del día en que se ejecute.
  const [{ mes }] = await base.filas(
    `select to_char(proxima_dosis, 'YYYY-MM') as mes from v_proximas_dosis
      where estado = 'vencida' group by 1 order by count(*), 1 limit 1`,
  );
  const esperadas = await dosisDeLaVista(
    "estado = 'vencida' and to_char(proxima_dosis, 'YYYY-MM') = $1",
    [mes],
  );
  const todas = await dosisDeLaVista("estado = 'vencida'");
  assert.ok(esperadas.length < todas.length, "debe haber vencidas en más de un mes");

  const respuesta = await servidor.llamar("vacunas_vencidas", { mes });

  assertListaLasDosis(respuesta, esperadas);
  assert.ok(respuesta.texto.includes(mes), respuesta.texto);
});

test("un mes sin vacunas vencidas lo dice con claridad y no lo marca como error", async () => {
  const mesFuturo = `${Number(hoy.slice(0, 4)) + 1}-06`;

  const respuesta = await servidor.llamar("vacunas_vencidas", { mes: mesFuturo });

  assert.equal(respuesta.esError, false, respuesta.texto);
  assert.match(respuesta.texto, /No hay vacunas vencidas/);
  assert.equal(elementos(respuesta.texto).length, 0);
});

test("rechaza un mes escrito con otro formato", async () => {
  for (const mes of ["2026-13", "diciembre", "12-2026"]) {
    const respuesta = await servidor.llamar("vacunas_vencidas", { mes });

    assert.equal(respuesta.esError, true, `mes = ${mes}`);
    assert.match(respuesta.texto, /formato AAAA-MM/);
  }
});
