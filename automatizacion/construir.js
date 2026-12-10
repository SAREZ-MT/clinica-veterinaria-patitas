#!/usr/bin/env node
// Arma flujos/solicitudes.json: copia dentro del flujo el código de codigo/ y
// las consultas de consultas/, y deja en el archivo solo lo que debe estar en
// el repositorio.
//
// Uso (desde la carpeta automatizacion):
//   npm run construir          escribe el archivo
//   node construir.js --comprobar   no escribe: termina con 1 si el archivo cambiaría
//
// El código y las consultas se editan en sus archivos y se copian con este
// script. Los nodos, las conexiones y las posiciones se editan en el propio
// archivo o en n8n: el script también acepta lo que escribe «n8n export:workflow»
// y lo deja como va en el repositorio. Una prueba falla si el flujo y los
// archivos dejan de coincidir.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const RUTA_FLUJO = fileURLToPath(new URL("flujos/solicitudes.json", import.meta.url));

/** Nodo del flujo → archivo del que sale su código o su consulta. */
export const FUENTES = {
  "Interpretar el mensaje": "codigo/interpretar-mensaje.js",
  "Identificar al dueño": "consultas/identificar-dueno.sql",
  "Registrar la solicitud": "consultas/registrar-solicitud.sql",
  "Redactar la respuesta": "codigo/redactar-respuesta.js",
  "Agendar la cita": "consultas/agendar-cita.sql",
  "Confirmar la cita": "codigo/confirmar-cita.js",
  "Explicar el rechazo": "codigo/explicar-rechazo.js",
  "Disculparse": "codigo/disculparse.js",
};

/**
 * Lo único que se guarda del flujo. Al exportar, n8n añade fechas, su
 * identificador del flujo y los datos de la cuenta. Nada de eso va al
 * repositorio: del identificador sale el secreto con que Telegram firma cada
 * mensaje, y por eso lo asigna cada n8n al importar.
 */
const CLAVES_DEL_FLUJO = ["name", "active", "nodes", "connections", "settings", "pinData"];

/**
 * Identificador con que va en el repositorio la credencial de Postgres. Es un
 * marcador: cada quien crea la credencial en su n8n, que al importar la enlaza
 * por su nombre.
 */
const CREDENCIAL_POR_CREAR = "pendiente-crear-en-n8n";

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), "utf8");

// import { a, b } from "./otro.js";  — la única forma de importar que se admite.
const IMPORTACION = /^import \{[^}]+\} from "\.\/([\w-]+\.js)";\n/gm;

/**
 * Un módulo de codigo/ y, antes, los que importa, como texto sin «import» ni
 * «export»: un nodo Code de n8n no carga módulos, recibe todo su código junto.
 */
function modulo(ruta, incluidos) {
  if (incluidos.has(ruta)) return "";
  incluidos.add(ruta);
  let anteriores = "";
  const propio = leer(ruta).replace(IMPORTACION, (_, importado) => {
    anteriores += modulo(`codigo/${importado}`, incluidos);
    return "";
  });
  if (/^\s*import\b/m.test(propio)) {
    throw new Error(`${ruta}: solo se admite «import { ... } from "./archivo.js";» en una línea por archivo.`);
  }
  return `${anteriores}// ---- ${ruta} ----\n${propio.replace(/^export /gm, "").trim()}\n\n`;
}

/**
 * El texto que lleva un nodo: su consulta, o su código con lo que importa y la llamada final.
 *
 * De la consulta se quita el comentario inicial, que explica el archivo. No es
 * un detalle de estilo: el nodo de Postgres de n8n 2.4.6 toma por un SELECT sin
 * efectos cualquier consulta que empiece con «--» y, si no devuelve filas, no
 * entrega nada y el flujo se detiene sin responder.
 */
export function fuenteDelNodo(ruta) {
  if (ruta.endsWith(".sql")) return leer(ruta).replace(/^(--.*\n)+/, "").trim();
  // Cada archivo de nodo define «nodo»: lo que n8n ejecuta con sus datos.
  return `${modulo(ruta, new Set())}return nodo({ $input, $ });`;
}

/** El nodo con el marcador en lugar del identificador que su credencial de Postgres tiene en un n8n concreto. */
function sinCredencialLocal(nodo) {
  const { postgres } = nodo.credentials ?? {};
  return postgres ? { ...nodo, credentials: { ...nodo.credentials, postgres: { ...postgres, id: CREDENCIAL_POR_CREAR } } } : nodo;
}

/**
 * Devuelve el flujo como va en el repositorio: con el código y las consultas de
 * los archivos, inactivo y sin lo que añade n8n al exportar.
 *
 * @param {object | object[]} leido El flujo, o la lista con un solo flujo que escribe «n8n export:workflow».
 */
export function construir(leido) {
  const [flujo, ...otros] = [leido].flat();
  if (!flujo || otros.length > 0) {
    throw new Error("El archivo debe tener un solo flujo.");
  }

  const pendientes = new Set(Object.keys(FUENTES));
  const nodes = flujo.nodes.map(sinCredencialLocal).map((nodo) => {
    const ruta = FUENTES[nodo.name];
    if (!ruta) return nodo;
    pendientes.delete(nodo.name);
    const parametro = ruta.endsWith(".sql") ? "query" : "jsCode";
    return { ...nodo, parameters: { ...nodo.parameters, [parametro]: fuenteDelNodo(ruta) } };
  });
  if (pendientes.size > 0) {
    throw new Error(`El flujo no tiene estos nodos: ${[...pendientes].join(", ")}.`);
  }
  // El flujo se guarda inactivo: lo activa quien lo importa, cuando ya tiene el túnel abierto.
  const propio = { nodes, active: false };
  return Object.fromEntries(CLAVES_DEL_FLUJO.map((clave) => [clave, propio[clave] ?? flujo[clave]]));
}

/** El flujo como texto, con el formato del archivo. */
export function comoArchivo(flujo) {
  return `${JSON.stringify(flujo, null, 2)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const actual = readFileSync(RUTA_FLUJO, "utf8");
  const nuevo = comoArchivo(construir(JSON.parse(actual)));
  if (nuevo === actual) {
    console.log("flujos/solicitudes.json ya está al día.");
  } else if (process.argv.includes("--comprobar")) {
    console.error("flujos/solicitudes.json no coincide con codigo/ y consultas/. Ejecute «npm run construir».");
    process.exit(1);
  } else {
    writeFileSync(RUTA_FLUJO, nuevo);
    console.log("flujos/solicitudes.json actualizado.");
  }
}
