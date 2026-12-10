// disponibilidad: horarios libres de un día y explicación cuando no hay ninguno.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  abrirBase,
  abrirServidor,
  elementos,
  fechaDesdeHoy,
  lunesLibres,
  prepararYLimpiar,
} from "./apoyo.js";

let base;
let servidor;
let diaLibre;
let diaConCitas;
let diaLleno;

prepararYLimpiar(
  async () => {
    base = abrirBase();
    servidor = await abrirServidor();
    [diaLibre, diaConCitas, diaLleno] = await lunesLibres(base, 3);

    const [{ activos }] = await base.filas(
      "select count(*)::int as activos from veterinarios where activo",
    );
    assert.equal(activos, 2, "estas pruebas suponen dos veterinarios activos");
  },
  async () => {
    await servidor?.cerrar();
    await base?.cerrar();
  },
);

/** Reserva una cita directamente en la base, sin pasar por el servidor MCP. */
function reservar(mascota, fecha, hora) {
  return base.filas("select agendar_cita($1, $2::date, $3::time, 'prueba', 'mcp')", [
    mascota,
    fecha,
    hora,
  ]);
}

test("un día sin citas ofrece los 20 horarios, cada uno con dos cupos", async () => {
  const respuesta = await servidor.llamar("disponibilidad", { fecha: diaLibre });

  assert.equal(respuesta.esError, false, respuesta.texto);
  assert.ok(respuesta.texto.includes(`lunes ${diaLibre}`), respuesta.texto);
  const horarios = elementos(respuesta.texto);
  assert.equal(horarios.length, 20);
  assert.equal(horarios[0], "- 08:00 · 2 cupos");
  assert.equal(horarios.at(-1), "- 17:30 · 2 cupos");
});

test("un horario a medias muestra un cupo y un horario lleno no aparece", async () => {
  await reservar("M-010", diaConCitas, "10:00");
  await reservar("M-011", diaConCitas, "10:00");
  await reservar("M-012", diaConCitas, "11:00");

  const respuesta = await servidor.llamar("disponibilidad", { fecha: diaConCitas });

  const horarios = elementos(respuesta.texto);
  assert.equal(horarios.length, 19);
  assert.ok(!horarios.some((horario) => horario.includes("10:00")), "las 10:00 están llenas");
  assert.ok(horarios.includes("- 11:00 · 1 cupo"), respuesta.texto);
});

test("un día sin cupos lo dice con claridad y no lo marca como error", async () => {
  // Dos mascotas en cada uno de los 20 horarios ocupan a los dos veterinarios todo el día.
  await base.filas(
    `select agendar_cita(mascota, $1::date, bloque::time, 'prueba', 'mcp')
       from (values ('M-010'), ('M-011')) as m (mascota),
            generate_series(timestamp '2000-01-01 08:00', timestamp '2000-01-01 17:30',
                            interval '30 minutes') as bloque`,
    [diaLleno],
  );

  const respuesta = await servidor.llamar("disponibilidad", { fecha: diaLleno });

  assert.equal(respuesta.esError, false, respuesta.texto);
  assert.match(respuesta.texto, /No quedan horarios libres/);
  assert.equal(elementos(respuesta.texto).length, 0);
});

test("un domingo es un error que explica que la clínica no atiende", async () => {
  const [{ domingo }] = await base.filas(
    "select to_char(hoy() + (7 - extract(isodow from hoy())::int) + 7, 'YYYY-MM-DD') as domingo",
  );

  const respuesta = await servidor.llamar("disponibilidad", { fecha: domingo });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /es domingo y la clínica no atiende/);
});

test("una fecha que ya pasó es un error que dice cuál es la fecha de hoy", async () => {
  const ayer = await fechaDesdeHoy(base, -1);
  const hoy = await fechaDesdeHoy(base, 0);

  const respuesta = await servidor.llamar("disponibilidad", { fecha: ayer });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /ya pasó/);
  assert.ok(respuesta.texto.includes(hoy), respuesta.texto);
});

test("rechaza una fecha escrita con otro formato", async () => {
  const respuesta = await servidor.llamar("disponibilidad", { fecha: "21/12/2026" });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /formato AAAA-MM-DD/);
  assert.ok(!respuesta.texto.includes("calendario"), "basta con un motivo por error");
});

test("rechaza una fecha que no existe en el calendario", async () => {
  const respuesta = await servidor.llamar("disponibilidad", { fecha: "2027-02-30" });

  assert.equal(respuesta.esError, true);
  assert.match(respuesta.texto, /no existe en el calendario/);
});
