// La API de Telegram de mentira que usan las pruebas dentro del n8n desechable.
//
// Escucha en 127.0.0.1:8081, anota cada llamada y responde que todo salió
// bien, salvo lo que la API real también rechaza: un chat que bloqueó al bot y
// un texto de más de 4096 caracteres. La credencial de prueba de n8n apunta a
// esta dirección, así que nada sale hacia Telegram.
//
// La abren telegram-de-mentira.mjs (una conversación con el bot) y
// telegram-en-espera.mjs (los flujos que se ejecutan uno por uno).

import http from "node:http";

const PUERTO = 8081;

// Telegram admite de 1 a 4096 caracteres en el texto de un mensaje, contados
// después de leer las entidades: en modo HTML, «&amp;» cuenta como un carácter.
const LARGO_MAXIMO_DEL_TEXTO = 4096;

/** Cuántos caracteres tiene el texto de un mensaje como los cuenta Telegram. */
function largoDelTexto({ text, parse_mode: modo } = {}) {
  const texto = String(text ?? "");
  return (modo === "HTML" ? texto.replace(/&(?:lt|gt|amp|quot);/g, "x") : texto).length;
}

/** El rechazo de Telegram para un mensaje, con las palabras de la API real, o nada si lo acepta. */
function rechazoDe(cuerpo, chatsBloqueados) {
  if (chatsBloqueados.map(String).includes(String(cuerpo?.chat_id))) {
    return { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" };
  }
  if (largoDelTexto(cuerpo ?? {}) > LARGO_MAXIMO_DEL_TEXTO) {
    return { ok: false, error_code: 400, description: "Bad Request: message is too long" };
  }
  return null;
}

/**
 * Abre la API y devuelve lo que va anotando.
 *
 * @param {() => (number | string)[]} chatsBloqueados Los chats que rechazan los
 *   mensajes en este momento, como cuando alguien bloquea al bot. Se pregunta
 *   en cada mensaje: una prueba puede bloquear un chat y desbloquearlo después.
 * @param {(llamada: { metodo: string, cuerpo: object | null, rechazado: boolean }) => void} [alAnotar]
 *   Se llama con cada llamada, después de anotarla.
 * @returns {Promise<{ de: (metodo: string) => object[], esperar: (condicion: () => boolean, milisegundos: number) => Promise<boolean> }>}
 *   `de` entrega las llamadas a un método, en orden; `esperar` aguarda a que se
 *   cumpla una condición y devuelve falso si pasa el tiempo.
 */
export async function abrirApiDeTelegram(chatsBloqueados, alAnotar = () => {}) {
  /** Llamadas que n8n le hizo a la API de mentira, en orden. */
  const llamadas = [];
  let alLlegarUnaLlamada = [];

  const api = http.createServer((peticion, respuesta) => {
    let texto = "";
    peticion.on("data", (trozo) => (texto += trozo));
    peticion.on("end", () => {
      // La ruta es /bot<credencial>/<método>, igual que en la API real.
      const metodo = peticion.url.split("/").pop();
      const cuerpo = texto ? JSON.parse(texto) : null;
      const rechazo = metodo === "sendMessage" ? rechazoDe(cuerpo, chatsBloqueados()) : null;
      const llamada = { metodo, cuerpo, rechazado: rechazo !== null };
      llamadas.push(llamada);
      alAnotar(llamada);
      alLlegarUnaLlamada.splice(0).forEach((revisar) => revisar());
      respuesta.setHeader("content-type", "application/json");
      if (rechazo) {
        respuesta.writeHead(rechazo.error_code);
        respuesta.end(JSON.stringify(rechazo));
        return;
      }
      // getWebhookInfo responde que no hay webhook, para que n8n registre el suyo.
      const resultado = metodo === "getWebhookInfo" ? { url: "" } : metodo === "sendMessage" ? { message_id: llamadas.length } : true;
      respuesta.writeHead(200);
      respuesta.end(JSON.stringify({ ok: true, result: resultado }));
    });
  });
  await new Promise((listo) => api.listen(PUERTO, "127.0.0.1", listo));

  return {
    de: (metodo) => llamadas.filter((llamada) => llamada.metodo === metodo),
    esperar(condicion, milisegundos) {
      return new Promise((resolver) => {
        const limite = setTimeout(() => resolver(false), milisegundos);
        const revisar = () => {
          if (condicion()) {
            clearTimeout(limite);
            resolver(true);
          } else {
            alLlegarUnaLlamada.push(revisar);
          }
        };
        revisar();
      });
    },
  };
}
