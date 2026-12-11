// Apoyo común de las pruebas: lee el flujo, abre la base de pruebas, ejecuta el
// código y las consultas del flujo, y lo corre entero en un n8n desechable.

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import vm from "node:vm";
import pg from "pg";

export const RUTA_FLUJO = fileURLToPath(new URL("../flujos/solicitudes.json", import.meta.url));
export const RUTA_BITACORA = fileURLToPath(new URL("../flujos/bitacora.json", import.meta.url));
export const RUTA_ESQUEMA = fileURLToPath(new URL("../../datos/esquema.sql", import.meta.url));
/** Los flujos de la fase 6: los dos recordatorios programados y el reporte de indicadores. */
export const RUTA_RECORDATORIO_DE_CITA = fileURLToPath(new URL("../flujos/recordatorio-de-cita.json", import.meta.url));
export const RUTA_AVISO_DE_VACUNA = fileURLToPath(new URL("../flujos/aviso-de-vacuna.json", import.meta.url));
export const RUTA_INDICADORES = fileURLToPath(new URL("../flujos/indicadores.json", import.meta.url));

export const TIPO = {
  disparador: "n8n-nodes-base.telegramTrigger",
  programado: "n8n-nodes-base.scheduleTrigger",
  webhook: "n8n-nodes-base.webhook",
  responderWebhook: "n8n-nodes-base.respondToWebhook",
  telegram: "n8n-nodes-base.telegram",
  postgres: "n8n-nodes-base.postgres",
  codigo: "n8n-nodes-base.code",
  agente: "@n8n/n8n-nodes-langchain.agent",
  modelo: "@n8n/n8n-nodes-langchain.lmChatGoogleGemini",
  herramienta: "n8n-nodes-base.postgresTool",
  manual: "n8n-nodes-base.manualTrigger",
};

/** Las cinco herramientas del agente: el nombre del nodo es el que ve el modelo. */
export const HERRAMIENTAS = ["consultar_disponibilidad", "agendar_cita", "consultar_preguntas_frecuentes", "consultar_vacunas", "escalar_a_persona"];

// --- El archivo del flujo ------------------------------------------------------

/** Un flujo tal como está en el repositorio: su texto y el mismo texto ya interpretado. Por defecto, el de solicitudes. */
export function leerFlujo(ruta = RUTA_FLUJO) {
  const texto = readFileSync(ruta, "utf8");
  return { texto, flujo: JSON.parse(texto) };
}

/** Un nodo del flujo por su nombre. Falla si no existe, para que el error diga cuál falta. */
export function nodo(flujo, nombre) {
  const encontrado = flujo.nodes.find((candidato) => candidato.name === nombre);
  if (!encontrado) throw new Error(`El flujo no tiene un nodo llamado «${nombre}».`);
  return encontrado;
}

/**
 * Calcula una expresión de n8n del tipo «={{ ... }}».
 *
 * @param {string} expresion
 * @param {{ json?: object, salidas?: Record<string, object>, delModelo?: Record<string, unknown> }} contexto
 *   `json` es el dato que recibe el nodo; `salidas`, lo que entregaron los nodos
 *   anteriores; `delModelo`, los argumentos con que el modelo llama a una
 *   herramienta, que la expresión lee con `$fromAI`.
 */
export function evaluar(expresion, { json, salidas = {}, delModelo = {} }) {
  const partes = /^=\{\{(.*)\}\}$/s.exec(expresion);
  if (!partes) throw new Error(`No es una expresión de n8n: ${expresion}`);
  const $ = (nombre) => ({ first: () => ({ json: salidas[nombre] }) });
  const $fromAI = (clave) => delModelo[clave];
  return new Function("$json", "$", "$fromAI", `return (${partes[1]});`)(json, $, $fromAI);
}

