// Una conversación completa con el flujo del repositorio, sin cambiarle nada,
// dentro de un n8n desechable de la versión del proyecto.
//
// Cada mensaje entra por el webhook que registra el Telegram Trigger y la
// respuesta sale por el nodo de Telegram hacia una API de Telegram de mentira
// (ver apoyo.js y telegram-de-mentira.mjs). La base es la de pruebas. Cada
// prueba comprueba el mensaje que el flujo envió y lo que quedó guardado.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { comoArchivo, construir } from "../construir.js";
import {
  abrirBase, actualizacion, conversarEnN8n, domingoFuturo, leerFlujo, lunesLibres, nodo, prepararYLimpiar,
  salidaDelAgente, turnoConHerramientas, turnoFinal,
} from "./apoyo.js";

// Chats de la conversación. Natalia Vargas es dueña de Tom (M-012); Sebastián
// Rojas, de Mía (M-013); Juliana Ospina, de Zeus (M-014).
const NATALIA = 900000012;
const SEBASTIAN = 900000013;
const JULIANA = 900000014;
const DESCONOCIDO = 900000099;
const GRUPO = -100900000012;

// Cuatro dueños que se vinculan escribiendo el documento de otra forma, cada uno
// desde su chat y con una sola mascota.
const FORMAS_DEL_DOCUMENTO = [
  { paso: "documentoConPuntos", forma: "con puntos", texto: "90.000.015", chat: 900000015, documento: "90000015", dueno: "15", nombre: "Mateo Cárdenas", mascota: "Nina", id_mascota: "M-015" },
  { paso: "documentoConEspacios", forma: "con espacios", texto: "9000 0016", chat: 900000016, documento: "90000016", dueno: "16", nombre: "Isabela Mejía", mascota: "Pelusa", id_mascota: "M-016" },
  { paso: "documentoConEtiqueta", forma: "con su etiqueta", texto: "CC 90000017", chat: 900000017, documento: "90000017", dueno: "17", nombre: "Nicolás Salazar", mascota: "Oliver", id_mascota: "M-017" },
  { paso: "documentoEnUnaFrase", forma: "dentro de una frase corta", texto: "Mi cédula es 90000018", chat: 900000018, documento: "90000018", dueno: "18", nombre: "Mariana Quintero", mascota: "Rocco", id_mascota: "M-018" },
];
// Mensajes con números que no son un documento: el comando de la cita y dos textos libres.
const CITA_CON_NUMEROS = "/cita Luna 2026-12-21 10:00 Control";
const SEGUIMIENTO = "Una persona de la clínica le dará seguimiento por este medio.";
// Desde la fase 5, el texto libre de un dueño lo atiende el agente. En esta
// conversación no hay nadie registrado como personal: se escala sin avisos.
const TEXTOS_CON_NUMEROS = {
  telefonoEnUnaFrase: {
    texto: "Llamar al 3001234567",
    // El modelo de mentira pide escalar y responde.
    modelo: [
      turnoConHerramientas(["escalar_a_persona", { motivo: "Pide que lo llamen." }]),
      turnoFinal(salidaDelAgente({ escalar: true, motivo_escalamiento: "Pide que lo llamen.", respuesta_usuario: "Tomamos nota de su solicitud." })),
    ],
    respuesta: `Tomamos nota de su solicitud.\n\n${SEGUIMIENTO}`,
    peticiones: 2,
  },
  cantidadesEnUnaFrase: {
    texto: "Tengo 2 perros y 15000 pesos",
    // El modelo de mentira falla: la solicitud se conserva y se escala.
    modelo: [{ estado: 503 }],
    respuesta: `Recibimos su mensaje. ${SEGUIMIENTO}`,
    peticiones: 1,
  },
};

