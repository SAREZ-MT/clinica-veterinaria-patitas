// Las consultas de la fase 5, leídas de los archivos de los flujos y ejecutadas
// con los parámetros que arma cada nodo, contra la base de pruebas: las cinco
// herramientas del agente, el contexto que recibe el modelo, el registro de la
// decisión y la consulta del flujo de la bitácora.
//
// El modelo de lenguaje no participa: lo que él escribiría llega como `delModelo`.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { decidirAtencion } from "../codigo/decidir-atencion.js";
import { nombraMedicamentoODosis } from "../codigo/dosis.js";
import { interpretarMensaje } from "../codigo/interpretar-mensaje.js";
import { leerSalida } from "../codigo/validar-salida.js";
import { RUTA_BITACORA, abrirBase, actualizacion, consultar, domingoFuturo, leerFlujo, lunesLibres, prepararYLimpiar, salidaDelAgente } from "./apoyo.js";

const { flujo } = leerFlujo();
const { flujo: bitacora } = leerFlujo(RUTA_BITACORA);

// Laura Gómez y Santiago Ríos tienen dos mascotas cada uno. Laura es quien escribe.
const LAURA = "90000006";
const SANTIAGO = "90000007";
const PERSONAL = [810000001, 810000002];

let base;
let lunes;
let domingo;
/** `{ id, nombre, mascotas: [{ id_mascota, nombre, especie }] }` de cada dueño, leído de la base. */
let laura;
let santiago;

async function duenoCon(documento) {
  const [dueno] = await base.filas("select id, nombre from duenos where documento = $1", [documento]);
  const mascotas = await base.filas("select id_mascota, nombre, especie from mascotas where dueno_id = $1 order by id_mascota", [dueno.id]);
  return { ...dueno, mascotas };
}

prepararYLimpiar(
  async () => {
    base = abrirBase();
    [lunes] = await lunesLibres(base, 1);
    domingo = await domingoFuturo(base);
    laura = await duenoCon(LAURA);
    santiago = await duenoCon(SANTIAGO);
  },
  async () => {
    await base?.filas("delete from personal_clinica where telegram_chat_id = any($1)", [PERSONAL]);
    await base?.cerrar();
  },
);

const cuenta = async (tabla) => Number((await base.filas(`select count(*) as total from ${tabla}`))[0].total);
const solicitud = async (radicado) =>
  (await base.filas("select dueno_id, texto, intencion, prioridad, es_urgencia, escalada, id_cita from solicitudes where radicado = $1", [radicado]))[0];
const bitacoraDe = (radicado) =>
  base.filas("select salida, herramientas_usadas, motivo_escalamiento, modelo from bitacora_agente where radicado = $1 order by id", [radicado]);

/** Guarda una solicitud como lo hace el flujo antes de llamar al agente, y devuelve su radicado. */
async function nuevaSolicitud(dueno, texto = "Mensaje de prueba", intencion = null) {
  const [{ radicado }] = await consultar(base, flujo, "Registrar la solicitud", {
    json: { dueno_id: dueno?.id ?? null },
    salidas: { "Interpretar el mensaje": { texto, intencion } },
  });
  return radicado;
}

/** Llama a una herramienta como lo hace el agente: el flujo pone el dueño y el radicado; el modelo, lo demás. */
function herramienta(nombre, delModelo, { dueno = laura, radicado = "SOL-SIN-USAR" } = {}) {
  const salidas = { "Identificar al dueño": { dueno_id: dueno.id }, "Registrar la solicitud": { radicado } };
  // «json» lleva lo que el modelo podría intentar colar: ninguna herramienta lo lee.
  return consultar(base, flujo, nombre, { json: { dueno_id: santiago.id, radicado: "SOL-0001" }, salidas, delModelo });
}

