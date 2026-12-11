// Deja abierta la API de Telegram de mentira dentro del n8n desechable que
// queda encendido mientras dura un archivo de pruebas (apoyo.js, «abrirN8n»).
// Es el proceso principal de ese contenedor: mientras corre, la prueba ejecuta
// flujos con «n8n execute» y revisa la base entre una ejecución y otra.
//
// La prueba y este proceso se entienden con dos archivos del contenedor:
//   /tmp/telegram/bloqueados.json   lo escribe la prueba: los chats que
//                                    rechazan los mensajes en este momento
//   /tmp/telegram/mensajes.jsonl    lo escribe este proceso: una línea por
//                                    cada mensaje que un flujo intentó enviar,
//                                    { cuerpo, rechazado }
//
// Uso: node telegram-en-espera.mjs

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { abrirApiDeTelegram } from "./api-de-telegram.mjs";

const CARPETA = "/tmp/telegram";
const BLOQUEADOS = `${CARPETA}/bloqueados.json`;
const MENSAJES = `${CARPETA}/mensajes.jsonl`;

mkdirSync(CARPETA, { recursive: true });
writeFileSync(MENSAJES, "");

await abrirApiDeTelegram(
  () => (existsSync(BLOQUEADOS) ? JSON.parse(readFileSync(BLOQUEADOS, "utf8")) : []),
  ({ metodo, cuerpo, rechazado }) => {
    if (metodo === "sendMessage") appendFileSync(MENSAJES, `${JSON.stringify({ cuerpo, rechazado })}\n`);
  },
);
// La API queda escuchando: el proceso termina cuando la prueba borra el contenedor.
