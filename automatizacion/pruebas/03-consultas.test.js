// Las tres consultas del flujo, leídas del propio archivo y ejecutadas con los
// parámetros que arma cada nodo, contra la base de pruebas.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { esRechazoDeLaBase } from "../codigo/explicar-rechazo.js";
import { interpretarMensaje } from "../codigo/interpretar-mensaje.js";
import { redactarRespuesta } from "../codigo/redactar-respuesta.js";
import { abrirBase, actualizacion, consultar, domingoFuturo, leerFlujo, lunesLibres, prepararYLimpiar } from "./apoyo.js";

const { flujo } = leerFlujo();
let base;
let lunes;
let domingo;

prepararYLimpiar(
  async () => {
    base = abrirBase();
    lunes = await lunesLibres(base, 2);
    domingo = await domingoFuturo(base);
  },
  async () => base?.cerrar(),
);

// Cada consulta recibe lo mismo que su nodo dentro del flujo.
const identificar = (chatId, documento = null) =>
  consultar(base, flujo, "Identificar al dueño", { json: { chat_id: chatId, documento } });
const registrar = (duenoId, texto, intencion = null) =>
  consultar(base, flujo, "Registrar la solicitud", { json: { dueno_id: duenoId }, salidas: { "Interpretar el mensaje": { texto, intencion } } });
const agendar = (radicado, cita) => consultar(base, flujo, "Agendar la cita", { json: { radicado, cita } });

const chatDe = async (documento) => (await base.filas("select telegram_chat_id as chat from duenos where documento = $1", [documento]))[0].chat;
const solicitud = async (radicado) => (await base.filas("select * from solicitudes where radicado = $1", [radicado]))[0];
const cuenta = async (tabla) => Number((await base.filas(`select count(*) as total from ${tabla}`))[0].total);
const vinculados = () => base.filas("select documento, telegram_chat_id from duenos where telegram_chat_id is not null order by documento");
/** Sin dueño, la consulta devuelve una fila con los datos vacíos: el flujo siempre recibe un resultado. */
const SIN_DUENO = [{ dueno_id: null, nombre: null, recien_vinculado: null, mascotas: [] }];

describe("identificar al dueño", () => {
  test("un documento registrado vincula el chat y devuelve al dueño con sus mascotas, sin datos sensibles", async () => {
    assert.deepEqual(await identificar(800000011, "90000011"), [
      {
        dueno_id: "11",
        nombre: "Felipe Moreno",
        recien_vinculado: true,
        mascotas: [{ id_mascota: "M-011", nombre: "Lola" }, { id_mascota: "M-036", nombre: "Pipo" }],
      },
    ]);
    assert.equal(await chatDe("90000011"), "800000011");
  });

  test("un documento desconocido no devuelve dueño y nada cambia", async () => {
    const antes = await vinculados();
    assert.deepEqual(await identificar(800000099, "99999999"), SIN_DUENO);
    assert.deepEqual(await vinculados(), antes);
  });

  test("el documento de un dueño que ya tiene otro chat no devuelve dueño, y el dueño conserva su chat", async () => {
    assert.equal((await identificar(800000003, "90000003")).length, 1);
    const antes = await vinculados();
    assert.deepEqual(await identificar(800000098, "90000003"), SIN_DUENO);
    assert.deepEqual(await vinculados(), antes);
    assert.equal(await chatDe("90000003"), "800000003");
  });

  test("un chat ya vinculado reconoce a su dueño y no cambia de dueño aunque envíe otro documento", async () => {
    assert.equal((await identificar(800000004, "90000004")).length, 1);
    const esperado = [{ dueno_id: "4", nombre: "Juan Pérez", recien_vinculado: false, mascotas: [{ id_mascota: "M-004", nombre: "Nala" }] }];
    assert.deepEqual(await identificar(800000004), esperado, "sin documento");
    assert.deepEqual(await identificar(800000004, "90000004"), esperado, "con su propio documento");
    assert.deepEqual(await identificar(800000004, "90000005"), esperado, "con el documento de otro dueño");
    assert.equal(await chatDe("90000005"), null, "el otro dueño sigue sin chat");
    assert.equal(await chatDe("90000004"), "800000004");
  });

  test("un chat sin vincular que no envía un documento no devuelve dueño", async () => {
    const antes = await vinculados();
    assert.deepEqual(await identificar(800000097), SIN_DUENO);
    assert.deepEqual(await vinculados(), antes);
  });
});

describe("registrar la solicitud", () => {
  test("la solicitud se guarda por el canal telegram y la base le asigna el radicado siguiente", async () => {
    const [primera] = await registrar("4", "¿A qué hora abren?");
    const [segunda] = await registrar(null, "hola");
    assert.match(primera.radicado, /^SOL-\d{4}$/);
    assert.equal(Number(segunda.radicado.slice(4)), Number(primera.radicado.slice(4)) + 1);

    const { creado_en, ...guardada } = await solicitud(primera.radicado);
    assert.deepEqual(guardada, {
      radicado: primera.radicado,
      dueno_id: "4",
      canal: "telegram",
      texto: "¿A qué hora abren?",
      intencion: null,
      prioridad: null,
      es_urgencia: false,
      escalada: false,
      id_cita: null,
    });
    // Un chat sin vincular también queda registrado, sin dueño.
    assert.equal((await solicitud(segunda.radicado)).dueno_id, null);
  });

  test("el texto se guarda tal cual, aunque parezca SQL", async () => {
    const antes = await cuenta("solicitudes");
    const texto = "x'); delete from solicitudes; -- $1 $2\notra línea, con comas";
    const [{ radicado }] = await registrar("4", texto, "agendar_cita");
    const guardada = await solicitud(radicado);
    assert.equal(guardada.texto, texto);
    assert.equal(guardada.intencion, "agendar_cita");
    assert.equal(await cuenta("solicitudes"), antes + 1);
  });
});