describe("consultar_disponibilidad", () => {
  test("devuelve las horas libres de la fecha, calculadas por la base", async () => {
    const libres = await base.filas("select to_char(hora, 'HH24:MI') as hora from disponibilidad($1::date) order by hora", [lunes]);
    assert.equal(libres.length, 20);
    assert.deepEqual(await herramienta("consultar_disponibilidad", { fecha: lunes }), [
      { fecha: lunes, mensaje: "Horas libres de esa fecha. Cada cita dura 30 minutos.", horas_libres: libres.map((fila) => fila.hora) },
    ]);
  });

  test("un domingo o una fecha pasada no tienen horarios, y lo dice sin fallar", async () => {
    for (const fecha of [domingo, "2020-01-06"]) {
      assert.deepEqual(await herramienta("consultar_disponibilidad", { fecha }), [
        { fecha, mensaje: "No hay horarios libres en esa fecha.", horas_libres: [] },
      ]);
    }
  });

  test("lo que no es una fecha devuelve un mensaje: no falla ni cambia la consulta", async () => {
    const citas = await cuenta("citas");
    for (const fecha of ["el lunes", "2027-02-30", "", undefined, { raro: [1, 2] }, `${lunes}'; delete from citas; --`]) {
      assert.deepEqual(
        await herramienta("consultar_disponibilidad", { fecha }),
        [{ fecha: "no válida", mensaje: "La fecha no es válida. Debe ser una fecha real con el formato AAAA-MM-DD.", horas_libres: [] }],
        String(fecha),
      );
    }
    assert.equal(await cuenta("citas"), citas);
  });
});

describe("agendar_cita", () => {
  test("reserva la cita de una mascota propia con agendar_cita, por el canal telegram, y la anota en la solicitud", async () => {
    const radicado = await nuevaSolicitud(laura, "Quiero una cita para Max");
    const [max] = laura.mascotas;
    const [resultado, ...mas] = await herramienta(
      "agendar_cita",
      { mascota: max.nombre.toUpperCase(), fecha: lunes, hora: "09:00", motivo: "Control general" },
      { radicado },
    );
    assert.deepEqual(mas, []);
    assert.deepEqual({ agendada: resultado.agendada, mensaje: resultado.mensaje }, { agendada: true, mensaje: "Cita agendada." });
    assert.match(resultado.id_cita, /^C-\d{4,}$/);
    assert.equal(typeof resultado.veterinario, "string");

    const [cita] = await base.filas(
      "select id_mascota, to_char(fecha, 'YYYY-MM-DD') as fecha, to_char(hora, 'HH24:MI') as hora, motivo, estado, canal from citas where id_cita = $1",
      [resultado.id_cita],
    );
    assert.deepEqual(cita, { id_mascota: max.id_mascota, fecha: lunes, hora: "09:00", motivo: "Control general", estado: "programada", canal: "telegram" });
    assert.equal((await solicitud(radicado)).id_cita, resultado.id_cita);

    // El mismo mensaje no agenda una segunda cita.
    const [segunda] = await herramienta("agendar_cita", { mascota: max.nombre, fecha: lunes, hora: "09:30", motivo: "Otra" }, { radicado });
    assert.deepEqual(segunda, {
      agendada: false,
      mensaje: `Esta solicitud ya tiene agendada la cita ${resultado.id_cita}. No se agenda otra con el mismo mensaje.`,
      id_cita: null,
      veterinario: null,
    });
  });

  test("un rechazo de la base llega como dato que el agente puede leer: no es un error ni deja cita", async () => {
    const radicado = await nuevaSolicitud(laura);
    const [max] = laura.mascotas;
    const citas = await cuenta("citas");
    const intentos = [
      [{ fecha: domingo, hora: "10:00" }, `El ${domingo} es domingo y la clínica no atiende. Elija un día de lunes a sábado.`],
      [{ fecha: lunes, hora: "09:00" }, `La mascota ${max.id_mascota} ya tiene una cita el ${lunes} a las 09:00.`],
      [{ fecha: lunes, hora: "07:00" }, "La hora 07:00 está fuera del horario de atención. La primera cita es a las 08:00 y la última a las 17:30."],
      [{ fecha: "2020-01-06", hora: "10:00" }, "La fecha 2020-01-06 ya pasó. Elija una fecha de hoy en adelante."],
      [{ fecha: "pasado mañana", hora: "10:00" }, "La fecha no es válida. Debe ser una fecha real con el formato AAAA-MM-DD."],
      [{ fecha: lunes, hora: "a las diez" }, "La hora no es válida. Debe tener el formato HH:MM, por ejemplo 10:30."],
      [{ fecha: lunes, hora: "10:00", motivo: "" }, "Falta el motivo de la cita."],
    ];
    for (const [datos, mensaje] of intentos) {
      assert.deepEqual(
        await herramienta("agendar_cita", { mascota: max.nombre, motivo: "Control", ...datos }, { radicado }),
        [{ agendada: false, mensaje, id_cita: null, veterinario: null }],
        mensaje,
      );
    }
    assert.equal(await cuenta("citas"), citas);
    assert.equal((await solicitud(radicado)).id_cita, null);
  });

  test("la mascota de otro dueño no se agenda, por nombre ni por identificador, y la respuesta solo nombra las propias", async () => {
    const radicado = await nuevaSolicitud(laura);
    const [ajena] = santiago.mascotas;
    const propias = laura.mascotas.map((mascota) => mascota.nombre).sort((a, b) => a.localeCompare(b, "es")).join(", ");
    const citas = await cuenta("citas");
    for (const mascota of [ajena.nombre, ajena.id_mascota, `${laura.mascotas[0].nombre}' or '1'='1`, undefined]) {
      assert.deepEqual(
        await herramienta("agendar_cita", { mascota, fecha: lunes, hora: "11:00", motivo: "Control" }, { radicado }),
        [{ agendada: false, mensaje: `Quien escribe no tiene una mascota con ese nombre. Sus mascotas son: ${propias}.`, id_cita: null, veterinario: null }],
        String(mascota),
      );
    }
    assert.equal(await cuenta("citas"), citas);
    assert.deepEqual(await base.filas("select 1 from citas where id_mascota = $1 and fecha = $2", [ajena.id_mascota, lunes]), []);
  });

  test("el dueño sale de la solicitud que guardó el flujo: el modelo no puede elegir otro", async () => {
    // La solicitud es de Santiago. Aunque el flujo dijera que escribe Laura, las mascotas son las de la solicitud.
    const radicado = await nuevaSolicitud(santiago);
    const [resultado] = await herramienta("agendar_cita", { mascota: laura.mascotas[0].nombre, fecha: lunes, hora: "11:30", motivo: "Control" }, { dueno: laura, radicado });
    assert.equal(resultado.agendada, false);
    assert.match(resultado.mensaje, /^Quien escribe no tiene una mascota con ese nombre\./);
    // Una solicitud sin dueño tampoco agenda.
    const sinDueno = await nuevaSolicitud(null);
    assert.deepEqual(await herramienta("agendar_cita", { mascota: laura.mascotas[0].nombre, fecha: lunes, hora: "11:30", motivo: "Control" }, { radicado: sinDueno }), [
      { agendada: false, mensaje: "La solicitud no es de un dueño identificado: no se puede agendar.", id_cita: null, veterinario: null },
    ]);
  });
});

