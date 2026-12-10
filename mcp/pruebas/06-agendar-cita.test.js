// agendar_cita: reserva a través de la función de la base y deja la cita guardada.

import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBase, abrirServidor, fechaDesdeHoy, lunesLibres, prepararYLimpiar } from "./apoyo.js";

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

/** Citas no canceladas que hay guardadas en un horario del día de pruebas. */
async function citasEn(hora, fecha = dia) {
  return base.filas(
    `select c.id_cita, c.id_mascota, c.motivo, c.estado, c.canal, v.nombre as veterinario
       from citas c join veterinarios v on v.id = c.veterinario_id
      where c.fecha = $1::date and c.hora = $2::time and c.estado <> 'cancelada'
      order by c.id_cita`,
    [fecha, hora],
  );
}

/** Mensaje con el que la base rechaza la misma reserva hecha directamente, sin el servidor MCP. */
async function rechazoDeLaBase(mascota, fecha, hora) {
  try {
    await base.filas("select agendar_cita($1, $2::date, $3::time, 'Control', 'mcp')", [
      mascota,
      fecha,
      hora,
    ]);
  } catch (error) {
    return error.message;
  }
  throw new Error("la base aceptó una reserva que debía rechazar");
}

test("agenda la cita, la deja guardada y responde con su identificador y el veterinario", async () => {
  const respuesta = await servidor.llamar("agendar_cita", {
    mascota: "M-020",
    fecha: dia,
    hora: "10:00",
    motivo: "Vacunación anual",
  });

  assert.equal(respuesta.esError, false, respuesta.texto);
  const [cita] = await citasEn("10:00");
  assert.deepEqual(
    { ...cita },
    {
      id_cita: cita.id_cita,
      id_mascota: "M-020",
      motivo: "Vacunación anual",
      estado: "programada",
      canal: "mcp",
      veterinario: cita.veterinario,
    },
  );
  assert.ok(respuesta.texto.includes(`Cita ${cita.id_cita} agendada`), respuesta.texto);
  assert.ok(respuesta.texto.includes(`${dia} a las 10:00`), respuesta.texto);
  assert.ok(respuesta.texto.includes(cita.veterinario), respuesta.texto);
});

test("la respuesta no muestra datos personales del dueño", async () => {
  const [dueno] = await base.filas(
    `select d.documento, d.telefono, d.direccion
       from duenos d join mascotas m on m.dueno_id = d.id where m.id_mascota = 'M-021'`,
  );

  const respuesta = await servidor.llamar("agendar_cita", {
    mascota: "M-021",
    fecha: dia,
    hora: "10:30",
    motivo: "Control general",
  });

  assert.equal(respuesta.esError, false, respuesta.texto);
  for (const valor of Object.values(dueno)) {
    assert.ok(!valor || !respuesta.texto.includes(valor), "la respuesta muestra un dato del dueño");
  }
});

test("acepta el nombre de la mascota cuando solo una se llama así", async () => {
  const [unica] = await base.filas(
    `select min(id_mascota) as id_mascota, nombre from mascotas
      group by nombre having count(*) = 1 order by 1 desc limit 1`,
  );

  const respuesta = await servidor.llamar("agendar_cita", {
    mascota: unica.nombre,
    fecha: dia,
    hora: "11:00",
    motivo: "Control general",
  });

  assert.equal(respuesta.esError, false, respuesta.texto);
  const [cita] = await citasEn("11:00");
  assert.equal(cita.id_mascota, unica.id_mascota);
});

test("un nombre que comparten varias mascotas es un error y no agenda nada", async () => {
  await base.filas(
    `insert into mascotas (dueno_id, nombre, especie, fecha_nacimiento)
     select dueno_id, 'Gemela', 'perro', date '2024-03-01'
       from mascotas where id_mascota in ('M-001', 'M-002')`,
  );

  const respuesta = await servidor.llamar("agendar_cita", {
    mascota: "Gemela",
    fecha: dia,
    hora: "11:30",
    motivo: "Control general",
  });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /Hay varias mascotas con el nombre/);
  assert.deepEqual(await citasEn("11:30"), []);
});

test("una mascota que no existe es un error y no agenda nada", async () => {
  const respuesta = await servidor.llamar("agendar_cita", {
    mascota: "M-999",
    fecha: dia,
    hora: "12:00",
    motivo: "Control general",
  });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /No existe una mascota con el identificador M-999/);
  assert.deepEqual(await citasEn("12:00"), []);
});

test("un horario sin veterinario libre es un error con el mensaje de la base", async () => {
  await servidor.llamar("agendar_cita", { mascota: "M-022", fecha: dia, hora: "09:00", motivo: "Control" });
  await servidor.llamar("agendar_cita", { mascota: "M-023", fecha: dia, hora: "09:00", motivo: "Control" });

  const respuesta = await servidor.llamar("agendar_cita", {
    mascota: "M-024",
    fecha: dia,
    hora: "09:00",
    motivo: "Control",
  });

  assert.equal(respuesta.esError, true);
  assert.equal(respuesta.texto, await rechazoDeLaBase("M-024", dia, "09:00"));
  assert.match(respuesta.texto, /No hay veterinario disponible/);
  assert.equal((await citasEn("09:00")).length, 2);
});

test("una mascota no puede tener dos citas en el mismo horario", async () => {
  const reserva = { mascota: "M-025", fecha: dia, hora: "14:00", motivo: "Control" };
  await servidor.llamar("agendar_cita", reserva);

  const respuesta = await servidor.llamar("agendar_cita", reserva);

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /ya tiene una cita/);
  assert.equal((await citasEn("14:00")).length, 1);
});

test("las reglas de fecha y horario las decide la base y su mensaje llega tal cual", async () => {
  const [{ domingo }] = await base.filas(
    "select to_char(hoy() + (7 - extract(isodow from hoy())::int) + 7, 'YYYY-MM-DD') as domingo",
  );
  const ayer = await fechaDesdeHoy(base, -1);
  const rechazadas = [
    { fecha: domingo, hora: "10:00" }, // domingo
    { fecha: ayer, hora: "10:00" }, // fecha que ya pasó
    { fecha: dia, hora: "07:00" }, // antes de abrir
    { fecha: dia, hora: "10:15" }, // no es un bloque de 30 minutos
  ];

  for (const { fecha, hora } of rechazadas) {
    const respuesta = await servidor.llamar("agendar_cita", {
      mascota: "M-026",
      fecha,
      hora,
      motivo: "Control",
    });

    assert.equal(respuesta.esError, true, `${fecha} ${hora}`);
    assert.equal(respuesta.texto, await rechazoDeLaBase("M-026", fecha, hora));
    assert.deepEqual(await citasEn(hora, fecha), []);
  }
});

test("rechaza una hora escrita con otro formato", async () => {
  for (const hora of ["10am", "25:00", "9:30"]) {
    const respuesta = await servidor.llamar("agendar_cita", {
      mascota: "M-027",
      fecha: dia,
      hora,
      motivo: "Control",
    });

    assert.equal(respuesta.esError, true, `hora = ${hora}`);
    assert.match(respuesta.texto, /formato HH:MM/);
  }
});

test("rechaza un motivo demasiado corto", async () => {
  const respuesta = await servidor.llamar("agendar_cita", {
    mascota: "M-027",
    fecha: dia,
    hora: "15:00",
    motivo: " x ",
  });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /al menos 3 caracteres/);
  assert.deepEqual(await citasEn("15:00"), []);
});