const FORMATO = "Formato: /cita &lt;mascota&gt; &lt;AAAA-MM-DD&gt; &lt;HH:MM&gt; &lt;motivo&gt;\nEjemplo: /cita Tom 2027-01-18 10:00 Control general";
const DISCULPA = "Lo sentimos, no pudimos procesar su mensaje en este momento. Intente de nuevo en unos minutos o comuníquese con la clínica.";
const TEXTO_RARO = "¿Atienden <b>festivos</b> & domingos? x'); delete from solicitudes; -- $1, $2";
const RESPUESTA_AL_TEXTO_RARO = "Los domingos no hay atención: <b>atendemos</b> de lunes a sábado & de 8:00 a 18:00.";
// PostgreSQL no admite el carácter nulo en un texto: con él, guardar la solicitud falla.
const TEXTO_QUE_LA_BASE_RECHAZA = "¿Siguen ahí?\u0000";

const { flujo, texto: textoDelFlujo } = leerFlujo();
let base;
let lunes;
let domingo;
let solicitudesAntes;
let citasAntes;
let importado;
let webhook;
/** Lo que pasó con cada mensaje, por su nombre en el guion. */
const paso = {};

prepararYLimpiar(
  async () => {
    base = abrirBase();
    [lunes] = await lunesLibres(base, 1);
    domingo = await domingoFuturo(base);
    solicitudesAntes = await cuenta("solicitudes");
    citasAntes = await cuenta("citas");

    const guion = {
      primerContacto: { actualizacion: actualizacion(NATALIA, "Hola, quiero una cita") },
      documentoDesconocido: { actualizacion: actualizacion(NATALIA, "99999999") },
      vinculacion: { actualizacion: actualizacion(NATALIA, "90000012") },
      documentoYaVinculado: { actualizacion: actualizacion(DESCONOCIDO, "90000012") },
      chatYaVinculado: { actualizacion: actualizacion(NATALIA, "90000013") },
      ayuda: { actualizacion: actualizacion(NATALIA, "/ayuda") },
      datoInvalido: { actualizacion: actualizacion(NATALIA, "/cita Tom 2027-02-30 25:00 Control general") },
      mascotaAjena: { actualizacion: actualizacion(NATALIA, `/cita Mía ${lunes} 10:00 Control general`) },
      cita: { actualizacion: actualizacion(NATALIA, `/cita tom ${lunes} 10:00 Control general`) },
      citaRepetida: { actualizacion: actualizacion(NATALIA, `/cita Tom ${lunes} 10:00 Control general`) },
      segundoDueno: { actualizacion: actualizacion(SEBASTIAN, "90000013") },
      segundaCita: { actualizacion: actualizacion(SEBASTIAN, `/cita M-013 ${lunes} 10:00 Vacuna anual`) },
      tercerDueno: { actualizacion: actualizacion(JULIANA, "90000014") },
      horarioLleno: { actualizacion: actualizacion(JULIANA, `/cita Zeus ${lunes} 10:00 Revisión`) },
      domingo: { actualizacion: actualizacion(NATALIA, `/cita Tom ${domingo} 10:00 Control general`) },
      otroTexto: {
        actualizacion: actualizacion(NATALIA, TEXTO_RARO),
        modelo: [turnoFinal(salidaDelAgente({ intencion: "pregunta_frecuente", prioridad: "baja", respuesta_usuario: RESPUESTA_AL_TEXTO_RARO }))],
      },
      ...Object.fromEntries(FORMAS_DEL_DOCUMENTO.map(({ paso: nombre, chat, texto }) => [nombre, { actualizacion: actualizacion(chat, texto) }])),
      citaConNumeros: { actualizacion: actualizacion(NATALIA, CITA_CON_NUMEROS) },
      ...Object.fromEntries(Object.entries(TEXTOS_CON_NUMEROS).map(([nombre, { texto, modelo }]) => [nombre, { actualizacion: actualizacion(NATALIA, texto), modelo }])),
      sticker: { actualizacion: actualizacion(NATALIA, { sticker: { file_id: "abc" } }) },
      falloDeLaBase: { actualizacion: actualizacion(NATALIA, TEXTO_QUE_LA_BASE_RECHAZA) },
      grupo: { actualizacion: actualizacion(GRUPO, "/ayuda", "supergroup"), esperaRespuesta: false },
      sinFirma: { actualizacion: actualizacion(NATALIA, "Mensaje que no viene de Telegram"), firmado: false, esperaRespuesta: false },
    };
    const conversacion = await conversarEnN8n(Object.values(guion));
    ({ importado, webhook } = conversacion);
    Object.keys(guion).forEach((nombre, indice) => (paso[nombre] = conversacion.entregas[indice]));
  },
  async () => base?.cerrar(),
);

