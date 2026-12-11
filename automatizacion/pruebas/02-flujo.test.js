// La forma de los archivos de los flujos: nodos, conexiones, salidas de error,
// credenciales, parámetros de las consultas, código incrustado y lo que define
// al agente.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, test } from "node:test";

import { confirmarCita } from "../codigo/confirmar-cita.js";
import { decidirAtencion } from "../codigo/decidir-atencion.js";
import { disculparse } from "../codigo/disculparse.js";
import { explicarRechazo } from "../codigo/explicar-rechazo.js";
import { interpretarMensaje } from "../codigo/interpretar-mensaje.js";
import { avisosParaElPersonal } from "../codigo/preparar-avisos.js";
import { prepararConsulta } from "../codigo/preparar-consulta.js";
import { respuestaDeLaDecision } from "../codigo/preparar-respuesta.js";
import { redactarRespuesta } from "../codigo/redactar-respuesta.js";
import {
  FLUJOS, FUENTES, FUENTES_DE_LA_BITACORA, FUENTES_DE_LOS_INDICADORES, FUENTES_DEL_AVISO_DE_VACUNA, FUENTES_DEL_RECORDATORIO_DE_CITA,
  comoArchivo, construir, consultasConNombre, fuenteDelNodo, modeloDelAgente, promptDelSistema,
} from "../construir.js";
import {
  HERRAMIENTAS, RUTA_AVISO_DE_VACUNA, RUTA_BITACORA, RUTA_INDICADORES, RUTA_RECORDATORIO_DE_CITA, TIPO,
  actualizacion, ejecutarCodigo, evaluar, leerFlujo, nodo, salidaDelAgente,
} from "./apoyo.js";

const { texto, flujo } = leerFlujo();
const nombres = flujo.nodes.map((candidato) => candidato.name);
const deTipo = (tipo) => flujo.nodes.filter((candidato) => candidato.type === tipo);
/** Nombres de los nodos a los que llega cada salida de un nodo: [[salida 0], [salida de error o segunda salida]]. */
const salidasDe = (nombre) => (flujo.connections[nombre]?.main ?? []).map((salida) => salida.map((destino) => destino.node));

const DISPARADOR = "Mensaje de Telegram";
const RESPONDER = "Responder";
const AGENTE = "Agente";
const MODELO = "Modelo Gemini";
const AVISAR = "Avisar al personal";
/** Los nodos que no están en el recorrido de los datos: le prestan al agente el modelo y las herramientas. */
const DEL_AGENTE = [MODELO, ...HERRAMIENTAS];
const leerArchivo = (ruta) => readFileSync(new URL(ruta, import.meta.url), "utf8");

