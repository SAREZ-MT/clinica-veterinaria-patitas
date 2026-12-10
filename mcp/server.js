// Servidor MCP de la Clínica Veterinaria Patitas.
//
// Permite al personal consultar y gestionar mascotas, citas y vacunas desde
// Claude Desktop. Las reglas del negocio viven en la base de datos; aquí solo
// se validan las entradas, se consulta la base y se redacta la respuesta.
//
// La salida estándar es el canal del protocolo MCP: todo aviso va a la salida
// de errores (console.error), nunca a console.log.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { conectarBase, ErrorDeConfiguracion } from "./src/base-de-datos.js";
import * as consultas from "./src/consultas.js";
import { ErrorDeUso, protegida } from "./src/respuestas.js";
import * as textos from "./src/textos.js";
import * as validar from "./src/validaciones.js";

// --- Conexión a la base ------------------------------------------------------

/** Abre la base con la cadena de DATABASE_URL. Si no sirve, explica por qué y termina. */
function abrirBase() {
  const cadena = process.env.DATABASE_URL;
  if (!cadena) {
    console.error(
      "Falta la variable de entorno DATABASE_URL, con la cadena de conexión a la base " +
        "de la clínica. Vea «Conexión a la base» en mcp/README.md.",
    );
    process.exit(1);
  }
  try {
    return conectarBase(cadena);
  } catch (error) {
    if (error instanceof ErrorDeConfiguracion) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const base = abrirBase();

/**
 * Encuentra una mascota por su identificador (M-001) o por su nombre exacto.
 * Si no existe, o si varias comparten el nombre, lanza un error que dice qué hacer.
 */
async function encontrarMascota(texto) {
  if (/^M-\d+$/i.test(texto)) {
    const identificador = texto.toUpperCase();
    const [mascota] = await consultas.mascotaPorIdentificador(base, identificador);
    if (!mascota) {
      throw new ErrorDeUso(
        `No existe una mascota con el identificador ${identificador}. ` +
          "Use buscar_mascota para encontrarla por su nombre o por el documento del dueño.",
      );
    }
    return mascota;
  }

  const candidatas = await consultas.mascotasPorNombre(base, texto);
  if (candidatas.length === 0) {
    throw new ErrorDeUso(
      `No hay ninguna mascota con el nombre «${texto}». ` +
        "Use buscar_mascota para encontrarla por parte del nombre o por el documento del dueño.",
    );
  }
  if (candidatas.length > 1) {
    throw new ErrorDeUso(
      [
        `Hay varias mascotas con el nombre «${texto}». Repita la solicitud con el identificador de una:`,
        ...candidatas.map(textos.fichaDeMascota),
      ].join("\n"),
    );
  }
  return candidatas[0];
}

// --- Herramientas ------------------------------------------------------------

const server = new McpServer({ name: "clinica-patitas", version: "1.0.0" });

server.tool(
  "buscar_mascota",
  "Busca mascotas por su nombre, completo o una parte, o por el documento de identidad del " +
    "dueño. Devuelve la ficha de cada una: identificador, especie, raza, fecha de nacimiento, " +
    "nombre del dueño, los últimos dígitos de su teléfono y sus citas programadas. Úsela primero " +
    "cuando necesite el identificador de una mascota o el de una de sus citas.",
  {
    termino: validar.termino.describe(
      "Nombre de la mascota, o parte de él, o el documento del dueño. Ejemplos: Luna, 90000001.",
    ),
  },
  protegida("buscar_mascota", async ({ termino }) => {
    const mascotas = await consultas.buscarMascotas(base, termino);
    return textos.resultadoDeBusqueda(mascotas, consultas.LIMITE_DE_BUSQUEDA);
  }),
);

server.tool(
  "disponibilidad",
  "Consulta los horarios de cita que siguen libres en una fecha y cuántos cupos tiene cada " +
    "uno. La clínica atiende de lunes a sábado, de 08:00 a 17:30, en citas de 30 minutos. " +
    "Úsela antes de agendar una cita.",
  {
    fecha: validar.fecha.describe("Fecha a consultar, en formato AAAA-MM-DD. Ejemplo: 2026-12-21."),
  },
  protegida("disponibilidad", async ({ fecha }) => {
    const situacion = await consultas.situacionDeLaFecha(base, fecha);
    if (situacion.ya_paso) {
      throw new ErrorDeUso(`La fecha ${fecha} ya pasó. Hoy es ${situacion.hoy} en la clínica.`);
    }
    if (situacion.dia_de_la_semana === 7) {
      throw new ErrorDeUso(
        `El ${fecha} es domingo y la clínica no atiende. Elija un día de lunes a sábado.`,
      );
    }
    const horarios = await consultas.horariosLibres(base, fecha);
    return textos.horariosDelDia(fecha, situacion.dia_de_la_semana, horarios);
  }),
);

server.tool(
  "agendar_cita",
  "Agenda una cita para una mascota y le asigna un veterinario libre. Modifica datos: úsela " +
    "solo cuando el usuario pida agendar. La base rechaza la cita si el horario está lleno, ya " +
    "pasó, cae en domingo o queda fuera de la atención (lunes a sábado, de 08:00 a 17:30, cada " +
    "30 minutos), o si la mascota ya tiene cita a esa hora.",
  {
    mascota: validar.mascota.describe(
      "Identificador de la mascota (por ejemplo, M-001) o su nombre exacto.",
    ),
    fecha: validar.fecha.describe("Fecha de la cita, en formato AAAA-MM-DD. Ejemplo: 2026-12-21."),
    hora: validar.hora.describe("Hora de inicio, en formato HH:MM de 24 horas. Ejemplo: 09:30."),
    motivo: validar.motivo.describe("Motivo de la consulta. Ejemplo: vacunación anual."),
  },
  protegida("agendar_cita", async ({ mascota, fecha, hora, motivo }) => {
    const encontrada = await encontrarMascota(mascota);
    const cita = await consultas.agendarCita(base, {
      idMascota: encontrada.id_mascota,
      fecha,
      hora,
      motivo,
    });
    return textos.citaAgendada(encontrada, cita, { fecha, hora, motivo });
  }),
);

server.tool(
  "cancelar_cita",
  "Cancela una cita programada y libera su horario. Modifica datos: úsela solo cuando el " +
    "usuario pida cancelar. No se puede cancelar una cita ya atendida, con inasistencia o ya " +
    "cancelada. El identificador de la cita aparece al agendarla y en la ficha que devuelve " +
    "buscar_mascota.",
  {
    id_cita: validar.idCita.describe("Identificador de la cita. Ejemplo: C-0012."),
  },
  protegida("cancelar_cita", async ({ id_cita }) => {
    const cita = await consultas.cancelarCita(base, id_cita);
    return textos.citaCancelada(cita);
  }),
);

server.tool(
  "historial_vacunas",
  "Muestra las vacunas aplicadas a una mascota y cuándo le toca la próxima dosis de cada " +
    "vacuna de su plan, con su estado: al día, vencida o sin registro.",
  {
    mascota: validar.mascota.describe(
      "Identificador de la mascota (por ejemplo, M-001) o su nombre exacto.",
    ),
  },
  protegida("historial_vacunas", async ({ mascota }) => {
    const encontrada = await encontrarMascota(mascota);
    const [aplicadas, proximas] = await Promise.all([
      consultas.dosisAplicadas(base, encontrada.id_mascota),
      consultas.proximasDosisDe(base, encontrada.id_mascota),
    ]);
    return textos.historialDeVacunas(encontrada, aplicadas, proximas);
  }),
);

server.tool(
  "vacunas_proximas",
  "Lista las mascotas a las que les toca una dosis de vacuna en los próximos días, contando " +
    "desde hoy. Sirve para avisar a los dueños con anticipación.",
  {
    dias: validar.dias.describe("Cuántos días hacia adelante revisar, de 1 a 90. Ejemplo: 7."),
  },
  protegida("vacunas_proximas", async ({ dias }) => {
    const [dosis, hoy] = await Promise.all([
      consultas.dosisProximas(base, dias),
      consultas.fechaDeHoy(base),
    ]);
    return textos.dosisProximas(dosis, dias, hoy);
  }),
);

server.tool(
  "vacunas_vencidas",
  "Lista las mascotas con vacunas vencidas: la dosis ya debía haberse aplicado y no está " +
    "registrada. Sin mes devuelve todas. Con mes, solo las que tocaban en ese mes; para " +
    "«este mes», envíe el mes en curso.",
  {
    mes: validar.mes
      .optional()
      .describe("Mes en formato AAAA-MM. Ejemplo: 2026-12. Si se omite, se listan todas."),
  },
  protegida("vacunas_vencidas", async ({ mes }) => {
    const [dosis, hoy] = await Promise.all([
      consultas.dosisVencidas(base, mes),
      consultas.fechaDeHoy(base),
    ]);
    return textos.dosisVencidas(dosis, mes, hoy);
  }),
);

// --- Arranque ----------------------------------------------------------------

await server.connect(new StdioServerTransport());
