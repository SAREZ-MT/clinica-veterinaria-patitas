// Imprime el bloque que registra este servidor en Claude Desktop, con las rutas
// absolutas de este equipo.
//
// Uso (desde cualquier carpeta):
//   node mcp/configuracion-claude.js
//
// El bloque no lleva ninguna clave: le indica a Node que lea las variables del
// archivo .env de la raíz del repositorio. Este guion no abre ese archivo; solo
// escribe su ruta.

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const carpetaMcp = dirname(fileURLToPath(import.meta.url));

const bloque = {
  mcpServers: {
    "clinica-patitas": {
      // Ruta completa de Node: Claude Desktop no siempre lo encuentra por su nombre.
      command: process.execPath,
      args: [`--env-file=${resolve(carpetaMcp, "..", ".env")}`, resolve(carpetaMcp, "server.js")],
    },
  },
};

// Las indicaciones van a la salida de errores para que la salida estándar sea solo el bloque.
console.error("Pegue este bloque en el archivo de configuración de Claude Desktop:");
console.error("  macOS:   ~/Library/Application Support/Claude/claude_desktop_config.json");
console.error("  Windows: %APPDATA%\\Claude\\claude_desktop_config.json");
console.error("");
console.log(JSON.stringify(bloque, null, 2));