describe("estructura del flujo", () => {
  test("los nodos son de los tipos y versiones que trae n8n 2.4.6", () => {
    const tipos = Object.fromEntries(flujo.nodes.map((candidato) => [candidato.name, `${candidato.type}@${candidato.typeVersion}`]));
    assert.deepEqual(tipos, {
      "Mensaje de Telegram": "n8n-nodes-base.telegramTrigger@1.2",
      "Interpretar el mensaje": "n8n-nodes-base.code@2",
      "¿Cómo se atiende?": "n8n-nodes-base.switch@3.2",
      "Identificar al dueño": "n8n-nodes-base.postgres@2.6",
      "Registrar la solicitud": "n8n-nodes-base.postgres@2.6",
      "Redactar la respuesta": "n8n-nodes-base.code@2",
      "¿Hay que agendar una cita?": "n8n-nodes-base.if@2.2",
      "Agendar la cita": "n8n-nodes-base.postgres@2.6",
      "Confirmar la cita": "n8n-nodes-base.code@2",
      "Explicar el rechazo": "n8n-nodes-base.code@2",
      "Disculparse": "n8n-nodes-base.code@2",
      "Responder": "n8n-nodes-base.telegram@1.2",
      // Fase 5: la regla de urgencia, el agente y lo que el flujo hace con su salida.
      "¿Quién atiende?": "n8n-nodes-base.switch@3.2",
      "Consultar el contexto": "n8n-nodes-base.postgres@2.6",
      "Preparar la consulta": "n8n-nodes-base.code@2",
      "Agente": "@n8n/n8n-nodes-langchain.agent@3.1",
      "Modelo Gemini": "@n8n/n8n-nodes-langchain.lmChatGoogleGemini@1",
      "consultar_disponibilidad": "n8n-nodes-base.postgresTool@2.6",
      "agendar_cita": "n8n-nodes-base.postgresTool@2.6",
      "consultar_preguntas_frecuentes": "n8n-nodes-base.postgresTool@2.6",
      "consultar_vacunas": "n8n-nodes-base.postgresTool@2.6",
      "escalar_a_persona": "n8n-nodes-base.postgresTool@2.6",
      "Decidir la atención": "n8n-nodes-base.code@2",
      "Registrar la decisión": "n8n-nodes-base.postgres@2.6",
      "Preparar la respuesta": "n8n-nodes-base.code@2",
      "Preparar los avisos": "n8n-nodes-base.code@2",
      "Avisar al personal": "n8n-nodes-base.telegram@1.2",
    });
    assert.equal(new Set(flujo.nodes.map((candidato) => candidato.id)).size, flujo.nodes.length, "cada nodo tiene su propio id");
  });

  test("el flujo empieza en el Telegram Trigger, que solo escucha mensajes", () => {
    const disparadores = flujo.nodes.filter((candidato) => /trigger$/i.test(candidato.type));
    assert.deepEqual(disparadores.map((candidato) => candidato.name), [DISPARADOR]);
    assert.equal(disparadores[0].type, TIPO.disparador);
    assert.deepEqual(disparadores[0].parameters.updates, ["message"]);

    const conEntrada = new Set(nombres.flatMap((nombre) => salidasDe(nombre).flat()));
    // El modelo y las herramientas no reciben datos del recorrido: se conectan al agente.
    assert.deepEqual(nombres.filter((nombre) => !conEntrada.has(nombre) && !DEL_AGENTE.includes(nombre)), [DISPARADOR], "es el único nodo al que no llega nada");
  });

  test("cada conexión sale de un nodo que existe y llega a un nodo que existe", () => {
    for (const [origen, { main = [], ...otras }] of Object.entries(flujo.connections)) {
      assert.ok(nombres.includes(origen), `sale de «${origen}», que no existe`);
      if (!DEL_AGENTE.includes(origen)) {
        assert.deepEqual(otras, {}, `«${origen}» solo tiene conexiones de datos`);
      }
      for (const destino of main.flat()) {
        assert.ok(nombres.includes(destino.node), `«${origen}» llega a «${destino.node}», que no existe`);
        assert.deepEqual({ type: destino.type, index: destino.index }, { type: "main", index: 0 });
      }
    }
  });

  test("el modelo y las cinco herramientas se conectan solo al agente, cada uno por su entrada", () => {
    const alAgente = (tipo) => ({ [tipo]: [[{ node: AGENTE, type: tipo, index: 0 }]] });
    assert.deepEqual(flujo.connections[MODELO], alAgente("ai_languageModel"));
    assert.deepEqual(deTipo(TIPO.herramienta).map((candidato) => candidato.name), HERRAMIENTAS);
    for (const herramienta of HERRAMIENTAS) {
      assert.deepEqual(flujo.connections[herramienta], alAgente("ai_tool"), herramienta);
    }
    assert.deepEqual(deTipo(TIPO.agente).map((candidato) => candidato.name), [AGENTE]);
    assert.deepEqual(deTipo(TIPO.modelo).map((candidato) => candidato.name), [MODELO]);
  });

  test("el recorrido es el documentado, y todo termina en «Responder» o sin respuesta", () => {
    const recorrido = Object.fromEntries(nombres.map((nombre) => [nombre, salidasDe(nombre)]));
    assert.deepEqual(recorrido, {
      "Mensaje de Telegram": [["Interpretar el mensaje"]],
      "Interpretar el mensaje": [["¿Cómo se atiende?"], ["Disculparse"]],
      // Salida «Atender» y salida «Solo responder». Lo demás no sale por ninguna.
      "¿Cómo se atiende?": [["Identificar al dueño"], ["Responder"]],
      "Identificar al dueño": [["Registrar la solicitud"], ["Disculparse"]],
      "Registrar la solicitud": [["¿Quién atiende?"], ["Disculparse"]],
      // Salida «Urgencia», salida «Agente» y salida «Respuesta fija».
      "¿Quién atiende?": [["Decidir la atención"], ["Consultar el contexto"], ["Redactar la respuesta"]],
      "Redactar la respuesta": [["¿Hay que agendar una cita?"], ["Disculparse"]],
      // Salida verdadera y salida falsa.
      "¿Hay que agendar una cita?": [["Agendar la cita"], ["Responder"]],
      "Agendar la cita": [["Confirmar la cita"], ["Explicar el rechazo"]],
      "Confirmar la cita": [["Responder"], ["Disculparse"]],
      "Explicar el rechazo": [["Responder"], ["Disculparse"]],
      "Disculparse": [["Responder"]],
      "Responder": [],
      "Consultar el contexto": [["Preparar la consulta"], ["Disculparse"]],
      "Preparar la consulta": [["Agente"], ["Disculparse"]],
      // Si el agente falla, su salida de error llega al mismo nodo, que escala la solicitud.
      "Agente": [["Decidir la atención"], ["Decidir la atención"]],
      "Modelo Gemini": [],
      "consultar_disponibilidad": [],
      "agendar_cita": [],
      "consultar_preguntas_frecuentes": [],
      "consultar_vacunas": [],
      "escalar_a_persona": [],
      "Decidir la atención": [["Registrar la decisión"], ["Disculparse"]],
      // Con la decisión ya guardada salen la respuesta y, aparte, los avisos al personal.
      "Registrar la decisión": [["Preparar la respuesta", "Preparar los avisos"], ["Disculparse"]],
      "Preparar la respuesta": [["Responder"], ["Disculparse"]],
      "Preparar los avisos": [["Avisar al personal"]],
      "Avisar al personal": [],
    });
  });

  test("las salidas de error están conectadas: un fallo de la base o del código termina en una respuesta", () => {
    const llegaAResponder = (nombre, vistos = new Set()) =>
      nombre === RESPONDER || (!vistos.has(nombre) && salidasDe(nombre).flat().some((siguiente) => llegaAResponder(siguiente, vistos.add(nombre))));

    // «Preparar los avisos» va aparte: está en la rama de los avisos, no en la de la respuesta.
    const conSalidaDeError = [...deTipo(TIPO.postgres), ...deTipo(TIPO.codigo), ...deTipo(TIPO.agente)].filter(
      (candidato) => !["Disculparse", "Preparar los avisos"].includes(candidato.name),
    );
    // Los siete de la fase 4, cinco de la fase 5 y el agente.
    assert.equal(conSalidaDeError.length, 13);
    for (const candidato of conSalidaDeError) {
      assert.equal(candidato.onError, "continueErrorOutput", `«${candidato.name}» sigue por su salida de error`);
      const [, error = []] = salidasDe(candidato.name);
      assert.equal(error.length, 1, `la salida de error de «${candidato.name}» está conectada`);
      assert.ok(llegaAResponder(error[0]), `el error de «${candidato.name}» termina en una respuesta`);
    }
    // El último recurso no puede fallar hacia sí mismo: si falla, la ejecución queda en error en n8n.
    assert.equal(nodo(flujo, "Disculparse").onError, undefined);
    assert.equal(nodo(flujo, RESPONDER).onError, undefined);
  });

  test("un fallo al avisar al personal no deja sin respuesta a quien escribió ni detiene el flujo", () => {
    // La respuesta y los avisos salen por ramas distintas del mismo nodo.
    assert.deepEqual(salidasDe("Registrar la decisión")[0], ["Preparar la respuesta", "Preparar los avisos"]);
    // Si «Preparar los avisos» falla, sigue por una salida de error que no llega a ninguna parte.
    assert.equal(nodo(flujo, "Preparar los avisos").onError, "continueErrorOutput");
    assert.deepEqual(salidasDe("Preparar los avisos"), [[AVISAR]]);
    // Si un aviso no se puede entregar, el nodo sigue con los demás.
    assert.equal(nodo(flujo, AVISAR).onError, "continueRegularOutput");
    assert.deepEqual(salidasDe(AVISAR), []);
    // Una herramienta que falla no interrumpe al agente: el fallo le llega como dato y el flujo escala.
    for (const herramienta of HERRAMIENTAS) {
      assert.equal(nodo(flujo, herramienta).onError, "continueRegularOutput", herramienta);
    }
  });

  test("la urgencia va a la regla y el texto libre de un dueño va al agente; lo demás conserva su respuesta fija", () => {
    const { rules, options } = nodo(flujo, "¿Quién atiende?").parameters;
    const mensajeDe = (contenido) => interpretarMensaje(actualizacion(700000001, contenido));
    const VINCULADO = { dueno_id: "3", nombre: "Paula Vélez", recien_vinculado: false, mascotas: [] };
    const SIN_VINCULAR = { dueno_id: null, nombre: null, recien_vinculado: null, mascotas: [] };
    /** La salida por la que sigue un mensaje: la de la primera regla que se cumple o, si ninguna, la de reserva. */
    const salida = (contenido, dueno) => {
      const salidas = { "Interpretar el mensaje": mensajeDe(contenido), "Identificar al dueño": dueno };
      const cumplida = rules.values.find((regla) => {
        const [condicion, ...resto] = regla.conditions.conditions;
        assert.deepEqual(resto, []);
        assert.equal(condicion.operator.operation, "equals");
        return evaluar(condicion.leftValue, { json: { radicado: "SOL-0042" }, salidas }) === condicion.rightValue;
      });
      return cumplida ? cumplida.outputKey : options.renameFallbackOutput;
    };
    assert.deepEqual(rules.values.map((regla) => regla.outputKey), ["Urgencia", "Agente"]);
    assert.deepEqual(options, { fallbackOutput: "extra", renameFallbackOutput: "Respuesta fija" });

    for (const dueno of [VINCULADO, SIN_VINCULAR]) {
      assert.equal(salida("Mi perro se comió un veneno para ratas", dueno), "Urgencia");
      assert.equal(salida("/cita Rocky 2027-01-18 10:00 Sangrado en la pata", dueno), "Urgencia");
      for (const fijo of ["/start", "/ayuda", "/cita Rocky 2027-01-18 10:00 Control general", "/cita Rocky", "90000003", "CC 90.000.003"]) {
        assert.equal(salida(fijo, dueno), "Respuesta fija", fijo);
      }
    }
    for (const libre of ["¿A qué hora abren los sábados?", "/horarios", "Llamar al 3001234567"]) {
      assert.equal(salida(libre, VINCULADO), "Agente", libre);
      // A un chat sin vincular se le sigue pidiendo el documento: el agente no lo atiende.
      assert.equal(salida(libre, SIN_VINCULAR), "Respuesta fija", libre);
    }
  });

  test("solo el texto de un chat privado llega a la base: lo demás se responde o se descarta antes", () => {
    const { rules, options } = nodo(flujo, "¿Cómo se atiende?").parameters;
    const reglas = rules.values.map((regla) => {
      const [condicion, ...resto] = regla.conditions.conditions;
      assert.deepEqual(resto, []);
      assert.deepEqual({ dato: condicion.leftValue, comparacion: condicion.operator.operation }, { dato: "={{ $json.ruta }}", comparacion: "equals" });
      return [condicion.rightValue, regla.outputKey];
    });
    assert.deepEqual(reglas, [["atender", "Atender"], ["responder", "Solo responder"]]);
    // Sin salida de reserva: la ruta «descartar» no continúa por ninguna parte.
    assert.equal(options.fallbackOutput, undefined);
  });

  test("la cita se agenda solo cuando «Redactar la respuesta» lo indica", () => {
    const { conditions } = nodo(flujo, "¿Hay que agendar una cita?").parameters;
    assert.equal(conditions.conditions.length, 1);
    assert.equal(conditions.conditions[0].leftValue, "={{ $json.agendar }}");
    assert.deepEqual(conditions.conditions[0].operator, { type: "boolean", operation: "true", singleValue: true });
  });

  test("«Responder» envía el texto al chat que escribió, en modo HTML y sin la firma de n8n", () => {
    assert.deepEqual(nodo(flujo, RESPONDER).parameters, {
      resource: "message",
      operation: "sendMessage",
      chatId: "={{ $json.chat_id }}",
      text: "={{ $json.respuesta }}",
      additionalFields: { appendAttribution: false, parse_mode: "HTML" },
    });
    // Desde la fase 5 hay un segundo nodo de Telegram, solo para los avisos al
    // personal: «Responder» sigue siendo el único que le escribe a quien envió el mensaje.
    assert.deepEqual(deTipo(TIPO.telegram).map((candidato) => candidato.name), [RESPONDER, AVISAR]);
    assert.deepEqual(nodo(flujo, AVISAR).parameters, nodo(flujo, RESPONDER).parameters, "los avisos se envían igual: texto en modo HTML, sin la firma de n8n");
    const llegan = (destino) => nombres.filter((nombre) => salidasDe(nombre).flat().includes(destino));
    assert.deepEqual(llegan(AVISAR), ["Preparar los avisos"]);
    assert.deepEqual(llegan("Preparar los avisos"), ["Registrar la decisión"], "los avisos salen solo después de guardar la decisión");
  });
});