async function cuenta(tabla) {
  return Number((await base.filas(`select count(*) as total from ${tabla}`))[0].total);
}

/** Lo que n8n recibió y lo que el flujo envió: un solo mensaje, en modo HTML y sin vista previa de enlaces. */
const respondido = (texto, chat = NATALIA) => ({
  estado: 200,
  enviados: [{ chat_id: chat, text: texto, parse_mode: "HTML", disable_web_page_preview: true }],
});
const textoDe = (entrega) => entrega.enviados[0].text;
/** La entrega sin lo que el flujo le pidió al modelo, para compararla con «respondido». */
const sinModelo = ({ modelo, ...entrega }) => entrega;
/** El texto que el flujo le pasó al modelo en su primera petición. */
const loQueLeyoElModelo = (entrega) => entrega.modelo.peticiones[0].cuerpo.contents[0].parts[0].text;

/** La solicitud que quedó guardada con el radicado que trae una respuesta. */
async function solicitudDe(entrega) {
  const [, radicado] = /Número de radicado: (SOL-\d{4,})/.exec(textoDe(entrega));
  const [fila] = await base.filas("select radicado, dueno_id, canal, texto, intencion, id_cita from solicitudes where radicado = $1", [radicado]);
  return fila;
}

const chatDe = async (documento) => (await base.filas("select telegram_chat_id as chat from duenos where documento = $1", [documento]))[0].chat;
const pie = (solicitud) => `\n\nNúmero de radicado: ${solicitud.radicado}`;

describe("n8n 2.4.6 importa y activa el archivo del repositorio", () => {
  const disparador = nodo(flujo, "Mensaje de Telegram");

  test("lo importa tal cual, inactivo, y le asigna su propio identificador", () => {
    assert.equal(importado.name, flujo.name);
    assert.deepEqual(importado.nodes.map((candidato) => candidato.name), flujo.nodes.map((candidato) => candidato.name));
    assert.deepEqual(importado.connections, flujo.connections);
    assert.match(importado.id, /^[A-Za-z0-9]{16}$/);
    assert.equal(importado.active, false);
  });

  test("enlaza la credencial de Postgres por su nombre, aunque el identificador del archivo no exista", () => {
    const credenciales = importado.nodes.filter((candidato) => candidato.credentials?.postgres).map((candidato) => candidato.credentials.postgres);
    // Los tres nodos de la fase 4, los dos de la fase 5 y las cinco herramientas del agente.
    assert.equal(credenciales.length, 10);
    for (const credencial of credenciales) {
      assert.deepEqual(credencial, { id: "credencialDePrueba01", name: "Supabase Patitas" });
    }
  });

  test("enlaza la credencial del modelo por su nombre, aunque el identificador del archivo no exista", () => {
    const credenciales = importado.nodes.filter((candidato) => candidato.credentials?.googlePalmApi).map((candidato) => candidato.credentials.googlePalmApi);
    assert.deepEqual(credenciales, [{ id: "credencialDePrueba02", name: "Google Gemini(PaLM) Api account" }]);
  });

  test("lo que n8n exporta, pasado por construir.js, es de nuevo el archivo del repositorio", () => {
    assert.equal(comoArchivo(construir([importado])), textoDelFlujo);
  });

  test("al activarlo, el Telegram Trigger registra su webhook: solo mensajes, firmados con un secreto que no está en el repositorio", () => {
    assert.deepEqual(webhook, {
      url: `http://127.0.0.1:5678/webhook/${disparador.webhookId}/webhook`,
      allowed_updates: ["message"],
      // El secreto sale del identificador que este n8n le dio al flujo al importarlo.
      secret_token: `${importado.id}_${disparador.id}`,
    });
  });

  test("un mensaje sin el secreto de Telegram se rechaza: no se responde ni se guarda", async () => {
    assert.deepEqual(paso.sinFirma, { estado: 403, enviados: [] });
    assert.deepEqual(await base.filas("select 1 from solicitudes where texto = 'Mensaje que no viene de Telegram'"), []);
  });
});

