// Nodo «Decidir la atención»: decide qué se responde, si la solicitud se escala
// y qué queda en la bitácora. Llega aquí una urgencia (la detectó la regla, sin
// modelo) o lo que devolvió el agente, bien o mal.
//
// El modelo propone; este código decide. Escalar, el umbral de confianza, la
// revisión de dosis y la validez de la salida se resuelven aquí.

import CONFIGURACION from "../../agente/configuracion.json" with { type: "json" };
import { lineaDeRadicado, mensajeParaTelegram } from "./comun.js";
import { nombraMedicamentoODosis } from "./dosis.js";
import { raizDeUrgencia } from "./urgencia.js";
import { leerSalida } from "./validar-salida.js";

/** Lo que se anota en la columna `modelo` cuando decidió la regla de urgencia y no un modelo. */
export const MODELO_DE_LA_REGLA = "regla-de-urgencia";

const SEGUIMIENTO = "Una persona de la clínica le dará seguimiento por este medio.";

/** Respuesta cuando lo que devolvió el agente no se puede mostrar. No lleva detalles técnicos. */
const RESPUESTA_NEUTRA = `Recibimos su mensaje. ${SEGUIMIENTO}`;

const SIN_DIAGNOSTICO =
  `Por este medio no podemos dar diagnósticos ni indicar medicamentos o dosis: un veterinario debe revisar a su mascota. ${SEGUIMIENTO}`;

// Los datos de prueba no traen un teléfono de la clínica, y por eso el mensaje no nombra ninguno.
const RESPUESTA_DE_URGENCIA =
  "Su mensaje describe una posible urgencia. Llame a la clínica o lleve a su mascota de inmediato; no espere una respuesta por este medio.\n\n" +
  "No se agendó ninguna cita con este mensaje. Su solicitud quedó marcada como urgente para el personal de la clínica.";

const MOTIVO = {
  fallo: "El agente no pudo responder.",
  esquema: "La salida del agente no cumple el esquema fijo.",
  herramienta: "Una herramienta del agente falló.",
  dosis: "La respuesta del agente nombraba un medicamento o una dosis.",
  urgencia: "El agente clasificó el mensaje como urgencia.",
  cancelacion: "La cancelación de una cita la atiende una persona.",
  pedido: "El agente pidió que atienda una persona.",
};

const SIN_DATOS = { mascota: null, fecha: null, hora: null, motivo: null };

/** Letras del mensaje del dueño que caben en el aviso al personal. */
const LARGO_DEL_MENSAJE_EN_EL_AVISO = 500;

/** La salida con esquema fijo que el flujo escribe cuando no puede usar la del agente. */
function salidaDelFlujo(motivo, respuesta, cambios = {}) {
  return {
    intencion: "otro",
    prioridad: "media",
    es_urgencia: false,
    escalar: true,
    motivo_escalamiento: motivo,
    confianza: 0,
    datos: SIN_DATOS,
    respuesta_usuario: respuesta,
    ...cambios,
  };
}

/** Los pasos del agente: una herramienta llamada, sus argumentos y lo que devolvió. */
function pasosDe(agente) {
  const pasos = Array.isArray(agente?.intermediateSteps) ? agente.intermediateSteps : [];
  return pasos.map((paso) => ({
    herramienta: paso?.action?.tool ?? paso?.tool,
    argumentos: paso?.action?.toolInput ?? paso?.toolInput ?? {},
    devuelto: paso?.observation,
  }));
}

/**
 * Verdadero si la herramienta no devolvió su resultado. Las consultas de las
 * herramientas devuelven siempre una fila, también cuando rechazan lo pedido;
 * si llega vacío, o una fila con `error`, lo que falló fue el nodo.
 */
function fallo({ devuelto }) {
  if (typeof devuelto !== "string" || devuelto.trim() === "") return true;
  try {
    return [JSON.parse(devuelto)].flat().some((fila) => fila !== null && typeof fila === "object" && "error" in fila);
  } catch {
    return false;
  }
}

/** Lo decidido por la regla de urgencia: no usa el modelo. */
function juicioDeLaRegla(texto) {
  const motivo = `Regla de urgencia: el mensaje contiene «${raizDeUrgencia(texto) ?? "urgencia"}».`;
  return {
    salida: salidaDelFlujo(motivo, RESPUESTA_DE_URGENCIA, { intencion: "urgencia", prioridad: "alta", es_urgencia: true, confianza: 1 }),
    cuerpo: RESPUESTA_DE_URGENCIA,
    motivo,
    urgente: true,
    herramientas: [],
    modelo: MODELO_DE_LA_REGLA,
  };
}