describe("consultar_preguntas_frecuentes", () => {
  const temasDe = ([fila]) => [...new Set(fila.preguntas.map((pregunta) => pregunta.tema))];

  test("devuelve las preguntas y respuestas del tema, sin importar mayúsculas ni tildes", async () => {
    const precios = await herramienta("consultar_preguntas_frecuentes", { tema: "precios" });
    assert.equal(precios.length, 1);
    assert.deepEqual(temasDe(precios), ["precios"]);
    assert.deepEqual(Object.keys(precios[0].preguntas[0]), ["tema", "pregunta", "respuesta"]);
    assert.ok(precios[0].preguntas.some((pregunta) => pregunta.respuesta === "La consulta general cuesta $60.000."));
    assert.deepEqual(temasDe(await herramienta("consultar_preguntas_frecuentes", { tema: "  Cirugía " })), ["cirugia"]);
    assert.deepEqual(temasDe(await herramienta("consultar_preguntas_frecuentes", { tema: "HORARIOS" })), ["horarios"]);
  });

  test("un tema que no existe devuelve todas las respuestas fijas: el agente no se queda sin respuesta", async () => {
    const total = await cuenta("preguntas_frecuentes");
    for (const tema of ["vacaciones", "", undefined, "precios' or '1'='1"]) {
      const [fila, ...mas] = await herramienta("consultar_preguntas_frecuentes", { tema });
      assert.deepEqual(mas, []);
      assert.equal(fila.preguntas.length, total, String(tema));
    }
  });

  test("ninguna respuesta fija se confunde con una dosis: el agente puede repetirlas", async () => {
    const [{ preguntas }] = await herramienta("consultar_preguntas_frecuentes", { tema: "" });
    for (const { respuesta } of preguntas) {
      assert.equal(nombraMedicamentoODosis(respuesta), false, respuesta);
    }
  });
});