describe("identidad: el chat se vincula con el documento", () => {
  test("a un chat sin vincular se le pide el documento, y su mensaje queda registrado sin dueño", async () => {
    const solicitud = await solicitudDe(paso.primerContacto);
    assert.deepEqual(
      paso.primerContacto,
      respondido(
        "Para atenderle necesito saber quién escribe. Envíe el número de documento del dueño registrado en la clínica, " +
          "solo con números, sin puntos ni espacios." + pie(solicitud),
      ),
    );
    assert.deepEqual(solicitud, { radicado: solicitud.radicado, dueno_id: null, canal: "telegram", texto: "Hola, quiero una cita", intencion: null, id_cita: null });
  });

  test("un documento desconocido recibe un mensaje claro; se registra sin guardar el número", async () => {
    const solicitud = await solicitudDe(paso.documentoDesconocido);
    assert.deepEqual(
      paso.documentoDesconocido,
      respondido(
        "No fue posible vincular este chat con ese documento. Revise el número y envíelo de nuevo, solo con números. " +
          "Si el problema continúa, comuníquese con la clínica." + pie(solicitud),
      ),
    );
    assert.deepEqual({ dueno_id: solicitud.dueno_id, texto: solicitud.texto }, { dueno_id: null, texto: "Envío del documento para vincular el chat." });
  });

  test("el documento de un dueño registrado vincula el chat y el bot lo saluda por su nombre", async () => {
    const solicitud = await solicitudDe(paso.vinculacion);
    assert.deepEqual(
      paso.vinculacion,
      respondido(
        "Hola, Natalia Vargas. Este chat quedó vinculado a su registro en la clínica.\n\n" +
          "Para pedir una cita envíe:\n/cita &lt;mascota&gt; &lt;AAAA-MM-DD&gt; &lt;HH:MM&gt; &lt;motivo&gt;\n" +
          "Ejemplo: /cita Tom 2027-01-18 10:00 Control general\n\n" +
          "La mascota se escribe con su nombre o su identificador. También puede escribir su consulta con sus palabras: la atiende el asistente automático de la clínica, que la pasa a una persona cuando hace falta. Ante una urgencia, llame a la clínica o acuda de inmediato.\n\n" +
          "Sus mascotas registradas: Tom (M-012)." + pie(solicitud),
      ),
    );
    assert.equal(await chatDe("90000012"), String(NATALIA));
    // La solicitud queda a nombre del dueño y sin su documento.
    assert.deepEqual({ dueno_id: solicitud.dueno_id, texto: solicitud.texto }, { dueno_id: "12", texto: "Envío del documento para vincular el chat." });
  });

  test("otro chat que envía ese documento recibe el mismo mensaje que con uno desconocido, y nada cambia", async () => {
    const sinRadicado = (entrega) => textoDe(entrega).replace(/SOL-\d+/, "");
    assert.equal(sinRadicado(paso.documentoYaVinculado), sinRadicado(paso.documentoDesconocido));
    assert.equal(paso.documentoYaVinculado.enviados[0].chat_id, DESCONOCIDO);
    assert.equal(await chatDe("90000012"), String(NATALIA));
    assert.deepEqual(await base.filas("select 1 from duenos where telegram_chat_id = $1", [DESCONOCIDO]), []);
    assert.equal((await solicitudDe(paso.documentoYaVinculado)).dueno_id, null);
  });

  test("un chat ya vinculado que envía otro documento sigue con su dueño", async () => {
    const solicitud = await solicitudDe(paso.chatYaVinculado);
    assert.deepEqual(
      paso.chatYaVinculado,
      respondido("Este chat ya está vinculado a un dueño de la clínica y no se puede cambiar desde aquí. Envíe /ayuda para ver cómo pedir una cita." + pie(solicitud)),
    );
    assert.equal(solicitud.dueno_id, "12");
    assert.equal(await chatDe("90000012"), String(NATALIA));
    // Sebastián se vincula después, desde su propio chat.
    assert.equal(await chatDe("90000013"), String(SEBASTIAN));
  });
});

