// Los dos flujos programados de la fase 6, tal como están en el repositorio,
// dentro de un n8n desechable de la versión del proyecto: el recordatorio de
// cita 24 horas antes y el aviso de vacuna 7 días antes.
//
// Cada flujo se ejecuta tres veces desde su disparador manual, que es lo mismo
// que oprimir «Execute workflow» en el editor:
//   1. con el chat de una dueña bloqueado: Telegram rechaza su mensaje;
//   2. con ese chat ya desbloqueado;
//   3. otra vez, sin nada nuevo.
// Después de cada ejecución se anota qué mensajes salieron y qué quedó en la
// tabla recordatorios. Telegram es de mentira y la base es la de pruebas.
//
// El reloj de la clínica queda fijo en un miércoles a las 10:00 mientras dura
// este archivo. Sin eso la prueba dependería de la hora en que se ejecute: un
// sábado por la noche no existe una cita válida «dentro de las próximas 24
// horas». Con el reloj en 2030, además, ninguna cita ni dosis de los datos de
// prueba cae en las ventanas: solo cuentan las que crea este archivo.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { RUTA_AVISO_DE_VACUNA, RUTA_RECORDATORIO_DE_CITA, abrirBase, abrirN8n, prepararYLimpiar } from "./apoyo.js";

/** Miércoles. La ventana de las citas llega hasta el jueves a las 10:00; la de las vacunas, hasta el miércoles 16. */
const AHORA = "2030-01-09 10:00:00";
const HOY = "2030-01-09";
const MANANA = "2030-01-10";

// Los tres dueños de la prueba: sus chats no los usa ningún otro archivo.
const CON_CHAT = 920000001;
const BLOQUEADO = 920000003;
const DUENOS = [
  ["PRUEBA-R-1", "Dueña con chat", CON_CHAT],
  ["PRUEBA-R-2", "Dueño sin chat", null],
  ["PRUEBA-R-3", "Dueña que bloqueó al bot", BLOQUEADO],
];
// Las mascotas: identificador, documento del dueño, nombre y especie. El nombre
// de la última trae los tres caracteres que el modo HTML de Telegram interpreta.
const MASCOTAS = [
  ["R-001", "PRUEBA-R-1", "Trufa", "perro"],
  ["R-002", "PRUEBA-R-1", "Mora", "gato"],
  ["R-003", "PRUEBA-R-1", "Pinta", "gato"],
  ["R-004", "PRUEBA-R-2", "Bigotes", "gato"],
  ["R-005", "PRUEBA-R-3", "Kiwi <b>& Lima", "gato"],
];
// Las citas: mascota, veterinario (1 o 2 en los datos de prueba), fecha, hora y estado.
const CITAS = {
  dentro: ["R-001", 1, MANANA, "10:00", "programada"], // empieza justo a las 24 horas
  fuera: ["R-002", 1, MANANA, "10:30", "programada"], // 24 horas y media
  yaEmpezo: ["R-002", 1, HOY, "09:30", "programada"],
  cancelada: ["R-003", 1, MANANA, "09:00", "cancelada"],
  atendida: ["R-003", 1, HOY, "14:00", "atendida"],
  inasistencia: ["R-003", 1, HOY, "14:30", "no_asistio"],
  sinChat: ["R-004", 2, MANANA, "09:30", "programada"],
  bloqueada: ["R-005", 2, HOY, "16:00", "programada"],
};
// Las dosis aplicadas: mascota, vacuna, número de dosis y fecha. La próxima
// dosis la calcula la vista v_proximas_dosis con el plan de vacunación.
const DOSIS = [
  // Trufa terminó el esquema inicial de la múltiple: el refuerzo es un año después, el 2030-01-16 (hoy + 7).
  ["R-001", "multiple", 1, "2028-12-05"], ["R-001", "multiple", 2, "2028-12-26"], ["R-001", "multiple", 3, "2029-01-16"],
  ["R-002", "triple_felina", 1, "2029-01-17"], // refuerzo el 2030-01-17: hoy + 8
  ["R-003", "rabia", 1, "2029-01-08"], // refuerzo el 2030-01-08: venció ayer
  ["R-004", "rabia", 1, "2029-01-16"], // hoy + 7, de un dueño sin chat
  ["R-005", "triple_felina", 1, "2029-01-12"], // refuerzo el 2030-01-12: hoy + 3
];