/**
 * Ejecuta el código de un nodo Code tal como quedó dentro del flujo: sin
 * módulos, con `$input` y `$` como únicas puertas al resto del flujo.
 *
 * @returns {Promise<object[]>} Lo que entrega el nodo, un objeto por elemento.
 */
export async function ejecutarCodigo(flujo, nombre, { entrada = {}, salidas = {} } = {}) {
  const { jsCode } = nodo(flujo, nombre).parameters;
  const $input = { first: () => ({ json: entrada }), all: () => [{ json: entrada }] };
  const $ = (otro) => {
    if (!(otro in salidas)) throw new Error(`El nodo «${otro}» no se ha ejecutado.`);
    return { first: () => ({ json: salidas[otro] }) };
  };
  const funcion = vm.runInNewContext(`(async function ($input, $) {\n${jsCode}\n})`, {});
  const elementos = await funcion($input, $);
  // n8n guarda los elementos como JSON; aquí se hace lo mismo para poder compararlos.
  return JSON.parse(JSON.stringify(elementos)).map((elemento) => elemento.json);
}

// --- La base de pruebas --------------------------------------------------------

/**
 * Registra lo que un archivo de pruebas abre antes de empezar y cierra al terminar.
 *
 * La limpieza espera siempre a que la preparación termine. Node no lo garantiza:
 * cuando un filtro (--test-name-pattern) deja un archivo sin pruebas, ejecuta
 * «after» sin esperar a un «before» asíncrono; lo que este abre después quedaría
 * abierto y la ejecución no terminaría nunca.
 *
 * @param {() => Promise<void>} preparar
 * @param {() => Promise<void>} limpiar
 */
export function prepararYLimpiar(preparar, limpiar) {
  let preparacion;
  before(() => (preparacion = preparar()));
  after(async () => {
    // Si la preparación falló, «before» ya lo informó; aquí solo se espera a que acabe.
    await preparacion?.catch(() => {});
    await limpiar();
  });
}

/** Conexión directa a la base de pruebas, para preparar datos y comprobar lo que quedó guardado. */
export function abrirBase() {
  const grupo = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  return {
    filas: async (sql, valores = []) => (await grupo.query(sql, valores)).rows,
    cerrar: () => grupo.end(),
  };
}

/**
 * Ejecuta la consulta de un nodo de Postgres, leída del flujo, con los
 * parámetros que el propio nodo calcula a partir de lo que recibe.
 *
 * @returns {Promise<object[]>} Las filas que devuelve la base.
 */
export function consultar(base, flujo, nombre, contexto) {
  const { query, options } = nodo(flujo, nombre).parameters;
  return base.filas(query, evaluar(options.queryReplacement, contexto));
}

/**
 * Lunes futuros sin ninguna cita. Cada prueba usa uno distinto para que las
 * citas de una no cambien lo que espera otra.
 */
export async function lunesLibres(base, cuantos) {
  const filas = await base.filas(
    `select to_char(dia, 'YYYY-MM-DD') as fecha
       from generate_series(hoy() + 60, hoy() + 480, interval '1 day') as dia
      where extract(isodow from dia) = 1
        and not exists (select 1 from citas c where c.fecha = dia::date)
      order by dia
      limit $1`,
    [cuantos],
  );
  if (filas.length < cuantos) {
    throw new Error("No hay suficientes lunes libres para las pruebas.");
  }
  return filas.map((fila) => fila.fecha);
}

/** Un domingo futuro: la base rechaza cualquier cita ese día. */
export async function domingoFuturo(base) {
  const [fila] = await base.filas(
    `select to_char(dia, 'YYYY-MM-DD') as fecha
       from generate_series(hoy() + 60, hoy() + 70, interval '1 day') as dia
      where extract(isodow from dia) = 7
      limit 1`,
  );
  return fila.fecha;
}

// --- Mensajes de Telegram ------------------------------------------------------

