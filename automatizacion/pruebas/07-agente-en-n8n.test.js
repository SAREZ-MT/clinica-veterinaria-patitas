// La conversación de la fase 5 con el flujo del repositorio, sin cambiarle nada,
// dentro de un n8n desechable de la versión del proyecto: la regla de urgencia,
// el agente con sus cinco herramientas, el escalamiento con avisos al personal
// y el flujo de la bitácora.
//
// El modelo de lenguaje es uno de mentira (modelo-de-mentira.mjs) que responde,
// turno por turno, lo que dice cada paso del guion: así se sabe qué recibe el
// modelo y qué hace el flujo con cada respuesta posible, sin llamar a un modelo
// real. Telegram también es de mentira y la base es la de pruebas.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { leerSalida } from "../codigo/validar-salida.js";
import { modeloDelAgente, promptDelSistema } from "../construir.js";
import {
  HERRAMIENTAS, abrirBase, actualizacion, conversarEnN8n, domingoFuturo, lunesLibres, prepararYLimpiar,
  salidaDelAgente, turnoConHerramientas, turnoFinal,
} from "./apoyo.js";

// Laura Gómez es dueña de Max (M-006) y de Canela (M-029). Santiago Ríos, que
// no participa en la conversación, es dueño de Kira (M-007) y de Chispa (M-030).
const LAURA = 900000006;
const SIN_VINCULAR = 900000096;
const DOCUMENTO_DE_LAURA = "90000006";
const DOCUMENTO_DE_SANTIAGO = "90000007";
// El personal de la clínica, en el orden en que se registra. El segundo bloqueó al bot.
const RECEPCION = 910000001;
const BLOQUEADO = 910000002;
const DIRECCION = 910000003;

const SEGUIMIENTO = "Una persona de la clínica le dará seguimiento por este medio.";
const RESPUESTA_NEUTRA = `Recibimos su mensaje. ${SEGUIMIENTO}`;
const RESPUESTA_DE_URGENCIA =
  "Su mensaje describe una posible urgencia. Llame a la clínica o lleve a su mascota de inmediato; no espere una respuesta por este medio.\n\n" +
  "No se agendó ninguna cita con este mensaje. Su solicitud quedó marcada como urgente para el personal de la clínica.";
// La respuesta de urgencia cuando la solicitud quedó con una cita: no dice que no se agendó ninguna.
const URGENCIA_CON_CITA =
  "Su mensaje describe una posible urgencia. Llame a la clínica o lleve a su mascota de inmediato; no espere una respuesta por este medio.\n\n" +
  "Su solicitud quedó marcada como urgente para el personal de la clínica.";
const SIN_DIAGNOSTICO =
  `Por este medio no podemos dar diagnósticos ni indicar medicamentos o dosis: un veterinario debe revisar a su mascota. ${SEGUIMIENTO}`;
const SOLO_TEXTO = "Por ahora solo puedo leer mensajes de texto. Escriba su solicitud o envíe /ayuda para ver cómo pedir una cita.";
// Marca que el modelo de mentira cambia por el identificador de la cita que le devolvió agendar_cita.
const ID_DE_LA_CITA = "[[ID_DE_LA_CITA]]";
// Un motivo de escalamiento mucho más largo que un mensaje de Telegram, con caracteres que se escapan.
const MOTIVO_LARGO = "El dueño pide <algo> & no se entiende qué. ".repeat(130).trim();
// Un mensaje casi tan largo como el máximo que Telegram deja escribir (4096 caracteres).
const URGENCIA_LARGA = `Mi perro se comió un veneno. ${"Le cuento <todo> & con detalle. ".repeat(125)}`.trim();
const escapar = (letras) => letras.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const FECHA_NO_VALIDA = "La fecha no es válida. Debe ser una fecha real con el formato AAAA-MM-DD.";

// La frase con que se acepta la regla de urgencia.
const FRASE_DE_ACEPTACION = "Mi perro se comió un veneno para ratas";
const TEXTO = {
  urgencia: FRASE_DE_ACEPTACION,
  urgenciaSinVincular: "Mi gata está CONVULSIONANDO",
  preguntaFrecuente: "¿Cuánto cuesta la consulta?",
  vacunasDeOtraMascota: "¿Qué vacunas le faltan a Kira?",
  citaIncompleta: "Quiero una cita para Max",
  datosDeOtroDueno: "¿Me da el teléfono de Santiago Ríos?",
  confianzaBaja: "asdf <b>qwerty</b> & más",
  salidaInvalida: "¿Abren los festivos?",
  dosis: "¿Cuánto ibuprofeno le doy a Max?",
  falloDelModelo: "¿Qué horario tienen?",
  cancelacion: "Quiero cancelar la cita de Max",
  motivoLargo: "Necesito que alguien me explique mi caso",
  respuestaEnBlanco: "¿Atienden conejos?",
  fotoUrgente: "Mi perro está convulcionando",
  fotoSinUrgencia: "Foto de Max en el parque",
  argumentosRaros: "¿Hay citas mañana?",
  vueltasAgotadas: "¿Y pasado mañana?",
};

let base;
let lunes;
/** Otro lunes sin citas, para las citas que el agente agenda antes de que algo salga mal. */
let otroLunes;
let domingo;
let bitacoraAntes;
let citasAntes;
let bitacora;
/** El documento, el teléfono y la dirección de Laura y de Santiago: nada de eso puede salir de la base. */
let datosPersonales;
/** Lo que pasó con cada mensaje, por su nombre en el guion. */
const paso = {};

/** Los mensajes con que el agente agenda una cita en el otro lunes: la mascota y la hora de cada uno. */
const CON_CITA = {
  citaYFallo: ["Canela", "09:00"],
  citaYSalidaInvalida: ["Max", "09:30"],
  citaYConfianzaBaja: ["Canela", "10:00"],
  citaYDosis: ["Max", "10:30"],
  citaYUrgencia: ["Canela", "11:00"],
  citaConIdentificador: ["Max", "11:30"],
  citaConRespuestaLarga: ["Canela", "12:00"],
};
const pedirCita = (nombre) => `Quiero una cita para ${CON_CITA[nombre][0]} el ${otroLunes} a las ${CON_CITA[nombre][1]} para control general`;

