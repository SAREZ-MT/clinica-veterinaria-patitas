// Conexión a PostgreSQL: de la cadena de DATABASE_URL al grupo de conexiones,
// y cómo reconocer cada tipo de error que la base devuelve.

import pg from "pg";

const EQUIPOS_LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Parámetros de la cadena que deciden el cifrado. Se quitan porque, en «pg», lo
// que viene en la cadena pisa las opciones del código: sin esto, un «sslmode»
// escrito en DATABASE_URL cambiaría la regla de cifrado de este archivo.
const PARAMETROS_DE_CIFRADO = [
  "ssl",
  "sslmode",
  "sslcert",
  "sslkey",
  "sslrootcert",
  "sslnegotiation",
  "uselibpqcompat",
];

// Código con el que PostgreSQL marca un «raise exception». Así rechazan una
// operación las funciones de la clínica, con un mensaje pensado para mostrarse.
const REGLA_RECHAZADA = "P0001";

// Clases de error de PostgreSQL que significan «no hay base con quien hablar»:
// conexión, autenticación, base inexistente, falta de recursos y apagado.
const CLASES_SIN_SERVICIO = new Set(["08", "28", "3D", "53", "57"]);

/** La variable DATABASE_URL no sirve para conectarse. Su mensaje no repite la cadena. */
export class ErrorDeConfiguracion extends Error {}

/**
 * Convierte la cadena de conexión en las opciones del grupo de conexiones.
 *
 * Regla de cifrado: una base en este mismo equipo se usa sin cifrado; cualquier
 * otra, siempre cifrada. La cadena de certificados no se verifica: Supabase
 * firma con su propia autoridad (ver «Limitaciones conocidas» en el README).
 *
 * @param {string} cadena Valor de DATABASE_URL.
 */
export function opcionesDeConexion(cadena) {
  let direccion;
  try {
    direccion = new URL(cadena);
  } catch {
    direccion = null;
  }
  if (!direccion || !["postgresql:", "postgres:"].includes(direccion.protocol)) {
    throw new ErrorDeConfiguracion(
      "DATABASE_URL no es una dirección válida. Debe tener la forma " +
        "postgresql://usuario:clave@servidor:puerto/base.",
    );
  }

  for (const parametro of PARAMETROS_DE_CIFRADO) {
    direccion.searchParams.delete(parametro);
  }

  return {
    connectionString: direccion.toString(),
    ssl: EQUIPOS_LOCALES.has(direccion.hostname) ? false : { rejectUnauthorized: false },
    // Pocas conexiones y por poco tiempo: el plan gratuito de Supabase admite pocas.
    max: 2,
    idleTimeoutMillis: 30_000,
    // Límites de espera, para responder con un error en vez de quedarse colgado.
    connectionTimeoutMillis: 10_000,
    query_timeout: 15_000,
    // Deja terminar el proceso cuando Claude Desktop cierra la conversación.
    allowExitOnIdle: true,
  };
}

/**
 * Abre el grupo de conexiones. No se conecta todavía: lo hace con la primera consulta.
 *
 * @param {string} cadena Valor de DATABASE_URL.
 */
export function conectarBase(cadena) {
  const grupo = new pg.Pool(opcionesDeConexion(cadena));

  // Una conexión en reposo que se cae no debe tumbar el servidor.
  grupo.on("error", (error) => {
    console.error("[clinica-patitas] se cerró una conexión en reposo:", error.message);
  });

  return {
    /** Ejecuta una consulta con parámetros y devuelve sus filas. */
    async filas(sql, valores = []) {
      const resultado = await grupo.query(sql, valores);
      return resultado.rows;
    },
  };
}

/** La base rechazó la operación por una regla de la clínica; su mensaje se puede mostrar. */
export function esReglaRechazada(error) {
  return error instanceof pg.DatabaseError && error.code === REGLA_RECHAZADA;
}

/** No se pudo hablar con la base: red caída, tiempo de espera agotado o acceso negado. */
export function esFalloDeConexion(error) {
  if (error instanceof pg.DatabaseError) {
    return CLASES_SIN_SERVICIO.has(String(error.code).slice(0, 2));
  }
  // Errores de red de Node (ECONNREFUSED, ENOTFOUND...) y avisos de «pg» y de TLS.
  const esErrorDeRed = typeof error?.code === "string" && /^E[A-Z_]+$/.test(error.code);
  return esErrorDeRed || /timeout|connection terminated|certificate|ssl/i.test(error?.message ?? "");
}