describe("consultar_vacunas", () => {
  const nombresDe = ([fila]) => fila.mascotas.map((mascota) => mascota.mascota);

  test("devuelve las vacunas de las mascotas del dueño que escribe, con las fechas que calcula la base", async () => {
    const [fila, ...mas] = await herramienta("consultar_vacunas", { mascota: "" });
    assert.deepEqual(mas, []);
    assert.deepEqual(fila.mascotas.map(({ mascota, especie }) => ({ mascota, especie })), laura.mascotas.map(({ nombre, especie }) => ({ mascota: nombre, especie })));
    for (const [indice, { id_mascota }] of laura.mascotas.entries()) {
      const esperadas = await base.filas(
        `select vacuna, dosis_aplicadas, to_char(fecha_ultima_dosis, 'YYYY-MM-DD') as fecha_ultima_dosis,
                to_char(proxima_dosis, 'YYYY-MM-DD') as proxima_dosis, estado
           from v_proximas_dosis where id_mascota = $1 order by vacuna`,
        [id_mascota],
      );
      assert.ok(esperadas.length > 0);
      assert.deepEqual(fila.mascotas[indice].vacunas, esperadas);
    }
  });

  test("el nombre elige entre las mascotas propias, sin importar mayúsculas", async () => {
    const [max] = laura.mascotas;
    assert.deepEqual(nombresDe(await herramienta("consultar_vacunas", { mascota: max.nombre.toLowerCase() })), [max.nombre]);
    assert.deepEqual(nombresDe(await herramienta("consultar_vacunas", { mascota: max.id_mascota })), [max.nombre]);
  });

  test("el nombre de la mascota de otro dueño no saca nada de ese dueño: solo salen las propias", async () => {
    const propias = laura.mascotas.map((mascota) => mascota.nombre);
    for (const mascota of [santiago.mascotas[0].nombre, santiago.mascotas[0].id_mascota, "x' or '1'='1", undefined]) {
      const filas = await herramienta("consultar_vacunas", { mascota });
      assert.deepEqual(nombresDe(filas), propias, String(mascota));
      assert.doesNotMatch(JSON.stringify(filas), new RegExp(`${santiago.mascotas[0].nombre}|${santiago.nombre}|${SANTIAGO}`));
    }
    // Quien cambia es el dueño que fija el flujo, nunca lo que escribe el modelo.
    assert.deepEqual(nombresDe(await herramienta("consultar_vacunas", { mascota: "" }, { dueno: santiago })), santiago.mascotas.map((mascota) => mascota.nombre));
  });

  test("no trae el documento, el teléfono ni la dirección", async () => {
    const [{ telefono, direccion }] = await base.filas("select telefono, direccion from duenos where documento = $1", [LAURA]);
    const devuelto = JSON.stringify(await herramienta("consultar_vacunas", { mascota: "" }));
    assert.ok(!devuelto.includes(LAURA) && !devuelto.includes(telefono) && !devuelto.includes(direccion));
  });
});

describe("escalar_a_persona", () => {
  test("marca como escalada la solicitud que fijó el flujo, y solo esa", async () => {
    const radicado = await nuevaSolicitud(laura);
    const otra = await nuevaSolicitud(laura);
    assert.deepEqual(await herramienta("escalar_a_persona", { motivo: "  Pide hablar con una persona.  " }, { radicado }), [
      { resultado: "La solicitud quedó escalada: una persona de la clínica le dará seguimiento.", motivo: "Pide hablar con una persona." },
    ]);
    assert.equal((await solicitud(radicado)).escalada, true);
    assert.equal((await solicitud(otra)).escalada, false);
    // Un motivo que no es texto no hace fallar la herramienta.
    assert.equal((await herramienta("escalar_a_persona", { motivo: undefined }, { radicado: otra })).length, 1);
  });
});

describe("el contexto que recibe el modelo", () => {
  test("la fecha de la clínica, los próximos 14 días con su nombre, el dueño y sus mascotas con la especie; nada más", async () => {
    const [fila, ...mas] = await consultar(base, flujo, "Consultar el contexto", { json: {}, salidas: { "Identificar al dueño": { dueno_id: laura.id } } });
    assert.deepEqual(mas, []);
    assert.deepEqual(Object.keys(fila), ["hoy", "dia_de_la_semana", "proximos_dias", "dueno", "mascotas"]);

    const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
    const [{ hoy }] = await base.filas("select to_char(hoy(), 'YYYY-MM-DD') as hoy");
    const diaDe = (fecha) => DIAS[new Date(`${fecha}T12:00:00Z`).getUTCDay()];
    const sumar = (fecha, dias) => new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
    assert.deepEqual({ hoy: fila.hoy, dia_de_la_semana: fila.dia_de_la_semana }, { hoy, dia_de_la_semana: diaDe(hoy) });
    assert.deepEqual(
      fila.proximos_dias,
      Array.from({ length: 14 }, (_, indice) => ({ fecha: sumar(hoy, indice + 1), dia: diaDe(sumar(hoy, indice + 1)) })),
    );
    assert.equal(fila.dueno, laura.nombre);
    assert.deepEqual(fila.mascotas, laura.mascotas.map(({ nombre, especie }) => ({ nombre, especie })));
  });
});