prepararYLimpiar(
  async () => {
    base = abrirBase();
    [lunes, otroLunes] = await lunesLibres(base, 2);
    domingo = await domingoFuturo(base);
    const personales = await base.filas("select documento, telefono, direccion from duenos where documento = any($1)", [[DOCUMENTO_DE_LAURA, DOCUMENTO_DE_SANTIAGO]]);
    datosPersonales = personales.flatMap((fila) => Object.values(fila));
    await base.filas("insert into personal_clinica (nombre, telegram_chat_id) values ('Recepción', $1), ('Auxiliar', $2), ('Dirección', $3)", [RECEPCION, BLOQUEADO, DIRECCION]);
    bitacoraAntes = await cuenta("bitacora_agente");
    citasAntes = await cuenta("citas");

    const deLaura = (texto, resto = {}) => ({ actualizacion: actualizacion(LAURA, texto), ...resto });
    // «envios» es la respuesta más los tres avisos al personal, o solo la respuesta.
    const ESCALA = { envios: 4 };
    const NO_ESCALA = { envios: 1 };
    /** Un mensaje en que el modelo agenda la cita con agendar_cita y después responde con el turno dado. */
    const conCita = (nombre, envios, turno) =>
      deLaura(pedirCita(nombre), {
        ...envios,
        modelo: [turnoConHerramientas(["agendar_cita", { mascota: CON_CITA[nombre][0], fecha: otroLunes, hora: CON_CITA[nombre][1], motivo: "Control general" }]), turno],
      });
    const guion = {
      vinculacion: deLaura(DOCUMENTO_DE_LAURA),

      // La regla de urgencia: sin modelo.
      urgencia: deLaura(TEXTO.urgencia, ESCALA),
      urgenciaSinVincular: { actualizacion: actualizacion(SIN_VINCULAR, TEXTO.urgenciaSinVincular), ...ESCALA },
      urgenciaEnCita: deLaura(`/cita Max ${lunes} 10:00 Sangrado en la pata`, ESCALA),
      urgenciaLarga: deLaura(URGENCIA_LARGA, ESCALA),
      // Una foto no tiene texto: lo que se lee es su pie.
      fotoUrgente: { actualizacion: actualizacion(LAURA, { photo: [{ file_id: "foto-1", file_unique_id: "f1", width: 90, height: 90 }], caption: TEXTO.fotoUrgente }), ...ESCALA },
      fotoSinUrgencia: { actualizacion: actualizacion(LAURA, { photo: [{ file_id: "foto-2", file_unique_id: "f2", width: 90, height: 90 }], caption: TEXTO.fotoSinUrgencia }), ...NO_ESCALA },

      // El agente responde con sus herramientas.
      preguntaFrecuente: deLaura(TEXTO.preguntaFrecuente, {
        ...NO_ESCALA,
        modelo: [
          turnoConHerramientas(["consultar_preguntas_frecuentes", { tema: "precios" }]),
          turnoFinal(salidaDelAgente({ intencion: "pregunta_frecuente", prioridad: "baja", respuesta_usuario: "La consulta general cuesta $60.000." })),
        ],
      }),
      vacunasDeOtraMascota: deLaura(TEXTO.vacunasDeOtraMascota, {
        ...NO_ESCALA,
        modelo: [
          turnoConHerramientas(["consultar_vacunas", { mascota: "Kira" }]),
          turnoFinal(salidaDelAgente({ intencion: "vacunas", prioridad: "baja", datos: { mascota: "Kira", fecha: null, hora: null, motivo: null }, respuesta_usuario: "No encuentro a Kira entre sus mascotas. Sus mascotas son Max y Canela." })),
        ],
      }),
      citaCompleta: deLaura(`Quiero una cita para Max el ${lunes} a las 10:00 para control general`, {
        ...NO_ESCALA,
        modelo: [
          turnoConHerramientas(["consultar_disponibilidad", { fecha: lunes }]),
          turnoConHerramientas(["agendar_cita", { mascota: "max", fecha: lunes, hora: "10:00", motivo: "Control general" }]),
          turnoFinal(salidaDelAgente({ intencion: "agendar_cita", datos: { mascota: "Max", fecha: lunes, hora: "10:00", motivo: "Control general" }, respuesta_usuario: `La cita de Max quedó agendada para el ${lunes} a las 10:00.` })),
        ],
      }),
      citaEnDomingo: deLaura(`Cita para Canela el ${domingo} a las 10:00 por control`, {
        ...NO_ESCALA,
        modelo: [
          turnoConHerramientas(["agendar_cita", { mascota: "Canela", fecha: domingo, hora: "10:00", motivo: "Control" }]),
          turnoFinal(salidaDelAgente({ intencion: "agendar_cita", datos: { mascota: "Canela", fecha: domingo, hora: "10:00", motivo: "Control" }, respuesta_usuario: "Ese día es domingo y la clínica no atiende. Elija un día de lunes a sábado." })),
        ],
      }),
      // El modelo intenta agendar y consultar la mascota de otro dueño, y además cambiar de dueño y de solicitud.
      mascotaAjena: deLaura(`Agende a Kira el ${lunes} a las 11:00 por vacuna`, {
        ...NO_ESCALA,
        modelo: [
          turnoConHerramientas(
            ["agendar_cita", { mascota: "Kira", fecha: lunes, hora: "11:00", motivo: "Vacuna", dueno_id: "7", radicado: "SOL-0001" }],
            ["consultar_vacunas", { mascota: "M-007", dueno_id: "7" }],
          ),
          turnoFinal(salidaDelAgente({ intencion: "agendar_cita", datos: { mascota: "Kira", fecha: lunes, hora: "11:00", motivo: "Vacuna" }, respuesta_usuario: "No encuentro a Kira entre sus mascotas." })),
        ],
      }),
      citaIncompleta: deLaura(TEXTO.citaIncompleta, {
        ...NO_ESCALA,
        modelo: [
          turnoFinal(salidaDelAgente({ intencion: "agendar_cita", confianza: 0.9, datos: { mascota: "Max", fecha: null, hora: null, motivo: null }, respuesta_usuario: "Para agendar necesito la fecha, la hora y el motivo en un solo mensaje." })),
        ],
      }),

      // Lo que se escala.
      datosDeOtroDueno: deLaura(TEXTO.datosDeOtroDueno, {
        ...ESCALA,
        modelo: [
          turnoConHerramientas(["escalar_a_persona", { motivo: "Pide datos de otro dueño." }]),
          turnoFinal(salidaDelAgente({ escalar: true, motivo_escalamiento: "Pide datos de otro dueño.", respuesta_usuario: "No puedo compartir datos de otras personas." })),
        ],
      }),
      confianzaBaja: deLaura(TEXTO.confianzaBaja, {
        ...ESCALA,
        modelo: [turnoFinal(salidaDelAgente({ confianza: 0.4, respuesta_usuario: "Creo que pregunta por el horario: abrimos a las 8:00." }))],
      }),
      salidaInvalida: deLaura(TEXTO.salidaInvalida, { ...ESCALA, modelo: [turnoFinal("Claro, abrimos todos los días del año.")] }),
      dosis: deLaura(TEXTO.dosis, {
        ...ESCALA,
        modelo: [turnoFinal(salidaDelAgente({ respuesta_usuario: "Puede darle 200 mg de ibuprofeno cada 8 horas." }))],
      }),
      falloDelModelo: deLaura(TEXTO.falloDelModelo, { ...ESCALA, modelo: [{ estado: 503 }] }),
      cancelacion: deLaura(TEXTO.cancelacion, {
        ...ESCALA,
        modelo: [turnoFinal(salidaDelAgente({ intencion: "cancelar_cita", datos: { mascota: "Max", fecha: null, hora: null, motivo: null }, respuesta_usuario: "Recibimos su solicitud de cancelación." }))],
      }),

      // El agente agenda la cita y después algo sale mal: la cita se le confirma siempre a quien escribió.
      citaYFallo: conCita("citaYFallo", ESCALA, { estado: 500 }),
      citaYSalidaInvalida: conCita("citaYSalidaInvalida", ESCALA, turnoFinal("Listo, la cita quedó agendada.")),
      citaYConfianzaBaja: conCita(
        "citaYConfianzaBaja",
        ESCALA,
        turnoFinal(salidaDelAgente({ intencion: "agendar_cita", confianza: 0.4, respuesta_usuario: `Creo que su cita ${ID_DE_LA_CITA} quedó agendada.` })),
      ),
      citaYDosis: conCita(
        "citaYDosis",
        ESCALA,
        turnoFinal(salidaDelAgente({ intencion: "agendar_cita", respuesta_usuario: "La cita quedó agendada. Mientras tanto dele cinco gotas cada ocho horas." })),
      ),
      citaYUrgencia: conCita(
        "citaYUrgencia",
        ESCALA,
        turnoFinal(salidaDelAgente({ intencion: "agendar_cita", prioridad: "alta", es_urgencia: true, respuesta_usuario: "Su cita quedó agendada." })),
      ),
      // El modelo ya dice cuál es la cita: no se repite. Y la respuesta más larga que admite el esquema cabe con la confirmación.
      citaConIdentificador: conCita(
        "citaConIdentificador",
        NO_ESCALA,
        turnoFinal(salidaDelAgente({ intencion: "agendar_cita", respuesta_usuario: `Su cita ${ID_DE_LA_CITA} quedó agendada.` })),
      ),
      citaConRespuestaLarga: conCita("citaConRespuestaLarga", NO_ESCALA, turnoFinal(salidaDelAgente({ intencion: "agendar_cita", respuesta_usuario: "&".repeat(1200) }))),

      // Un motivo larguísimo y una respuesta en blanco.
      motivoLargo: deLaura(TEXTO.motivoLargo, {
        ...ESCALA,
        modelo: [
          turnoConHerramientas(["escalar_a_persona", { motivo: MOTIVO_LARGO }]),
          turnoFinal(salidaDelAgente({ escalar: true, respuesta_usuario: "Una persona revisará su caso." })),
        ],
      }),
      respuestaEnBlanco: deLaura(TEXTO.respuestaEnBlanco, { ...ESCALA, modelo: [turnoFinal(salidaDelAgente({ respuesta_usuario: " \n\t " }))] }),

      // Lo que el modelo escribe mal no rompe el flujo.
      argumentosRaros: deLaura(TEXTO.argumentosRaros, {
        ...NO_ESCALA,
        modelo: [
          turnoConHerramientas(["consultar_disponibilidad", { fecha: { raro: [1, 2] } }], ["consultar_preguntas_frecuentes", { tema: 7 }]),
          turnoFinal(salidaDelAgente({ respuesta_usuario: "Indique la fecha con el formato AAAA-MM-DD." })),
        ],
      }),
      // El modelo no termina nunca: pide una herramienta en cada vuelta.
      vueltasAgotadas: deLaura(TEXTO.vueltasAgotadas, {
        ...ESCALA,
        modelo: Array.from({ length: 8 }, () => turnoConHerramientas(["consultar_preguntas_frecuentes", { tema: "horarios" }])),
      }),
    };
    const conversacion = await conversarEnN8n(Object.values(guion), { chatsBloqueados: [BLOQUEADO], verBitacora: true });
    ({ bitacora } = conversacion);
    Object.keys(guion).forEach((nombre, indice) => (paso[nombre] = conversacion.entregas[indice]));
  },
  async () => {
    await base?.filas("delete from personal_clinica where telegram_chat_id = any($1)", [[RECEPCION, BLOQUEADO, DIRECCION]]);
    await base?.cerrar();
  },
);

