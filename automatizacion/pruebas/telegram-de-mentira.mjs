// Hace de Telegram para las pruebas, dentro del contenedor desechable de n8n.
//
//   1. Abre en 127.0.0.1:8081 una API de Telegram de mentira: anota cada
//      llamada y responde que todo salió bien. La credencial de prueba de n8n
//      apunta a esta dirección, así que nada sale hacia Telegram.
//   2. Abre el modelo de lenguaje de mentira (modelo-de-mentira.mjs).
//   3. Arranca n8n y espera a que el Telegram Trigger registre su webhook.
//   4. Entrega los mensajes uno por uno en ese webhook, con el secreto que n8n
//      registró, como hace Telegram, y anota los mensajes que envió el flujo y
//      lo que le pidió al modelo.
//   5. Detiene n8n, imprime el resultado en JSON y termina.
//
// Uso: node telegram-de-mentira.mjs <conversacion.json>
// El archivo es { mensajes, chatsBloqueados }. Cada mensaje es
//   { actualizacion, firmado?, esperaRespuesta?, envios?, modelo? }
// «envios» es cuántos mensajes debe enviar el flujo (la respuesta y los avisos
// al personal) y «modelo», el guion del modelo de mentira para ese mensaje.
// Un chat bloqueado rechaza los mensajes, como cuando alguien bloquea al bot.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";

import { abrirModelo, empezarMensaje, terminarMensaje } from "./modelo-de-mentira.mjs";

const PUERTO = 8081;
const ESPERA_ARRANQUE = 120_000;
const ESPERA_RESPUESTA = 30_000;
// La primera vez que corre el agente, n8n carga sus módulos: se le da más tiempo.
const ESPERA_DEL_AGENTE = 90_000;
// Cuando no se espera respuesta, se da este tiempo para comprobar que no llega ninguna.
const ESPERA_SILENCIO = 2_500;
// Cuando se esperan varios mensajes, se da este tiempo para comprobar que no llega ninguno de más.
const ESPERA_DE_SOBRA = 1_000;
const ESPERA_AL_DETENER = 20_000;

const { mensajes, chatsBloqueados = [] } = JSON.parse(readFileSync(process.argv[2], "utf8"));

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
    const bloqueado = metodo === "sendMessage" && chatsBloqueados.map(String).includes(String(cuerpo?.chat_id));
    llamadas.push({ metodo, cuerpo, bloqueado });
    alLlegarUnaLlamada.splice(0).forEach((revisar) => revisar());
    respuesta.setHeader("content-type", "application/json");
    if (bloqueado) {
      respuesta.writeHead(403);
      respuesta.end(JSON.stringify({ ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }));
      return;
    }
    // getWebhookInfo responde que no hay webhook, para que n8n registre el suyo.
    const resultado = metodo === "getWebhookInfo" ? { url: "" } : metodo === "sendMessage" ? { message_id: llamadas.length } : true;
    respuesta.writeHead(200);
    respuesta.end(JSON.stringify({ ok: true, result: resultado }));
  });
});
await new Promise((listo) => api.listen(PUERTO, "127.0.0.1", listo));
await abrirModelo();

const de = (metodo) => llamadas.filter((llamada) => llamada.metodo === metodo);
const pausa = (milisegundos) => new Promise((seguir) => setTimeout(seguir, milisegundos));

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
const n8nTermino = new Promise((listo) => n8n.on("exit", listo));

const resultado = { webhook: null, entregas: [] };
if (await esperar(() => de("setWebhook").length > 0, ESPERA_ARRANQUE)) {
  resultado.webhook = de("setWebhook")[0].cuerpo;
  const { url, secret_token: secreto } = resultado.webhook;

  for (const { actualizacion, firmado = true, esperaRespuesta = true, envios, modelo } of mensajes) {
    const antes = de("sendMessage").length;
    empezarMensaje(modelo);
    const { status } = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(firmado ? { "x-telegram-bot-api-secret-token": secreto } : {}) },
      body: JSON.stringify(actualizacion),
    });
    const esperados = esperaRespuesta ? (envios ?? 1) : 1;
    const plazo = !esperaRespuesta ? ESPERA_SILENCIO : modelo ? ESPERA_DEL_AGENTE : ESPERA_RESPUESTA;
    await esperar(() => de("sendMessage").length >= antes + esperados, plazo);
    if (envios !== undefined) await pausa(ESPERA_DE_SOBRA);

    const intentos = de("sendMessage").slice(antes);
    const entrega = { estado: status, enviados: intentos.filter((llamada) => !llamada.bloqueado).map((llamada) => llamada.cuerpo) };
    // Lo que sigue solo aparece cuando ocurrió: así, comparar una entrega con
    // «un solo mensaje enviado» comprueba también que no se llamó al modelo.
    const rechazados = intentos.filter((llamada) => llamada.bloqueado).map((llamada) => llamada.cuerpo);
    if (rechazados.length > 0) entrega.rechazados = rechazados;
    const { peticiones, sinUsar } = terminarMensaje();
    if (peticiones.length > 0 || sinUsar > 0) entrega.modelo = { peticiones, turnos_sin_usar: sinUsar };
    resultado.entregas.push(entrega);
  }
} else {
  resultado.registro = registroDeN8n.slice(-4000);
}

// n8n se detiene antes de terminar: lo que siga en el contenedor (por ejemplo,
// ejecutar otro flujo con «n8n execute») encuentra la base de n8n libre.
n8n.kill("SIGTERM");
await Promise.race([n8nTermino, pausa(ESPERA_AL_DETENER)]);
process.stdout.write(`${JSON.stringify(resultado)}\n`, () => process.exit(0));
