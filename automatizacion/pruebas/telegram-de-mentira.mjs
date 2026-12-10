// Hace de Telegram para las pruebas, dentro del contenedor desechable de n8n.
//
//   1. Abre en 127.0.0.1:8081 una API de Telegram de mentira: anota cada
//      llamada y responde que todo salió bien. La credencial de prueba de n8n
//      apunta a esta dirección, así que nada sale hacia Telegram.
//   2. Arranca n8n y espera a que el Telegram Trigger registre su webhook.
//   3. Entrega los mensajes uno por uno en ese webhook, con el secreto que n8n
//      registró, como hace Telegram, y anota la respuesta que envió el flujo.
//   4. Imprime el resultado en JSON y termina.
//
// Uso: node telegram-de-mentira.mjs <mensajes.json>
// Cada mensaje es { actualizacion, firmado?: boolean, esperaRespuesta?: boolean }.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";

const PUERTO = 8081;
const ESPERA_ARRANQUE = 120_000;
const ESPERA_RESPUESTA = 30_000;
// Cuando no se espera respuesta, se da este tiempo para comprobar que no llega ninguna.
const ESPERA_SILENCIO = 2_500;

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
    llamadas.push({ metodo, cuerpo });
    alLlegarUnaLlamada.splice(0).forEach((revisar) => revisar());
    // getWebhookInfo responde que no hay webhook, para que n8n registre el suyo.
    const resultado = metodo === "getWebhookInfo" ? { url: "" } : metodo === "sendMessage" ? { message_id: llamadas.length } : true;
    respuesta.writeHead(200, { "content-type": "application/json" });
    respuesta.end(JSON.stringify({ ok: true, result: resultado }));
  });
});
await new Promise((listo) => api.listen(PUERTO, "127.0.0.1", listo));

const de = (metodo) => llamadas.filter((llamada) => llamada.metodo === metodo);

/** Espera a que se cumpla la condición; devuelve falso si pasa el tiempo. */
function esperar(condicion, milisegundos) {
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
}

const n8n = spawn("n8n", ["start"], { stdio: ["ignore", "pipe", "pipe"] });
let registroDeN8n = "";
n8n.stdout.on("data", (trozo) => (registroDeN8n += trozo));
n8n.stderr.on("data", (trozo) => (registroDeN8n += trozo));

const resultado = { webhook: null, entregas: [] };
if (await esperar(() => de("setWebhook").length > 0, ESPERA_ARRANQUE)) {
  resultado.webhook = de("setWebhook")[0].cuerpo;
  const { url, secret_token: secreto } = resultado.webhook;

  for (const { actualizacion, firmado = true, esperaRespuesta = true } of JSON.parse(readFileSync(process.argv[2], "utf8"))) {
    const antes = de("sendMessage").length;
    const { status } = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(firmado ? { "x-telegram-bot-api-secret-token": secreto } : {}) },
      body: JSON.stringify(actualizacion),
    });
    await esperar(() => de("sendMessage").length > antes, esperaRespuesta ? ESPERA_RESPUESTA : ESPERA_SILENCIO);
    const enviados = de("sendMessage").slice(antes).map((llamada) => llamada.cuerpo);
    resultado.entregas.push({ estado: status, enviados });
  }
} else {
  resultado.registro = registroDeN8n.slice(-4000);
}

// Al terminar este proceso termina el contenedor, y con él n8n.
process.stdout.write(`${JSON.stringify(resultado)}\n`, () => process.exit(0));
