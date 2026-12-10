// configuracion-claude.js: imprime el bloque que se pega en Claude Desktop.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { isAbsolute } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { RUTA_SERVIDOR } from "./apoyo.js";

const RUTA_GUION = fileURLToPath(new URL("../configuracion-claude.js", import.meta.url));

test("imprime un bloque JSON con rutas absolutas y sin ningún secreto", () => {
  const proceso = spawnSync(process.execPath, [RUTA_GUION], {
    env: { PATH: process.env.PATH, DATABASE_URL: "postgresql://usuario:clave-secreta@servidor/base" },
    encoding: "utf8",
  });

  assert.equal(proceso.status, 0, proceso.stderr);
  // La salida estándar es solo el bloque, para poder copiarla o redirigirla tal cual.
  const servidor = JSON.parse(proceso.stdout).mcpServers["clinica-patitas"];
  assert.deepEqual(Object.keys(servidor), ["command", "args"]);
  assert.equal(servidor.command, process.execPath);

  const [archivoDeEntorno, rutaDelServidor] = servidor.args;
  assert.equal(servidor.args.length, 2);
  assert.match(archivoDeEntorno, /^--env-file=/);
  assert.ok(isAbsolute(archivoDeEntorno.slice("--env-file=".length)), archivoDeEntorno);
  assert.equal(rutaDelServidor, RUTA_SERVIDOR);
  assert.ok(isAbsolute(rutaDelServidor));

  assert.ok(!proceso.stdout.includes("clave-secreta"), "el bloque no debe llevar la cadena de conexión");
  assert.ok(!proceso.stderr.includes("clave-secreta"));
});