/**
 * Lo que Telegram entrega al flujo cuando alguien escribe: una actualización
 * con el mensaje. `contenido` es el texto, o las propiedades de un mensaje que
 * no es texto (por ejemplo `{ sticker: {...} }`).
 */
export function actualizacion(chatId, contenido, tipoDeChat = "private") {
  return {
    update_id: 1,
    message: {
      message_id: 1,
      from: { id: chatId, is_bot: false, first_name: "Prueba" },
      chat: { id: chatId, type: tipoDeChat },
      date: 1796860800,
      ...(typeof contenido === "string" ? { text: contenido } : contenido),
    },
  };
}

// --- El modelo de lenguaje de mentira ------------------------------------------

/** Una salida del agente que cumple el esquema fijo; `cambios` reemplaza los campos que interesan a cada prueba. */
export function salidaDelAgente(cambios = {}) {
  return {
    intencion: "otro",
    prioridad: "media",
    es_urgencia: false,
    escalar: false,
    motivo_escalamiento: null,
    confianza: 0.95,
    datos: { mascota: null, fecha: null, hora: null, motivo: null },
    respuesta_usuario: "Con gusto.",
    ...cambios,
  };
}

/** Turno del guion en que el modelo llama a herramientas: cada llamada es `[nombre, argumentos]`. */
export function turnoConHerramientas(...llamadas) {
  return { partes: llamadas.map(([name, args]) => ({ functionCall: { name, args } })) };
}

/** Turno del guion en que el modelo da su respuesta final: un texto, o una salida que se escribe como JSON. */
export function turnoFinal(salida) {
  return { partes: [{ text: typeof salida === "string" ? salida : JSON.stringify(salida) }] };
}

// --- El flujo dentro de n8n ----------------------------------------------------

const ejecutar = promisify(execFile);
const MARCA = "@@@";

/** Las opciones con que arranca todo n8n desechable. */
const ENTORNO_DE_N8N = [
  // Dirección con la que n8n registra sus webhooks: la del propio contenedor.
  "--env", "WEBHOOK_URL=http://127.0.0.1:5678/",
  "--env", "N8N_DIAGNOSTICS_ENABLED=false",
  "--env", "N8N_VERSION_NOTIFICATIONS_ENABLED=false",
  "--env", "N8N_TEMPLATES_ENABLED=false",
  "--env", "N8N_PERSONALIZATION_ENABLED=false",
];