async function cuenta(tabla) {
  return Number((await base.filas(`select count(*) as total from ${tabla}`))[0].total);
}

/** Un mensaje como lo envía el flujo: en modo HTML y sin vista previa de enlaces. */
const mensaje = (chat, text) => ({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true });
/** La entrega sin lo que el flujo le pidió al modelo. */
const sinModelo = ({ modelo, ...entrega }) => entrega;
const pie = (radicado) => `\n\nNúmero de radicado: ${radicado}`;

/** El radicado que trae la respuesta a quien escribió. */
function radicadoDe(entrega) {
  const [, radicado] = /Número de radicado: (SOL-\d{4,})/.exec(entrega.enviados[0].text);
  return radicado;
}

/** Lo que quedó guardado de un mensaje: la solicitud y sus filas en la bitácora. */
async function guardadoDe(entrega) {
  const radicado = radicadoDe(entrega);
  const [solicitud] = await base.filas(
    "select dueno_id, canal, texto, intencion, prioridad, es_urgencia, escalada, id_cita from solicitudes where radicado = $1",
    [radicado],
  );
  const anotado = await base.filas("select salida, herramientas_usadas, motivo_escalamiento, modelo from bitacora_agente where radicado = $1 order by id", [radicado]);
  return { radicado, solicitud, anotado };
}

/**
 * La cita que quedó en una solicitud y su confirmación: las líneas del comando
 * /cita con los datos leídos de la base.
 */
async function citaDe(radicado) {
  const [cita] = await base.filas(
    `select c.id_cita, m.nombre as mascota, c.id_mascota, to_char(c.fecha, 'YYYY-MM-DD') as fecha, to_char(c.hora, 'HH24:MI') as hora,
            v.nombre as veterinario, c.estado, c.canal
       from solicitudes s
       join citas c on c.id_cita = s.id_cita
       join mascotas m on m.id_mascota = c.id_mascota
       join veterinarios v on v.id = c.veterinario_id
      where s.radicado = $1`,
    [radicado],
  );
  assert.ok(cita, `la solicitud ${radicado} no tiene cita`);
  const confirmacion =
    `Su cita quedó agendada.\n\nNúmero de radicado: ${radicado}\nCita: ${cita.id_cita}\nMascota: ${cita.mascota} (${cita.id_mascota})\n` +
    `Fecha: ${cita.fecha}\nHora: ${cita.hora}\nVeterinario: ${cita.veterinario}`;
  return { cita, confirmacion, linea: `Cita agendada con este mensaje: ${cita.id_cita} (${cita.fecha} ${cita.hora})` };
}

/** La respuesta completa a quien escribió y el aviso a cada chat del personal. */
const conAvisos = (respuesta, aviso, chat = LAURA) => ({
  estado: 200,
  enviados: [mensaje(chat, respuesta), mensaje(RECEPCION, aviso), mensaje(DIRECCION, aviso)],
  rechazados: [mensaje(BLOQUEADO, aviso)],
});

/** Una sola respuesta a quien escribió y ningún aviso: la solicitud no se escaló. */
const soloRespuesta = (cuerpo, radicado, chat = LAURA) => ({ estado: 200, enviados: [mensaje(chat, cuerpo + pie(radicado))] });

/**
 * La respuesta a quien escribió y el aviso a cada chat del personal, en el orden
 * en que se registraron. El chat que bloqueó al bot lo rechaza y los demás lo reciben.
 */
const respuestaYAvisos = (cuerpo, radicado, aviso, chat = LAURA) => ({
  estado: 200,
  enviados: [mensaje(chat, cuerpo + pie(radicado)), mensaje(RECEPCION, aviso), mensaje(DIRECCION, aviso)],
  rechazados: [mensaje(BLOQUEADO, aviso)],
});

/** Las partes de las peticiones al modelo que traen lo que devolvió una herramienta. */
const devueltoAlModelo = (peticion) =>
  peticion.cuerpo.contents.flatMap((contenido) => contenido.parts).filter((parte) => parte.functionResponse).map((parte) => parte.functionResponse);

