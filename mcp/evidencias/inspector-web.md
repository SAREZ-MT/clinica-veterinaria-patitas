# Evidencia: el servidor en la interfaz web del MCP Inspector

Tres capturas del servidor `clinica-patitas` en la interfaz web del [MCP Inspector](https://github.com/modelcontextprotocol/inspector): la lista de herramientas, una consulta, una herramienta que modifica datos y un error controlado.

| Dato | Valor |
|---|---|
| Fecha de la ejecución | 2026-12-11 (hora de Cali) |
| Versión del Inspector | 2.18.0 |
| Base de datos | PostgreSQL 15 local y desechable, con `datos/esquema.sql` y `datos/datos-de-prueba.sql` recién cargados |
| Conexión | Entrada y salida estándar (STDIO): `node mcp/server.js` |

Las catorce llamadas del modo de línea de comandos, con la respuesta de cada herramienta, están en [inspector-cli.md](inspector-cli.md).

## 1. Siete herramientas y la consulta del criterio de aceptación

A la izquierda, las siete herramientas que publica el servidor. Se ejecuta `vacunas_vencidas` con `mes` = `2026-12`: es la consulta que responde «¿qué mascotas tienen vacunas vencidas este mes?».

![vacunas_vencidas en el MCP Inspector](01-inspector-vacunas-vencidas.jpg)

Qué se ve: el servidor conectado, `Tools (7)`, la descripción de la herramienta y de su parámetro, y tres mascotas con la dosis vencida. Del dueño solo salen el nombre y el final del teléfono.

## 2. Una herramienta que modifica datos

`agendar_cita` con `mascota` = `Rocky`, `fecha` = `2026-12-21`, `hora` = `09:30` y `motivo` = `Refuerzo de rabia`.

![agendar_cita en el MCP Inspector](02-inspector-agendar-cita.jpg)

Qué se ve: «Cita C-0040 agendada para Rocky (M-003) el lunes 2026-12-21 a las 09:30 con Dra. Lucía Benítez.» La base asignó el veterinario.

## 3. Un error controlado

La misma llamada, repetida. La base rechaza la segunda cita de la misma mascota en ese horario.

![Error controlado de agendar_cita](03-inspector-error-controlado.jpg)

Qué se ve: el Inspector marca **Tool Error** y muestra el mensaje de la regla, «La mascota M-003 ya tiene una cita el 2026-12-21 a las 09:30.» El servidor sigue conectado: el error es una respuesta, no una caída.

## Cómo repetirlo

```bash
npx @modelcontextprotocol/inspector node --env-file=.env mcp/server.js
```

El comando imprime la dirección de la interfaz. En ella: activar la conexión del servidor, abrir **Tools**, elegir una herramienta, llenar sus parámetros y pulsar **Execute Tool**.
