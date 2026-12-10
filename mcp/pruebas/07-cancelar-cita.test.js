// cancelar_cita: cancela a través de la función de la base y libera el horario.

import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBase, abrirServidor, elementos, lunesLibres, prepararYLimpiar } from "./apoyo.js";

let base;
let servidor;
let dia;

prepararYLimpiar(
  async () => {
    base = abrirBase();
    servidor = await abrirServidor();
    [dia] = await lunesLibres(base, 1);
  },
  async () => {
    await servidor?.cerrar();
    await base?.cerrar();
  },
);

/** Reserva una cita directamente en la base y devuelve su identificador. */
async function reservar(mascota, hora) {
  const [cita] = await base.filas(
    "select id_cita from agendar_cita($1, $2::date, $3::time, 'prueba', 'mcp')",
    [mascota, dia, hora],
  );
  return cita.id_cita;
}

async function estadoDe(idCita) {
  const [cita] = await base.filas("select estado from citas where id_cita = $1", [idCita]);
  return cita.estado;
}

test("cancela la cita, la deja cancelada y dice qué horario quedó libre", async () => {
  const idCita = await reservar("M-030", "10:00");

  const respuesta = await servidor.llamar("cancelar_cita", { id_cita: idCita });

  assert.equal(respuesta.esError, false, respuesta.texto);
  assert.ok(respuesta.texto.includes(`Cita ${idCita} cancelada`), respuesta.texto);
  assert.ok(respuesta.texto.includes(`${dia} a las 10:00`), respuesta.texto);
  assert.equal(await estadoDe(idCita), "cancelada");
});

test("el horario cancelado vuelve a aparecer libre en la disponibilidad", async () => {
  await reservar("M-031", "11:00");
  const idCita = await reservar("M-032", "11:00");
  const antes = await servidor.llamar("disponibilidad", { fecha: dia });
  assert.ok(!elementos(antes.texto).some((horario) => horario.includes("11:00")), antes.texto);

  await servidor.llamar("cancelar_cita", { id_cita: idCita });

  const despues = await servidor.llamar("disponibilidad", { fecha: dia });
  assert.ok(elementos(despues.texto).includes("- 11:00 · 1 cupo"), despues.texto);
});

test("acepta el identificador escrito en minúsculas", async () => {
  const idCita = await reservar("M-033", "12:00");

  const respuesta = await servidor.llamar("cancelar_cita", { id_cita: idCita.toLowerCase() });

  assert.equal(respuesta.esError, false, respuesta.texto);
  assert.equal(await estadoDe(idCita), "cancelada");
});

test("cancelar dos veces es un error y la cita sigue cancelada", async () => {
  const idCita = await reservar("M-034", "14:00");
  await servidor.llamar("cancelar_cita", { id_cita: idCita });

  const respuesta = await servidor.llamar("cancelar_cita", { id_cita: idCita });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /ya estaba cancelada/);
  assert.equal(await estadoDe(idCita), "cancelada");
});

test("una cita ya atendida no se puede cancelar y sigue como estaba", async () => {
  const idCita = await reservar("M-035", "15:00");
  await base.filas("update citas set estado = 'atendida' where id_cita = $1", [idCita]);

  const respuesta = await servidor.llamar("cancelar_cita", { id_cita: idCita });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /ya fue atendida y no se puede cancelar/);
  assert.equal(await estadoDe(idCita), "atendida");
});

test("una cita que no existe es un error", async () => {
  const respuesta = await servidor.llamar("cancelar_cita", { id_cita: "C-9999" });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /La cita C-9999 no existe/);
});

test("rechaza un identificador con otra forma", async () => {
  for (const idCita of ["cita 12", "M-001", "C-12"]) {
    const respuesta = await servidor.llamar("cancelar_cita", { id_cita: idCita });

    assert.equal(respuesta.esError, true, `id_cita = ${idCita}`);
    assert.match(respuesta.texto, /forma C-0001/);
  }
});

test("la ficha de la mascota muestra sus citas programadas y deja de mostrar la cancelada", async () => {
  const idCita = await reservar("M-036", "16:00");
  const conCita = await servidor.llamar("buscar_mascota", { termino: await nombreDe("M-036") });
  const fichaConCita = elementos(conCita.texto).find((linea) => linea.includes("M-036"));
  assert.ok(fichaConCita.includes(`${idCita} (${dia} 16:00)`), fichaConCita);

  await servidor.llamar("cancelar_cita", { id_cita: idCita });

  const sinCita = await servidor.llamar("buscar_mascota", { termino: await nombreDe("M-036") });
  assert.ok(!sinCita.texto.includes(idCita), sinCita.texto);
});

async function nombreDe(idMascota) {
  const [mascota] = await base.filas("select nombre from mascotas where id_mascota = $1", [idMascota]);
  return mascota.nombre;
}
