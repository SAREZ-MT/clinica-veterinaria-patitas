// Qué entiende el bot y qué responde. Son funciones puras: no usan la base ni n8n.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { DISCULPA, FORMATO_CITA } from "../codigo/comun.js";
import { confirmarCita } from "../codigo/confirmar-cita.js";
import { disculparse } from "../codigo/disculparse.js";
import { RECHAZOS_DE_AGENDAR_CITA, explicarRechazo } from "../codigo/explicar-rechazo.js";
import { TEXTO_DE_VINCULACION, esFechaReal, interpretarMensaje } from "../codigo/interpretar-mensaje.js";
import { redactarRespuesta } from "../codigo/redactar-respuesta.js";
import { RUTA_ESQUEMA, actualizacion } from "./apoyo.js";

const CHAT = 700000001;
const RADICADO = "SOL-0042";
const PIE = `\n\nNúmero de radicado: ${RADICADO}`;
const PEDIR_DOCUMENTO =
  "Para atenderle necesito saber quién escribe. Envíe el número de documento del dueño registrado en la clínica, solo con números, sin puntos ni espacios.";

/** Lo que el flujo sabe del dueño cuando el chat ya está vinculado. */
const PAULA = {
  dueno_id: "3",
  nombre: "Paula Vélez",
  recien_vinculado: false,
  mascotas: [{ id_mascota: "M-003", nombre: "Rocky" }],
};
const FELIPE = {
  dueno_id: "11",
  nombre: "Felipe Moreno",
  recien_vinculado: false,
  mascotas: [
    { id_mascota: "M-011", nombre: "Lola" },
    { id_mascota: "M-036", nombre: "Pipo" },
  ],
};
/** Lo que entrega la consulta cuando el chat no tiene dueño: una fila con los datos vacíos. */
const SIN_DUENO = { dueno_id: null, nombre: null, recien_vinculado: null, mascotas: [] };

const interpretar = (texto) => interpretarMensaje(actualizacion(CHAT, texto));
const redactar = (texto, dueno) => redactarRespuesta(interpretar(texto), dueno, RADICADO);

