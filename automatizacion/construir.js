#!/usr/bin/env node
// Arma los flujos de flujos/: copia dentro de cada uno el código de codigo/ y
// las consultas de consultas/, y deja en el archivo solo lo que debe estar en
// el repositorio. En flujos/solicitudes.json copia además lo que define al
// agente en la carpeta agente/: el prompt del sistema, el esquema de la salida
// y el identificador del modelo.
//
// Uso (desde la carpeta automatizacion):
//   npm run construir          escribe los archivos
//   node construir.js --comprobar   no escribe: termina con 1 si algún archivo cambiaría
//
// El código, las consultas y los archivos del agente se editan en su sitio y se
// copian con este script. Los nodos, las conexiones y las posiciones se editan
// en el propio archivo o en n8n: el script también acepta lo que escribe
// «n8n export:workflow» y lo deja como va en el repositorio. Una prueba falla
// si un flujo y sus archivos dejan de coincidir.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const RUTA_FLUJO = fileURLToPath(new URL("flujos/solicitudes.json", import.meta.url));
export const RUTA_BITACORA = fileURLToPath(new URL("flujos/bitacora.json", import.meta.url));
export const RUTA_RECORDATORIO_DE_CITA = fileURLToPath(new URL("flujos/recordatorio-de-cita.json", import.meta.url));
export const RUTA_AVISO_DE_VACUNA = fileURLToPath(new URL("flujos/aviso-de-vacuna.json", import.meta.url));
export const RUTA_INDICADORES = fileURLToPath(new URL("flujos/indicadores.json", import.meta.url));

/** El archivo con las consultas de los cuatro indicadores. Es su única fuente: aquí no se copia ninguna. */
const INDICADORES = "../datos/indicadores.sql";

/** Nodo del flujo de solicitudes → archivo del que sale su código o su consulta. */
export const FUENTES = {
  "Interpretar el mensaje": "codigo/interpretar-mensaje.js",
  "Identificar al dueño": "consultas/identificar-dueno.sql",
  "Registrar la solicitud": "consultas/registrar-solicitud.sql",
  "Redactar la respuesta": "codigo/redactar-respuesta.js",
  "Agendar la cita": "consultas/agendar-cita.sql",
  "Confirmar la cita": "codigo/confirmar-cita.js",
  "Explicar el rechazo": "codigo/explicar-rechazo.js",
  "Disculparse": "codigo/disculparse.js",
  "Consultar el contexto": "consultas/consultar-contexto.sql",
  "Preparar la consulta": "codigo/preparar-consulta.js",
  // Las herramientas del agente: el nombre del nodo es el que ve el modelo.
  "consultar_disponibilidad": "consultas/herramienta-consultar-disponibilidad.sql",
  "agendar_cita": "consultas/herramienta-agendar-cita.sql",
  "consultar_preguntas_frecuentes": "consultas/herramienta-consultar-preguntas-frecuentes.sql",
  "consultar_vacunas": "consultas/herramienta-consultar-vacunas.sql",
  "escalar_a_persona": "consultas/herramienta-escalar-a-persona.sql",
  "Decidir la atención": "codigo/decidir-atencion.js",
  "Registrar la decisión": "consultas/registrar-decision.sql",
  "Preparar la respuesta": "codigo/preparar-respuesta.js",
  "Preparar los avisos": "codigo/preparar-avisos.js",
};

/** Nodo del flujo de la bitácora → archivo del que sale su consulta. */
export const FUENTES_DE_LA_BITACORA = {
  "Últimas decisiones": "consultas/ultimas-decisiones.sql",
};

/** Nodo del flujo del recordatorio de cita → archivo del que sale su consulta o su código. */
export const FUENTES_DEL_RECORDATORIO_DE_CITA = {
  "Registrar los recordatorios": "consultas/recordatorios-de-cita.sql",
  "Redactar los recordatorios": "codigo/redactar-recordatorios.js",
  "Marcar como enviado": "consultas/marcar-recordatorio-enviado.sql",
};

/** Nodo del flujo del aviso de vacuna → archivo del que sale su consulta o su código. */
export const FUENTES_DEL_AVISO_DE_VACUNA = {
  "Registrar los avisos": "consultas/avisos-de-vacuna.sql",
  "Redactar los avisos": "codigo/redactar-avisos-de-vacuna.js",
  // Los dos flujos marcan el envío con la misma consulta.
  "Marcar como enviado": "consultas/marcar-recordatorio-enviado.sql",
};

/**
 * Nodo del flujo de indicadores → de dónde sale su consulta o su código.
 * «archivo#nombre» es una de las consultas de un archivo que trae varias.
 */
export const FUENTES_DE_LOS_INDICADORES = {
  "Hora de la clínica": "consultas/hora-de-la-clinica.sql",
  "Citas por semana": `${INDICADORES}#citas_por_semana`,
  "Porcentaje de inasistencia": `${INDICADORES}#porcentaje_de_inasistencia`,
  "Vacunas al día y vencidas": `${INDICADORES}#vacunas_al_dia_y_vencidas`,
  "Recordatorios enviados": `${INDICADORES}#recordatorios_enviados`,
  "Armar la página": "codigo/armar-indicadores.js",
};