describe("agendar la cita", () => {
  const pedir = async (duenoId, idMascota, fecha, hora = "10:00") => {
    const [{ radicado }] = await registrar(duenoId, `/cita ${idMascota} ${fecha} ${hora} Control general`, "agendar_cita");
    return { radicado, cita: { id_mascota: idMascota, fecha, hora, motivo: "Control general" } };
  };

  test("la cita queda en la base por el canal telegram, y la solicitud guarda la cita y la intención", async () => {
    const antes = await cuenta("citas");
    const { radicado, cita } = await pedir("4", "M-004", lunes[0]);
    const [fila] = await agendar(radicado, cita);

    assert.deepEqual(Object.keys(fila), ["radicado", "id_cita", "veterinario"]);
    assert.equal(fila.radicado, radicado);
    assert.match(fila.id_cita, /^C-\d{4}$/);
    assert.equal(await cuenta("citas"), antes + 1, "se agenda una sola cita");

    const [guardada] = await base.filas(
      "select id_mascota, to_char(fecha, 'YYYY-MM-DD') as fecha, to_char(hora, 'HH24:MI') as hora, motivo, estado, canal, v.nombre as veterinario from citas c join veterinarios v on v.id = c.veterinario_id where id_cita = $1",
      [fila.id_cita],
    );
    assert.deepEqual(guardada, {
      id_mascota: "M-004", fecha: lunes[0], hora: "10:00", motivo: "Control general", estado: "programada", canal: "telegram", veterinario: fila.veterinario,
    });
    const { id_cita, intencion, dueno_id } = await solicitud(radicado);
    assert.deepEqual({ id_cita, intencion, dueno_id }, { id_cita: fila.id_cita, intencion: "agendar_cita", dueno_id: "4" });
  });

  test("una cita que la base rechaza deja la solicitud registrada, con su radicado y sin cita", async () => {
    const antes = await cuenta("citas");
    const { radicado, cita } = await pedir("4", "M-004", domingo);

    await assert.rejects(agendar(radicado, cita), (error) => {
      assert.equal(error.code, "P0001");
      assert.equal(error.message, `El ${domingo} es domingo y la clínica no atiende. Elija un día de lunes a sábado.`);
      assert.ok(esRechazoDeLaBase(error.message), "el flujo lo reconoce como una regla de la clínica");
      return true;
    });
    assert.equal(await cuenta("citas"), antes);
    const { id_cita, intencion } = await solicitud(radicado);
    assert.deepEqual({ id_cita, intencion }, { id_cita: null, intencion: "agendar_cita" });
  });

  test("el mismo horario no se reserva dos veces: sin veterinario libre, la base rechaza la solicitud", async () => {
    const primera = await pedir("4", "M-004", lunes[1]);
    const segunda = await pedir("3", "M-003", lunes[1]);
    const tercera = await pedir("11", "M-011", lunes[1]);
    const [citaUno] = await agendar(primera.radicado, primera.cita);
    const [citaDos] = await agendar(segunda.radicado, segunda.cita);
    assert.notEqual(citaUno.veterinario, citaDos.veterinario, "cada cita tiene su veterinario");

    const repetida = await pedir("4", "M-004", lunes[1]);
    await assert.rejects(agendar(repetida.radicado, repetida.cita), { code: "P0001", message: `La mascota M-004 ya tiene una cita el ${lunes[1]} a las 10:00.` });
    await assert.rejects(agendar(tercera.radicado, tercera.cita), {
      code: "P0001",
      message: `No hay veterinario disponible el ${lunes[1]} a las 10:00. Consulte la disponibilidad y elija otro horario.`,
    });

    const [{ total }] = await base.filas("select count(*) as total from citas where fecha = $1 and hora = '10:00' and estado <> 'cancelada'", [lunes[1]]);
    assert.equal(total, "2");
    assert.equal((await solicitud(tercera.radicado)).id_cita, null);
    assert.equal((await solicitud(repetida.radicado)).id_cita, null);
  });

  test("la mascota de otro dueño no está entre las propias: el flujo no llega a pedir la cita", async () => {
    // El chat 800000003 es de Paula Vélez, dueña de Rocky. Luna (M-001) es de otro dueño.
    const [dueno] = await identificar(800000003, "90000003");
    assert.deepEqual(dueno.mascotas, [{ id_mascota: "M-003", nombre: "Rocky" }]);

    for (const termino of ["Luna", "M-001"]) {
      const mensaje = interpretarMensaje(actualizacion(800000003, `/cita ${termino} ${lunes[0]} 11:00 Control general`));
      const respuesta = redactarRespuesta(mensaje, dueno, "SOL-0000");
      assert.equal(respuesta.agendar, false);
      assert.match(respuesta.respuesta, new RegExp(`No encontré a «${termino}» entre sus mascotas\\. Sus mascotas registradas: Rocky \\(M-003\\)\\.`));
    }
    const [{ total }] = await base.filas("select count(*) as total from citas where id_mascota = 'M-001' and fecha = $1", [lunes[0]]);
    assert.equal(total, "0");
  });
});
