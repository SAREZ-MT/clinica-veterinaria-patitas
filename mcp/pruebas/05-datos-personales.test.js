// Regla del caso: el teléfono y la dirección de un dueño nunca se muestran a otro usuario.
// El documento tampoco sale: solo sirve como criterio de búsqueda.

import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBase, abrirServidor, fechaDesdeHoy, prepararYLimpiar } from "./apoyo.js";

let base;
let servidor;

prepararYLimpiar(
  async () => {
    base = abrirBase();
    servidor = await abrirServidor();
  },
  async () => {
    await servidor?.cerrar();
    await base?.cerrar();
  },
);

test("ninguna consulta muestra la dirección, el documento ni el teléfono completo de un dueño", async () => {
  const duenos = await base.filas("select documento, telefono, direccion from duenos");
  const mascotas = await base.filas("select id_mascota from mascotas order by id_mascota");

  // Se recorren las consultas con las entradas que más datos devuelven.
  const respuestas = [
    await servidor.llamar("vacunas_proximas", { dias: 90 }),
    await servidor.llamar("vacunas_vencidas"),
  ];
  for (const dueno of duenos) {
    respuestas.push(await servidor.llamar("buscar_mascota", { termino: dueno.documento }));
  }
  for (const mascota of mascotas) {
    respuestas.push(await servidor.llamar("historial_vacunas", { mascota: mascota.id_mascota }));
  }

  const todo = respuestas.map((respuesta) => respuesta.texto).join("\n");
  assert.ok(respuestas.every((respuesta) => !respuesta.esError), "todas las consultas deben responder");
  for (const dueno of duenos) {
    for (const [campo, valor] of Object.entries(dueno)) {
      if (valor) {
        assert.ok(!todo.includes(valor), `alguna respuesta muestra el campo «${campo}» de un dueño`);
      }
    }
  }
});

test("la lista de mascotas con el mismo nombre tampoco muestra esos datos", async () => {
  const duenos = await base.filas("select documento, telefono, direccion from duenos");
  const repetidas = await base.filas(
    `insert into mascotas (dueno_id, nombre, especie, raza, fecha_nacimiento)
     select dueno_id, 'Trueno', 'perro', 'Criollo', date '2024-01-01'
       from mascotas where id_mascota in ('M-002', 'M-003')
     returning id_mascota`,
  );

  try {
    const fecha = await fechaDesdeHoy(base, 30);
    const respuestas = [
      await servidor.llamar("historial_vacunas", { mascota: "Trueno" }),
      await servidor.llamar("agendar_cita", { mascota: "Trueno", fecha, hora: "09:00", motivo: "Control general" }),
    ];

    for (const respuesta of respuestas) {
      assert.equal(respuesta.esError, true);
      assert.match(respuesta.texto, /Hay varias mascotas con el nombre «Trueno»/);
      for (const dueno of duenos) {
        for (const [campo, valor] of Object.entries(dueno)) {
          assert.ok(!valor || !respuesta.texto.includes(valor), `la lista muestra el campo «${campo}» de un dueño`);
        }
      }
    }
  } finally {
    await base.filas("delete from mascotas where id_mascota = any($1)", [repetidas.map((fila) => fila.id_mascota)]);
  }
});