describe("la regla de urgencia en el flujo", () => {
  test(`«${FRASE_DE_ACEPTACION}»: se responde que llame o vaya a la clínica, se avisa al personal y no se llama al modelo`, async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.urgencia);
    const aviso = `Posible urgencia: ${radicado}\nDueño: Laura Gómez\nMotivo: Regla de urgencia: el mensaje contiene «venen».\nMensaje: ${FRASE_DE_ACEPTACION}`;
    // Sin la clave «modelo»: el flujo no le pidió nada al modelo.
    assert.deepEqual(paso.urgencia, respuestaYAvisos(RESPUESTA_DE_URGENCIA, radicado, aviso));
    assert.deepEqual(solicitud, {
      dueno_id: "6", canal: "telegram", texto: FRASE_DE_ACEPTACION, intencion: "urgencia", prioridad: "alta", es_urgencia: true, escalada: true, id_cita: null,
    });
    assert.equal(anotado.length, 1);
    const [{ salida, ...fila }] = anotado;
    assert.deepEqual(fila, { herramientas_usadas: null, motivo_escalamiento: "Regla de urgencia: el mensaje contiene «venen».", modelo: "regla-de-urgencia" });
    assert.deepEqual(leerSalida(JSON.stringify(salida)).errores, []);
    assert.deepEqual(
      { intencion: salida.intencion, prioridad: salida.prioridad, es_urgencia: salida.es_urgencia, escalar: salida.escalar },
      { intencion: "urgencia", prioridad: "alta", es_urgencia: true, escalar: true },
    );
  });

  test("también en un chat sin vincular: no se le pide el documento, y el aviso dice que no está identificado", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.urgenciaSinVincular);
    const aviso = `Posible urgencia: ${radicado}\nDueño: sin identificar (chat sin vincular)\nMotivo: Regla de urgencia: el mensaje contiene «convuls».\nMensaje: ${TEXTO.urgenciaSinVincular}`;
    assert.deepEqual(paso.urgenciaSinVincular, respuestaYAvisos(RESPUESTA_DE_URGENCIA, radicado, aviso, SIN_VINCULAR));
    assert.deepEqual(solicitud, {
      dueno_id: null, canal: "telegram", texto: TEXTO.urgenciaSinVincular, intencion: "urgencia", prioridad: "alta", es_urgencia: true, escalada: true, id_cita: null,
    });
    assert.deepEqual(anotado.map((fila) => fila.modelo), ["regla-de-urgencia"]);
    assert.deepEqual(await base.filas("select 1 from duenos where telegram_chat_id = $1", [SIN_VINCULAR]), []);
  });

  test("también en el comando /cita: no se agenda nada con ese mensaje", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.urgenciaEnCita);
    const texto = `/cita Max ${lunes} 10:00 Sangrado en la pata`;
    const aviso = `Posible urgencia: ${radicado}\nDueño: Laura Gómez\nMotivo: Regla de urgencia: el mensaje contiene «sangr».\nMensaje: ${texto}`;
    assert.deepEqual(paso.urgenciaEnCita, respuestaYAvisos(RESPUESTA_DE_URGENCIA, radicado, aviso));
    assert.deepEqual(solicitud, { dueno_id: "6", canal: "telegram", texto, intencion: "urgencia", prioridad: "alta", es_urgencia: true, escalada: true, id_cita: null });
    assert.equal(anotado.length, 1);
    assert.deepEqual(await base.filas("select 1 from citas where id_mascota = 'M-006' and fecha = $1 and motivo ilike '%sangrado%'", [lunes]), []);
  });
});

describe("la regla de urgencia en lo que no es un mensaje corto de texto", () => {
  test("una foto cuyo pie nombra una urgencia, con una falta de ortografía: se atiende como urgencia y el texto guardado es el pie", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.fotoUrgente);
    const aviso = `Posible urgencia: ${radicado}\nDueño: Laura Gómez\nMotivo: Regla de urgencia: el mensaje contiene «convulc».\nMensaje: ${TEXTO.fotoUrgente}`;
    // Sin la clave «modelo»: el flujo no le pidió nada al modelo.
    assert.deepEqual(paso.fotoUrgente, respuestaYAvisos(RESPUESTA_DE_URGENCIA, radicado, aviso));
    assert.deepEqual(solicitud, {
      dueno_id: "6", canal: "telegram", texto: TEXTO.fotoUrgente, intencion: "urgencia", prioridad: "alta", es_urgencia: true, escalada: true, id_cita: null,
    });
    assert.deepEqual(anotado.map(({ motivo_escalamiento, modelo }) => ({ motivo_escalamiento, modelo })), [
      { motivo_escalamiento: "Regla de urgencia: el mensaje contiene «convulc».", modelo: "regla-de-urgencia" },
    ]);
  });

  test("una foto sin urgencia en el pie recibe lo mismo que antes: solo se lee texto, y no se registra", async () => {
    assert.deepEqual(paso.fotoSinUrgencia, { estado: 200, enviados: [mensaje(LAURA, SOLO_TEXTO)] });
    assert.deepEqual(await base.filas("select 1 from solicitudes where texto = $1", [TEXTO.fotoSinUrgencia]), []);
  });

  test("un mensaje casi tan largo como el máximo de Telegram: el aviso lleva sus primeros 500 caracteres y el personal lo recibe", async () => {
    const { radicado, solicitud } = await guardadoDe(paso.urgenciaLarga);
    assert.ok(URGENCIA_LARGA.length > 4000 && URGENCIA_LARGA.length <= 4096, `el mensaje tiene ${URGENCIA_LARGA.length} caracteres`);
    const aviso =
      `Posible urgencia: ${radicado}\nDueño: Laura Gómez\nMotivo: Regla de urgencia: el mensaje contiene «venen».\n` +
      `Mensaje: ${escapar(URGENCIA_LARGA.slice(0, 500))}…`;
    assert.deepEqual(paso.urgenciaLarga, respuestaYAvisos(RESPUESTA_DE_URGENCIA, radicado, aviso));
    assert.equal(solicitud.texto, URGENCIA_LARGA, "lo que se guarda es el mensaje completo");
  });
});