const LUCIA = "Dra. Lucía Benítez";
const JULIAN = "Dr. Julián Ortiz";

/** El recordatorio de cita, letra por letra, antes de escapar el HTML. */
const recordatorioDeCita = ({ id_cita, mascota, id_mascota, fecha, hora, veterinario }) =>
  "Le recordamos la cita de su mascota en la Clínica Veterinaria Patitas.\n\n" +
  `Cita: ${id_cita}\nMascota: ${mascota} (${id_mascota})\nFecha: ${fecha}\nHora: ${hora}\nVeterinario: ${veterinario}\n\n` +
  "Si no puede asistir, escriba por este chat y una persona de la clínica le dará seguimiento.";

/** El aviso de vacuna, letra por letra, antes de escapar el HTML. */
const avisoDeVacuna = ({ mascota, id_mascota, vacuna, fecha }) =>
  "Aviso de vacunación de la Clínica Veterinaria Patitas.\n\n" +
  `Mascota: ${mascota} (${id_mascota})\nVacuna: ${vacuna}\nFecha de la próxima dosis: ${fecha}\n\n` +
  "Para pedir la cita, escriba por este chat.";

const escapar = (letras) => letras.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
/** Un mensaje como lo envía el flujo: en modo HTML y sin vista previa de enlaces. La consulta entrega el chat como texto. */
const mensaje = (chat, texto) => ({ chat_id: String(chat), text: escapar(texto), parse_mode: "HTML", disable_web_page_preview: true });

let base;
let n8n;
/** La definición original de ahora(), para devolverla al terminar. */
let relojOriginal;
/** El identificador que la base le dio a cada cita de CITAS. */
const idCita = {};
/** Lo que pasó en cada una de las tres ejecuciones de cada flujo: mensajes enviados, rechazados y filas guardadas. */
const cita = [];
const vacuna = [];
/** El instante de la base justo antes de la segunda ejecución. */
let antesDeLaSegunda;

/** Los recordatorios de un tipo que hay en la base, de todos los dueños, por la fecha de la cita o de la dosis. */
async function guardados(tipo) {
  return base.filas(
    `select r.id_cita, r.id_mascota, r.vacuna, to_char(r.fecha_objetivo, 'YYYY-MM-DD') as fecha_objetivo,
            d.documento as dueno, r.enviado_en
       from recordatorios r join duenos d on d.id = r.dueno_id
      where r.tipo = $1
      order by r.fecha_objetivo, r.id_mascota`,
    [tipo],
  );
}

/** Ejecuta un flujo y anota lo que envió y lo que quedó guardado. */
async function ejecutar(id, tipo) {
  return { ...(await n8n.ejecutarFlujo(id)), filas: await guardados(tipo) };
}