describe("interpretar el mensaje", () => {
  test("solo se atienden chats privados: un grupo, un canal o una actualización sin mensaje se descartan", () => {
    for (const tipo of ["group", "supergroup", "channel"]) {
      assert.deepEqual(interpretarMensaje(actualizacion(CHAT, "/cita Rocky 2027-01-18 10:00 Control", tipo)), { ruta: "descartar" });
    }
    assert.deepEqual(interpretarMensaje({ update_id: 1 }), { ruta: "descartar" });
    assert.deepEqual(interpretarMensaje(actualizacion("no es un número", "hola")), { ruta: "descartar" });
  });

  test("un mensaje que no es texto recibe un aviso claro y no llega a la base", () => {
    const contenidos = [{ photo: [{ file_id: "x" }], caption: "mi perro" }, { sticker: { file_id: "x" } }, { voice: { file_id: "x" } }, "   "];
    for (const contenido of contenidos) {
      assert.deepEqual(interpretarMensaje(actualizacion(CHAT, contenido)), {
        ruta: "responder",
        chat_id: CHAT,
        respuesta: "Por ahora solo puedo leer mensajes de texto. Escriba su solicitud o envíe /ayuda para ver cómo pedir una cita.",
      });
    }
  });

  test("un mensaje de solo números es un documento, y su número no queda en el texto de la solicitud", () => {
    const mensaje = interpretar(" 90000003 ");
    assert.equal(mensaje.ruta, "atender");
    assert.equal(mensaje.tipo, "documento");
    assert.equal(mensaje.documento, "90000003");
    assert.equal(mensaje.texto, TEXTO_DE_VINCULACION);
    assert.doesNotMatch(mensaje.texto, /\d/);
    assert.equal(mensaje.intencion, null);
  });

  test("/start y /ayuda piden la ayuda, en mayúsculas o con el nombre del bot", () => {
    for (const texto of ["/start", "/ayuda", "/AYUDA", "/start@PatitasBot", "/ayuda por favor"]) {
      const mensaje = interpretar(texto);
      assert.equal(mensaje.tipo, "ayuda", texto);
      assert.equal(mensaje.texto, texto);
      assert.equal(mensaje.documento, null);
    }
  });

  test("/cita con sus cuatro datos queda lista para agendar y se clasifica como agendar_cita", () => {
    assert.deepEqual(interpretar("/cita Rocky 2027-01-18 10:00   Control   general y vacuna"), {
      ruta: "atender",
      chat_id: CHAT,
      tipo: "cita",
      texto: "/cita Rocky 2027-01-18 10:00   Control   general y vacuna",
      intencion: "agendar_cita",
      documento: null,
      cita: { mascota: "Rocky", fecha: "2027-01-18", hora: "10:00", motivo: "Control general y vacuna" },
      problemas: [],
    });
  });

  test("una fecha con otro formato se rechaza y el mensaje dice cómo escribirla", () => {
    for (const fecha of ["18-01-2027", "2027/01/18", "2027-1-18", "mañana"]) {
      const mensaje = interpretar(`/cita Rocky ${fecha} 10:00 Control general`);
      assert.equal(mensaje.cita, null, fecha);
      assert.deepEqual(mensaje.problemas, [`La fecha «${fecha}» no es válida. Escríbala como AAAA-MM-DD y revise que el día exista.`]);
      assert.equal(mensaje.intencion, "agendar_cita");
    }
  });

  test("una fecha que no existe en el calendario se rechaza", () => {
    for (const fecha of ["2027-02-30", "2027-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "2027-01-00", "2100-02-29", "0000-01-01"]) {
      assert.equal(esFechaReal(fecha), false, fecha);
    }
    for (const fecha of ["2027-01-31", "2028-02-29", "2000-02-29", "2027-12-31", "2027-04-30"]) {
      assert.equal(esFechaReal(fecha), true, fecha);
    }
    assert.deepEqual(interpretar("/cita Rocky 2027-02-30 10:00 Control general").problemas, [
      "La fecha «2027-02-30» no es válida. Escríbala como AAAA-MM-DD y revise que el día exista.",
    ]);
  });

  test("una hora que no es HH:MM de 24 horas se rechaza y el mensaje dice cómo escribirla", () => {
    for (const hora of ["25:00", "9:30", "10:60", "10h", "10:00:00", "24:00"]) {
      const mensaje = interpretar(`/cita Rocky 2027-01-18 ${hora} Control general`);
      assert.equal(mensaje.cita, null, hora);
      assert.deepEqual(mensaje.problemas, [`La hora «${hora}» no es válida. Escríbala como HH:MM, en formato de 24 horas.`]);
    }
    for (const hora of ["00:00", "08:00", "17:30", "23:59"]) {
      assert.equal(interpretar(`/cita Rocky 2027-01-18 ${hora} Control general`).cita.hora, hora);
    }
  });

  test("el motivo debe tener de 3 a 200 caracteres", () => {
    const con = (motivo) => interpretar(`/cita Rocky 2027-01-18 10:00 ${motivo}`);
    assert.deepEqual(con("ok").problemas, ["El motivo debe tener entre 3 y 200 caracteres; el suyo tiene 2."]);
    assert.deepEqual(con("x".repeat(201)).problemas, ["El motivo debe tener entre 3 y 200 caracteres; el suyo tiene 201."]);
    assert.deepEqual(con("").problemas, ["Falta el motivo de la cita, de 3 a 200 caracteres."]);
    assert.equal(con("tos").cita.motivo, "tos");
    assert.equal(con("x".repeat(200)).cita.motivo.length, 200);
  });

  test("si faltan datos lo dice, y si hay varios datos inválidos los nombra todos", () => {
    for (const texto of ["/cita", "/cita Rocky", "/cita Rocky 2027-01-18"]) {
      assert.deepEqual(interpretar(texto).problemas, ["Faltan datos. Se necesitan la mascota, la fecha, la hora y el motivo."], texto);
    }
    assert.deepEqual(interpretar("/cita Rocky 2027-02-30 25:00 x").problemas, [
      "La fecha «2027-02-30» no es válida. Escríbala como AAAA-MM-DD y revise que el día exista.",
      "La hora «25:00» no es válida. Escríbala como HH:MM, en formato de 24 horas.",
      "El motivo debe tener entre 3 y 200 caracteres; el suyo tiene 1.",
    ]);
  });

  test("el flujo no aplica reglas de la clínica: domingo, madrugada y fecha pasada pasan a la base", () => {
    // 2027-01-17 es domingo; las 03:15 están fuera del horario; 2020 ya pasó.
    for (const [fecha, hora] of [["2027-01-17", "10:00"], ["2027-01-18", "03:15"], ["2020-01-06", "10:00"]]) {
      const mensaje = interpretar(`/cita Rocky ${fecha} ${hora} Control general`);
      assert.deepEqual(mensaje.problemas, []);
      assert.deepEqual(mensaje.cita, { mascota: "Rocky", fecha, hora, motivo: "Control general" });
    }
  });

  test("cualquier otro texto, también un comando desconocido, es una solicitud para el personal", () => {
    for (const texto of ["¿A qué hora abren los sábados?", "/horarios", "1234", "90000003 es mi documento"]) {
      const mensaje = interpretar(texto);
      assert.equal(mensaje.tipo, "otro", texto);
      assert.equal(mensaje.texto, texto);
      assert.equal(mensaje.intencion, null);
      assert.equal(mensaje.documento, null);
    }
  });
});

describe("redactar la respuesta", () => {
  const AYUDA = (mascota) =>
    "Para pedir una cita envíe:\n" +
    "/cita &lt;mascota&gt; &lt;AAAA-MM-DD&gt; &lt;HH:MM&gt; &lt;motivo&gt;\n" +
    `Ejemplo: /cita ${mascota} 2027-01-18 10:00 Control general\n\n` +
    "La mascota se escribe con su nombre o su identificador. Cualquier otro mensaje queda registrado y lo responde el personal de la clínica.";
  test("a un chat sin vincular se le pide el documento, escriba lo que escriba", () => {
    for (const texto of ["hola", "/cita Rocky 2027-01-18 10:00 Control general"]) {
      assert.deepEqual(redactar(texto, SIN_DUENO), {
        chat_id: CHAT,
        respuesta: PEDIR_DOCUMENTO + PIE,
        agendar: false,
        radicado: RADICADO,
        cita: null,
      });
    }
    // Si n8n entregara un elemento sin fila, también se trata como un chat sin dueño.
    for (const sinFila of [{}, { success: true }]) {
      assert.equal(redactar("hola", sinFila).respuesta, PEDIR_DOCUMENTO + PIE);
    }
  });

  test("un documento que no se pudo vincular recibe el mismo mensaje, exista o no, y no se repite en la respuesta", () => {
    const respuesta = redactar("90000004", SIN_DUENO);
    assert.equal(
      respuesta.respuesta,
      "No fue posible vincular este chat con ese documento. Revise el número y envíelo de nuevo, solo con números. " +
        "Si el problema continúa, comuníquese con la clínica." + PIE,
    );
    assert.equal(respuesta.agendar, false);
    assert.doesNotMatch(respuesta.respuesta, /90000004/);
  });

  test("al vincular el chat saluda al dueño por su nombre y le muestra solo sus mascotas", () => {
    const respuesta = redactar("90000011", { ...FELIPE, recien_vinculado: true });
    assert.equal(
      respuesta.respuesta,
      "Hola, Felipe Moreno. Este chat quedó vinculado a su registro en la clínica.\n\n" +
        AYUDA("Lola") + "\n\nSus mascotas registradas: Lola (M-011) y Pipo (M-036)." + PIE,
    );
    assert.equal(respuesta.agendar, false);
  });

  test("un chat ya vinculado que envía un documento recibe un mensaje claro y sigue con su dueño", () => {
    const respuesta = redactar("90000004", PAULA);
    assert.equal(
      respuesta.respuesta,
      "Este chat ya está vinculado a un dueño de la clínica y no se puede cambiar desde aquí. Envíe /ayuda para ver cómo pedir una cita." + PIE,
    );
    assert.equal(respuesta.agendar, false);
  });

  test("/start y /ayuda muestran el comando de la cita con un ejemplo", () => {
    assert.equal(redactar("/ayuda", PAULA).respuesta, AYUDA("Rocky") + "\n\nSus mascotas registradas: Rocky (M-003)." + PIE);
    assert.equal(redactar("/start", SIN_DUENO).respuesta, AYUDA("Luna") + "\n\n" + PEDIR_DOCUMENTO + PIE);
    assert.match(AYUDA("Rocky"), new RegExp(FORMATO_CITA.replaceAll("<", "&lt;").replaceAll(">", "&gt;")));
  });

  test("un dato inválido de /cita dice qué está mal y muestra el formato esperado", () => {
    assert.deepEqual(redactar("/cita Rocky 2027-02-30 25:00 Control general", PAULA), {
      chat_id: CHAT,
      respuesta:
        "No pude agendar la cita:\n" +
        "- La fecha «2027-02-30» no es válida. Escríbala como AAAA-MM-DD y revise que el día exista.\n" +
        "- La hora «25:00» no es válida. Escríbala como HH:MM, en formato de 24 horas.\n\n" +
        "Formato: /cita &lt;mascota&gt; &lt;AAAA-MM-DD&gt; &lt;HH:MM&gt; &lt;motivo&gt;\n" +
        "Ejemplo: /cita Rocky 2027-01-18 10:00 Control general" + PIE,
      agendar: false,
      radicado: RADICADO,
      cita: null,
    });
  });

  test("la mascota de otro dueño no se encuentra entre las propias, y solo se nombran las propias", () => {
    // Luna (M-001) existe, pero es de otro dueño: ni por nombre ni por identificador.
    for (const termino of ["Luna", "M-001"]) {
      const respuesta = redactar(`/cita ${termino} 2027-01-18 10:00 Control general`, PAULA);
      assert.equal(
        respuesta.respuesta,
        "No pude agendar la cita:\n" +
          `- No encontré a «${termino}» entre sus mascotas. Sus mascotas registradas: Rocky (M-003).\n\n` +
          "Formato: /cita &lt;mascota&gt; &lt;AAAA-MM-DD&gt; &lt;HH:MM&gt; &lt;motivo&gt;\n" +
          "Ejemplo: /cita Rocky 2027-01-18 10:00 Control general" + PIE,
      );
      assert.equal(respuesta.agendar, false);
      assert.equal(respuesta.cita, null);
    }
  });

  test("la mascota propia se reconoce por su nombre, sin importar mayúsculas, o por su identificador", () => {
    for (const termino of ["Pipo", "pipo", "PIPO", "M-036", "m-036"]) {
      assert.deepEqual(redactar(`/cita ${termino} 2027-01-18 10:00 Control general`, FELIPE), {
        chat_id: CHAT,
        respuesta: null,
        agendar: true,
        radicado: RADICADO,
        cita: { id_mascota: "M-036", mascota: "Pipo", fecha: "2027-01-18", hora: "10:00", motivo: "Control general" },
      });
    }
    // La comparación es exacta: una parte del nombre no basta.
    assert.equal(redactar("/cita Pip 2027-01-18 10:00 Control general", FELIPE).agendar, false);
  });

  test("si dos mascotas propias se llaman igual pide el identificador", () => {
    const dueno = { ...PAULA, mascotas: [{ id_mascota: "M-003", nombre: "Rocky" }, { id_mascota: "M-040", nombre: "rocky" }] };
    const respuesta = redactar("/cita Rocky 2027-01-18 10:00 Control general", dueno);
    assert.match(respuesta.respuesta, /- Tiene más de una mascota llamada «Rocky»\. Escriba su identificador: M-003 o M-040\.\n/);
    assert.equal(respuesta.agendar, false);
    assert.equal(redactar("/cita M-040 2027-01-18 10:00 Control general", dueno).cita.id_mascota, "M-040");
  });

  test("cualquier otro texto de un chat vinculado se responde con su radicado y el aviso de que responde el personal", () => {
    assert.deepEqual(redactar("¿A qué hora abren los sábados?", PAULA), {
      chat_id: CHAT,
      respuesta: "Recibimos su mensaje. El personal de la clínica le responderá por este medio." + PIE,
      agendar: false,
      radicado: RADICADO,
      cita: null,
    });
  });

  test("lo que escribió el dueño se devuelve como texto: no puede dar formato ni romper el mensaje", () => {
    const respuesta = redactar("/cita <b>Rocky</b>&co 2027-01-18 10:00 Control general", PAULA);
    assert.match(respuesta.respuesta, /No encontré a «&lt;b&gt;Rocky&lt;\/b&gt;&amp;co» entre sus mascotas/);
    assert.doesNotMatch(respuesta.respuesta, /<|>/);
    // Un dato muy largo se recorta al citarlo.
    const larga = redactar(`/cita ${"x".repeat(300)} 2027-01-18 10:00 Control general`, PAULA);
    assert.match(larga.respuesta, new RegExp(`«${"x".repeat(40)}…»`));
  });

  test("ninguna respuesta muestra el documento, el teléfono ni la dirección, aunque llegaran con el dueño", () => {
    const dueno = { ...FELIPE, documento: "90000011", telefono: "3005550111", direccion: "Calle 5 # 10-20" };
    const textos = ["90000011", "/ayuda", "/start", "hola", "/cita Lola 2027-02-30 10:00 Control", "/cita Luna 2027-01-18 10:00 Control"];
    for (const recien_vinculado of [true, false]) {
      for (const texto of textos) {
        const { respuesta } = redactar(texto, { ...dueno, recien_vinculado });
        assert.doesNotMatch(respuesta, /90000011|3005550111|Calle 5/, texto);
      }
    }
  });
});

describe("el documento escrito con separadores o con su etiqueta", () => {
  const NO_VINCULADO =
    "No fue posible vincular este chat con ese documento. Revise el número y envíelo de nuevo, solo con números. " +
    "Si el problema continúa, comuníquese con la clínica.";
  const YA_VINCULADO =
    "Este chat ya está vinculado a un dueño de la clínica y no se puede cambiar desde aquí. Envíe /ayuda para ver cómo pedir una cita.";
  const RESPONDE_EL_PERSONAL = "Recibimos su mensaje. El personal de la clínica le responderá por este medio.";

  const ANDRES = { dueno_id: "2", nombre: "Andrés López", recien_vinculado: false, mascotas: [{ id_mascota: "M-002", nombre: "Michi" }] };
  const RECIEN_VINCULADO = { ...ANDRES, recien_vinculado: true };

  /**
   * El mensaje se atiende igual que «90000002» escrito solo con números: mismo
   * documento, mismo texto guardado y mismas respuestas, con el chat vinculado o sin vincular.
   */
  function seAtiendeComoDocumento(texto) {
    assert.deepEqual(
      interpretar(texto),
      { ruta: "atender", chat_id: CHAT, tipo: "documento", texto: TEXTO_DE_VINCULACION, intencion: null, documento: "90000002", cita: null, problemas: [] },
      texto,
    );
    assert.equal(redactar(texto, SIN_DUENO).respuesta, NO_VINCULADO + PIE, texto);
    assert.equal(redactar(texto, ANDRES).respuesta, YA_VINCULADO + PIE, texto);
    assert.match(redactar(texto, RECIEN_VINCULADO).respuesta, /^Hola, Andrés López\. Este chat quedó vinculado a su registro en la clínica\.\n/, texto);
    for (const dueno of [SIN_DUENO, RECIEN_VINCULADO, ANDRES]) {
      assert.deepEqual(redactar(texto, dueno), redactar("90000002", dueno), texto);
    }
  }

  /** El mensaje sigue siendo un texto para el personal, guardado como se escribió. */
  function seGuardaComoSeEscribio(texto) {
    assert.deepEqual(
      interpretar(texto),
      { ruta: "atender", chat_id: CHAT, tipo: "otro", texto, intencion: null, documento: null, cita: null, problemas: [] },
      texto,
    );
    assert.equal(redactar(texto, ANDRES).respuesta, RESPONDE_EL_PERSONAL + PIE, texto);
    assert.equal(redactar(texto, SIN_DUENO).respuesta, PEDIR_DOCUMENTO + PIE, texto);
  }

  const FORMAS = {
    "con puntos": "90.000.002",
    "con espacios": "9000 0002",
    "con su etiqueta": "CC 90000002",
    "dentro de una frase corta": "Mi cédula es 90000002",
  };
  for (const [forma, texto] of Object.entries(FORMAS)) {
    test(`un documento ${forma} (${texto}) se atiende igual que escrito solo con números, y no queda en el texto de la solicitud`, () => {
      seAtiendeComoDocumento(texto);
    });
  }

  test("vale cualquier separador y cualquier etiqueta de la regla, en mayúsculas o minúsculas", () => {
    const textos = [
      "90-000-002",
      "C.C. 90.000.002",
      "cc: 90000002",
      "Documento No. 90000002",
      "Cédula nro. 90000002",
      "El número de mi cedula es 90000002",
      "MI NUMERO DE IDENTIFICACIÓN ES: 90000002",
      "doc #90000002",
      "identificacion 90 000 002",
    ];
    for (const texto of textos) {
      seAtiendeComoDocumento(texto);
    }
  });

  test("los dígitos se cuentan sin los separadores, de 5 a 15, y antes del número solo valen las etiquetas", () => {
    assert.equal(interpretar("12-345").documento, "12345");
    assert.equal(interpretar("123.456.789.012.345").documento, "123456789012345");
    // Cuatro dígitos, dieciséis, una palabra que no es etiqueta, dos etiquetas pegadas y dos números.
    for (const texto of ["1.234", "1234 5678 9012 3456", "Tel 90000002", "Miel 90000002", "90000002 y 90000003"]) {
      seGuardaComoSeEscribio(texto);
    }
  });

  test("«/cita Luna 2026-12-21 10:00 Control» sigue siendo el comando de la cita, aunque traiga números", () => {
    const texto = "/cita Luna 2026-12-21 10:00 Control";
    const carolina = { dueno_id: "1", nombre: "Carolina Díaz", recien_vinculado: false, mascotas: [{ id_mascota: "M-001", nombre: "Luna" }] };
    assert.deepEqual(interpretar(texto), {
      ruta: "atender",
      chat_id: CHAT,
      tipo: "cita",
      texto,
      intencion: "agendar_cita",
      documento: null,
      cita: { mascota: "Luna", fecha: "2026-12-21", hora: "10:00", motivo: "Control" },
      problemas: [],
    });
    assert.deepEqual(redactar(texto, carolina), {
      chat_id: CHAT,
      respuesta: null,
      agendar: true,
      radicado: RADICADO,
      cita: { id_mascota: "M-001", mascota: "Luna", fecha: "2026-12-21", hora: "10:00", motivo: "Control" },
    });
    assert.equal(redactar(texto, SIN_DUENO).respuesta, PEDIR_DOCUMENTO + PIE);
  });

  for (const texto of ["Llamar al 3001234567", "Tengo 2 perros y 15000 pesos"]) {
    test(`«${texto}» sigue siendo un texto para el personal y se guarda como se escribió`, () => {
      seGuardaComoSeEscribio(texto);
    });
  }
});

describe("confirmar la cita", () => {
  const pedido = redactar("/cita rocky 2027-01-18 10:00 Control general", PAULA);

  test("la confirmación trae el radicado, la cita, la mascota, la fecha, la hora y el veterinario", () => {
    assert.deepEqual(confirmarCita(pedido, { radicado: RADICADO, id_cita: "C-0040", veterinario: "Dra. Lucía Benítez" }), {
      chat_id: CHAT,
      respuesta:
        "Su cita quedó agendada.\n\n" +
        "Número de radicado: SOL-0042\n" +
        "Cita: C-0040\n" +
        "Mascota: Rocky (M-003)\n" +
        "Fecha: 2027-01-18\n" +
        "Hora: 10:00\n" +
        "Veterinario: Dra. Lucía Benítez",
    });
  });

  test("si la base no devuelve la cita, no se confirma nada", () => {
    assert.throws(() => confirmarCita(pedido, { success: true }), /no devolvió la cita/);
  });
});

describe("explicar el rechazo", () => {
  const pedido = redactar("/cita Rocky 2027-01-17 10:00 Control general", PAULA);
  /** Lo que entrega la salida de error del nodo de Postgres en n8n 2.4.6. */
  const fallo = (message) => ({ message, error: { name: "NodeOperationError", description: "Failed query: select ..." } });

  test("la lista de rechazos es la de agendar_cita en datos/esquema.sql", () => {
    const esquema = readFileSync(RUTA_ESQUEMA, "utf8");
    const funcion = /create function agendar_cita\([\s\S]*?\n\$\$;/.exec(esquema)[0];
    const enLaBase = [...funcion.matchAll(/raise exception '([^']+)'/g)].map((parte) => parte[1]);
    assert.equal(enLaBase.length, 8);
    assert.deepEqual(RECHAZOS_DE_AGENDAR_CITA, enLaBase);
  });

  test("una regla que rechaza la base se responde con el mensaje de la base, tal cual, y el radicado", () => {
    const mensajes = [
      "La mascota M-999 no existe.",
      "La fecha 2026-12-09 ya pasó. Elija una fecha de hoy en adelante.",
      "La hora 10:00 de hoy ya pasó. Elija una hora posterior u otra fecha.",
      "El 2027-01-17 es domingo y la clínica no atiende. Elija un día de lunes a sábado.",
      "La hora 18:00 está fuera del horario de atención. La primera cita es a las 08:00 y la última a las 17:30.",
      "La hora 10:15 no es válida. Las citas duran 30 minutos y empiezan en punto o a la media hora, por ejemplo 10:00 o 10:30.",
      "La mascota M-003 ya tiene una cita el 2027-01-18 a las 10:00.",
      "No hay veterinario disponible el 2027-01-18 a las 10:00. Consulte la disponibilidad y elija otro horario.",
    ];
    for (const mensaje of mensajes) {
      assert.deepEqual(explicarRechazo(pedido, fallo(mensaje)), {
        chat_id: CHAT,
        respuesta: `${mensaje}\n\nSu solicitud quedó registrada sin cita.\nNúmero de radicado: SOL-0042`,
      });
    }
  });

  test("cualquier otro fallo se responde con una disculpa, sin detalles técnicos", () => {
    const tecnicos = [
      'new row for relation "citas" violates check constraint "citas_canal_valido"',
      'duplicate key value violates unique constraint "citas_sin_doble_reserva"',
      "Connection refused",
      'password authentication failed for user "postgres"',
      "La mascota M-003 no existe. ERROR: relation \"citas\" does not exist",
      undefined,
    ];
    for (const mensaje of tecnicos) {
      const { respuesta } = explicarRechazo(pedido, fallo(mensaje));
      assert.equal(respuesta, `${DISCULPA}\n\nNúmero de radicado: SOL-0042`);
    }
    // El fallo de un nodo Code llega con otra forma y tampoco se muestra.
    assert.equal(explicarRechazo(pedido, { error: "x is not defined [line 3]" }).respuesta, `${DISCULPA}\n\nNúmero de radicado: SOL-0042`);
  });
});

describe("disculparse", () => {
  test("un fallo inesperado se responde con una disculpa genérica, solo en un chat privado", () => {
    assert.deepEqual(disculparse(actualizacion(CHAT, "hola")), {
      chat_id: CHAT,
      respuesta: "Lo sentimos, no pudimos procesar su mensaje en este momento. Intente de nuevo en unos minutos o comuníquese con la clínica.",
    });
    assert.equal(disculparse(actualizacion(CHAT, "hola", "group")), null);
    assert.equal(disculparse({}), null);
  });
});