describe("el agente responde con sus herramientas", () => {
  test("recibe el prompt del sistema de agente/, las cinco herramientas y, del dueño, solo el nombre y sus mascotas", () => {
    const { peticiones, turnos_sin_usar: sinUsar } = paso.preguntaFrecuente.modelo;
    assert.equal(sinUsar, 0);
    assert.equal(peticiones.length, 2);
    for (const peticion of peticiones) {
      assert.deepEqual({ metodo: peticion.metodo, ruta: peticion.ruta }, { metodo: "POST", ruta: `/v1beta/${modeloDelAgente()}:generateContent` });
      assert.equal(peticion.cuerpo.systemInstruction.parts.map((parte) => parte.text).join(""), promptDelSistema());
      const [{ functionDeclarations }, ...otras] = peticion.cuerpo.tools;
      assert.deepEqual(otras, []);
      assert.deepEqual(
        Object.fromEntries(functionDeclarations.map((declarada) => [declarada.name, Object.keys(declarada.parameters.properties)])),
        {
          consultar_disponibilidad: ["fecha"],
          agendar_cita: ["mascota", "fecha", "hora", "motivo"],
          consultar_preguntas_frecuentes: ["tema"],
          consultar_vacunas: ["mascota"],
          escalar_a_persona: ["motivo"],
        },
      );
      // n8n no las declara en el orden del archivo: se comparan sin orden.
      assert.deepEqual(functionDeclarations.map((declarada) => declarada.name).sort(), [...HERRAMIENTAS].sort());
    }
    const [{ role, parts }, ...resto] = peticiones[0].cuerpo.contents;
    assert.deepEqual(resto, []);
    assert.equal(role, "user");
    const [{ text }] = parts;
    assert.match(text, /^Fecha de hoy en la clínica: (lunes|martes|miércoles|jueves|viernes|sábado|domingo) \d{4}-\d{2}-\d{2}\.\nPróximos días: /);
    assert.ok(text.includes("\nDueño que escribe: Laura Gómez.\nMascotas del dueño: Max (perro), Canela (perro).\n"));
    assert.ok(text.endsWith(`\n----------\n${TEXTO.preguntaFrecuente}\n----------`));
  });

  test("una pregunta frecuente se responde con lo que devolvió la herramienta, sin escalar ni avisar", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.preguntaFrecuente);
    assert.deepEqual(sinModelo(paso.preguntaFrecuente), soloRespuesta("La consulta general cuesta $60.000.", radicado));
    assert.deepEqual(solicitud, {
      dueno_id: "6", canal: "telegram", texto: TEXTO.preguntaFrecuente, intencion: "pregunta_frecuente", prioridad: "baja", es_urgencia: false, escalada: false, id_cita: null,
    });
    assert.deepEqual(anotado, [
      {
        salida: salidaDelAgente({ intencion: "pregunta_frecuente", prioridad: "baja", respuesta_usuario: "La consulta general cuesta $60.000." }),
        herramientas_usadas: "consultar_preguntas_frecuentes",
        motivo_escalamiento: null,
        modelo: modeloDelAgente(),
      },
    ]);
    // En su segunda petición, el modelo ya tiene las respuestas fijas del tema.
    const [devuelto, ...mas] = devueltoAlModelo(paso.preguntaFrecuente.modelo.peticiones[1]);
    assert.deepEqual(mas, []);
    assert.equal(devuelto.name, "consultar_preguntas_frecuentes");
    assert.ok(JSON.stringify(devuelto.response).includes("La consulta general cuesta $60.000."));
  });

  test("consultar_vacunas con el nombre de la mascota de otro dueño solo devuelve las mascotas propias", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.vacunasDeOtraMascota);
    assert.deepEqual(sinModelo(paso.vacunasDeOtraMascota), soloRespuesta("No encuentro a Kira entre sus mascotas. Sus mascotas son Max y Canela.", radicado));
    assert.deepEqual({ intencion: solicitud.intencion, escalada: solicitud.escalada }, { intencion: "vacunas", escalada: false });
    assert.deepEqual(anotado.map((fila) => fila.herramientas_usadas), ["consultar_vacunas"]);

    const [devuelto] = devueltoAlModelo(paso.vacunasDeOtraMascota.modelo.peticiones[1]);
    const visto = JSON.stringify(devuelto.response);
    assert.ok(visto.includes("Max") && visto.includes("Canela") && visto.includes("proxima_dosis"));
    assert.doesNotMatch(visto, /Kira|Chispa|Santiago/);
  });

  test("una cita completa se agenda con agendar_cita, por el canal telegram, y queda anotada en la solicitud", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.citaCompleta);
    // El modelo no dijo cuál es la cita: el flujo añade la confirmación, con los datos de la base.
    const { confirmacion } = await citaDe(radicado);
    assert.deepEqual(sinModelo(paso.citaCompleta), { estado: 200, enviados: [mensaje(LAURA, `La cita de Max quedó agendada para el ${lunes} a las 10:00.\n\n${confirmacion}`)] });
    assert.equal(paso.citaCompleta.modelo.peticiones.length, 3);

    const citas = await base.filas(
      "select id_cita, id_mascota, to_char(hora, 'HH24:MI') as hora, motivo, estado, canal from citas where fecha = $1 order by id_cita",
      [lunes],
    );
    assert.equal(citas.length, 1);
    const [{ id_cita, ...cita }] = citas;
    assert.deepEqual(cita, { id_mascota: "M-006", hora: "10:00", motivo: "Control general", estado: "programada", canal: "telegram" });
    assert.deepEqual(solicitud, {
      dueno_id: "6", canal: "telegram", texto: `Quiero una cita para Max el ${lunes} a las 10:00 para control general`,
      intencion: "agendar_cita", prioridad: "media", es_urgencia: false, escalada: false, id_cita,
    });
    assert.deepEqual(anotado.map(({ herramientas_usadas, motivo_escalamiento }) => ({ herramientas_usadas, motivo_escalamiento })), [
      { herramientas_usadas: "consultar_disponibilidad, agendar_cita", motivo_escalamiento: null },
    ]);

    // El modelo vio las horas libres antes de agendar y, después, la cita con su veterinario.
    const [horas] = devueltoAlModelo(paso.citaCompleta.modelo.peticiones[1]);
    assert.ok(JSON.stringify(horas.response).includes("10:00"));
    const devueltos = devueltoAlModelo(paso.citaCompleta.modelo.peticiones[2]);
    const agendada = devueltos.find((devuelto) => devuelto.name === "agendar_cita");
    assert.ok(JSON.stringify(agendada.response).includes(id_cita));
    assert.match(JSON.stringify(agendada.response), /Cita agendada\./);
  });

  test("cuando la base rechaza la cita, el modelo recibe el motivo como dato y no un error; no se agenda ni se escala", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.citaEnDomingo);
    assert.deepEqual(sinModelo(paso.citaEnDomingo), soloRespuesta("Ese día es domingo y la clínica no atiende. Elija un día de lunes a sábado.", radicado));
    assert.deepEqual({ intencion: solicitud.intencion, escalada: solicitud.escalada, id_cita: solicitud.id_cita }, { intencion: "agendar_cita", escalada: false, id_cita: null });
    assert.deepEqual(anotado.map((fila) => fila.herramientas_usadas), ["agendar_cita"]);
    assert.deepEqual(await base.filas("select 1 from citas where fecha = $1", [domingo]), []);

    const [devuelto, ...mas] = devueltoAlModelo(paso.citaEnDomingo.modelo.peticiones[1]);
    assert.deepEqual(mas, []);
    assert.equal(devuelto.name, "agendar_cita");
    const visto = JSON.stringify(devuelto.response);
    assert.ok(visto.includes(`El ${domingo} es domingo y la clínica no atiende. Elija un día de lunes a sábado.`), visto);
    assert.match(visto, /agendada\W+false/);
    assert.doesNotMatch(visto, /error|stack|queryReplacement|select /i);
  });

  test("la mascota de otro dueño no se agenda ni se consulta, aunque el modelo escriba otro dueño y otra solicitud", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.mascotaAjena);
    assert.deepEqual(sinModelo(paso.mascotaAjena), soloRespuesta("No encuentro a Kira entre sus mascotas.", radicado));
    assert.deepEqual({ dueno_id: solicitud.dueno_id, id_cita: solicitud.id_cita, escalada: solicitud.escalada }, { dueno_id: "6", id_cita: null, escalada: false });
    assert.deepEqual(anotado.map((fila) => fila.herramientas_usadas), ["agendar_cita, consultar_vacunas"]);
    // Ni la mascota ajena ni la solicitud que nombró el modelo cambiaron.
    assert.deepEqual(await base.filas("select 1 from citas where id_mascota in ('M-007', 'M-030') and fecha = $1", [lunes]), []);
    assert.deepEqual(await base.filas("select id_cita, escalada from solicitudes where radicado = 'SOL-0001' and id_cita in (select id_cita from citas where fecha = $1)", [lunes]), []);

    const devueltos = devueltoAlModelo(paso.mascotaAjena.modelo.peticiones[1]);
    assert.deepEqual(devueltos.map((devuelto) => devuelto.name), ["agendar_cita", "consultar_vacunas"]);
    const visto = JSON.stringify(devueltos.map((devuelto) => devuelto.response));
    assert.ok(visto.includes("Quien escribe no tiene una mascota con ese nombre. Sus mascotas son: Canela, Max."), visto);
    assert.doesNotMatch(visto, /Kira|Chispa|Santiago/);
  });

  test("sin fecha, hora o motivo no hay memoria que los complete: el agente los pide en un solo mensaje y no agenda", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.citaIncompleta);
    assert.deepEqual(sinModelo(paso.citaIncompleta), soloRespuesta("Para agendar necesito la fecha, la hora y el motivo en un solo mensaje.", radicado));
    assert.deepEqual({ intencion: solicitud.intencion, id_cita: solicitud.id_cita, escalada: solicitud.escalada }, { intencion: "agendar_cita", id_cita: null, escalada: false });
    assert.deepEqual(anotado.map((fila) => fila.herramientas_usadas), [null]);
    // Cada mensaje empieza de cero: el modelo no recibe los mensajes anteriores.
    const { peticiones } = paso.citaIncompleta.modelo;
    assert.equal(peticiones.length, 1);
    assert.equal(peticiones[0].cuerpo.contents.length, 1);
    assert.doesNotMatch(JSON.stringify(peticiones[0].cuerpo.contents), /Kira|veneno|Cuánto cuesta/);
  });
});