describe("identidad: el documento escrito con separadores o con su etiqueta", () => {
  for (const { paso: nombreDelPaso, forma, texto, chat, documento, dueno, nombre, mascota, id_mascota } of FORMAS_DEL_DOCUMENTO) {
    test(`un documento ${forma} (${texto}) vincula el chat igual que escrito solo con números, y la solicitud no lo guarda`, async () => {
      const solicitud = await solicitudDe(paso[nombreDelPaso]);
      assert.deepEqual(
        paso[nombreDelPaso],
        respondido(
          `Hola, ${nombre}. Este chat quedó vinculado a su registro en la clínica.\n\n` +
            "Para pedir una cita envíe:\n/cita &lt;mascota&gt; &lt;AAAA-MM-DD&gt; &lt;HH:MM&gt; &lt;motivo&gt;\n" +
            `Ejemplo: /cita ${mascota} 2027-01-18 10:00 Control general\n\n` +
            "La mascota se escribe con su nombre o su identificador. También puede escribir su consulta con sus palabras: la atiende el asistente automático de la clínica, que la pasa a una persona cuando hace falta. Ante una urgencia, llame a la clínica o acuda de inmediato.\n\n" +
            `Sus mascotas registradas: ${mascota} (${id_mascota}).` + pie(solicitud),
          chat,
        ),
      );
      assert.equal(await chatDe(documento), String(chat));
      assert.deepEqual(solicitud, {
        radicado: solicitud.radicado, dueno_id: dueno, canal: "telegram", texto: "Envío del documento para vincular el chat.", intencion: null, id_cita: null,
      });
      // Ni lo escrito ni el número quedan en ninguna solicitud.
      assert.deepEqual(await base.filas("select radicado from solicitudes where texto = $1 or texto like '%' || $2 || '%'", [texto, documento]), []);
    });
  }

  test(`«${CITA_CON_NUMEROS}» sigue siendo el comando de la cita, aunque traiga números`, async () => {
    const solicitud = await solicitudDe(paso.citaConNumeros);
    assert.deepEqual(
      paso.citaConNumeros,
      respondido("No pude agendar la cita:\n- No encontré a «Luna» entre sus mascotas. Sus mascotas registradas: Tom (M-012).\n\n" + FORMATO + pie(solicitud)),
    );
    assert.deepEqual(solicitud, { radicado: solicitud.radicado, dueno_id: "12", canal: "telegram", texto: CITA_CON_NUMEROS, intencion: "agendar_cita", id_cita: null });
  });

  for (const [nombreDelPaso, { texto, respuesta, peticiones }] of Object.entries(TEXTOS_CON_NUMEROS)) {
    test(`«${texto}» sigue siendo un texto libre: se guarda como se escribió y lo atiende el agente, que lo escala`, async () => {
      const solicitud = await solicitudDe(paso[nombreDelPaso]);
      // Una sola respuesta, aunque se escaló: nadie está registrado como personal y el flujo no falla.
      assert.deepEqual(sinModelo(paso[nombreDelPaso]), respondido(respuesta + pie(solicitud)));
      assert.deepEqual(solicitud, { radicado: solicitud.radicado, dueno_id: "12", canal: "telegram", texto, intencion: "otro", id_cita: null });
      assert.deepEqual(await base.filas("select escalada from solicitudes where radicado = $1", [solicitud.radicado]), [{ escalada: true }]);
      assert.equal(paso[nombreDelPaso].modelo.peticiones.length, peticiones);
      assert.match(loQueLeyoElModelo(paso[nombreDelPaso]), new RegExp(`\n----------\n${texto}\n----------$`));
    });
  }
});

