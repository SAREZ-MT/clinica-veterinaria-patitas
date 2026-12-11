# Servidor MCP

Servidor MCP propio de la Clínica Veterinaria Patitas. Con él, el personal consulta y gestiona mascotas, citas y vacunas desde Claude Desktop, escribiendo en español. Está hecho en Node.js con el SDK oficial (`@modelcontextprotocol/sdk`), con el mismo estilo de las prácticas del curso.

| Contenido | Estado |
|---|---|
| Código del servidor y `package.json` | Hecho: siete herramientas |
| Pruebas automáticas | Hecho: 62 pruebas |
| Pruebas con el MCP Inspector | Hecho en línea de comandos: [evidencias/inspector-cli.md](evidencias/inspector-cli.md). Faltan las capturas de la interfaz web |
| Bloque de configuración para Claude Desktop | Hecho: [Registrar en Claude Desktop](#registrar-en-claude-desktop) |
| Uso desde Claude Desktop contra Supabase | Pendiente: lo ejecuta el autor |

## Ruta rápida

Requisitos: Node.js 20.6 o superior y el archivo `.env` de la raíz con `DATABASE_URL` ([guía de configuración](../docs/configuracion-manual.md#variables-de-entorno)).

1. Instalar las dependencias:

   ```bash
   cd mcp
   npm install
   ```

2. Imprimir el bloque de Claude Desktop con las rutas de este equipo:

   ```bash
   node configuracion-claude.js
   ```

3. Pegar el bloque en el archivo de configuración de Claude Desktop y reiniciar la aplicación ([detalle](#registrar-en-claude-desktop)).
4. Preguntar en Claude Desktop: «¿Qué mascotas tienen vacunas vencidas este mes?».

## Herramientas

Siete herramientas: cinco de consulta y dos que modifican datos. El enunciado exige al menos cuatro.

| Herramienta | Tipo | Parámetros | Qué devuelve |
|---|---|---|---|
| `buscar_mascota` | Consulta | `termino`: nombre o parte del nombre de la mascota, o documento del dueño | Ficha de cada mascota: identificador, especie, raza, nacimiento, nombre del dueño, final del teléfono y citas programadas |
| `disponibilidad` | Consulta | `fecha` | Horarios libres del día y cupos de cada uno |
| `agendar_cita` | Modifica | `mascota`, `fecha`, `hora`, `motivo` | Identificador de la cita y veterinario asignado |
| `cancelar_cita` | Modifica | `id_cita` | Confirmación y horario que quedó libre |
| `historial_vacunas` | Consulta | `mascota` | Dosis aplicadas y próxima dosis de cada vacuna del plan, con su estado |
| `vacunas_proximas` | Consulta | `dias` | Dosis que tocan entre hoy y ese plazo |
| `vacunas_vencidas` | Consulta | `mes` (opcional) | Dosis vencidas; con `mes`, solo las que tocaban ese mes |

`mascota` admite el identificador (`M-001`) o el nombre exacto. Si varias mascotas comparten el nombre, la herramienta no hace nada y lista las candidatas con su identificador.

El identificador que pide `cancelar_cita` aparece al agendar y en la ficha que devuelve `buscar_mascota`.

Ejemplo de respuesta de `vacunas_vencidas` con `mes` = `2026-12`, sobre los datos de prueba:

```text
Vacunas vencidas que tocaban en 2026-12 (3). Hoy es 2026-12-09 en la clínica.
- tocaba el 2026-12-01 (hace 8 días) · Rocky (M-003), perro · rabia · dueño: Paula Vélez · teléfono que termina en 8899
- tocaba el 2026-12-06 (hace 3 días) · Sasha (M-028), perro · múltiple · dueño: Antonia Pineda · teléfono que termina en 0128
- tocaba el 2026-12-08 (hace 1 día) · Duke (M-025), perro · múltiple · dueño: Emilio Bedoya · teléfono que termina en 0125
```

Hay una respuesta real de cada herramienta en [evidencias/inspector-cli.md](evidencias/inspector-cli.md).

## Validaciones y errores

Ningún fallo detiene el servidor: cada caso termina en una respuesta.

| Situación | Quién la detecta | Qué recibe el usuario |
|---|---|---|
| Entrada con formato inválido | zod, antes de consultar la base | Error con el motivo en español |
| Regla de la clínica que no se cumple: domingo, fecha u hora que ya pasó, fuera de horario, horario lleno, mascota con cita a esa hora, cita ya cancelada, atendida o con inasistencia | Las funciones de la base | Error con el mensaje de la base, sin cambios |
| Fecha pasada o domingo al consultar disponibilidad; mascota que no existe; nombre que comparten varias | El servidor | Error que dice qué hacer |
| Búsqueda o lista sin resultados; día sin cupos | — | Respuesta normal que lo dice |
| Base sin conexión o fallo inesperado | El servidor | Error genérico, sin servidor, usuario, clave ni SQL. El detalle queda en el registro de Claude Desktop |

Reglas de cada parámetro, en [`src/validaciones.js`](src/validaciones.js):

| Parámetro | Regla |
|---|---|
| `fecha` | `AAAA-MM-DD` y un día que exista en el calendario |
| `hora` | `HH:MM` de 24 horas |
| `mes` | `AAAA-MM` |
| `dias` | Número entero de 1 a 90 |
| `id_cita` | `C-` seguido de cuatro dígitos o más; admite minúsculas |
| `termino` y `mascota` | De 2 a 60 caracteres |
| `motivo` | De 3 a 200 caracteres |

Cuando zod rechaza una entrada, el SDK antepone un texto fijo en inglés al motivo:

```text
MCP error -32602: Input validation error: Invalid arguments for tool disponibilidad: La fecha debe tener el formato AAAA-MM-DD, por ejemplo 2026-12-21. at fecha
```

## Datos personales

Regla del caso: el teléfono y la dirección de un dueño nunca se muestran a otro usuario.

| Dato | Qué hace el servidor |
|---|---|
| Teléfono | Muestra solo los cuatro últimos dígitos. Los calcula la consulta: el número completo no sale de la base |
| Dirección | Ninguna consulta la lee |
| Documento | Sirve para buscar, pero no aparece en ninguna respuesta |

Dos pruebas recorren las consultas y la lista de mascotas con el mismo nombre, y fallan si alguna respuesta trae uno de esos datos.

## Conexión a la base

- La cadena de conexión se lee solo de la variable de entorno `DATABASE_URL`. No se escribe en el código, en las respuestas ni en el registro.
- Sin esa variable, o con una mal escrita, el servidor se detiene al iniciar con un mensaje que lo explica.
- Una base remota, como Supabase, se usa siempre cifrada. Una base en el mismo equipo, como la de las pruebas, se usa sin cifrado.
- Los parámetros que la cadena traiga después de `?` se descartan: no pueden cambiar el servidor de destino ni el cifrado.
- Si la clave tiene caracteres especiales, se escribe codificada en la cadena. Por ejemplo, `@` se escribe `%40`.
- El servidor abre dos conexiones como máximo. Espera hasta 10 segundos para conectar y hasta 15 por consulta; después responde con un error.
- Agendar y cancelar pasan por las funciones `agendar_cita` y `cancelar_cita` de la base, que aplican las reglas. El servidor no repite ninguna. Están descritas en [datos/README.md](../datos/README.md#funciones).

## Registrar en Claude Desktop

1. Imprimir el bloque con las rutas de este equipo:

   ```bash
   node mcp/configuracion-claude.js
   ```

2. Abrir el archivo de configuración de Claude Desktop. Desde la aplicación: **Configuración**, **Desarrollador**, **Editar configuración**.

   | Sistema | Archivo |
   |---|---|
   | macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
   | Windows | `%APPDATA%\Claude\claude_desktop_config.json` |

3. Pegar el bloque. Si el archivo ya tiene una sección `mcpServers`, agregar dentro de ella solo la entrada `clinica-patitas`.
4. Cerrar Claude Desktop por completo y abrirlo de nuevo.

Comprobar: el servidor `clinica-patitas` aparece en la lista de herramientas de Claude Desktop, con sus siete herramientas.

El bloque tiene esta forma. Las tres rutas son absolutas y cambian en cada equipo; el comando del paso 1 imprime las reales. Aquí `TU_USUARIO` ocupa el lugar de la cuenta del equipo:

```json
{
  "mcpServers": {
    "clinica-patitas": {
      "command": "/Users/TU_USUARIO/.nvm/versions/node/v24.22.2/bin/node",
      "args": [
        "--env-file=/Users/TU_USUARIO/DEV/final-seminario/.env",
        "/Users/TU_USUARIO/DEV/final-seminario/mcp/server.js"
      ]
    }
  }
}
```

| Parte | Por qué |
|---|---|
| `command` con la ruta completa de Node | Claude Desktop no siempre encuentra `node` por su nombre, por ejemplo cuando se instaló con nvm |
| `--env-file` | Node lee `DATABASE_URL` del archivo `.env`. El bloque no lleva ninguna clave |
| Ruta completa de `server.js` | Claude Desktop inicia el servidor desde otra carpeta |

Frases para probar, en este orden:

1. «¿Qué mascotas tienen vacunas vencidas este mes?»
2. «Busca a Luna y dime qué vacunas le faltan.»
3. «¿Qué horarios hay libres el próximo lunes?»
4. «Agenda a Rocky ese día a las 9:30 para el refuerzo de rabia.»
5. «Cancela esa cita.»

## Probar con el MCP Inspector

Desde la raíz del repositorio. La interfaz web abre una página en el navegador: en **Tools** se listan las herramientas y se ejecuta cada una con sus parámetros.

```bash
npx @modelcontextprotocol/inspector node --env-file=.env mcp/server.js
```

El modo de línea de comandos hace las mismas llamadas y deja la respuesta en la terminal:

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/list

npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js \
  --method tools/call --tool-name vacunas_vencidas --tool-arg mes=2026-12
```

La evidencia de esta fase, con 14 llamadas en el modo de línea de comandos, está en [evidencias/inspector-cli.md](evidencias/inspector-cli.md). Las capturas de la interfaz web están en [evidencias/inspector-web.md](evidencias/inspector-web.md).

## Pruebas

```bash
cd mcp
npm test
```

El comando levanta un PostgreSQL 15 desechable en Docker, le aplica el esquema y los datos de prueba, ejecuta las pruebas y borra el contenedor. Necesita Docker y la imagen `postgres:15-alpine`.

Cada prueba abre el servidor como lo hace Claude Desktop, en un proceso aparte, y le habla por el protocolo MCP. Las que modifican datos comprueban además lo que quedó guardado en la base.

| Archivo | Qué comprueba | Pruebas |
|---|---|---|
| `01-servidor.test.js` | Herramientas publicadas, arranque sin `DATABASE_URL`, base que no responde, regla de cifrado, parámetros de la cadena y salida estándar limpia | 10 |
| `02-buscar-mascota.test.js` | Búsqueda por nombre y por documento, teléfono enmascarado, comodines, comillas y fallo inesperado | 11 |
| `03-disponibilidad.test.js` | Horarios libres, día lleno, domingo, fecha pasada y fechas inválidas | 7 |
| `04-vacunas.test.js` | Historial, dosis próximas y dosis vencidas | 13 |
| `05-datos-personales.test.js` | Ni las consultas ni la lista de mascotas con el mismo nombre muestran dirección, documento o teléfono completo | 2 |
| `06-agendar-cita.test.js` | Cita guardada, nombre repetido, horario lleno y reglas de la base | 10 |
| `07-cancelar-cita.test.js` | Cita cancelada, horario liberado y cancelaciones rechazadas | 8 |
| `08-configuracion.test.js` | Bloque de Claude Desktop con rutas absolutas y sin claves | 1 |

Para ejecutar solo algunas pruebas se filtra por su nombre:

```bash
npm test -- --test-name-pattern="domingo"
```

## Estructura

| Archivo | Qué contiene |
|---|---|
| `server.js` | Arranque y las siete herramientas: nombre, descripción, validación y manejador |
| `src/validaciones.js` | Reglas de zod de cada parámetro |
| `src/consultas.js` | Consultas SQL, todas con parámetros |
| `src/textos.js` | Redacción de las respuestas |
| `src/respuestas.js` | Forma de la respuesta MCP y traducción de los errores |
| `src/base-de-datos.js` | Conexión, regla de cifrado y tipos de error de la base |
| `configuracion-claude.js` | Imprime el bloque de Claude Desktop |
| `pruebas/` | Pruebas y el guion que las ejecuta |
| `evidencias/` | Pruebas con el MCP Inspector |

## Decisiones

| Decisión | Motivo |
|---|---|
| `server.tool(...)` y JavaScript sin compilar | Es el estilo de las prácticas del curso. El SDK 1.32 ya lo marca como obsoleto frente a `registerTool`, que recibe lo mismo con otra forma; el cambio solo tocaría `server.js` |
| Las reglas viven en la base | Telegram, el formulario y este servidor aplican la misma regla, escrita una sola vez |
| Las fechas llegan desde SQL como texto | No dependen de la zona horaria del equipo donde corre el servidor |
| Las pruebas pasan por el protocolo MCP | Comprueban lo mismo que usa Claude Desktop, no funciones internas |
| `--env-file` en el bloque de Claude Desktop | La cadena de conexión queda en un solo archivo, que Git ignora |

## Limitaciones conocidas

- **Certificado de la base.** La conexión remota va cifrada, pero no se verifica la cadena de certificados, porque Supabase firma con su propia autoridad. Queda para la fase de seguridad.
- **Variables de más.** `--env-file` carga en el proceso todas las variables del `.env`, también el token de Telegram, aunque el servidor solo lee `DATABASE_URL`.
- **Espera agotada al agendar.** El límite de 15 segundos corre en el servidor MCP, no en la base. Si la base tarda más, la respuesta es un error aunque la cita pueda quedar guardada después. Antes de repetir, consulte la ficha con `buscar_mascota`.
- **Parámetros desconocidos.** El SDK descarta sin avisar los parámetros que una herramienta no declara: `vacunas_vencidas` con `month` en vez de `mes` devuelve todas las dosis vencidas.
- **Tildes en la búsqueda.** `buscar_mascota` no distingue mayúsculas, pero sí tildes: «Simon» no encuentra a «Simón».
- **Tope de la búsqueda.** Muestra hasta 20 mascotas y avisa cuando hay más.
- **Sin registro de datos nuevos.** No hay herramientas para crear mascotas, dueños ni dosis aplicadas: el diseño no las incluye.
- **Versión de Node.** `--env-file` exige Node.js 20.6 o superior; las prácticas del curso usan la 18.