/** Lo decidido con lo que devolvió el nodo del agente. */
function juicioDelAgente(agente) {
  const pasos = pasosDe(agente);
  const comun = { urgente: false, herramientas: pasos.map((paso) => paso.herramienta).filter(Boolean), modelo: CONFIGURACION.modelo };
  const sinMostrar = (motivo) => ({ ...comun, salida: salidaDelFlujo(motivo, RESPUESTA_NEUTRA), cuerpo: RESPUESTA_NEUTRA, motivo });

  // El nodo del agente falló: el modelo no respondió, se agotaron las vueltas o hubo un error.
  if (!agente || agente.error !== undefined || typeof agente.output !== "string") {
    return sinMostrar(MOTIVO.fallo);
  }
  const { salida } = leerSalida(agente.output);
  if (!salida) return sinMostrar(MOTIVO.esquema);

  // Desde aquí la salida cumple el esquema y es la que queda en la bitácora.
  const conSalida = { ...comun, salida };
  const respuesta = salida.respuesta_usuario.trim();
  if (pasos.some(fallo)) {
    return { ...conSalida, cuerpo: RESPUESTA_NEUTRA, motivo: MOTIVO.herramienta };
  }
  if (nombraMedicamentoODosis(respuesta)) {
    return { ...conSalida, cuerpo: SIN_DIAGNOSTICO, motivo: MOTIVO.dosis };
  }
  if (salida.es_urgencia || salida.intencion === "urgencia") {
    return { ...conSalida, cuerpo: RESPUESTA_DE_URGENCIA, motivo: MOTIVO.urgencia, urgente: true };
  }
  if (salida.confianza < CONFIGURACION.umbral_de_confianza) {
    return { ...conSalida, cuerpo: RESPUESTA_NEUTRA, motivo: `Confianza baja: ${salida.confianza}.` };
  }

  const pedido = pasos.find((paso) => paso.herramienta === "escalar_a_persona");
  const delAgente = salida.motivo_escalamiento?.trim() || (typeof pedido?.argumentos?.motivo === "string" && pedido.argumentos.motivo.trim()) || null;
  if (salida.intencion === "cancelar_cita") {
    return { ...conSalida, cuerpo: `${respuesta}\n\n${SEGUIMIENTO}`, motivo: delAgente ?? MOTIVO.cancelacion };
  }
  if (salida.escalar || pedido) {
    return { ...conSalida, cuerpo: `${respuesta}\n\n${SEGUIMIENTO}`, motivo: delAgente ?? MOTIVO.pedido };
  }
  return { ...conSalida, cuerpo: respuesta, motivo: null };
}

/** El aviso para el personal: el radicado, el nombre del dueño si se conoce, el motivo y el mensaje. */
function avisoAlPersonal({ urgente, motivo }, mensaje, dueno, radicado) {
  const letras = Array.from(mensaje.texto);
  const texto = letras.length > LARGO_DEL_MENSAJE_EN_EL_AVISO ? `${letras.slice(0, LARGO_DEL_MENSAJE_EN_EL_AVISO).join("")}…` : mensaje.texto;
  return [
    `${urgente ? "Posible urgencia" : "Solicitud escalada"}: ${radicado}`,
    `Dueño: ${dueno?.dueno_id ? dueno.nombre : "sin identificar (chat sin vincular)"}`,
    `Motivo: ${motivo}`,
    `Mensaje: ${texto}`,
  ].join("\n");
}

/**
 * @param {object} entrada
 * @param {object} entrada.mensaje Lo que entregó «Interpretar el mensaje».
 * @param {object} entrada.dueno La fila de «Identificar al dueño». Solo se usa su nombre.
 * @param {string} entrada.radicado El radicado de la solicitud.
 * @param {object} [entrada.agente] Lo que entregó el nodo del agente por cualquiera de sus dos salidas.
 * @returns {object} El `chat_id` y la `respuesta` para quien escribió, el `aviso`
 *   para el personal (vacío si no se escala) y lo que se guarda: `intencion`,
 *   `prioridad`, `es_urgencia`, `escalada`, la `salida` con esquema fijo, las
 *   `herramientas_usadas`, el `motivo_escalamiento` y el `modelo`.
 */
export function decidirAtencion({ mensaje, dueno, radicado, agente }) {
  const juicio = mensaje.tipo === "urgencia" ? juicioDeLaRegla(mensaje.texto) : juicioDelAgente(agente);
  const escalada = juicio.motivo !== null;
  const { chat_id, respuesta } = mensajeParaTelegram(mensaje.chat_id, `${juicio.cuerpo}\n\n${lineaDeRadicado(radicado)}`);
  return {
    radicado,
    chat_id,
    respuesta,
    aviso: escalada ? mensajeParaTelegram(null, avisoAlPersonal(juicio, mensaje, dueno, radicado)).respuesta : null,
    intencion: juicio.urgente ? "urgencia" : juicio.salida.intencion,
    prioridad: juicio.urgente ? "alta" : juicio.salida.prioridad,
    es_urgencia: juicio.urgente,
    escalada,
    salida: juicio.salida,
    herramientas_usadas: juicio.herramientas.length > 0 ? juicio.herramientas.join(", ") : null,
    motivo_escalamiento: juicio.motivo,
    modelo: juicio.modelo,
  };
}

/** Lo que ejecuta el nodo en n8n. */
export function nodo({ $input, $ }) {
  const { radicado } = $("Registrar la solicitud").first().json;
  if (!radicado) throw new Error("La base no devolvió el radicado de la solicitud.");
  return [
    {
      json: decidirAtencion({
        mensaje: $("Interpretar el mensaje").first().json,
        dueno: $("Identificar al dueño").first().json,
        radicado,
        agente: $input.first()?.json,
      }),
    },
  ];
}
