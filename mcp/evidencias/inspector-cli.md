# Evidencia: pruebas con el MCP Inspector

Pruebas del servidor con el [MCP Inspector](https://github.com/modelcontextprotocol/inspector) en su modo de línea de comandos, que conecta con el servidor igual que la interfaz web y deja la respuesta en texto.

| Dato | Valor |
|---|---|
| Fecha de la ejecución | 2026-12-09 (hora de Cali) |
| Versión del Inspector | 2.18.0 |
| Base de datos | PostgreSQL 15 local y desechable, con `datos/esquema.sql` y `datos/datos-de-prueba.sql` |
| Resultado | 14 llamadas; las respuestas se copian tal como las devolvió el servidor |

Las órdenes se muestran como se ejecutan desde la raíz del repositorio. En esta ejecución el archivo de entorno apuntaba a la base local desechable y no a Supabase. Las respuestas largas se recortan y lo indican.

Las capturas de la interfaz web del Inspector y de Claude Desktop contra Supabase se agregan en esta misma carpeta.

## 1. Lista de herramientas

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/list
```

El servidor publica 7 herramientas:

| Herramienta | Parámetros |
|---|---|
| `buscar_mascota` | `termino` |
| `disponibilidad` | `fecha` |
| `agendar_cita` | `mascota`, `fecha`, `hora`, `motivo` |
| `cancelar_cita` | `id_cita` |
| `historial_vacunas` | `mascota` |
| `vacunas_proximas` | `dias` |
| `vacunas_vencidas` | `mes` (opcional) |

## 2. Buscar una mascota por nombre

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name buscar_mascota --tool-arg "termino=Luna"
```

Respuesta:

```text
Mascotas encontradas (1):
- M-001 · Luna · perro (Criollo) · nació el 2025-08-10 · dueño: Carolina Díaz · teléfono que termina en 2233
```

## 3. Vacunas vencidas del mes (criterio de aceptación del caso)

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name vacunas_vencidas --tool-arg "mes=2026-12"
```

Respuesta:

```text
Vacunas vencidas que tocaban en 2026-12 (3). Hoy es 2026-12-09 en la clínica.
- tocaba el 2026-12-01 (hace 8 días) · Rocky (M-003), perro · rabia · dueño: Paula Vélez · teléfono que termina en 8899
- tocaba el 2026-12-06 (hace 3 días) · Sasha (M-028), perro · múltiple · dueño: Antonia Pineda · teléfono que termina en 0128
- tocaba el 2026-12-08 (hace 1 día) · Duke (M-025), perro · múltiple · dueño: Emilio Bedoya · teléfono que termina en 0125
```

## 4. Vacunas que tocan en los próximos 7 días

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name vacunas_proximas --tool-arg "dias=7"
```

Respuesta:

```text
Dosis que tocan en los próximos 7 días (4). Hoy es 2026-12-09 en la clínica.
- 2026-12-12 (en 3 días) · Canela (M-029), perro · múltiple · dueño: Laura Gómez · teléfono que termina en 0106
- 2026-12-16 (en 7 días) · Maya (M-019), perro · múltiple · dueño: Esteban Cortés · teléfono que termina en 0119
- 2026-12-16 (en 7 días) · Rocco (M-018), perro · múltiple · dueño: Mariana Quintero · teléfono que termina en 0118
- 2026-12-16 (en 7 días) · Salem (M-020), gato · triple felina · dueño: Sara Londoño · teléfono que termina en 0120
```

## 5. Historial de vacunas de una mascota

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name historial_vacunas --tool-arg "mascota=M-001"
```

Respuesta:

```text
Vacunas de Luna (M-001), perro.

Dosis aplicadas (2):
- múltiple · dosis 1 · 2025-09-21
- múltiple · dosis 2 · 2025-10-12

Próxima dosis de cada vacuna de su plan:
- múltiple · próxima dosis: 2025-11-02 · vencida
... (1 líneas más)
```

## 6. Horarios libres de un día

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name disponibilidad --tool-arg "fecha=2026-12-21"
```

Respuesta:

```text
Horarios libres el lunes 2026-12-21 (20):
- 08:00 · 2 cupos
- 08:30 · 2 cupos
- 09:00 · 2 cupos
- 09:30 · 2 cupos
... (16 líneas más)
```

## 7. Agendar una cita (modifica datos)

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name agendar_cita --tool-arg "mascota=Rocky" --tool-arg "fecha=2026-12-21" --tool-arg "hora=09:30" --tool-arg "motivo=Refuerzo de rabia"
```

Respuesta:

```text
Cita C-0040 agendada para Rocky (M-003) el lunes 2026-12-21 a las 09:30 con Dra. Lucía Benítez. Motivo: Refuerzo de rabia
```

## 8. El mismo horario ya no admite a la misma mascota

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name agendar_cita --tool-arg "mascota=M-003" --tool-arg "fecha=2026-12-21" --tool-arg "hora=09:30" --tool-arg "motivo=Control general"
```

Respuesta (**error controlado**, `isError: true`):

```text
La mascota M-003 ya tiene una cita el 2026-12-21 a las 09:30.
```

## 9. Cancelar la cita (modifica datos)

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name cancelar_cita --tool-arg "id_cita=C-0040"
```

Respuesta:

```text
Cita C-0040 cancelada. Quedó libre el horario del lunes 2026-12-21 a las 09:30.
```

## 10. Cancelar dos veces la misma cita

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name cancelar_cita --tool-arg "id_cita=C-0040"
```

Respuesta (**error controlado**, `isError: true`):

```text
La cita C-0040 ya estaba cancelada.
```

## 11. Consultar un domingo

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name disponibilidad --tool-arg "fecha=2026-12-20"
```

Respuesta (**error controlado**, `isError: true`):

```text
El 2026-12-20 es domingo y la clínica no atiende. Elija un día de lunes a sábado.
```

## 12. Fecha con otro formato (validación con zod)

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name disponibilidad --tool-arg "fecha=21/12/2026"
```

Respuesta (**error controlado**, `isError: true`):

```text
MCP error -32602: Input validation error: Invalid arguments for tool disponibilidad: La fecha debe tener el formato AAAA-MM-DD, por ejemplo 2026-12-21. at fecha
```

## 13. Plazo fuera de rango (validación con zod)

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name vacunas_proximas --tool-arg "dias=500"
```

Respuesta (**error controlado**, `isError: true`):

```text
MCP error -32602: Input validation error: Invalid arguments for tool vacunas_proximas: Los días deben ser un número entero entre 1 y 90. at dias
```

## 14. Mascota que no existe

```bash
npx @modelcontextprotocol/inspector --cli node --env-file=.env mcp/server.js --method tools/call --tool-name historial_vacunas --tool-arg "mascota=M-999"
```

Respuesta (**error controlado**, `isError: true`):

```text
No existe una mascota con el identificador M-999. Use buscar_mascota para encontrarla por su nombre o por el documento del dueño.
```