prepararYLimpiar(
  async () => {
    base = abrirBase();
    [{ definicion: relojOriginal }] = await base.filas("select pg_get_functiondef('ahora(timestamptz)'::regprocedure) as definicion");
    await base.filas(
      `create or replace function ahora(p_instante timestamptz default now()) returns timestamp language sql stable
       as $$ select timestamp '${AHORA}' $$`,
    );

    for (const [documento, nombre, chat] of DUENOS) {
      await base.filas("insert into duenos (documento, nombre, telegram_chat_id) values ($1, $2, $3)", [documento, nombre, chat]);
    }
    for (const [id, documento, nombre, especie] of MASCOTAS) {
      await base.filas(
        `insert into mascotas (id_mascota, dueno_id, nombre, especie, fecha_nacimiento)
         select $1, d.id, $3, $4, date '2027-06-01' from duenos d where d.documento = $2`,
        [id, documento, nombre, especie],
      );
    }
    for (const [nombre, [mascota, veterinario, fecha, hora, estado]] of Object.entries(CITAS)) {
      const [fila] = await base.filas(
        `insert into citas (id_mascota, veterinario_id, fecha, hora, motivo, estado, canal)
         values ($1, $2, $3, $4, 'Control general', $5, 'telegram') returning id_cita`,
        [mascota, veterinario, fecha, hora, estado],
      );
      idCita[nombre] = fila.id_cita;
    }
    for (const dosis of DOSIS) {
      await base.filas("insert into vacunas_aplicadas (id_mascota, vacuna, dosis, fecha_aplicacion) values ($1, $2, $3, $4)", dosis);
    }

    n8n = await abrirN8n();
    const flujoDeCita = await n8n.importar(RUTA_RECORDATORIO_DE_CITA);
    const flujoDeVacuna = await n8n.importar(RUTA_AVISO_DE_VACUNA);

    await n8n.bloquear([BLOQUEADO]);
    cita.push(await ejecutar(flujoDeCita, "cita_24h"));
    vacuna.push(await ejecutar(flujoDeVacuna, "vacuna_7d"));

    await n8n.bloquear([]);
    [{ instante: antesDeLaSegunda }] = await base.filas("select clock_timestamp() as instante");
    cita.push(await ejecutar(flujoDeCita, "cita_24h"));
    vacuna.push(await ejecutar(flujoDeVacuna, "vacuna_7d"));

    cita.push(await ejecutar(flujoDeCita, "cita_24h"));
    vacuna.push(await ejecutar(flujoDeVacuna, "vacuna_7d"));
  },
  async () => {
    await n8n?.cerrar();
    if (relojOriginal) await base.filas(relojOriginal);
    const documentos = [DUENOS.map(([documento]) => documento)];
    const mascotas = [MASCOTAS.map(([id]) => id)];
    await base?.filas("delete from recordatorios where dueno_id in (select id from duenos where documento = any($1))", documentos);
    await base?.filas("delete from citas where id_mascota = any($1)", mascotas);
    await base?.filas("delete from vacunas_aplicadas where id_mascota = any($1)", mascotas);
    await base?.filas("delete from mascotas where id_mascota = any($1)", mascotas);
    await base?.filas("delete from duenos where documento = any($1)", documentos);
    await base?.cerrar();
  },
);

/** Las filas guardadas sin el instante del envío, que cambia en cada ejecución: queda solo si se envió. */
const resumen = (filas) => filas.map(({ enviado_en, ...fila }) => ({ ...fila, enviado: enviado_en !== null }));

describe("el recordatorio de cita, 24 horas antes", () => {
  const deTrufa = () =>
    mensaje(CON_CHAT, recordatorioDeCita({ id_cita: idCita.dentro, mascota: "Trufa", id_mascota: "R-001", fecha: MANANA, hora: "10:00", veterinario: LUCIA }));
  const deKiwi = () =>
    mensaje(BLOQUEADO, recordatorioDeCita({ id_cita: idCita.bloqueada, mascota: "Kiwi <b>& Lima", id_mascota: "R-005", fecha: HOY, hora: "16:00", veterinario: JULIAN }));
  const fila = (nombre, mascota, fecha, dueno, enviado) => ({ id_cita: idCita[nombre], id_mascota: mascota, vacuna: null, fecha_objetivo: fecha, dueno, enviado });

  test("la cita programada que empieza dentro de las próximas 24 horas recibe un mensaje con la mascota, la fecha, la hora, el veterinario y el código de la cita", () => {
    assert.deepEqual(cita[0].enviados, [deTrufa()]);
  });

  test("no hay recordatorio para la cita a más de 24 horas, la que ya empezó, la cancelada, la atendida, la inasistencia ni la del dueño sin chat", () => {
    // Solo se registran las dos citas que cumplen todo: la de Kiwi, que es antes, y la de Trufa.
    assert.deepEqual(resumen(cita[0].filas), [
      fila("bloqueada", "R-005", HOY, "PRUEBA-R-3", false),
      fila("dentro", "R-001", MANANA, "PRUEBA-R-1", true),
    ]);
    // Y ningún mensaje sale hacia otro chat, en ninguna de las tres ejecuciones.
    const chats = cita.flatMap(({ enviados, rechazados }) => [...enviados, ...rechazados]).map((enviado) => enviado.chat_id);
    assert.deepEqual([...new Set(chats)].sort(), [String(CON_CHAT), String(BLOQUEADO)]);
  });

  test("el mensaje que Telegram rechaza deja el recordatorio pendiente, sin detener los demás, y la ejecución siguiente lo envía", () => {
    assert.deepEqual(cita[0].rechazados, [deKiwi()]);
    assert.equal(cita[0].filas[0].enviado_en, null, "sin la aceptación de Telegram no hay fecha de envío");

    assert.deepEqual(cita[1].enviados, [deKiwi()]);
    assert.deepEqual(cita[1].rechazados, []);
    assert.deepEqual(resumen(cita[1].filas), [
      fila("bloqueada", "R-005", HOY, "PRUEBA-R-3", true),
      fila("dentro", "R-001", MANANA, "PRUEBA-R-1", true),
    ]);
    assert.ok(cita[1].filas[0].enviado_en > antesDeLaSegunda, "la fecha de envío es la de la ejecución que sí lo entregó");
  });

  test("ejecutar el flujo otra vez no repite mensajes: lo ya enviado no vuelve a salir y nada cambia en la base", () => {
    // La segunda ejecución solo entregó el pendiente: el de Trufa no salió otra vez.
    assert.deepEqual(cita[1].filas[1], cita[0].filas[1]);
    // La tercera no tiene nada nuevo: no envía nada.
    assert.deepEqual({ enviados: cita[2].enviados, rechazados: cita[2].rechazados }, { enviados: [], rechazados: [] });
    assert.deepEqual(cita[2].filas, cita[1].filas);
  });
});