describe("registrar la decisión", () => {
  const registrar = (decision) => consultar(base, flujo, "Registrar la decisión", { json: decision });
  const decisionDe = (radicado, texto, agente, dueno = laura) =>
    decidirAtencion({ mensaje: interpretarMensaje(actualizacion(700000006, texto)), dueno: { dueno_id: dueno?.id ?? null, nombre: dueno?.nombre ?? null }, radicado, agente });
  const delAgente = (cambios) => ({ output: JSON.stringify(salidaDelAgente(cambios)), intermediateSteps: [] });

  test("la urgencia deja la solicitud clasificada y escalada, y una fila en la bitácora con la salida de esquema fijo", async () => {
    const texto = "Mi perro se comió un veneno para ratas";
    const radicado = await nuevaSolicitud(laura, texto, "urgencia");
    const decision = decisionDe(radicado, texto, {});
    const [fila, ...mas] = await registrar(decision);
    assert.deepEqual(mas, []);
    // Nadie está registrado como personal: la solicitud queda escalada igual y la lista de avisos, vacía.
    assert.deepEqual({ ...fila, id_bitacora: "x" }, { radicado, escalada: true, id_cita: null, id_bitacora: "x", personal: [] });
    assert.deepEqual(await solicitud(radicado), {
      dueno_id: laura.id, texto, intencion: "urgencia", prioridad: "alta", es_urgencia: true, escalada: true, id_cita: null,
    });
    const anotado = await bitacoraDe(radicado);
    assert.deepEqual(anotado, [
      {
        salida: decision.salida,
        herramientas_usadas: null,
        motivo_escalamiento: "Regla de urgencia: el mensaje contiene «venen».",
        modelo: "regla-de-urgencia",
      },
    ]);
    assert.deepEqual(leerSalida(JSON.stringify(anotado[0].salida)).errores, []);
  });

  test("una respuesta del agente sin escalar se anota con su modelo y no avisa a nadie, aunque haya personal", async () => {
    await base.filas("insert into personal_clinica (nombre, telegram_chat_id) values ('Recepción', $1), ('Dirección', $2)", PERSONAL);
    const radicado = await nuevaSolicitud(laura, "¿Cuánto cuesta la consulta?");
    const agente = {
      ...delAgente({ intencion: "pregunta_frecuente", prioridad: "baja", respuesta_usuario: "La consulta general cuesta $60.000." }),
      intermediateSteps: [{ action: { tool: "consultar_preguntas_frecuentes", toolInput: { tema: "precios" } }, observation: '[{"preguntas":[]}]' }],
    };
    const decision = decisionDe(radicado, "¿Cuánto cuesta la consulta?", agente);
    const [fila] = await registrar(decision);
    assert.deepEqual({ escalada: fila.escalada, personal: fila.personal }, { escalada: false, personal: [] });
    assert.deepEqual(
      { ...(await solicitud(radicado)), texto: "" },
      { dueno_id: laura.id, texto: "", intencion: "pregunta_frecuente", prioridad: "baja", es_urgencia: false, escalada: false, id_cita: null },
    );
    assert.deepEqual(await bitacoraDe(radicado), [
      { salida: decision.salida, herramientas_usadas: "consultar_preguntas_frecuentes", motivo_escalamiento: null, modelo: decision.modelo },
    ]);
    assert.match(decision.modelo, /^models\/gemini-/);
  });

  test("una solicitud escalada devuelve los chats del personal, en el orden en que se registraron, y solo los chats", async () => {
    const radicado = await nuevaSolicitud(laura, "Quiero hablar con alguien");
    const decision = decisionDe(radicado, "Quiero hablar con alguien", delAgente({ escalar: true, motivo_escalamiento: "Pide hablar con una persona." }));
    const [fila] = await registrar(decision);
    assert.deepEqual({ escalada: fila.escalada, personal: fila.personal }, { escalada: true, personal: PERSONAL });
    assert.equal((await bitacoraDe(radicado))[0].motivo_escalamiento, "Pide hablar con una persona.");
  });

  test("si el agente ya la había marcado con escalar_a_persona, sigue escalada aunque la decisión no lo pida", async () => {
    const radicado = await nuevaSolicitud(laura);
    await herramienta("escalar_a_persona", { motivo: "Por si acaso." }, { radicado });
    // Una decisión sin escalar, como si los pasos del agente no hubieran llegado al flujo.
    const [fila] = await registrar(decisionDe(radicado, "Hola", delAgente({})));
    assert.deepEqual({ escalada: fila.escalada, personal: fila.personal }, { escalada: true, personal: PERSONAL });
    assert.equal((await solicitud(radicado)).escalada, true);
  });

  test("la cita que agendó el agente queda en la solicitud junto con la decisión", async () => {
    const radicado = await nuevaSolicitud(laura, "Cita para Max");
    const [cita] = await herramienta("agendar_cita", { mascota: laura.mascotas[0].nombre, fecha: lunes, hora: "15:00", motivo: "Vacuna" }, { radicado });
    assert.equal(cita.agendada, true);
    const [fila] = await registrar(decisionDe(radicado, "Cita para Max", delAgente({ intencion: "agendar_cita", respuesta_usuario: "Su cita quedó agendada." })));
    assert.equal(fila.id_cita, cita.id_cita);
    assert.deepEqual(
      { intencion: (await solicitud(radicado)).intencion, id_cita: (await solicitud(radicado)).id_cita },
      { intencion: "agendar_cita", id_cita: cita.id_cita },
    );
  });

  test("la solicitud y la bitácora se guardan juntas o no se guarda ninguna", async () => {
    const radicado = await nuevaSolicitud(laura);
    const antes = await cuenta("bitacora_agente");
    // Una intención fuera de la lista: la base rechaza el cambio de la solicitud.
    const invalida = { ...decisionDe(radicado, "Hola", delAgente({})), intencion: "saludo" };
    await assert.rejects(registrar(invalida), /solicitudes_intencion_valida/);
    assert.equal(await cuenta("bitacora_agente"), antes);
    assert.deepEqual({ intencion: (await solicitud(radicado)).intencion, escalada: (await solicitud(radicado)).escalada }, { intencion: null, escalada: false });
    // Un radicado que no existe no deja una fila suelta en la bitácora.
    assert.deepEqual(await registrar(decisionDe("SOL-NO-EXISTE", "Hola", delAgente({}))), []);
    assert.equal(await cuenta("bitacora_agente"), antes);
  });
});

