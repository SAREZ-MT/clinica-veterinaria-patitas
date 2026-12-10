// La forma del archivo del flujo: nodos, conexiones, salidas de error,
// credenciales, parámetros de las consultas y código incrustado.

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { confirmarCita } from "../codigo/confirmar-cita.js";
import { disculparse } from "../codigo/disculparse.js";
import { explicarRechazo } from "../codigo/explicar-rechazo.js";
import { interpretarMensaje } from "../codigo/interpretar-mensaje.js";
import { redactarRespuesta } from "../codigo/redactar-respuesta.js";
import { FUENTES, comoArchivo, construir, fuenteDelNodo } from "../construir.js";
import { TIPO, actualizacion, ejecutarCodigo, evaluar, leerFlujo, nodo } from "./apoyo.js";

const { texto, flujo } = leerFlujo();
const nombres = flujo.nodes.map((candidato) => candidato.name);
const deTipo = (tipo) => flujo.nodes.filter((candidato) => candidato.type === tipo);
/** Nombres de los nodos a los que llega cada salida de un nodo: [[salida 0], [salida de error o segunda salida]]. */
const salidasDe = (nombre) => (flujo.connections[nombre]?.main ?? []).map((salida) => salida.map((destino) => destino.node));

const DISPARADOR = "Mensaje de Telegram";
const RESPONDER = "Responder";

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
    });
    assert.equal(new Set(flujo.nodes.map((candidato) => candidato.id)).size, flujo.nodes.length, "cada nodo tiene su propio id");
  });

  test("el flujo empieza en el Telegram Trigger, que solo escucha mensajes", () => {
    const disparadores = flujo.nodes.filter((candidato) => /trigger$/i.test(candidato.type));
    assert.deepEqual(disparadores.map((candidato) => candidato.name), [DISPARADOR]);
    assert.equal(disparadores[0].type, TIPO.disparador);
    assert.deepEqual(disparadores[0].parameters.updates, ["message"]);

    const conEntrada = new Set(nombres.flatMap((nombre) => salidasDe(nombre).flat()));
    assert.deepEqual(nombres.filter((nombre) => !conEntrada.has(nombre)), [DISPARADOR], "es el único nodo al que no llega nada");
  });

  test("cada conexión sale de un nodo que existe y llega a un nodo que existe", () => {
    for (const [origen, { main, ...otras }] of Object.entries(flujo.connections)) {
      assert.ok(nombres.includes(origen), `sale de «${origen}», que no existe`);
      assert.deepEqual(otras, {}, `«${origen}» solo tiene conexiones de datos`);
      for (const destino of main.flat()) {
        assert.ok(nombres.includes(destino.node), `«${origen}» llega a «${destino.node}», que no existe`);
        assert.deepEqual({ type: destino.type, index: destino.index }, { type: "main", index: 0 });
      }
    }
  });

  test("el recorrido es el documentado, y todo termina en «Responder» o sin respuesta", () => {
    const recorrido = Object.fromEntries(nombres.map((nombre) => [nombre, salidasDe(nombre)]));
    assert.deepEqual(recorrido, {
      "Mensaje de Telegram": [["Interpretar el mensaje"]],
      "Interpretar el mensaje": [["¿Cómo se atiende?"], ["Disculparse"]],
      // Salida «Atender» y salida «Solo responder». Lo demás no sale por ninguna.
      "¿Cómo se atiende?": [["Identificar al dueño"], ["Responder"]],
      "Identificar al dueño": [["Registrar la solicitud"], ["Disculparse"]],
      "Registrar la solicitud": [["Redactar la respuesta"], ["Disculparse"]],
      "Redactar la respuesta": [["¿Hay que agendar una cita?"], ["Disculparse"]],
      // Salida verdadera y salida falsa.
      "¿Hay que agendar una cita?": [["Agendar la cita"], ["Responder"]],
      "Agendar la cita": [["Confirmar la cita"], ["Explicar el rechazo"]],
      "Confirmar la cita": [["Responder"], ["Disculparse"]],
      "Explicar el rechazo": [["Responder"], ["Disculparse"]],
      "Disculparse": [["Responder"]],
      "Responder": [],
    });
  });

  test("las salidas de error están conectadas: un fallo de la base o del código termina en una respuesta", () => {
    const llegaAResponder = (nombre, vistos = new Set()) =>
      nombre === RESPONDER || (!vistos.has(nombre) && salidasDe(nombre).flat().some((siguiente) => llegaAResponder(siguiente, vistos.add(nombre))));

    const conSalidaDeError = [...deTipo(TIPO.postgres), ...deTipo(TIPO.codigo)].filter((candidato) => candidato.name !== "Disculparse");
    assert.equal(conSalidaDeError.length, 7);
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
    assert.deepEqual(deTipo(TIPO.telegram).map((candidato) => candidato.name), [RESPONDER], "es el único nodo que envía mensajes");
  });
});