describe("el aviso de vacuna, 7 días antes", () => {
  const deTrufa = () => mensaje(CON_CHAT, avisoDeVacuna({ mascota: "Trufa", id_mascota: "R-001", vacuna: "múltiple", fecha: "2030-01-16" }));
  const deKiwi = () => mensaje(BLOQUEADO, avisoDeVacuna({ mascota: "Kiwi <b>& Lima", id_mascota: "R-005", vacuna: "triple felina", fecha: "2030-01-12" }));
  const fila = (mascota, nombreDeLaVacuna, fecha, dueno, enviado) => ({ id_cita: null, id_mascota: mascota, vacuna: nombreDeLaVacuna, fecha_objetivo: fecha, dueno, enviado });

  test("la mascota con refuerzo en 7 días recibe un mensaje con su nombre, la vacuna y la fecha que calculó la base", () => {
    assert.deepEqual(vacuna[0].enviados, [deTrufa()]);
  });

  test("no hay aviso para la dosis que toca en 8 días, la que ya venció ni la de un dueño sin chat", () => {
    // Solo se registran las dos dosis que cumplen todo: la de Kiwi, en 3 días, y la de Trufa, en 7.
    assert.deepEqual(resumen(vacuna[0].filas), [
      fila("R-005", "triple_felina", "2030-01-12", "PRUEBA-R-3", false),
      fila("R-001", "multiple", "2030-01-16", "PRUEBA-R-1", true),
    ]);
    const chats = vacuna.flatMap(({ enviados, rechazados }) => [...enviados, ...rechazados]).map((enviado) => enviado.chat_id);
    assert.deepEqual([...new Set(chats)].sort(), [String(CON_CHAT), String(BLOQUEADO)]);
  });

  test("el mensaje que Telegram rechaza deja el aviso pendiente, sin detener los demás, y la ejecución siguiente lo envía", () => {
    assert.deepEqual(vacuna[0].rechazados, [deKiwi()]);
    assert.equal(vacuna[0].filas[0].enviado_en, null, "sin la aceptación de Telegram no hay fecha de envío");

    assert.deepEqual(vacuna[1].enviados, [deKiwi()]);
    assert.deepEqual(vacuna[1].rechazados, []);
    assert.deepEqual(resumen(vacuna[1].filas), [
      fila("R-005", "triple_felina", "2030-01-12", "PRUEBA-R-3", true),
      fila("R-001", "multiple", "2030-01-16", "PRUEBA-R-1", true),
    ]);
    assert.ok(vacuna[1].filas[0].enviado_en > antesDeLaSegunda, "la fecha de envío es la de la ejecución que sí lo entregó");
  });

  test("ejecutar el flujo otra vez no repite mensajes: lo ya enviado no vuelve a salir y nada cambia en la base", () => {
    assert.deepEqual(vacuna[1].filas[1], vacuna[0].filas[1]);
    assert.deepEqual({ enviados: vacuna[2].enviados, rechazados: vacuna[2].rechazados }, { enviados: [], rechazados: [] });
    assert.deepEqual(vacuna[2].filas, vacuna[1].filas);
  });
});