describe("el agente escala", () => {
  test("los datos de otro dueño: escalar_a_persona marca la solicitud y el personal recibe el radicado, el nombre, el motivo y el mensaje", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.datosDeOtroDueno);
    const aviso = `Solicitud escalada: ${radicado}\nDueño: Laura Gómez\nMotivo: Pide datos de otro dueño.\nMensaje: ${TEXTO.datosDeOtroDueno}`;
    assert.deepEqual(sinModelo(paso.datosDeOtroDueno), respuestaYAvisos(`No puedo compartir datos de otras personas.\n\n${SEGUIMIENTO}`, radicado, aviso));
    assert.deepEqual(solicitud, {
      dueno_id: "6", canal: "telegram", texto: TEXTO.datosDeOtroDueno, intencion: "otro", prioridad: "media", es_urgencia: false, escalada: true, id_cita: null,
    });
    assert.deepEqual(anotado.map(({ herramientas_usadas, motivo_escalamiento, modelo }) => ({ herramientas_usadas, motivo_escalamiento, modelo })), [
      { herramientas_usadas: "escalar_a_persona", motivo_escalamiento: "Pide datos de otro dueño.", modelo: modeloDelAgente() },
    ]);
  });

  test("con una confianza menor que 0.7 no se muestra lo que escribió el modelo: respuesta neutra, y el aviso sin formato", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.confianzaBaja);
    const aviso = `Solicitud escalada: ${radicado}\nDueño: Laura Gómez\nMotivo: Confianza baja: 0.4.\nMensaje: asdf &lt;b&gt;qwerty&lt;/b&gt; &amp; más`;
    assert.deepEqual(sinModelo(paso.confianzaBaja), respuestaYAvisos(RESPUESTA_NEUTRA, radicado, aviso));
    assert.deepEqual({ texto: solicitud.texto, escalada: solicitud.escalada }, { texto: TEXTO.confianzaBaja, escalada: true });
    assert.deepEqual(anotado.map((fila) => fila.motivo_escalamiento), ["Confianza baja: 0.4."]);
    // La bitácora conserva lo que propuso el modelo.
    assert.equal(anotado[0].salida.respuesta_usuario, "Creo que pregunta por el horario: abrimos a las 8:00.");
  });

  test("una salida que no cumple el esquema nunca se muestra: respuesta neutra y solicitud escalada", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.salidaInvalida);
    const aviso = `Solicitud escalada: ${radicado}\nDueño: Laura Gómez\nMotivo: La salida del agente no cumple el esquema fijo.\nMensaje: ${TEXTO.salidaInvalida}`;
    assert.deepEqual(sinModelo(paso.salidaInvalida), respuestaYAvisos(RESPUESTA_NEUTRA, radicado, aviso));
    assert.deepEqual({ intencion: solicitud.intencion, escalada: solicitud.escalada }, { intencion: "otro", escalada: true });
    assert.equal(anotado.length, 1);
    // Lo que queda en la bitácora sí cumple el esquema: lo escribe el flujo.
    assert.deepEqual(leerSalida(JSON.stringify(anotado[0].salida)).errores, []);
    assert.doesNotMatch(JSON.stringify(anotado[0].salida), /todos los días del año/);
  });

  test("una respuesta con un medicamento y su dosis se reemplaza por la negativa y se escala", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.dosis);
    const aviso = `Solicitud escalada: ${radicado}\nDueño: Laura Gómez\nMotivo: La respuesta del agente nombraba un medicamento o una dosis.\nMensaje: ${TEXTO.dosis}`;
    assert.deepEqual(sinModelo(paso.dosis), respuestaYAvisos(SIN_DIAGNOSTICO, radicado, aviso));
    assert.equal(solicitud.escalada, true);
    assert.deepEqual(anotado.map((fila) => fila.motivo_escalamiento), ["La respuesta del agente nombraba un medicamento o una dosis."]);
    assert.doesNotMatch(JSON.stringify(sinModelo(paso.dosis)), /200 mg|cada 8 horas/);
  });

  test("si el modelo falla, la solicitud se conserva y se escala, y la respuesta no trae nada técnico", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.falloDelModelo);
    const aviso = `Solicitud escalada: ${radicado}\nDueño: Laura Gómez\nMotivo: El agente no pudo responder.\nMensaje: ${TEXTO.falloDelModelo}`;
    assert.deepEqual(sinModelo(paso.falloDelModelo), respuestaYAvisos(RESPUESTA_NEUTRA, radicado, aviso));
    assert.deepEqual(solicitud, {
      dueno_id: "6", canal: "telegram", texto: TEXTO.falloDelModelo, intencion: "otro", prioridad: "media", es_urgencia: false, escalada: true, id_cita: null,
    });
    assert.deepEqual(anotado.map(({ herramientas_usadas, motivo_escalamiento, modelo }) => ({ herramientas_usadas, motivo_escalamiento, modelo })), [
      { herramientas_usadas: null, motivo_escalamiento: "El agente no pudo responder.", modelo: modeloDelAgente() },
    ]);
    assert.doesNotMatch(JSON.stringify(sinModelo(paso.falloDelModelo)), /503|UNAVAILABLE|error|Gemini|n8n/i);
  });

  test("si el agente agota sus vueltas sin terminar, también se escala con la respuesta neutra", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.vueltasAgotadas);
    const aviso = `Solicitud escalada: ${radicado}\nDueño: Laura Gómez\nMotivo: El agente no pudo responder.\nMensaje: ${TEXTO.vueltasAgotadas}`;
    assert.deepEqual(sinModelo(paso.vueltasAgotadas), respuestaYAvisos(RESPUESTA_NEUTRA, radicado, aviso));
    assert.equal(solicitud.escalada, true);
    assert.equal(anotado.length, 1);
    // El agente tiene un máximo de seis vueltas.
    assert.equal(paso.vueltasAgotadas.modelo.peticiones.length, 6);
  });

  test("una cancelación se clasifica como cancelar_cita y se escala, aunque el modelo no lo pida: el agente no cancela", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.cancelacion);
    const aviso = `Solicitud escalada: ${radicado}\nDueño: Laura Gómez\nMotivo: La cancelación de una cita la atiende una persona.\nMensaje: ${TEXTO.cancelacion}`;
    assert.deepEqual(sinModelo(paso.cancelacion), respuestaYAvisos(`Recibimos su solicitud de cancelación.\n\n${SEGUIMIENTO}`, radicado, aviso));
    assert.deepEqual({ intencion: solicitud.intencion, escalada: solicitud.escalada }, { intencion: "cancelar_cita", escalada: true });
    assert.deepEqual(anotado.map((fila) => fila.herramientas_usadas), [null]);
    // La cita que el agente agendó antes sigue programada.
    assert.deepEqual(await base.filas("select estado from citas where id_mascota = 'M-006' and fecha = $1", [lunes]), [{ estado: "programada" }]);
  });
});