/** Lo que define al agente, en la carpeta agente/ del repositorio. */
const AGENTE = {
  prompt: "../agente/prompt-del-sistema.md",
  esquema: "../agente/esquema-salida.json",
  configuracion: "../agente/configuracion.json",
};

/** Línea del prompt que se cambia por el esquema de la salida. */
const LUGAR_DEL_ESQUEMA = "[[ESQUEMA_DE_SALIDA]]";

/**
 * Lo único que se guarda del flujo. Al exportar, n8n añade fechas, su
 * identificador del flujo y los datos de la cuenta. Nada de eso va al
 * repositorio: del identificador sale el secreto con que Telegram firma cada
 * mensaje, y por eso lo asigna cada n8n al importar.
 */
const CLAVES_DEL_FLUJO = ["name", "active", "nodes", "connections", "settings", "pinData"];

/**
 * Identificador con que van en el repositorio la credencial de Postgres y la
 * del modelo. Es un marcador: cada quien crea las credenciales en su n8n, que
 * al importar las enlaza por su nombre.
 */
const CREDENCIAL_POR_CREAR = "pendiente-crear-en-n8n";
const CREDENCIALES_POR_CREAR = ["postgres", "googlePalmApi"];

const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), "utf8");

// import { a, b } from "./otro.js";  — la forma de importar otro módulo de codigo/.
const IMPORTACION = /^import \{[^}]+\} from "\.\/([\w-]+\.js)";\n/gm;

// import NOMBRE from "../../agente/archivo.json" with { type: "json" };  — la forma de leer un archivo de agente/.
const IMPORTACION_DE_DATOS = /^import (\w+) from "(\.\.\/\.\.\/agente\/[\w-]+\.json)" with \{ type: "json" \};\n/gm;

/**
 * Un módulo de codigo/ y, antes, los que importa, como texto sin «import» ni
 * «export»: un nodo Code de n8n no carga módulos, recibe todo su código junto.
 * Un archivo JSON de agente/ queda como una constante con su contenido.
 */
function modulo(ruta, incluidos) {
  if (incluidos.has(ruta)) return "";
  incluidos.add(ruta);
  let anteriores = "";
  const propio = leer(ruta)
    .replace(IMPORTACION, (_, importado) => {
      anteriores += modulo(`codigo/${importado}`, incluidos);
      return "";
    })
    .replace(IMPORTACION_DE_DATOS, (_, nombre, datos) => {
      // La ruta se escribe desde codigo/; aquí se lee desde la carpeta de este script.
      return `const ${nombre} = ${JSON.stringify(JSON.parse(leer(datos.replace("../../", "../"))), null, 2)};\n`;
    });
  if (/^\s*import\b/m.test(propio)) {
    throw new Error(
      `${ruta}: solo se admiten «import { ... } from "./archivo.js";» y «import NOMBRE from "../../agente/archivo.json" with { type: "json" };», en una línea cada uno.`,
    );
  }
  return `${anteriores}// ---- ${ruta} ----\n${propio.replace(/^export /gm, "").trim()}\n\n`;
}

/**
 * Las consultas de un archivo que trae varias, como datos/indicadores.sql, por su nombre.
 *
 * Cada consulta lleva encima una línea «-- nombre: ...» y termina en punto y
 * coma; en el archivo no hay otro punto y coma. De cada una se quitan las
 * líneas de comentario: queda la sentencia sola, sin el punto y coma, que es
 * como la recibe un nodo de Postgres.
 *
 * @param {string} ruta El archivo, desde la carpeta de este script.
 * @returns {Record<string, string>}
 */
export function consultasConNombre(ruta) {
  const trozos = leer(ruta).split(";");
  if (trozos.pop().trim() !== "") throw new Error(`${ruta}: la última consulta no termina en punto y coma.`);
  return Object.fromEntries(
    trozos.map((trozo) => {
      const [, nombre] = /^-- nombre: (\w+)$/m.exec(trozo) ?? [];
      if (!nombre) throw new Error(`${ruta}: cada punto y coma debe cerrar una consulta que tenga su línea «-- nombre: ...».`);
      return [nombre, trozo.replace(/^[ \t]*--.*\n/gm, "").trim()];
    }),
  );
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
  const [archivo, nombre] = ruta.split("#");
  if (nombre) {
    const consulta = consultasConNombre(archivo)[nombre];
    if (!consulta) throw new Error(`${archivo} no tiene una consulta llamada «${nombre}».`);
    return consulta;
  }
  if (ruta.endsWith(".sql")) return leer(ruta).replace(/^(--.*\n)+/, "").trim();
  // Cada archivo de nodo define «nodo»: lo que n8n ejecuta con sus datos.
  return `${modulo(ruta, new Set())}return nodo({ $input, $ });`;
}

