// buscar_mascota: ficha de la mascota y nombre de su dueño, por nombre o por documento.

import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBase, abrirServidor, elementos, prepararYLimpiar } from "./apoyo.js";

let base;
let servidor;
let duenoDeLuna;

prepararYLimpiar(
  async () => {
    base = abrirBase();
    servidor = await abrirServidor();
    [duenoDeLuna] = await base.filas(
      `select d.nombre, d.documento, d.telefono, d.direccion
         from duenos d join mascotas m on m.dueno_id = d.id
        where m.id_mascota = 'M-001'`,
    );
  },
  async () => {
    await servidor?.cerrar();
    await base?.cerrar();
  },
);

/** La línea de la respuesta que corresponde a Luna, la mascota M-001 del enunciado. */
async function fichaDeLuna(termino) {
  const respuesta = await servidor.llamar("buscar_mascota", { termino });
  assert.equal(respuesta.esError, false, respuesta.texto);
  const ficha = elementos(respuesta.texto).find((linea) => linea.includes("M-001"));
  assert.ok(ficha, `la respuesta no trae a M-001:\n${respuesta.texto}`);
  return { ficha, texto: respuesta.texto };
}

test("por nombre devuelve la ficha de la mascota y el nombre de su dueño", async () => {
  const { ficha } = await fichaDeLuna("Luna");

  for (const dato of ["Luna", "perro", "Criollo", "2025-08-10", duenoDeLuna.nombre]) {
    assert.ok(ficha.includes(dato), `falta «${dato}» en: ${ficha}`);
  }
});

test("acepta parte del nombre y no distingue mayúsculas", async () => {
  await fichaDeLuna("lUn");
});

test("por documento del dueño devuelve sus mascotas sin repetir el documento", async () => {
  const { texto } = await fichaDeLuna(duenoDeLuna.documento);

  assert.ok(!texto.includes(duenoDeLuna.documento), "la respuesta no debe mostrar el documento");
});

test("el teléfono sale con sus cuatro últimos dígitos y la dirección no sale", async () => {
  const { ficha, texto } = await fichaDeLuna("Luna");

  assert.ok(ficha.includes(`termina en ${duenoDeLuna.telefono.slice(-4)}`), ficha);
  assert.ok(!texto.includes(duenoDeLuna.telefono), "la respuesta no debe mostrar el teléfono completo");
  assert.ok(!texto.includes(duenoDeLuna.direccion), "la respuesta no debe mostrar la dirección");
});

test("sin coincidencias lo dice con claridad y no lo marca como error", async () => {
  const respuesta = await servidor.llamar("buscar_mascota", { termino: "Zzzyx" });

  assert.equal(respuesta.esError, false);
  assert.match(respuesta.texto, /No se encontró ninguna mascota/);
});

test("los comodines de búsqueda se toman como texto y no traen todas las mascotas", async () => {
  const respuesta = await servidor.llamar("buscar_mascota", { termino: "%%" });

  assert.match(respuesta.texto, /No se encontró ninguna mascota/);
  assert.equal(elementos(respuesta.texto).length, 0);
});

test("rechaza un término de un solo carácter", async () => {
  const respuesta = await servidor.llamar("buscar_mascota", { termino: "a" });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /al menos 2 caracteres/);
});

test("rechaza un término de más de 60 caracteres", async () => {
  const respuesta = await servidor.llamar("buscar_mascota", { termino: "a".repeat(61) });

  assert.equal(respuesta.esError, true);
});

test("una comilla en el término se busca como texto", async () => {
  const respuesta = await servidor.llamar("buscar_mascota", { termino: "Lu'na" });

  assert.equal(respuesta.esError, false, respuesta.texto);
  assert.match(respuesta.texto, /No se encontró ninguna mascota/);
});

test("no busca por el teléfono ni por la dirección del dueño", async () => {
  const [dueno] = await base.filas(
    "select telefono, direccion from duenos where telefono is not null and direccion is not null limit 1",
  );

  for (const termino of [dueno.telefono, dueno.direccion.slice(0, 12)]) {
    const respuesta = await servidor.llamar("buscar_mascota", { termino });

    assert.equal(respuesta.esError, false, respuesta.texto);
    assert.match(respuesta.texto, /No se encontró ninguna mascota/, termino);
  }
});

test("un fallo inesperado de la base se responde con un mensaje genérico", async () => {
  // PostgreSQL no admite el carácter nulo en un texto y rechaza la consulta.
  const respuesta = await servidor.llamar("buscar_mascota", { termino: "ab\u0000" });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /^Ocurrió un error inesperado al atender la solicitud\./);
  assert.doesNotMatch(respuesta.texto, /UTF8|byte|select|ilike/i);
});