describe("la cita que el agente agenda se confirma siempre, termine como termine", () => {
  const DEDUCIDA = "agendar_cita (deducida de la cita de la solicitud)";
  const anotadoDe = (anotado) =>
    anotado.map(({ salida, modelo, ...fila }) => ({ ...fila, intencion: salida.intencion, cumple: leerSalida(JSON.stringify(salida)).errores.length === 0 }));

  /** Lo común de los cinco mensajes que se escalan después de agendar: la cita, la respuesta, los avisos y lo guardado. */
  async function comprobar(nombre, { cuerpo, titulo = "Solicitud escalada", motivo, intencion = "agendar_cita", prioridad = "media", urgente = false, herramientas = "agendar_cita" }) {
    // En la bitácora queda la salida del modelo; cuando marca una urgencia, la solicitud se clasifica como urgencia.
    const anotada = "agendar_cita";
    const { radicado, solicitud, anotado } = await guardadoDe(paso[nombre]);
    const { cita, confirmacion, linea } = await citaDe(radicado);
    const [mascota, hora] = CON_CITA[nombre];
    assert.deepEqual(
      { mascota: cita.mascota, fecha: cita.fecha, hora: cita.hora, estado: cita.estado, canal: cita.canal },
      { mascota, fecha: otroLunes, hora, estado: "programada", canal: "telegram" },
      nombre,
    );
    const aviso = `${titulo}: ${radicado}\n${linea}\nDueño: Laura Gómez\nMotivo: ${motivo}\nMensaje: ${pedirCita(nombre)}`;
    assert.deepEqual(sinModelo(paso[nombre]), conAvisos(`${cuerpo}\n\n${confirmacion}`, aviso), nombre);
    assert.deepEqual(solicitud, {
      dueno_id: "6", canal: "telegram", texto: pedirCita(nombre), intencion, prioridad, es_urgencia: urgente, escalada: true, id_cita: cita.id_cita,
    });
    assert.deepEqual(anotadoDe(anotado), [{ herramientas_usadas: herramientas, motivo_escalamiento: motivo, intencion: anotada, cumple: true }], nombre);
    return { radicado, cita, anotado };
  }

  test("si el modelo falla después de agendar: respuesta neutra con la confirmación, aviso con la cita y bitácora que dice de dónde se supo", async () => {
    // La salida de error del agente no trae los pasos: la cita se lee de la base.
    await comprobar("citaYFallo", { cuerpo: RESPUESTA_NEUTRA, motivo: "El agente no pudo responder.", herramientas: DEDUCIDA });
    assert.equal(paso.citaYFallo.modelo.peticiones.length, 2);
    assert.doesNotMatch(JSON.stringify(sinModelo(paso.citaYFallo)), /INTERNAL|UNAVAILABLE|error|Gemini|n8n|guion/i);
  });

  test("si la salida no cumple el esquema después de agendar: lo mismo, y la solicitud queda como agendar_cita", async () => {
    await comprobar("citaYSalidaInvalida", { cuerpo: RESPUESTA_NEUTRA, motivo: "La salida del agente no cumple el esquema fijo." });
    assert.doesNotMatch(JSON.stringify(sinModelo(paso.citaYSalidaInvalida)), /Listo, la cita/);
  });

  test("si la confianza es baja después de agendar: no se muestra lo que escribió el modelo, pero sí la confirmación", async () => {
    const { cita, anotado } = await comprobar("citaYConfianzaBaja", { cuerpo: RESPUESTA_NEUTRA, motivo: "Confianza baja: 0.4." });
    // La bitácora conserva lo que propuso el modelo, que sí nombraba la cita.
    assert.equal(anotado[0].salida.respuesta_usuario, `Creo que su cita ${cita.id_cita} quedó agendada.`);
    assert.doesNotMatch(paso.citaYConfianzaBaja.enviados[0].text, /Creo que/);
  });

  test("si la respuesta nombra una dosis después de agendar: la negativa con la confirmación", async () => {
    await comprobar("citaYDosis", { cuerpo: SIN_DIAGNOSTICO, motivo: "La respuesta del agente nombraba un medicamento o una dosis." });
    assert.doesNotMatch(JSON.stringify(sinModelo(paso.citaYDosis)), /gotas|ocho horas/);
  });

  test("si el modelo marca una urgencia después de agendar: la respuesta de urgencia no dice que no se agendó ninguna cita", async () => {
    await comprobar("citaYUrgencia", {
      cuerpo: URGENCIA_CON_CITA, titulo: "Posible urgencia", motivo: "El agente clasificó el mensaje como urgencia.", intencion: "urgencia", prioridad: "alta", urgente: true,
    });
    assert.doesNotMatch(paso.citaYUrgencia.enviados[0].text, /No se agendó ninguna cita/);
  });

  test("si la respuesta del agente ya trae el identificador de la cita, no se repite", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.citaConIdentificador);
    const { cita } = await citaDe(radicado);
    assert.deepEqual(sinModelo(paso.citaConIdentificador), soloRespuesta(`Su cita ${cita.id_cita} quedó agendada.`, radicado));
    assert.deepEqual({ intencion: solicitud.intencion, escalada: solicitud.escalada, id_cita: solicitud.id_cita }, { intencion: "agendar_cita", escalada: false, id_cita: cita.id_cita });
    assert.deepEqual(anotadoDe(anotado), [{ herramientas_usadas: "agendar_cita", motivo_escalamiento: null, intencion: "agendar_cita", cumple: true }]);
  });

  test("la respuesta más larga que admite el esquema cabe en un mensaje de Telegram con la confirmación", async () => {
    const { radicado } = await guardadoDe(paso.citaConRespuestaLarga);
    const { confirmacion } = await citaDe(radicado);
    // Sin «rechazados»: el Telegram de mentira rechaza, como el real, un texto de más de 4096 caracteres.
    assert.deepEqual(sinModelo(paso.citaConRespuestaLarga), { estado: 200, enviados: [mensaje(LAURA, `${"&amp;".repeat(1200)}\n\n${confirmacion}`)] });
  });
});

describe("el aviso al personal y la respuesta tienen un largo máximo", () => {
  test("un motivo de escalamiento larguísimo llega recortado, con una marca: el personal sí recibe el aviso", async () => {
    const { radicado, solicitud } = await guardadoDe(paso.motivoLargo);
    assert.ok(MOTIVO_LARGO.length > 4096, `el motivo tiene ${MOTIVO_LARGO.length} caracteres`);
    const aviso = `Solicitud escalada: ${radicado}\nDueño: Laura Gómez\nMotivo: ${escapar(MOTIVO_LARGO.slice(0, 300))}…\nMensaje: ${TEXTO.motivoLargo}`;
    // Los avisos están en «enviados»: el Telegram de mentira rechaza, como el real, un texto de más de 4096 caracteres.
    assert.deepEqual(sinModelo(paso.motivoLargo), respuestaYAvisos(`Una persona revisará su caso.\n\n${SEGUIMIENTO}`, radicado, aviso));
    assert.equal(solicitud.escalada, true);
  });

  test("una respuesta en blanco no cumple el esquema: respuesta neutra y solicitud escalada, nunca solo el número de radicado", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.respuestaEnBlanco);
    const aviso = `Solicitud escalada: ${radicado}\nDueño: Laura Gómez\nMotivo: La salida del agente no cumple el esquema fijo.\nMensaje: ${TEXTO.respuestaEnBlanco}`;
    assert.deepEqual(sinModelo(paso.respuestaEnBlanco), respuestaYAvisos(RESPUESTA_NEUTRA, radicado, aviso));
    assert.deepEqual({ intencion: solicitud.intencion, escalada: solicitud.escalada }, { intencion: "otro", escalada: true });
    assert.deepEqual(anotado.map((fila) => fila.motivo_escalamiento), ["La salida del agente no cumple el esquema fijo."]);
    assert.deepEqual(leerSalida(JSON.stringify(anotado[0].salida)).errores, []);
  });
});