/** El identificador del modelo de lenguaje. Está escrito en un solo lugar: agente/configuracion.json. */
export function modeloDelAgente() {
  return JSON.parse(leer(AGENTE.configuracion)).modelo;
}

/** El prompt del sistema como lo recibe el modelo: el texto de agente/ con el esquema de la salida en su lugar. */
export function promptDelSistema() {
  const prompt = leer(AGENTE.prompt).trim();
  if (prompt.split(LUGAR_DEL_ESQUEMA).length !== 2) {
    throw new Error(`agente/prompt-del-sistema.md debe tener una sola vez la línea ${LUGAR_DEL_ESQUEMA}.`);
  }
  return prompt.replace(LUGAR_DEL_ESQUEMA, JSON.stringify(JSON.parse(leer(AGENTE.esquema)), null, 2));
}

/** Nodo del flujo de solicitudes → parámetros que salen de la carpeta agente/. */
const DEL_AGENTE = {
  "Agente": (parametros) => ({ ...parametros, options: { ...parametros.options, systemMessage: promptDelSistema() } }),
  "Modelo Gemini": (parametros) => ({ ...parametros, modelName: modeloDelAgente() }),
};

/** Los flujos del repositorio, con lo que este script copia dentro de cada uno. */
export const FLUJOS = [
  { ruta: RUTA_FLUJO, nombre: "flujos/solicitudes.json", fuentes: FUENTES, delAgente: DEL_AGENTE },
  { ruta: RUTA_BITACORA, nombre: "flujos/bitacora.json", fuentes: FUENTES_DE_LA_BITACORA, delAgente: {} },
  { ruta: RUTA_RECORDATORIO_DE_CITA, nombre: "flujos/recordatorio-de-cita.json", fuentes: FUENTES_DEL_RECORDATORIO_DE_CITA, delAgente: {} },
  { ruta: RUTA_AVISO_DE_VACUNA, nombre: "flujos/aviso-de-vacuna.json", fuentes: FUENTES_DEL_AVISO_DE_VACUNA, delAgente: {} },
  { ruta: RUTA_INDICADORES, nombre: "flujos/indicadores.json", fuentes: FUENTES_DE_LOS_INDICADORES, delAgente: {} },
];

/** El nodo con el marcador en lugar del identificador que sus credenciales tienen en un n8n concreto. */
function sinCredencialLocal(nodo) {
  const propias = CREDENCIALES_POR_CREAR.filter((tipo) => nodo.credentials?.[tipo]);
  if (propias.length === 0) return nodo;
  const credentials = { ...nodo.credentials };
  for (const tipo of propias) credentials[tipo] = { ...credentials[tipo], id: CREDENCIAL_POR_CREAR };
  return { ...nodo, credentials };
}

/**
 * Devuelve un flujo como va en el repositorio: con el código, las consultas y
 * los datos del agente de los archivos, inactivo y sin lo que añade n8n al exportar.
 *
 * @param {object | object[]} leido El flujo, o la lista con un solo flujo que escribe «n8n export:workflow».
 * @param {{ fuentes: object, delAgente: object }} [descripcion] Cuál de los FLUJOS es; por defecto, el de solicitudes.
 */
export function construir(leido, { fuentes, delAgente } = FLUJOS[0]) {
  const [flujo, ...otros] = [leido].flat();
  if (!flujo || otros.length > 0) {
    throw new Error("El archivo debe tener un solo flujo.");
  }

  const pendientes = new Set([...Object.keys(fuentes), ...Object.keys(delAgente)]);
  const nodes = flujo.nodes.map(sinCredencialLocal).map((nodo) => {
    pendientes.delete(nodo.name);
    let parameters = delAgente[nodo.name]?.(nodo.parameters) ?? nodo.parameters;
    const ruta = fuentes[nodo.name];
    if (ruta) {
      // La ruta de una consulta puede terminar en «#nombre»: lo que cuenta es el archivo.
      parameters = { ...parameters, [ruta.split("#")[0].endsWith(".sql") ? "query" : "jsCode"]: fuenteDelNodo(ruta) };
    }
    return parameters === nodo.parameters ? nodo : { ...nodo, parameters };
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
  let desactualizados = 0;
  for (const descripcion of FLUJOS) {
    const actual = readFileSync(descripcion.ruta, "utf8");
    const nuevo = comoArchivo(construir(JSON.parse(actual), descripcion));
    if (nuevo === actual) {
      console.log(`${descripcion.nombre} ya está al día.`);
    } else if (process.argv.includes("--comprobar")) {
      console.error(`${descripcion.nombre} no coincide con codigo/, consultas/ y agente/. Ejecute «npm run construir».`);
      desactualizados += 1;
    } else {
      writeFileSync(descripcion.ruta, nuevo);
      console.log(`${descripcion.nombre} actualizado.`);
    }
  }
  if (desactualizados > 0) process.exit(1);
}
