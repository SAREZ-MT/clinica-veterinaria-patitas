// Apoyo común de las pruebas: abre el servidor MCP, abre la base de pruebas y elige fechas.

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";

export const RUTA_SERVIDOR = fileURLToPath(new URL("../server.js", import.meta.url));

/**
 * Abre el servidor como lo hace Claude Desktop: un proceso aparte que habla MCP
 * por la entrada y la salida estándar. Así las pruebas pasan por la misma puerta
 * que usa el personal de la clínica.
 *
 * @param {Record<string, string>} entorno Variables que reemplazan las de la prueba.
 */
export async function abrirServidor(entorno = {}) {
  const transporte = new StdioClientTransport({
    command: process.execPath,
    args: [RUTA_SERVIDOR],
    env: { DATABASE_URL: process.env.DATABASE_URL, ...entorno },
    stderr: "pipe",
  });
  let registro = "";
  transporte.stderr?.on("data", (trozo) => (registro += trozo));

  const cliente = new Client({ name: "pruebas", version: "1.0.0" });
  await cliente.connect(transporte);

  return {
    /** Llama una herramienta y devuelve su texto y si la respuesta es un error. */
    async llamar(nombre, argumentos = {}) {
      const respuesta = await cliente.callTool({ name: nombre, arguments: argumentos });
      return {
        texto: respuesta.content.map((parte) => parte.text).join("\n"),
        esError: respuesta.isError === true,
      };
    },
    herramientas: async () => (await cliente.listTools()).tools,
    /** Lo que el servidor escribió en su salida de errores. */
    registro: () => registro,
    cerrar: () => cliente.close(),
  };
}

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

/** Fecha de la clínica desplazada tantos días; con 0 es hoy. */
export async function fechaDesdeHoy(base, dias) {
  const [fila] = await base.filas("select to_char(hoy() + $1::int, 'YYYY-MM-DD') as fecha", [dias]);
  return fila.fecha;
}

/** Líneas de una respuesta que son elementos de lista («- ...»). */
export function elementos(texto) {
  return texto.split("\n").filter((linea) => linea.startsWith("- "));
}