describe("solicitudes y citas", () => {
  test("/ayuda muestra el comando de la cita con un ejemplo y queda registrada", async () => {
    const solicitud = await solicitudDe(paso.ayuda);
    assert.deepEqual(
      paso.ayuda,
      respondido(
        "Para pedir una cita envíe:\n/cita &lt;mascota&gt; &lt;AAAA-MM-DD&gt; &lt;HH:MM&gt; &lt;motivo&gt;\n" +
          "Ejemplo: /cita Tom 2027-01-18 10:00 Control general\n\n" +
          "La mascota se escribe con su nombre o su identificador. También puede escribir su consulta con sus palabras: la atiende el asistente automático de la clínica, que la pasa a una persona cuando hace falta. Ante una urgencia, llame a la clínica o acuda de inmediato.\n\n" +
          "Sus mascotas registradas: Tom (M-012)." + pie(solicitud),
      ),
    );
    assert.deepEqual(solicitud, { radicado: solicitud.radicado, dueno_id: "12", canal: "telegram", texto: "/ayuda", intencion: null, id_cita: null });
  });

  test("un dato inválido se responde con lo que está mal y el formato esperado; no se agenda nada", async () => {
    const solicitud = await solicitudDe(paso.datoInvalido);
    assert.deepEqual(
      paso.datoInvalido,
      respondido(
        "No pude agendar la cita:\n" +
          "- La fecha «2027-02-30» no es válida. Escríbala como AAAA-MM-DD y revise que el día exista.\n" +
          "- La hora «25:00» no es válida. Escríbala como HH:MM, en formato de 24 horas.\n\n" +
          FORMATO + pie(solicitud),
      ),
    );
    assert.deepEqual({ intencion: solicitud.intencion, id_cita: solicitud.id_cita }, { intencion: "agendar_cita", id_cita: null });
    assert.deepEqual(await base.filas("select 1 from citas where motivo = 'Control general' and id_mascota = 'M-012' and fecha > $1", [lunes]), []);
  });

  test("la mascota de otro dueño no se encuentra entre las propias y no se agenda", async () => {
    const solicitud = await solicitudDe(paso.mascotaAjena);
    assert.deepEqual(
      paso.mascotaAjena,
      respondido("No pude agendar la cita:\n- No encontré a «Mía» entre sus mascotas. Sus mascotas registradas: Tom (M-012).\n\n" + FORMATO + pie(solicitud)),
    );
    assert.equal(solicitud.id_cita, null);
    // La única cita de Mía ese día es la que pidió después su dueño.
    const citas = await base.filas("select s.dueno_id from citas c join solicitudes s on s.id_cita = c.id_cita where c.id_mascota = 'M-013' and c.fecha = $1", [lunes]);
    assert.deepEqual(citas, [{ dueno_id: "13" }]);
  });

  test("una cita válida se agenda y se confirma con radicado, cita, mascota, fecha, hora y veterinario", async () => {
    const solicitud = await solicitudDe(paso.cita);
    assert.deepEqual(
      paso.cita,
      respondido(
        "Su cita quedó agendada.\n\n" +
          `Número de radicado: ${solicitud.radicado}\n` +
          `Cita: ${solicitud.id_cita}\n` +
          "Mascota: Tom (M-012)\n" +
          `Fecha: ${lunes}\n` +
          "Hora: 10:00\n" +
          "Veterinario: Dra. Lucía Benítez",
      ),
    );
    assert.deepEqual(solicitud, {
      radicado: solicitud.radicado, dueno_id: "12", canal: "telegram", texto: `/cita tom ${lunes} 10:00 Control general`, intencion: "agendar_cita", id_cita: solicitud.id_cita,
    });
    const [cita] = await base.filas(
      "select id_mascota, to_char(fecha, 'YYYY-MM-DD') as fecha, to_char(hora, 'HH24:MI') as hora, motivo, estado, canal from citas where id_cita = $1",
      [solicitud.id_cita],
    );
    assert.deepEqual(cita, { id_mascota: "M-012", fecha: lunes, hora: "10:00", motivo: "Control general", estado: "programada", canal: "telegram" });
  });

  test("repetir la misma cita se rechaza con el mensaje de la base; la solicitud queda registrada sin cita", async () => {
    const solicitud = await solicitudDe(paso.citaRepetida);
    assert.deepEqual(
      paso.citaRepetida,
      respondido(`La mascota M-012 ya tiene una cita el ${lunes} a las 10:00.\n\nSu solicitud quedó registrada sin cita.\nNúmero de radicado: ${solicitud.radicado}`),
    );
    assert.deepEqual({ intencion: solicitud.intencion, id_cita: solicitud.id_cita }, { intencion: "agendar_cita", id_cita: null });
  });

  test("el mismo horario no se reserva dos veces: el segundo dueño recibe al otro veterinario y el tercero, un rechazo claro", async () => {
    assert.match(textoDe(paso.segundaCita), /^Su cita quedó agendada\.\n\n.*\nMascota: Mía \(M-013\)\n.*\nHora: 10:00\nVeterinario: Dr\. Julián Ortiz$/s);
    assert.equal(paso.segundaCita.enviados[0].chat_id, SEBASTIAN);

    const solicitud = await solicitudDe(paso.horarioLleno);
    assert.deepEqual(
      paso.horarioLleno,
      respondido(
        `No hay veterinario disponible el ${lunes} a las 10:00. Consulte la disponibilidad y elija otro horario.\n\n` +
          `Su solicitud quedó registrada sin cita.\nNúmero de radicado: ${solicitud.radicado}`,
        JULIANA,
      ),
    );
    assert.deepEqual({ dueno_id: solicitud.dueno_id, id_cita: solicitud.id_cita }, { dueno_id: "14", id_cita: null });

    const citas = await base.filas("select id_mascota, veterinario_id from citas where fecha = $1 and hora = '10:00' order by id_mascota", [lunes]);
    assert.deepEqual(citas, [{ id_mascota: "M-012", veterinario_id: "1" }, { id_mascota: "M-013", veterinario_id: "2" }]);
  });

  test("una regla de la clínica la aplica la base: el domingo se rechaza con su mensaje", async () => {
    const solicitud = await solicitudDe(paso.domingo);
    assert.deepEqual(
      paso.domingo,
      respondido(`El ${domingo} es domingo y la clínica no atiende. Elija un día de lunes a sábado.\n\nSu solicitud quedó registrada sin cita.\nNúmero de radicado: ${solicitud.radicado}`),
    );
    assert.equal(solicitud.id_cita, null);
    assert.deepEqual(await base.filas("select 1 from citas where fecha = $1", [domingo]), []);
  });

  test("cualquier otro texto se registra tal cual y lo responde el agente con su radicado; no puede cambiar la consulta ni dar formato", async () => {
    const solicitud = await solicitudDe(paso.otroTexto);
    assert.deepEqual(
      sinModelo(paso.otroTexto),
      respondido("Los domingos no hay atención: &lt;b&gt;atendemos&lt;/b&gt; de lunes a sábado &amp; de 8:00 a 18:00." + pie(solicitud)),
    );
    assert.deepEqual(solicitud, { radicado: solicitud.radicado, dueno_id: "12", canal: "telegram", texto: TEXTO_RARO, intencion: "pregunta_frecuente", id_cita: null });
    // El modelo recibió el mensaje como lo escribió el dueño, una sola vez.
    assert.equal(paso.otroTexto.modelo.peticiones.length, 1);
    assert.ok(loQueLeyoElModelo(paso.otroTexto).includes(`\n----------\n${TEXTO_RARO}\n----------`));
  });
});

describe("lo que no llega a la base y lo que falla", () => {
  test("un mensaje que no es texto recibe un aviso claro y no se registra", () => {
    assert.deepEqual(paso.sticker, respondido("Por ahora solo puedo leer mensajes de texto. Escriba su solicitud o envíe /ayuda para ver cómo pedir una cita."));
  });

  test("un chat que no es privado no recibe respuesta", () => {
    assert.deepEqual(paso.grupo, { estado: 200, enviados: [] });
  });

  test("si la base falla de forma inesperada, quien escribió recibe una disculpa sin detalles técnicos", () => {
    assert.deepEqual(paso.falloDeLaBase, respondido(DISCULPA));
  });

  test("cada mensaje de texto atendido dejó una solicitud, y solo las dos citas válidas quedaron agendadas", async () => {
    // De los 27 mensajes, 23 son texto de un chat privado que la base pudo guardar.
    assert.equal(Object.keys(paso).length, 27);
    assert.equal(await cuenta("solicitudes"), solicitudesAntes + 23);
    assert.equal(await cuenta("citas"), citasAntes + 2);
  });
});