describe("credenciales y secretos", () => {
  test("las credenciales se nombran, no se guardan: solo «Telegram account» y «Supabase Patitas»", () => {
    const telegram = { telegramApi: { id: "1cMdaNx7DCiXJio0", name: "Telegram account" } };
    // El identificador de la credencial de Postgres es un marcador: n8n la enlaza por su nombre.
    const postgres = { postgres: { id: "pendiente-crear-en-n8n", name: "Supabase Patitas" } };
    const usadas = Object.fromEntries(flujo.nodes.filter((candidato) => candidato.credentials).map((candidato) => [candidato.name, candidato.credentials]));
    assert.deepEqual(usadas, {
      "Mensaje de Telegram": telegram,
      "Identificar al dueño": postgres,
      "Registrar la solicitud": postgres,
      "Agendar la cita": postgres,
      "Responder": telegram,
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
  const sinComentarios = (sql) => sql.replace(/--.*$/gm, "");
  const comentarios = (sql) => [...sql.matchAll(/--.*$/gm)].join("\n");
  // Vale para cualquier propiedad y cualquier llamada: sirve para contar los parámetros sin datos reales.
  const comodin = new Proxy(function () {}, { get: () => comodin, apply: () => comodin });

  test("toda consulta recibe sus datos como parámetros numerados, nunca dentro del texto", () => {
    assert.equal(consultas.length, 3);
    for (const { name, parameters } of consultas) {
      const { operation, query, options } = parameters;
      assert.equal(operation, "executeQuery", name);
      assert.doesNotMatch(query, /\{\{|\}\}|\$json|\$\(/, `«${name}» no arma el SQL con expresiones`);
      assert.doesNotMatch(query, /;/, `«${name}» es una sola sentencia`);
      // n8n toma por un SELECT sin efectos la consulta que empieza con un comentario
      // y, si no devuelve filas, no entrega nada: el flujo se detendría sin responder.
      assert.match(query, /^(with|insert) /, `«${name}» empieza por la sentencia, no por un comentario`);

      // Los parámetros son una lista: n8n pasa cada valor tal cual, sin partirlo por las comas.
      assert.match(options.queryReplacement, /^=\{\{ \[[^]*\] \}\}$/, name);
      const valores = evaluar(options.queryReplacement, { json: comodin, salidas: comodin });
      const usados = [...new Set([...sinComentarios(query).matchAll(/\$(\d+)/g)].map((parte) => Number(parte[1])))].sort();
      assert.deepEqual(usados, valores.map((_, indice) => indice + 1), `«${name}» usa todos sus parámetros y ninguno más`);

      // n8n sustituye los parámetros en todo el texto: uno dentro de un
      // comentario o de un texto entre comillas dejaría entrar SQL ajeno.
      assert.doesNotMatch(comentarios(query), /\$\d/, `«${name}» no nombra parámetros en los comentarios`);
      assert.doesNotMatch(sinComentarios(query), /'[^']*\$\d[^']*'/, `«${name}» no pone parámetros entre comillas`);
    }
  });

  test("la cita se agenda solo con agendar_cita y por el canal telegram; el flujo no escribe en citas", () => {
    const conAgendar = consultas.filter(({ parameters }) => /agendar_cita/.test(sinComentarios(parameters.query)));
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
    const logica = flujo.nodes.map(({ parameters }) => `${parameters.jsCode ?? ""}\n${sinComentarios(parameters.query ?? "")}`).join("\n");
    assert.doesNotMatch(logica, /isodow|getDay|new Date|Date\.now|hoy\(\)|ahora\(\)|disponibilidad\(|\bveterinarios\b/);
  });

  test("el radicado lo asigna la base: ni las consultas ni el código lo arman", () => {
    const { query } = nodo(flujo, "Registrar la solicitud").parameters;
    const [, columnas] = /insert into solicitudes \(([^)]*)\)/.exec(query);
    assert.deepEqual(columnas.split(",").map((columna) => columna.trim()), ["dueno_id", "canal", "texto", "intencion"]);
    assert.match(query, /values \(\$1::bigint, 'telegram', \$2::text, \$3::text\)\s+returning radicado$/);
    assert.doesNotMatch(texto, /SOL-|seq_solicitudes|formato_id/);
  });

  test("ninguna consulta lee el documento, el teléfono ni la dirección de un dueño", () => {
    for (const { name, parameters } of consultas) {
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
    assert.deepEqual(Object.keys(FUENTES).sort(), [...nodosDeCodigo, ...deTipo(TIPO.postgres)].map((candidato) => candidato.name).sort());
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
});