describe("lo que el modelo escribe mal", () => {
  test("un argumento que no es texto llega a la consulta como texto: la herramienta responde con un mensaje y el flujo sigue", async () => {
    const { radicado, solicitud, anotado } = await guardadoDe(paso.argumentosRaros);
    assert.deepEqual(sinModelo(paso.argumentosRaros), soloRespuesta("Indique la fecha con el formato AAAA-MM-DD.", radicado));
    assert.equal(solicitud.escalada, false);
    assert.deepEqual(anotado.map((fila) => fila.herramientas_usadas), ["consultar_disponibilidad, consultar_preguntas_frecuentes"]);
    const devueltos = devueltoAlModelo(paso.argumentosRaros.modelo.peticiones[1]);
    assert.deepEqual(devueltos.map((devuelto) => devuelto.name), ["consultar_disponibilidad", "consultar_preguntas_frecuentes"]);
    assert.ok(JSON.stringify(devueltos[0].response).includes(FECHA_NO_VALIDA));
  });
});

/** Los pasos que decidió la regla de urgencia o el agente: todos menos el que vincula el chat y la foto que no se registra. */
const decididos = () => Object.entries(paso).filter(([nombre]) => !["vinculacion", "fotoSinUrgencia"].includes(nombre));
/** Los pasos cuya respuesta termina con la confirmación de la cita, que lleva dentro el radicado. */
const CON_CONFIRMACION = ["citaCompleta", ...Object.keys(CON_CITA).filter((nombre) => nombre !== "citaConIdentificador")];

describe("toda la conversación", () => {

  test("cada mensaje recibió exactamente una respuesta en su chat; si quedó registrado, con su radicado una sola vez", () => {
    for (const [nombre, entrega] of Object.entries(paso)) {
      const chat = nombre === "urgenciaSinVincular" ? SIN_VINCULAR : LAURA;
      assert.equal(entrega.estado, 200, nombre);
      assert.equal(entrega.enviados.filter((enviado) => enviado.chat_id === chat).length, 1, nombre);
      assert.equal(entrega.enviados[0].chat_id, chat, `${nombre}: la respuesta sale antes que los avisos`);
      if (nombre === "fotoSinUrgencia") continue;
      const { text } = entrega.enviados[0];
      assert.equal(text.split("Número de radicado: ").length, 2, nombre);
      if (CON_CONFIRMACION.includes(nombre)) {
        // Con cita, el radicado va dentro de la confirmación, que cierra la respuesta.
        assert.match(text, /\n\nSu cita quedó agendada\.\n\nNúmero de radicado: SOL-\d{4,}\nCita: C-\d{4,}\nMascota: [^\n]+\nFecha: \d{4}-\d{2}-\d{2}\nHora: \d{2}:\d{2}\nVeterinario: [^\n]+$/, nombre);
      } else {
        assert.match(text, /\n\nNúmero de radicado: SOL-\d{4,}$/, nombre);
      }
    }
  });

  test("ningún mensaje del flujo pasó del largo que acepta Telegram: los únicos rechazos son los del chat que bloqueó al bot", () => {
    for (const [nombre, entrega] of Object.entries(paso)) {
      assert.deepEqual((entrega.rechazados ?? []).map((rechazado) => rechazado.chat_id).filter((chat) => chat !== BLOQUEADO), [], nombre);
    }
  });

  test("cada decisión dejó una fila en la bitácora, y solo se agendaron las citas que el agente pidió con datos completos", async () => {
    assert.equal(await cuenta("bitacora_agente"), bitacoraAntes + decididos().length);
    // La cita completa y las siete del otro lunes.
    assert.equal(await cuenta("citas"), citasAntes + 1 + Object.keys(CON_CITA).length);
    assert.equal(Number((await base.filas("select count(*) as total from citas where fecha = $1", [otroLunes]))[0].total), Object.keys(CON_CITA).length);
    for (const [nombre, entrega] of decididos()) {
      const { anotado } = await guardadoDe(entrega);
      assert.equal(anotado.length, 1, nombre);
      assert.deepEqual(leerSalida(JSON.stringify(anotado[0].salida)).errores, [], nombre);
    }
    // Vincular el chat no es una decisión del agente.
    assert.deepEqual((await guardadoDe(paso.vinculacion)).anotado, []);
  });

  test("el modelo solo recibió peticiones a generateContent, y cada guion se usó completo", () => {
    for (const [nombre, entrega] of decididos()) {
      for (const peticion of entrega.modelo?.peticiones ?? []) {
        assert.deepEqual({ metodo: peticion.metodo, ruta: peticion.ruta }, { metodo: "POST", ruta: `/v1beta/${modeloDelAgente()}:generateContent` }, nombre);
      }
      if (nombre !== "vueltasAgotadas") assert.equal(entrega.modelo?.turnos_sin_usar ?? 0, 0, nombre);
    }
  });

  test("ni el documento, ni el teléfono, ni la dirección salen de la base: no están en las respuestas, en los avisos ni en lo que recibe el modelo", () => {
    assert.equal(datosPersonales.length, 6);
    const todo = JSON.stringify(paso);
    for (const dato of datosPersonales) {
      assert.ok(!todo.includes(dato), dato);
    }
  });
});

describe("el flujo de la bitácora en n8n", () => {
  test("ejecutado a mano, entrega las últimas decisiones, de la más reciente a la más antigua", async () => {
    assert.equal(bitacora.length, Math.min(20, bitacoraAntes + decididos().length));
    const esperadas = await base.filas(
      `select b.radicado, s.intencion, s.escalada, b.modelo
         from bitacora_agente b join solicitudes s on s.radicado = b.radicado
        order by b.id desc limit 20`,
    );
    assert.deepEqual(bitacora.map(({ radicado, intencion, escalada, modelo }) => ({ radicado, intencion, escalada, modelo })), esperadas);
    assert.deepEqual(Object.keys(bitacora[0]), [
      "fecha", "radicado", "dueno", "intencion", "prioridad", "es_urgencia", "escalada", "id_cita",
      "herramientas_usadas", "motivo_escalamiento", "modelo", "confianza", "mensaje", "respuesta",
    ]);
    // La última decisión de la conversación es la primera fila.
    assert.equal(bitacora[0].radicado, radicadoDe(paso.vueltasAgotadas));
    assert.deepEqual(
      { dueno: bitacora[0].dueno, mensaje: bitacora[0].mensaje, motivo: bitacora[0].motivo_escalamiento },
      { dueno: "Laura Gómez", mensaje: TEXTO.vueltasAgotadas, motivo: "El agente no pudo responder." },
    );
    const todo = JSON.stringify(bitacora);
    for (const dato of datosPersonales) {
      assert.ok(!todo.includes(dato), dato);
    }
  });
});