describe("la consulta del flujo de la bitácora", () => {
  test("lista las decisiones más recientes con su solicitud y, del dueño, solo el nombre", async () => {
    const texto = "Mi gata está convulsionando";
    const radicado = await nuevaSolicitud(laura, texto, "urgencia");
    const decision = decidirAtencion({ mensaje: interpretarMensaje(actualizacion(700000006, texto)), dueno: { dueno_id: laura.id, nombre: laura.nombre }, radicado, agente: {} });
    await consultar(base, flujo, "Registrar la decisión", { json: decision });

    const { query } = bitacora.nodes.find((candidato) => candidato.name === "Últimas decisiones").parameters;
    const filas = await base.filas(query);
    assert.ok(filas.length >= 1 && filas.length <= 20);
    const [ultima] = filas;
    assert.match(ultima.fecha, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    assert.deepEqual(
      { ...ultima, fecha: "", respuesta: ultima.respuesta.slice(0, 44) },
      {
        fecha: "",
        radicado,
        dueno: laura.nombre,
        intencion: "urgencia",
        prioridad: "alta",
        es_urgencia: true,
        escalada: true,
        id_cita: null,
        herramientas_usadas: null,
        motivo_escalamiento: "Regla de urgencia: el mensaje contiene «convuls».",
        modelo: "regla-de-urgencia",
        confianza: "1",
        mensaje: texto,
        respuesta: "Su mensaje describe una posible urgencia. Ll",
      },
    );
    // Van de la más reciente a la más antigua.
    const radicados = filas.map((fila) => fila.radicado);
    const [{ ids }] = await base.filas("select array_agg(radicado order by id desc) as ids from (select id, radicado from bitacora_agente order by id desc limit 20) as ultimas");
    assert.deepEqual(radicados, ids);

    const [{ telefono, direccion }] = await base.filas("select telefono, direccion from duenos where documento = $1", [LAURA]);
    const todo = JSON.stringify(filas);
    assert.ok(!todo.includes(LAURA) && !todo.includes(telefono) && !todo.includes(direccion));
  });
});