describe("credenciales y secretos", () => {
  test("las credenciales se nombran, no se guardan: solo «Telegram account», «Supabase Patitas» y «Google Gemini(PaLM) Api account»", () => {
    const telegram = { telegramApi: { id: "1cMdaNx7DCiXJio0", name: "Telegram account" } };
    // El identificador de la credencial de Postgres y el de la del modelo son un marcador: n8n las enlaza por su nombre.
    const postgres = { postgres: { id: "pendiente-crear-en-n8n", name: "Supabase Patitas" } };
    const gemini = { googlePalmApi: { id: "pendiente-crear-en-n8n", name: "Google Gemini(PaLM) Api account" } };
    const usadas = Object.fromEntries(flujo.nodes.filter((candidato) => candidato.credentials).map((candidato) => [candidato.name, candidato.credentials]));
    assert.deepEqual(usadas, {
      "Mensaje de Telegram": telegram,
      "Identificar al dueño": postgres,
      "Registrar la solicitud": postgres,
      "Agendar la cita": postgres,
      "Responder": telegram,
      "Consultar el contexto": postgres,
      "Modelo Gemini": gemini,
      "consultar_disponibilidad": postgres,
      "agendar_cita": postgres,
      "consultar_preguntas_frecuentes": postgres,
      "consultar_vacunas": postgres,
      "escalar_a_persona": postgres,
      "Registrar la decisión": postgres,
      "Avisar al personal": telegram,
    });
  });

  test("el archivo no contiene tokens, claves, cadenas de conexión ni direcciones", () => {
    const prohibido = {
      "un token de bot de Telegram": /\d{6,}:[A-Za-z0-9_-]{30,}/,
      "una dirección o cadena de conexión": /[a-z][a-z0-9+.-]*:\/\/\S/i,
      "una clave": /passw|contrase|secret|token|api[_-]?key|bearer|eyJ[A-Za-z0-9_-]{10,}/i,
      "el servidor de la base": /supabase\.co|pooler|:5432|:6543/i,
    };
    for (const [que, forma] of Object.entries(prohibido)) {
      assert.doesNotMatch(texto, forma, `el flujo contiene ${que}`);
    }
  });

  test("el archivo no trae lo que n8n añade al exportar: ni su identificador ni los datos de la cuenta", () => {
    // Del identificador que n8n le da al flujo al importarlo sale el secreto con
    // que Telegram firma cada mensaje: por eso no puede estar en el repositorio.
    assert.deepEqual(Object.keys(flujo), ["name", "active", "nodes", "connections", "settings", "pinData"]);
    assert.equal(flujo.active, false);
    assert.deepEqual(flujo.pinData, {});
  });
});

