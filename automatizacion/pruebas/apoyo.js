// Apoyo común de las pruebas: lee el flujo, abre la base de pruebas, ejecuta el
// código y las consultas del flujo, y lo corre entero en un n8n desechable.

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import vm from "node:vm";
import pg from "pg";

export const RUTA_FLUJO = fileURLToPath(new URL("../flujos/solicitudes.json", import.meta.url));
export const RUTA_ESQUEMA = fileURLToPath(new URL("../../datos/esquema.sql", import.meta.url));

export const TIPO = {
  disparador: "n8n-nodes-base.telegramTrigger",
  telegram: "n8n-nodes-base.telegram",
  postgres: "n8n-nodes-base.postgres",
  codigo: "n8n-nodes-base.code",
};

// --- El archivo del flujo ------------------------------------------------------

/** El flujo tal como está en el repositorio: su texto y el mismo texto ya interpretado. */
export function leerFlujo() {
  const texto = readFileSync(RUTA_FLUJO, "utf8");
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
 * @param {{ json: object, salidas?: Record<string, object> }} contexto
 *   `json` es el dato que recibe el nodo; `salidas`, lo que entregaron los nodos anteriores.
 */
export function evaluar(expresion, { json, salidas = {} }) {
  const partes = /^=\{\{(.*)\}\}$/s.exec(expresion);
  if (!partes) throw new Error(`No es una expresión de n8n: ${expresion}`);
  const $ = (nombre) => ({ first: () => ({ json: salidas[nombre] }) });
  return new Function("$json", "$", `return (${partes[1]});`)(json, $);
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

// --- El flujo dentro de n8n ----------------------------------------------------

const ejecutar = promisify(execFile);
const MARCA = "@@@";

/** Texto JSON que n8n imprime después de sus líneas de registro. */
function jsonDe(salida) {
  const inicio = salida.search(/^[[{]/m);
  if (inicio === -1) throw new Error(`n8n no devolvió datos:\n${salida.slice(0, 2000)}`);
  return JSON.parse(salida.slice(inicio));
}

/**
 * Las dos credenciales que nombra el flujo, para el n8n desechable:
 *   - «Telegram account» apunta a la API de mentira (telegram-de-mentira.mjs),
 *     con una credencial inventada: nada sale hacia Telegram.
 *   - «Supabase Patitas» apunta a la base de pruebas. Su identificador no es el
 *     del archivo: n8n debe enlazarla por su nombre.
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
 * La base es la de pruebas. No se usa el bot real ni se envía nada a Telegram.
 *
 * @param {{ actualizacion: object, firmado?: boolean, esperaRespuesta?: boolean }[]} mensajes
 *   `firmado: false` entrega el mensaje sin el secreto de Telegram;
 *   `esperaRespuesta: false` indica que el flujo no debe responder.
 * @returns {Promise<{ importado: object, webhook: object, entregas: { estado: number, enviados: object[] }[] }>}
 *   `importado` es el flujo como lo guardó n8n; `webhook`, lo que el disparador
 *   registró en Telegram; cada entrega trae el código HTTP con que n8n recibió
 *   el mensaje y los mensajes que el flujo envió como respuesta.
 */
export async function conversarEnN8n(mensajes) {
  const { flujo } = leerFlujo();
  const carpeta = await mkdtemp(join(tmpdir(), "clinica-pruebas-n8n-"));
  try {
    await writeFile(join(carpeta, "credenciales.json"), JSON.stringify(credencialesDePrueba(flujo)));
    await writeFile(join(carpeta, "mensajes.json"), JSON.stringify(mensajes));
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
      "node /pruebas/telegram-de-mentira.mjs /prueba/mensajes.json",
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
        // Dirección con la que n8n registra el webhook: la del propio contenedor.
        "--env", "WEBHOOK_URL=http://127.0.0.1:5678/",
        "--env", "N8N_DIAGNOSTICS_ENABLED=false",
        "--env", "N8N_VERSION_NOTIFICATIONS_ENABLED=false",
        "--env", "N8N_TEMPLATES_ENABLED=false",
        "--env", "N8N_PERSONALIZATION_ENABLED=false",
        "--entrypoint", "sh",
        process.env.IMAGEN_N8N,
        "-c", guion,
      ],
      { maxBuffer: 64 * 1024 * 1024, timeout: 420_000 },
    );
    const [, exportado, conversacion] = stdout.split(`${MARCA}\n`);
    const { webhook, entregas, registro } = jsonDe(conversacion);
    if (!webhook) throw new Error(`El Telegram Trigger no registró su webhook. Últimas líneas de n8n:\n${registro}`);
    return { importado: jsonDe(exportado).find((candidato) => candidato.name === flujo.name), webhook, entregas };
  } finally {
    await rm(carpeta, { recursive: true, force: true });
  }
}