/** Texto JSON que n8n imprime después de sus líneas de registro. */
function jsonDe(salida) {
  const inicio = salida.search(/^[[{]/m);
  if (inicio === -1) throw new Error(`n8n no devolvió datos:\n${salida.slice(0, 2000)}`);
  return JSON.parse(salida.slice(inicio));
}

/**
 * Las tres credenciales que nombra el flujo, para el n8n desechable:
 *   - «Telegram account» apunta a la API de mentira (telegram-de-mentira.mjs),
 *     con una credencial inventada: nada sale hacia Telegram.
 *   - «Supabase Patitas» apunta a la base de pruebas. Su identificador no es el
 *     del archivo: n8n debe enlazarla por su nombre.
 *   - «Google Gemini(PaLM) Api account» apunta al modelo de mentira
 *     (modelo-de-mentira.mjs), con una clave inventada: nada sale hacia un
 *     modelo real. También se enlaza por su nombre.
 */
function credencialesDePrueba(flujo) {
  const base = new URL(process.env.DATABASE_URL);
  return [
    {
      ...nodo(flujo, "Responder").credentials.telegramApi,
      type: "telegramApi",
      data: { accessToken: "000000:CREDENCIAL-DE-PRUEBA", baseUrl: "http://127.0.0.1:8081" },
    },
    {
      id: "credencialDePrueba01",
      name: "Supabase Patitas",
      type: "postgres",
      data: {
        // El n8n desechable comparte la red del contenedor de la base.
        host: "127.0.0.1",
        port: 5432,
        database: base.pathname.slice(1),
        user: base.username,
        password: base.password,
        ssl: "disable",
      },
    },
    {
      id: "credencialDePrueba02",
      name: "Google Gemini(PaLM) Api account",
      type: "googlePalmApi",
      data: { host: "http://127.0.0.1:8082", apiKey: "CLAVE-DE-PRUEBA" },
    },
  ];
}

/**
 * Atiende una conversación con el flujo del repositorio, sin cambiarle nada,
 * dentro de un n8n desechable de la versión del proyecto:
 *
 *   1. n8n importa el archivo y lo publica.
 *   2. Al arrancar, el Telegram Trigger registra su webhook en una API de
 *      Telegram de mentira que corre en el mismo contenedor.
 *   3. Cada mensaje entra por ese webhook y la respuesta sale por el nodo de
 *      Telegram hacia la API de mentira, que la anota.
 *
 * La base es la de pruebas. No se usa el bot real ni se envía nada a Telegram,
 * y el modelo de lenguaje es uno de mentira que responde lo que dice la prueba.
 *
 * @param {{ actualizacion: object, firmado?: boolean, esperaRespuesta?: boolean, envios?: number, modelo?: object[] }[]} mensajes
 *   `firmado: false` entrega el mensaje sin el secreto de Telegram;
 *   `esperaRespuesta: false` indica que el flujo no debe responder; `envios`,
 *   cuántos mensajes debe enviar (la respuesta y los avisos al personal);
 *   `modelo`, lo que responde el modelo de mentira, turno por turno.
 * @param {{ chatsBloqueados?: number[], verBitacora?: boolean }} [opciones]
 *   `chatsBloqueados` son los chats que rechazan los mensajes, como cuando
 *   alguien bloquea al bot; `verBitacora` ejecuta al final el flujo de la bitácora.
 * @returns {Promise<{ importado: object, webhook: object, entregas: object[], bitacora?: object[] }>}
 *   `importado` es el flujo como lo guardó n8n; `webhook`, lo que el disparador
 *   registró en Telegram. Cada entrega trae el código HTTP con que n8n recibió
 *   el mensaje (`estado`) y los mensajes que el flujo envió (`enviados`); solo
 *   si ocurrió, trae también los que un chat bloqueado rechazó (`rechazados`)
 *   y lo que el flujo le pidió al modelo (`modelo`). `bitacora` son las filas
 *   que entregó el flujo de la bitácora.
 */
export async function conversarEnN8n(mensajes, { chatsBloqueados = [], verBitacora = false } = {}) {
  const { flujo } = leerFlujo();
  const carpeta = await mkdtemp(join(tmpdir(), "clinica-pruebas-n8n-"));
  try {
    await writeFile(join(carpeta, "credenciales.json"), JSON.stringify(credencialesDePrueba(flujo)));
    await writeFile(join(carpeta, "conversacion.json"), JSON.stringify({ mensajes, chatsBloqueados }));
    const guion = [
      "set -e",
      "n8n import:credentials --input=/prueba/credenciales.json >&2",
      "n8n import:workflow --input=/flujos/solicitudes.json >&2",
      `echo "${MARCA}"`,
      "n8n export:workflow --all 2>/dev/null",
      // El n8n desechable solo tiene este flujo. Publicarlo es lo que en la interfaz se llama activarlo.
      // «list:workflow» escribe «identificador|nombre».
      'n8n publish:workflow --id="$(n8n list:workflow 2>/dev/null | grep -E "^[A-Za-z0-9]{16}\\|" | cut -d"|" -f1)" >&2',
      `echo "${MARCA}"`,
      "node /pruebas/telegram-de-mentira.mjs /prueba/conversacion.json",
      `echo "${MARCA}"`,
      // El flujo de la bitácora se importa y se ejecuta al final, con n8n ya
      // detenido: «n8n execute» corre un flujo de disparador manual y escribe el resultado.
      ...(verBitacora
        ? [
            "n8n import:workflow --input=/flujos/bitacora.json >&2",
            'n8n execute --rawOutput --id="$(n8n list:workflow 2>/dev/null | grep "Bitácora del agente" | cut -d"|" -f1)" 2>/dev/null || true',
          ]
        : []),
    ].join("\n");
    const { stdout } = await ejecutar(
      "docker",
      [
        "run", "--rm", "--pull", "never",
        "--name", process.env.CONTENEDOR_N8N,
        "--network", `container:${process.env.CONTENEDOR_BASE}`,
        "--volume", `${carpeta}:/prueba:ro`,
        "--volume", `${dirname(RUTA_FLUJO)}:/flujos:ro`,
        "--volume", `${dirname(fileURLToPath(import.meta.url))}:/pruebas:ro`,
        ...ENTORNO_DE_N8N,
        "--entrypoint", "sh",
        process.env.IMAGEN_N8N,
        "-c", guion,
      ],
      { maxBuffer: 64 * 1024 * 1024, timeout: 600_000 },
    );
    const [, exportado, conversacion, ejecucion] = stdout.split(`${MARCA}\n`);
    const { webhook, entregas, registro } = jsonDe(conversacion);
    if (!webhook) throw new Error(`El Telegram Trigger no registró su webhook. Últimas líneas de n8n:\n${registro}`);
    const resultado = { importado: jsonDe(exportado).find((candidato) => candidato.name === flujo.name), webhook, entregas };
    if (verBitacora) {
      // Lo que entregó el nodo de la consulta: una fila por elemento.
      const [corrida] = jsonDe(ejecucion).data.resultData.runData["Últimas decisiones"] ?? [];
      resultado.bitacora = (corrida?.data?.main?.[0] ?? []).map((elemento) => elemento.json);
    }
    return resultado;
  } finally {
    await rm(carpeta, { recursive: true, force: true });
  }
}

// --- Flujos que se ejecutan uno por uno ------------------------------------------

/**
 * Abre un n8n desechable de la versión del proyecto que queda encendido hasta
 * que se cierra, para ejecutar los flujos del repositorio uno por uno, sin
 * cambiarles nada, y revisar la base entre una ejecución y otra.
 *
 * El contenedor comparte la red de la base de pruebas y su proceso principal
 * es la API de Telegram de mentira (telegram-en-espera.mjs): nada sale hacia
 * Telegram. Las credenciales son las mismas de `conversarEnN8n`.
 *
 * @returns {Promise<{
 *   importar: (ruta: string) => Promise<string>,
 *   bloquear: (chats: number[]) => Promise<void>,
 *   ejecutarFlujo: (id: string) => Promise<{ enviados: object[], rechazados: object[], nodos: Record<string, object[]> }>,
 *   publicarYArrancar: (id: string) => Promise<void>,
 *   pedir: (ruta: string) => Promise<{ estado: number, tipo: string, cuerpo: string }>,
 *   cerrar: () => Promise<void>,
 * }>}
 *   `importar` devuelve el identificador que n8n le dio al flujo. `bloquear`
 *   fija los chats que rechazan los mensajes, como cuando alguien bloquea al
 *   bot. `ejecutarFlujo` corre el flujo desde su disparador manual, que es lo
 *   que hace «Execute workflow» en el editor, y entrega los mensajes que el
 *   flujo envió, los que Telegram rechazó y lo que entregó cada nodo.
 *   `publicarYArrancar` publica un flujo y enciende n8n para que atienda su
 *   webhook, y `pedir` hace una petición GET a ese n8n.
 */
export async function abrirN8n() {
  const { flujo } = leerFlujo();
  const contenedor = process.env.CONTENEDOR_N8N;
  const carpeta = await mkdtemp(join(tmpdir(), "clinica-pruebas-n8n-"));
  const opciones = { maxBuffer: 64 * 1024 * 1024, timeout: 300_000 };
  const dentro = async (guion) => (await ejecutar("docker", ["exec", contenedor, "sh", "-c", guion], opciones)).stdout;
  const cerrar = async () => {
    await ejecutar("docker", ["rm", "--force", "--volumes", contenedor]).catch(() => {});
    await rm(carpeta, { recursive: true, force: true });
  };

  try {
    await writeFile(join(carpeta, "credenciales.json"), JSON.stringify(credencialesDePrueba(flujo)));
    await ejecutar(
      "docker",
      [
        "run", "--detach", "--rm", "--pull", "never",
        "--name", contenedor,
        "--network", `container:${process.env.CONTENEDOR_BASE}`,
        "--volume", `${carpeta}:/prueba:ro`,
        "--volume", `${dirname(RUTA_FLUJO)}:/flujos:ro`,
        "--volume", `${dirname(fileURLToPath(import.meta.url))}:/pruebas:ro`,
        ...ENTORNO_DE_N8N,
        "--entrypoint", "node",
        process.env.IMAGEN_N8N,
        "/pruebas/telegram-en-espera.mjs",
      ],
      opciones,
    );
    await dentro("n8n import:credentials --input=/prueba/credenciales.json >&2");
  } catch (error) {
    await cerrar();
    throw error;
  }

  /** Cuántos mensajes de los que anotó la API de mentira ya se entregaron a la prueba. */
  let leidos = 0;

  return {
    async importar(ruta) {
      const { name } = leerFlujo(ruta).flujo;
      await dentro(`n8n import:workflow --input=/flujos/${basename(ruta)} >&2`);
      // «list:workflow» escribe «identificador|nombre».
      const linea = (await dentro("n8n list:workflow 2>/dev/null")).split("\n").find((candidata) => candidata.endsWith(`|${name}`));
      if (!linea) throw new Error(`n8n no importó el flujo «${name}».`);
      return linea.split("|")[0];
    },

    async bloquear(chats) {
      await dentro(`printf '%s' '${JSON.stringify(chats.map(Number))}' > /tmp/telegram/bloqueados.json`);
    },

    async ejecutarFlujo(id) {
      const { data } = jsonDe(await dentro(`n8n execute --rawOutput --id="${id}" 2>/dev/null`));
      const mensajes = (await dentro("cat /tmp/telegram/mensajes.jsonl")).split("\n").filter(Boolean).map((linea) => JSON.parse(linea));
      const nuevos = mensajes.slice(leidos);
      leidos = mensajes.length;
      return {
        enviados: nuevos.filter((mensaje) => !mensaje.rechazado).map((mensaje) => mensaje.cuerpo),
        rechazados: nuevos.filter((mensaje) => mensaje.rechazado).map((mensaje) => mensaje.cuerpo),
        // Lo que entregó cada nodo por su primera salida, un objeto por elemento.
        nodos: Object.fromEntries(
          Object.entries(data.resultData.runData).map(([nombre, [corrida]]) => [nombre, (corrida?.data?.main?.[0] ?? []).map((elemento) => elemento.json)]),
        ),
      };
    },

    async publicarYArrancar(id) {
      // Publicar un flujo es lo que en la interfaz se llama activarlo.
      await dentro(`n8n publish:workflow --id="${id}" >&2`);
      await ejecutar("docker", ["exec", "--detach", contenedor, "sh", "-c", "n8n start > /tmp/n8n.log 2>&1"], opciones);
    },

    async pedir(ruta) {
      const respuesta = JSON.parse(await dentro(`node /pruebas/pedir-a-n8n.mjs "${ruta}"`));
      if (respuesta.estado === undefined) {
        throw new Error(`n8n no respondió en ${ruta}. Últimas líneas de n8n:\n${await dentro("tail -n 40 /tmp/n8n.log").catch(() => "")}`);
      }
      return respuesta;
    },

    cerrar,
  };
}