describe("consultas a la base", () => {
  const consultas = deTipo(TIPO.postgres);
  const herramientas = deTipo(TIPO.herramienta);
  const sinComentarios = (sql) => sql.replace(/--.*$/gm, "");
  const comentarios = (sql) => [...sql.matchAll(/--.*$/gm)].join("\n");
  // Vale para cualquier propiedad y cualquier llamada: sirve para contar los parámetros sin datos reales.
  const comodin = new Proxy(function () {}, { get: () => comodin, apply: () => comodin });

  test("toda consulta recibe sus datos como parámetros numerados, nunca dentro del texto", () => {
    // Las tres de la fase 4, las dos de la fase 5 y las cinco herramientas del agente.
    assert.equal(consultas.length, 5);
    assert.equal(herramientas.length, 5);
    for (const { name, parameters } of [...consultas, ...herramientas]) {
      const { operation, query, options } = parameters;
      assert.equal(operation, "executeQuery", name);
      assert.doesNotMatch(query, /\{\{|\}\}|\$json|\$\(|\$fromAI/, `«${name}» no arma el SQL con expresiones`);
      assert.doesNotMatch(query, /;/, `«${name}» es una sola sentencia`);
      // n8n toma por un SELECT sin efectos la consulta que empieza con un comentario
      // y, si no devuelve filas, no entrega nada: el flujo se detendría sin responder.
      assert.match(query, /^(with|insert|select|update) /, `«${name}» empieza por la sentencia, no por un comentario`);

      // Los parámetros son una lista: n8n pasa cada valor tal cual, sin partirlo por las comas.
      assert.match(options.queryReplacement, /^=\{\{ \[[^]*\] \}\}$/, name);
      // Lo que escribe el modelo se sustituye por un texto cualquiera: aquí solo se cuentan los parámetros.
      const valores = evaluar(options.queryReplacement, { json: comodin, salidas: comodin, delModelo: new Proxy({}, { get: () => "x" }) });
      // Se ordenan como números: con diez parámetros, el orden de texto pondría el 10 después del 1.
      const usados = [...new Set([...sinComentarios(query).matchAll(/\$(\d+)/g)].map((parte) => Number(parte[1])))].sort((uno, otro) => uno - otro);
      assert.deepEqual(usados, valores.map((_, indice) => indice + 1), `«${name}» usa todos sus parámetros y ninguno más`);

      // n8n sustituye los parámetros en todo el texto: uno dentro de un
      // comentario o de un texto entre comillas dejaría entrar SQL ajeno.
      assert.doesNotMatch(comentarios(query), /\$\d/, `«${name}» no nombra parámetros en los comentarios`);
      assert.doesNotMatch(sinComentarios(query), /'[^']*\$\d[^']*'/, `«${name}» no pone parámetros entre comillas`);
    }
  });

  test("la cita se agenda solo con agendar_cita y por el canal telegram; el flujo no escribe en citas", () => {
    // Se buscan las llamadas a la función. «Registrar la decisión» también escribe
    // agendar_cita, pero como texto: es el valor de la intención de la solicitud.
    const conAgendar = consultas.filter(({ parameters }) => /\bagendar_cita\(/.test(sinComentarios(parameters.query)));
    assert.deepEqual(conAgendar.map((candidato) => candidato.name), ["Agendar la cita"]);
    assert.ok(
      conAgendar[0].parameters.query.includes("select * from agendar_cita($1, $2::date, $3::time, $4, 'telegram')"),
      "la llamada es la del contrato de la base",
    );
    for (const { name, parameters } of consultas) {
      assert.doesNotMatch(sinComentarios(parameters.query), /\b(insert\s+into|update|delete\s+from)\s+citas\b/i, name);
    }
  });

  test("el flujo no repite reglas de la clínica: ni domingos, ni horario, ni fechas pasadas", () => {
    // Tres nodos de la fase 5 leen de la base, sin decidir nada con ello: uno, la
    // fecha de la clínica y el nombre de cada día para el modelo; otro, los
    // horarios libres que calcula la función disponibilidad; el tercero, el
    // nombre del veterinario que la base ya le asignó a la cita, para confirmarla.
    const soloLeen = {
      "Consultar el contexto": /\bhoy\(\)|extract\(isodow from hoy\(\)( \+ n)?\)/g,
      "consultar_disponibilidad": /from disponibilidad\(p\.fecha\)/g,
      "Registrar la decisión": /join veterinarios v on v\.id = c\.veterinario_id/g,
    };
    const logica = flujo.nodes
      .map(({ name, parameters }) => `${parameters.jsCode ?? ""}\n${sinComentarios(parameters.query ?? "")}`.replace(soloLeen[name] ?? /$^/, ""))
      .join("\n");
    assert.doesNotMatch(logica, /isodow|getDay|new Date|Date\.now|hoy\(\)|ahora\(\)|disponibilidad\(|\bveterinarios\b/);
    // El agente tampoco agenda por su cuenta: reserva con la función que llama a agendar_cita.
    assert.match(nodo(flujo, "agendar_cita").parameters.query, /from agendar_cita_de_solicitud\(\$1::text, \$2::text, \$3::text, \$4::text, \$5::text\)/);
  });

  test("el radicado lo asigna la base: ni las consultas ni el código lo arman", () => {
    const { query } = nodo(flujo, "Registrar la solicitud").parameters;
    const [, columnas] = /insert into solicitudes \(([^)]*)\)/.exec(query);
    assert.deepEqual(columnas.split(",").map((columna) => columna.trim()), ["dueno_id", "canal", "texto", "intencion"]);
    assert.match(query, /values \(\$1::bigint, 'telegram', \$2::text, \$3::text\)\s+returning radicado$/);
    assert.doesNotMatch(texto, /SOL-|seq_solicitudes|formato_id/);
  });

  test("ninguna consulta lee el documento, el teléfono ni la dirección de un dueño", () => {
    for (const { name, parameters } of [...consultas, ...herramientas]) {
      const sql = sinComentarios(parameters.query);
      assert.doesNotMatch(sql, /telefono|direccion|select \*\s+from duenos|returning \*/i, name);
      // El documento solo aparece como condición para vincular el chat.
      assert.deepEqual([...sql.matchAll(/.*documento.*/g)].map(String).map((linea) => linea.trim()), name === "Identificar al dueño" ? ["where documento = $2::text"] : []);
    }
  });
});

describe("código incrustado", () => {
  const nodosDeCodigo = deTipo(TIPO.codigo);

  test("el código y las consultas del flujo son los de codigo/ y consultas/", () => {
    assert.deepEqual(Object.keys(FUENTES).sort(), [...nodosDeCodigo, ...deTipo(TIPO.postgres), ...deTipo(TIPO.herramienta)].map((candidato) => candidato.name).sort());
    for (const [nombre, ruta] of Object.entries(FUENTES)) {
      const { jsCode, query } = nodo(flujo, nombre).parameters;
      assert.equal(jsCode ?? query, fuenteDelNodo(ruta), `«${nombre}» no coincide con ${ruta}: ejecute «npm run construir»`);
    }
    assert.equal(comoArchivo(construir(flujo)), texto, "el archivo no es el que escribe «npm run construir»");
  });

  test("una exportación de n8n pasa a ser el archivo del repositorio: un solo flujo, inactivo, sin lo que añade n8n", () => {
    // n8n exporta una lista con el flujo dentro, con su identificador, fechas y datos
    // de la cuenta, y con el identificador real de cada credencial.
    const exportado = {
      updatedAt: "2026-12-10T15:00:00.000Z",
      createdAt: "2026-12-10T15:00:00.000Z",
      id: "identificadorDeN8",
      ...flujo,
      active: true,
      nodes: flujo.nodes.map((candidato) =>
        candidato.credentials?.postgres
          ? { ...candidato, credentials: { postgres: { id: "credencialRealN8", name: "Supabase Patitas" } } }
          : candidato.credentials?.googlePalmApi
            ? { ...candidato, credentials: { googlePalmApi: { id: "credencialRealN9", name: "Google Gemini(PaLM) Api account" } } }
            : candidato,
      ),
      versionId: "11111111-2222-4333-8444-555555555555",
      meta: { instanceId: "0123456789abcdef" },
      shared: [{ role: "workflow:owner", projectId: "proyectoDeN8n000" }],
    };
    assert.equal(comoArchivo(construir([exportado])), texto);
    assert.throws(() => construir([exportado, exportado]), /un solo flujo/);
    assert.throws(() => construir([]), /un solo flujo/);
  });

  test("el código de cada nodo va completo: sin módulos y solo nombra nodos que existen", () => {
    for (const { name, parameters } of nodosDeCodigo) {
      assert.deepEqual({ mode: parameters.mode, language: parameters.language }, { mode: "runOnceForAllItems", language: "javaScript" }, name);
      assert.doesNotMatch(parameters.jsCode, /^\s*(import|export)\b/m, `«${name}» no puede traer import ni export`);
      assert.doesNotMatch(parameters.jsCode, /\brequire\(|process\.|fetch\(/, `«${name}» no sale del flujo`);
      for (const [, citado] of parameters.jsCode.matchAll(/\$\("([^"]+)"\)/g)) {
        assert.ok(nombres.includes(citado), `«${name}» nombra el nodo «${citado}», que no existe`);
      }
    }
  });

  test("cada nodo Code, ejecutado como lo hace n8n, entrega lo mismo que su función", async () => {
    const mensaje = interpretarMensaje(actualizacion(700000001, "/cita rocky 2027-01-18 10:00 Control general"));
    const dueno = { dueno_id: "3", nombre: "Paula Vélez", recien_vinculado: false, mascotas: [{ id_mascota: "M-003", nombre: "Rocky" }] };
    const pedido = redactarRespuesta(mensaje, dueno, "SOL-0042");
    const fila = { radicado: "SOL-0042", id_cita: "C-0040", veterinario: "Dra. Lucía Benítez" };
    const fallo = { message: "El 2027-01-17 es domingo y la clínica no atiende. Elija un día de lunes a sábado.", error: {} };
    const salidas = {
      [DISPARADOR]: actualizacion(700000001, "hola"),
      "Interpretar el mensaje": mensaje,
      "Identificar al dueño": dueno,
      "Redactar la respuesta": pedido,
    };

    assert.equal(pedido.agendar, true);
    assert.deepEqual(await ejecutarCodigo(flujo, "Interpretar el mensaje", { entrada: actualizacion(700000001, mensaje.texto) }), [mensaje]);
    assert.deepEqual(await ejecutarCodigo(flujo, "Redactar la respuesta", { entrada: { radicado: "SOL-0042" }, salidas }), [pedido]);
    assert.deepEqual(await ejecutarCodigo(flujo, "Confirmar la cita", { entrada: fila, salidas }), [confirmarCita(pedido, fila)]);
    assert.deepEqual(await ejecutarCodigo(flujo, "Explicar el rechazo", { entrada: fallo, salidas }), [explicarRechazo(pedido, fallo)]);
    assert.deepEqual(await ejecutarCodigo(flujo, "Disculparse", { salidas }), [disculparse(salidas[DISPARADOR])]);
  });

  test("un nodo Code que no tiene lo que necesita falla, para que el flujo siga por su salida de error", async () => {
    // La base no devolvió el radicado.
    await assert.rejects(ejecutarCodigo(flujo, "Redactar la respuesta", { entrada: { success: true }, salidas: {} }), /no devolvió el radicado/);
    // «Disculparse» no responde en un chat que no es privado.
    assert.deepEqual(await ejecutarCodigo(flujo, "Disculparse", { salidas: { [DISPARADOR]: actualizacion(-100123, "hola", "group") } }), []);
  });

  test("los nodos Code de la fase 5, ejecutados como lo hace n8n, entregan lo mismo que su función", async () => {
    const mensaje = interpretarMensaje(actualizacion(700000001, "¿Cuánto cuesta la consulta?"));
    const dueno = { dueno_id: "3", nombre: "Paula Vélez", recien_vinculado: false, mascotas: [{ id_mascota: "M-003", nombre: "Rocky" }] };
    const contexto = { hoy: "2026-12-10", dia_de_la_semana: "jueves", proximos_dias: [{ fecha: "2026-12-11", dia: "viernes" }], dueno: "Paula Vélez", mascotas: [{ nombre: "Rocky", especie: "perro" }] };
    const agente = {
      output: JSON.stringify(salidaDelAgente({ escalar: true, motivo_escalamiento: "Pide hablar con una persona.", respuesta_usuario: "Con gusto le ayudamos." })),
      intermediateSteps: [{ action: { tool: "escalar_a_persona", toolInput: { motivo: "Pide hablar con una persona." } }, observation: '[{"resultado":"ok"}]' }],
    };
    const salidas = { "Interpretar el mensaje": mensaje, "Identificar al dueño": dueno, "Registrar la solicitud": { radicado: "SOL-0042" } };
    const decision = decidirAtencion({ mensaje, dueno, radicado: "SOL-0042", agente });
    const fila = { radicado: "SOL-0042", escalada: true, id_cita: null, id_bitacora: "7", personal: [800000001, 800000002] };

    assert.deepEqual(await ejecutarCodigo(flujo, "Preparar la consulta", { entrada: contexto, salidas }), [prepararConsulta(mensaje, contexto)]);
    assert.equal(decision.escalada, true);
    assert.deepEqual(await ejecutarCodigo(flujo, "Decidir la atención", { entrada: agente, salidas }), [decision]);
    const conDecision = { ...salidas, "Decidir la atención": decision };
    assert.deepEqual(await ejecutarCodigo(flujo, "Preparar la respuesta", { entrada: fila, salidas: conDecision }), [respuestaDeLaDecision(decision)]);
    assert.deepEqual(await ejecutarCodigo(flujo, "Preparar los avisos", { entrada: fila, salidas: conDecision }), avisosParaElPersonal(decision, fila));
    assert.equal(avisosParaElPersonal(decision, fila).length, 2);

    // Si la solicitud quedó con una cita, la fila la trae: la respuesta lleva su confirmación y el aviso la nombra.
    const conCita = { ...fila, id_cita: "C-0040", cita: { id_cita: "C-0040", mascota: "Rocky", id_mascota: "M-003", fecha: "2027-01-18", hora: "10:00", veterinario: "Dra. Lucía Benítez" } };
    const [respuesta] = await ejecutarCodigo(flujo, "Preparar la respuesta", { entrada: conCita, salidas: conDecision });
    assert.deepEqual(respuesta, respuestaDeLaDecision(decision, conCita));
    assert.ok(respuesta.respuesta.endsWith("\n\nSu cita quedó agendada.\n\nNúmero de radicado: SOL-0042\nCita: C-0040\nMascota: Rocky (M-003)\nFecha: 2027-01-18\nHora: 10:00\nVeterinario: Dra. Lucía Benítez"));
    const avisos = await ejecutarCodigo(flujo, "Preparar los avisos", { entrada: conCita, salidas: conDecision });
    assert.deepEqual(avisos, avisosParaElPersonal(decision, conCita));
    assert.match(avisos[0].respuesta, /^Solicitud escalada: SOL-0042\nCita agendada con este mensaje: C-0040 \(2027-01-18 10:00\)\nDueño: Paula Vélez\n/);

    // La urgencia llega a «Decidir la atención» sin pasar por el agente.
    const urgencia = interpretarMensaje(actualizacion(700000001, "Mi perro se comió un veneno para ratas"));
    assert.deepEqual(
      await ejecutarCodigo(flujo, "Decidir la atención", { entrada: { radicado: "SOL-0042" }, salidas: { ...salidas, "Interpretar el mensaje": urgencia } }),
      [decidirAtencion({ mensaje: urgencia, dueno, radicado: "SOL-0042", agente: { radicado: "SOL-0042" } })],
    );
    // Sin el radicado no decide nada: falla y el flujo sigue por su salida de error.
    await assert.rejects(
      ejecutarCodigo(flujo, "Decidir la atención", { entrada: agente, salidas: { ...salidas, "Registrar la solicitud": { success: true } } }),
      /no devolvió el radicado/,
    );
  });
});

describe("el agente", () => {
  const agente = nodo(flujo, AGENTE);
  const fuentesDelRepositorio = () =>
    ["../codigo", "../consultas"].flatMap((carpeta) => readdirSync(new URL(carpeta, import.meta.url)).map((archivo) => leerArchivo(`${carpeta}/${archivo}`)));

  test("recibe el texto que prepara el flujo y el prompt del sistema de agente/, con el esquema de la salida dentro", () => {
    const { options, ...parametros } = agente.parameters;
    assert.deepEqual(parametros, { promptType: "define", text: "={{ $json.entrada }}", hasOutputParser: false });
    // returnIntermediateSteps: el flujo anota en la bitácora las herramientas que de verdad se llamaron.
    assert.deepEqual({ ...options, systemMessage: "" }, { systemMessage: "", maxIterations: 6, returnIntermediateSteps: true, enableStreaming: false });
    assert.equal(options.systemMessage, promptDelSistema());

    const prompt = leerArchivo("../../agente/prompt-del-sistema.md").trim();
    const esquema = JSON.stringify(JSON.parse(leerArchivo("../../agente/esquema-salida.json")), null, 2);
    assert.equal(options.systemMessage, prompt.replace("[[ESQUEMA_DE_SALIDA]]", esquema));
    assert.ok(options.systemMessage.includes(esquema), "el esquema está dentro del prompt");
    // Lo último es el ejemplo de salida: con el esquema al final, un modelo liviano lo devolvió copiado.
    assert.ok(options.systemMessage.endsWith(prompt.split("\n").at(-1)), "el ejemplo de salida es lo último del prompt");
    // El prompt es texto fijo: no es una expresión de n8n ni cambia con cada mensaje.
    assert.doesNotMatch(options.systemMessage, /^=|\{\{|\$json/);
  });

  test("el prompt nombra las cinco herramientas y las reglas que el código también aplica", () => {
    const prompt = agente.parameters.options.systemMessage;
    for (const herramienta of HERRAMIENTAS) {
      assert.ok(prompt.includes(`\`${herramienta}\``), herramienta);
    }
    assert.match(prompt, /No diagnostica, no recomienda medicamentos y no indica dosis/);
    assert.match(prompt, /No entrega ni confirma datos de otros dueños/);
    assert.match(prompt, /No cancela citas/);
    assert.match(prompt, /menor que 0\.7/);
  });

  test("el identificador del modelo está escrito en un solo lugar: agente/configuracion.json", () => {
    const { modelo } = JSON.parse(leerArchivo("../../agente/configuracion.json"));
    assert.equal(modeloDelAgente(), modelo);
    assert.match(modelo, /^models\/gemini-/);
    assert.deepEqual(nodo(flujo, MODELO).parameters, { modelName: modelo, options: { temperature: 0.2 } });
    // Ni el código, ni las consultas, ni el script que arma el flujo, ni el prompt lo repiten.
    for (const fuente of [...fuentesDelRepositorio(), leerArchivo("../construir.js"), leerArchivo("../../agente/prompt-del-sistema.md")]) {
      assert.doesNotMatch(fuente, /gemini-\d/);
    }
  });

  test("las herramientas se llaman como en el diseño y se describen con sus palabras", () => {
    const descripciones = {
      consultar_disponibilidad: "Horarios libres de una fecha",
      agendar_cita: "Reserva una cita para una mascota del dueño que escribe",
      consultar_preguntas_frecuentes: "Busca horarios, precios y preparación para cirugía",
      consultar_vacunas: "Vacunas aplicadas y próximas de las mascotas del dueño que escribe",
      escalar_a_persona: "Avisa al personal y marca la solicitud como escalada",
    };
    assert.deepEqual(Object.keys(descripciones), HERRAMIENTAS);
    for (const [herramienta, descripcion] of Object.entries(descripciones)) {
      const { descriptionType, toolDescription } = nodo(flujo, herramienta).parameters;
      assert.equal(descriptionType, "manual", herramienta);
      assert.ok(toolDescription.startsWith(descripcion), `${herramienta}: ${toolDescription}`);
    }
  });

  test("el modelo solo elige los datos de su mensaje: el dueño y la solicitud los fija el flujo", () => {
    const RADICADO = "$('Registrar la solicitud').first().json.radicado";
    const DUENO = "$('Identificar al dueño').first().json.dueno_id";
    const esperado = {
      consultar_disponibilidad: { delFlujo: [], delModelo: ["fecha"] },
      agendar_cita: { delFlujo: [RADICADO], delModelo: ["mascota", "fecha", "hora", "motivo"] },
      consultar_preguntas_frecuentes: { delFlujo: [], delModelo: ["tema"] },
      consultar_vacunas: { delFlujo: [DUENO], delModelo: ["mascota"] },
      escalar_a_persona: { delFlujo: [RADICADO], delModelo: ["motivo"] },
    };
    for (const [herramienta, { delFlujo, delModelo }] of Object.entries(esperado)) {
      const { queryReplacement } = nodo(flujo, herramienta).parameters.options;
      const [, lista] = /^=\{\{ \[(.*)\] \}\}$/s.exec(queryReplacement);
      // Cada dato del modelo llega como texto, también si el modelo no lo envía o envía otra cosa.
      const pedidos = [...lista.matchAll(/String\(\$fromAI\('(\w+)', '[^']+', 'string'\) \?\? ''\)/g)];
      assert.deepEqual(pedidos.map(([, clave]) => clave), delModelo, herramienta);
      const resto = pedidos.reduce((queda, [pedido]) => queda.replace(pedido, ""), lista);
      assert.deepEqual(resto.split(",").map((parte) => parte.trim()).filter(Boolean), delFlujo, `${herramienta}: lo demás viene de nodos del flujo`);
      // En el agente 3.1 el modelo puede sobrescribir «$json» de una herramienta: por eso no se usa.
      assert.doesNotMatch(queryReplacement, /\$json|\$input/, herramienta);

      // Lo que escriba el modelo no cambia ni el dueño ni la solicitud.
      const salidas = { "Registrar la solicitud": { radicado: "SOL-0042" }, "Identificar al dueño": { dueno_id: "3" } };
      const intruso = { dueno_id: "99", radicado: "SOL-9999", fecha: "2027-01-18", hora: "10:00", mascota: "Rocky", motivo: "Control", tema: "precios" };
      const valores = evaluar(queryReplacement, { json: intruso, salidas, delModelo: intruso });
      assert.deepEqual(valores.slice(0, delFlujo.length), delFlujo.map((origen) => (origen === RADICADO ? "SOL-0042" : "3")), herramienta);
      assert.deepEqual(valores.slice(delFlujo.length), delModelo.map((clave) => intruso[clave]), herramienta);
      // Un dato que falta o que no es texto queda como texto, y la consulta lo trata como dato.
      const raros = evaluar(queryReplacement, { json: {}, salidas, delModelo: { fecha: { raro: [1, 2] }, hora: 10, motivo: null } });
      assert.ok(raros.slice(delFlujo.length).every((valor) => typeof valor === "string"), herramienta);
    }
  });

  test("lo que decide el flujo se guarda con los datos de «Decidir la atención», la salida como texto JSON", () => {
    const { queryReplacement } = nodo(flujo, "Registrar la decisión").parameters.options;
    const decision = decidirAtencion({
      mensaje: interpretarMensaje(actualizacion(700000001, "Mi perro se comió un veneno para ratas")),
      dueno: { dueno_id: "3", nombre: "Paula Vélez" },
      radicado: "SOL-0042",
      agente: {},
    });
    assert.deepEqual(evaluar(queryReplacement, { json: decision }), [
      "SOL-0042", "urgencia", "alta", true, true, JSON.stringify(decision.salida), null, decision.motivo_escalamiento, decision.modelo, true,
    ]);
    assert.equal(nodo(flujo, "Consultar el contexto").parameters.options.queryReplacement, "={{ [$('Identificar al dueño').first().json.dueno_id] }}");
  });
});

describe("el flujo de la bitácora", () => {
  const { texto: textoDeLaBitacora, flujo: bitacora } = leerFlujo(RUTA_BITACORA);

  test("se ejecuta a mano y hace una sola consulta, con la credencial de la base y ninguna otra", () => {
    assert.deepEqual(
      bitacora.nodes.map((candidato) => [candidato.name, `${candidato.type}@${candidato.typeVersion}`, candidato.credentials ?? null]),
      [
        ["Ver la bitácora", "n8n-nodes-base.manualTrigger@1", null],
        ["Últimas decisiones", "n8n-nodes-base.postgres@2.6", { postgres: { id: "pendiente-crear-en-n8n", name: "Supabase Patitas" } }],
      ],
    );
    assert.deepEqual(bitacora.connections, { "Ver la bitácora": { main: [[{ node: "Últimas decisiones", type: "main", index: 0 }]] } });
    assert.deepEqual(Object.keys(bitacora), ["name", "active", "nodes", "connections", "settings", "pinData"]);
    assert.equal(bitacora.active, false);
    assert.notEqual(bitacora.name, flujo.name);
  });

  test("su consulta es la de consultas/ y el archivo es el que escribe «npm run construir»", () => {
    const { query, operation } = nodo(bitacora, "Últimas decisiones").parameters;
    assert.equal(operation, "executeQuery");
    assert.deepEqual(Object.keys(FUENTES_DE_LA_BITACORA), ["Últimas decisiones"]);
    assert.equal(query, fuenteDelNodo(FUENTES_DE_LA_BITACORA["Últimas decisiones"]));
    assert.equal(comoArchivo(construir(bitacora, FLUJOS[1])), textoDeLaBitacora);
    assert.deepEqual(FLUJOS.map((descripcion) => descripcion.nombre), [
      "flujos/solicitudes.json", "flujos/bitacora.json", "flujos/recordatorio-de-cita.json", "flujos/aviso-de-vacuna.json", "flujos/indicadores.json",
    ]);
  });

  test("lee la bitácora con su solicitud y, del dueño, solo el nombre; no trae secretos ni direcciones", () => {
    const { query } = nodo(bitacora, "Últimas decisiones").parameters;
    assert.match(query, /^select /);
    assert.match(query, /from bitacora_agente b\s+join solicitudes s on s\.radicado = b\.radicado\s+left join duenos d on d\.id = s\.dueno_id/);
    assert.doesNotMatch(query, /telefono|direccion|documento|telegram_chat_id|select \*|;|\$\d/i);
    assert.match(query, /order by b\.id desc\s+limit 20$/);
    assert.doesNotMatch(textoDeLaBitacora, /passw|contrase|secret|token|api[_-]?key|bearer|[a-z][a-z0-9+.-]*:\/\/\S|supabase\.co/i);
  });
});

describe("los flujos de recordatorios y el de indicadores", () => {
  const cita = leerFlujo(RUTA_RECORDATORIO_DE_CITA);
  const vacuna = leerFlujo(RUTA_AVISO_DE_VACUNA);
  const indicadores = leerFlujo(RUTA_INDICADORES);
  const tipos = ({ flujo: leido }) => Object.fromEntries(leido.nodes.map((candidato) => [candidato.name, `${candidato.type}@${candidato.typeVersion}`]));
  /** Nombres de los nodos a los que llega cada salida de un nodo. */
  const destinos = ({ flujo: leido }, nombre) => (leido.connections[nombre]?.main ?? []).map((salida) => salida.map((destino) => destino.node));
  const POSTGRES = { postgres: { id: "pendiente-crear-en-n8n", name: "Supabase Patitas" } };
  const TELEGRAM = { telegramApi: { id: "1cMdaNx7DCiXJio0", name: "Telegram account" } };

  test("cada uno tiene su nombre y sus nodos son de los tipos y versiones que trae n8n 2.4.6", () => {
    assert.deepEqual([cita, vacuna, indicadores].map(({ flujo: leido }) => leido.name), [
      "Clínica Patitas · Recordatorio de cita", "Clínica Patitas · Aviso de vacuna", "Clínica Patitas · Indicadores",
    ]);
    assert.deepEqual(tipos(cita), {
      "Cada hora": "n8n-nodes-base.scheduleTrigger@1.3",
      "Ejecutar a mano": "n8n-nodes-base.manualTrigger@1",
      "Registrar los recordatorios": "n8n-nodes-base.postgres@2.6",
      "Redactar los recordatorios": "n8n-nodes-base.code@2",
      "Enviar el recordatorio": "n8n-nodes-base.telegram@1.2",
      "Marcar como enviado": "n8n-nodes-base.postgres@2.6",
    });
    assert.deepEqual(tipos(vacuna), {
      "Cada día a las 8": "n8n-nodes-base.scheduleTrigger@1.3",
      "Ejecutar a mano": "n8n-nodes-base.manualTrigger@1",
      "Registrar los avisos": "n8n-nodes-base.postgres@2.6",
      "Redactar los avisos": "n8n-nodes-base.code@2",
      "Enviar el aviso": "n8n-nodes-base.telegram@1.2",
      "Marcar como enviado": "n8n-nodes-base.postgres@2.6",
    });
    assert.deepEqual(tipos(indicadores), {
      "Pedir el reporte": "n8n-nodes-base.webhook@2.1",
      "Hora de la clínica": "n8n-nodes-base.postgres@2.6",
      "Citas por semana": "n8n-nodes-base.postgres@2.6",
      "Porcentaje de inasistencia": "n8n-nodes-base.postgres@2.6",
      "Vacunas al día y vencidas": "n8n-nodes-base.postgres@2.6",
      "Recordatorios enviados": "n8n-nodes-base.postgres@2.6",
      "Armar la página": "n8n-nodes-base.code@2",
      "Responder con la página": "n8n-nodes-base.respondToWebhook@1.5",
    });
  });

  test("el recordatorio de cita corre cada hora y el aviso de vacuna, cada día a las 8:00 de la clínica; los dos se pueden ejecutar a mano", () => {
    assert.deepEqual(nodo(cita.flujo, "Cada hora").parameters, { rule: { interval: [{ field: "hours", hoursInterval: 1, triggerAtMinute: 0 }] } });
    assert.deepEqual(nodo(vacuna.flujo, "Cada día a las 8").parameters, { rule: { interval: [{ field: "days", daysInterval: 1, triggerAtHour: 8, triggerAtMinute: 0 }] } });
    // La hora del disparador es la de la clínica, sin depender de la zona horaria del n8n que importe el flujo.
    assert.deepEqual(vacuna.flujo.settings, { executionOrder: "v1", timezone: "America/Bogota" });
    for (const [leido, programado, primero] of [[cita, "Cada hora", "Registrar los recordatorios"], [vacuna, "Cada día a las 8", "Registrar los avisos"]]) {
      assert.deepEqual(destinos(leido, programado), [[primero]]);
      assert.deepEqual(destinos(leido, "Ejecutar a mano"), [[primero]], "a mano hace lo mismo que el disparador programado");
    }
  });

  test("el recordatorio se registra sin repetirse y se marca como enviado solo si Telegram aceptó el mensaje", () => {
    for (const [leido, registrar, redactar, enviar, clave] of [
      [cita, "Registrar los recordatorios", "Redactar los recordatorios", "Enviar el recordatorio", "(id_cita, tipo)"],
      [vacuna, "Registrar los avisos", "Redactar los avisos", "Enviar el aviso", "(id_mascota, vacuna, fecha_objetivo, tipo)"],
    ]) {
      const { query } = nodo(leido.flujo, registrar).parameters;
      assert.ok(query.includes(`on conflict ${clave} do nothing`), `«${registrar}» se apoya en la clave única de la tabla`);
      assert.match(query, /enviado_en is null/, `«${registrar}» devuelve los que faltan por enviar`);
      assert.doesNotMatch(query, /;|\$\d|\bnow\(\)|current_date|current_timestamp/, `«${registrar}» es una sola sentencia y usa el reloj de la clínica`);
      assert.deepEqual(destinos(leido, registrar), [[redactar]]);
      assert.deepEqual(destinos(leido, redactar), [[enviar]]);

      // El nodo de Telegram separa lo que falló: solo su primera salida llega a «Marcar como enviado».
      const telegram = nodo(leido.flujo, enviar);
      assert.equal(telegram.onError, "continueErrorOutput");
      assert.deepEqual(destinos(leido, enviar), [["Marcar como enviado"], []]);
      assert.deepEqual(
        { chatId: telegram.parameters.chatId, text: telegram.parameters.text, additionalFields: telegram.parameters.additionalFields },
        { chatId: "={{ $json.chat_id }}", text: "={{ $json.respuesta }}", additionalFields: { appendAttribution: false, parse_mode: "HTML" } },
      );

      const marcar = nodo(leido.flujo, "Marcar como enviado").parameters;
      assert.match(marcar.query, /^update recordatorios\s+set enviado_en = now\(\)\s+where id = \$1::bigint\s+and enviado_en is null/);
      assert.equal(marcar.options.queryReplacement, `={{ [$('${redactar}').item.json.id_recordatorio] }}`);
      assert.deepEqual(destinos(leido, "Marcar como enviado"), []);
    }
  });

  test("el reporte atiende GET en la ruta «indicadores» y responde HTML; sus cuatro consultas son las de datos/indicadores.sql", () => {
    const { httpMethod, path, responseMode } = nodo(indicadores.flujo, "Pedir el reporte").parameters;
    assert.deepEqual({ httpMethod, path, responseMode }, { httpMethod: "GET", path: "indicadores", responseMode: "responseNode" });
    assert.deepEqual(nodo(indicadores.flujo, "Responder con la página").parameters, {
      respondWith: "text",
      responseBody: "={{ $json.html }}",
      options: { responseCode: 200, responseHeaders: { entries: [{ name: "Content-Type", value: "text/html; charset=utf-8" }] } },
    });

    const delArchivo = consultasConNombre("../datos/indicadores.sql");
    assert.deepEqual(Object.keys(delArchivo), ["citas_por_semana", "porcentaje_de_inasistencia", "vacunas_al_dia_y_vencidas", "recordatorios_enviados"]);
    const nodoDe = {
      citas_por_semana: "Citas por semana",
      porcentaje_de_inasistencia: "Porcentaje de inasistencia",
      vacunas_al_dia_y_vencidas: "Vacunas al día y vencidas",
      recordatorios_enviados: "Recordatorios enviados",
    };
    for (const [nombre, consulta] of Object.entries(delArchivo)) {
      const leido = nodo(indicadores.flujo, nodoDe[nombre]);
      assert.equal(leido.parameters.query, consulta, `«${nodoDe[nombre]}» lleva la consulta del archivo, sin cambios`);
      assert.match(consulta, /^select /, "empieza por la sentencia y solo lee");
      assert.doesNotMatch(consulta, /--|;|\$\d|\b(insert|update|delete)\b/i);
      // Ninguna consulta lee la tabla de dueños ni el nombre de una mascota: solo cuentan.
      assert.doesNotMatch(consulta, /duenos|telefono|direccion|documento|\bnombre\b/i, nombre);
      // Se ejecuta una vez aunque el nodo anterior entregue varias filas, y sigue aunque no devuelva ninguna.
      assert.deepEqual({ executeOnce: leido.executeOnce, alwaysOutputData: leido.alwaysOutputData }, { executeOnce: true, alwaysOutputData: true }, nodoDe[nombre]);
    }
    // Los nodos van en fila: cada consulta se hace una vez y la página se arma al final.
    const orden = ["Pedir el reporte", "Hora de la clínica", ...Object.values(nodoDe), "Armar la página", "Responder con la página"];
    orden.slice(0, -1).forEach((nombre, indice) => assert.deepEqual(destinos(indicadores, nombre), [[orden[indice + 1]]], nombre));
  });

  test("los tres archivos son los que escribe «npm run construir»: sin secretos y con las credenciales solo por su nombre", () => {
    const descritos = [[cita, FUENTES_DEL_RECORDATORIO_DE_CITA, 2], [vacuna, FUENTES_DEL_AVISO_DE_VACUNA, 3], [indicadores, FUENTES_DE_LOS_INDICADORES, 4]];
    for (const [{ texto: escrito, flujo: leido }, fuentes, posicion] of descritos) {
      assert.equal(FLUJOS[posicion].fuentes, fuentes);
      assert.equal(comoArchivo(construir(leido, FLUJOS[posicion])), escrito, `${FLUJOS[posicion].nombre} no es el que escribe «npm run construir»`);
      for (const [nombre, ruta] of Object.entries(fuentes)) {
        const { jsCode, query } = nodo(leido, nombre).parameters;
        assert.equal(jsCode ?? query, fuenteDelNodo(ruta), `«${nombre}» no coincide con ${ruta}`);
      }
      assert.deepEqual(Object.keys(leido), ["name", "active", "nodes", "connections", "settings", "pinData"]);
      assert.equal(leido.active, false);
      assert.equal(new Set(leido.nodes.map((candidato) => candidato.id)).size, leido.nodes.length, "cada nodo tiene su propio id");
      for (const candidato of leido.nodes) {
        const esperada = { [TIPO.postgres]: POSTGRES, [TIPO.telegram]: TELEGRAM }[candidato.type];
        assert.deepEqual(candidato.credentials, esperada, `${leido.name} · ${candidato.name}`);
      }
      assert.doesNotMatch(escrito, /passw|contrase|secret|token|api[_-]?key|bearer|[a-z][a-z0-9+.-]*:\/\/\S|supabase\.co|:5432|:6543|\d{6,}:[A-Za-z0-9_-]{30,}/i, leido.name);
    }
  });

  test("la hora y las fechas salen de la base: el código de los tres flujos no usa el reloj de n8n ni fechas de JavaScript", () => {
    for (const { flujo: leido } of [cita, vacuna, indicadores]) {
      for (const candidato of leido.nodes) {
        const expresiones = JSON.stringify({ ...candidato.parameters, jsCode: undefined, query: undefined });
        assert.doesNotMatch(`${candidato.parameters.jsCode ?? ""}\n${expresiones}`, /new Date|Date\.now|\$now|\$today|DateTime|toLocale/, `${leido.name} · ${candidato.name}`);
      }
    }
    // En las consultas, «hoy» y «ahora» son siempre las funciones de la clínica.
    for (const [leido, nombre, reloj] of [[cita, "Registrar los recordatorios", /\bahora\(\)/], [vacuna, "Registrar los avisos", /\bhoy\(\)/], [indicadores, "Hora de la clínica", /\bahora\(\)/]]) {
      assert.match(nodo(leido.flujo, nombre).parameters.query, reloj, nombre);
    }
  });
});
