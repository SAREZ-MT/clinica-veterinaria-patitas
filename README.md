# Clínica Veterinaria Patitas — citas y vacunas con IA

Proyecto final del Seminario de Actualización (Ingeniería de Sistemas, 10.º semestre, UNIAJC, 2026-2). Caso 2: **Clínica veterinaria**.

El sistema recibe solicitudes por Telegram, las clasifica con un agente de IA, las registra en una base de datos, calcula indicadores y permite al personal consultar y gestionar la información desde Claude Desktop mediante un servidor MCP propio.

## Estado del proyecto

| Fase | Qué se construye | Entrega del curso | Estado |
|---|---|---|---|
| 0 | Configuración del repositorio y del entorno | — | Hecha |
| 1 | Diseño: arquitectura, modelo de datos, herramientas MCP | Avance 1 | Hecha |
| 2 | Base de datos y datos de prueba | Avance 2 | Hecha |
| 3 | Servidor MCP | Avance 2 | Construido, probado y registrado en Claude Desktop; faltan las capturas de uso |
| 4 | Automatización: canal de Telegram en n8n | Avance 2 | Hecha: probada con el bot real ([evidencia](automatizacion/evidencias/prueba-con-el-bot.md)) |
| 5 | Agente de IA | Avance 2 | Hecha: probada con el bot y el modelo reales ([evidencia](agente/evidencias/prueba-con-el-bot.md)) |
| 6 | Recordatorios e indicadores | Entrega final | Pendiente |
| 7 | Seguridad | Entrega final | Pendiente |
| 8 | Integración y pruebas de punta a punta | Entrega final | Pendiente |
| 9 | Documentación final y sustentación en vivo | Entrega final | Pendiente |

El detalle de cada fase está en [docs/plan-de-trabajo.md](docs/plan-de-trabajo.md).

## El caso

La Clínica Veterinaria Patitas (ficticia) atiende en Cali con 2 veterinarios, de lunes a sábado de 8:00 a 18:00. Las citas se piden por WhatsApp o llamada y se anotan en un cuaderno. Muchos dueños olvidan las vacunas de refuerzo y otros no llegan a la cita sin avisar.

El sistema resuelve cinco necesidades:

1. Agendar citas de 30 minutos verificando que el horario esté libre.
2. Confirmar la cita y recordarla 24 horas antes.
3. Registrar mascotas, dueños y vacunas aplicadas.
4. Calcular la próxima dosis de cada vacuna y avisar al dueño 7 días antes.
5. Responder preguntas frecuentes y detectar urgencias, sin agendar una cita normal cuando hay una.

## Integrantes y roles

El proyecto se desarrolla de forma individual: una sola persona asume los cuatro roles del enunciado.

| Rol | Responsable | Tiene a cargo |
|---|---|---|
| Integración y automatización | Javier Sarez | Flujo de n8n, canal de entrada, validaciones, notificaciones y manejo de errores |
| Agente de IA | Javier Sarez | Prompt del sistema, herramientas, salida estructurada, reglas de escalamiento y bitácora |
| Servidor MCP | Javier Sarez | Herramientas, descripciones, validaciones con zod, pruebas en el Inspector y registro en Claude Desktop |
| Datos, calidad y documentación | Javier Sarez | Modelo de datos, datos de prueba, indicadores, pruebas, README y guía de la sustentación |

Líder del proyecto: Javier Sarez. El apoyo de herramientas de IA está registrado en la [bitácora de uso de IA](#bitácora-de-uso-de-ia).

## Arquitectura

Cinco piezas conectadas sobre una misma base de datos. La seguridad no es una caja aparte: se aplica dentro de cada pieza.

```mermaid
flowchart LR
    dueno(["Dueño de mascota"])
    personal(["Personal de la clínica"])
    tg["Bot de Telegram<br/>canal de entrada"]
    llm["Modelo de lenguaje<br/>nivel gratuito"]
    db[("4 · Base de datos<br/>Supabase · PostgreSQL")]
    claude["Claude Desktop"]

    subgraph equipo["Equipo local"]
        tunel["Túnel HTTPS"]
        subgraph n8n["1 · Automatización en n8n"]
            flujo["Flujo de solicitudes<br/>valida, radica y notifica"]
            agente["2 · Agente de IA<br/>clasifica, prioriza y escala"]
            cron["Flujos programados<br/>recordatorios"]
        end
        mcp["3 · Servidor MCP<br/>Node.js y SDK oficial"]
        reporte["Reporte de indicadores"]
    end

    dueno <--> tg
    tg <--> tunel
    tunel <--> flujo
    flujo <--> agente
    agente <--> llm
    flujo --> db
    agente --> db
    cron --> db
    cron --> tg
    db --> reporte
    mcp <--> db
    claude <--> mcp
    personal <--> claude
```

El diseño completo, con el modelo de datos y las herramientas MCP, está en [docs/avance-1-diseno.md](docs/avance-1-diseno.md).

## Cómo instalar y ejecutar

Esta sección crece con cada fase. Hoy deja funcionando el entorno de n8n, la base de datos, el servidor MCP y el flujo de Telegram con su agente.

**Requisitos:** Docker Desktop, Git y Node.js 20.10 o superior. Las cuentas externas (Telegram, Supabase y el modelo de lenguaje) se crean siguiendo [docs/configuracion-manual.md](docs/configuracion-manual.md).

1. Clonar el repositorio y entrar a la carpeta.
2. Crear el archivo `.env` con las variables que indica la [guía de configuración](docs/configuracion-manual.md#variables-de-entorno).
3. Levantar n8n:

   ```bash
   docker compose up -d n8n
   ```

   n8n queda en <http://localhost:5678>, accesible solo desde el equipo.
4. Cuando se necesite recibir mensajes de Telegram, abrir el túnel:

   ```bash
   scripts/tunel.sh iniciar
   ```

   El script publica n8n con una dirección HTTPS temporal y la configura como dirección de los webhooks. Para cerrarlo: `scripts/tunel.sh apagar`.
5. Cargar la base de datos en Supabase, una sola vez, con los comandos de [datos/README.md](datos/README.md#cargar-en-supabase). Si la base ya estaba cargada antes de la fase 5, aplicar la [migración](datos/README.md#migraciones).
6. Instalar el servidor MCP y registrarlo en Claude Desktop:

   ```bash
   cd mcp && npm install
   node configuracion-claude.js
   ```

   El segundo comando imprime el bloque que se pega en la configuración de Claude Desktop. El detalle está en [mcp/README.md](mcp/README.md#registrar-en-claude-desktop).
7. Importar los flujos en n8n y publicar el de Telegram, con el túnel abierto: los pasos están en [automatizacion/README.md](automatizacion/README.md#importar-y-activar).
8. Registrar el chat del personal que recibe los avisos del agente, con la sentencia de [datos/README.md](datos/README.md#personal-de-la-clínica). Qué hace el agente y cómo probarlo está en [agente/README.md](agente/README.md).

## Estructura del repositorio

| Carpeta | Contenido |
|---|---|
| [`automatizacion/`](automatizacion/) | Flujos de n8n exportados en JSON |
| [`agente/`](agente/) | Prompt del sistema, herramientas, esquema de la salida, casos de prueba y bitácora de decisiones |
| [`mcp/`](mcp/) | Código del servidor MCP, `package.json` y configuración de Claude Desktop |
| [`datos/`](datos/) | Esquema de la base, datos de prueba y consultas de los indicadores |
| [`seguridad/`](seguridad/) | Matriz de exposición y prueba de inyección con capturas |
| [`docs/`](docs/) | Diseño, plan de trabajo y guía de configuración |
| [`scripts/`](scripts/) | Utilidades del entorno local |

## Bitácora de uso de IA

El enunciado permite usar IA con dos condiciones: registrar el uso aquí y poder explicar cada línea. La columna «Revisión» la completa el autor después de leer y entender lo generado.

| Fecha | Herramienta | Para qué se usó | Revisión del autor |
|---|---|---|---|
| 2026-12-09 | Claude Code | Análisis del enunciado y lista de lo que exige el caso | Pendiente |
| 2026-12-09 | Claude Code | Estructura del repositorio, `docker-compose.yml` y `scripts/tunel.sh` | Pendiente |
| 2026-12-09 | Claude Code | Borrador del documento de diseño, del plan de trabajo y de la guía de configuración | Pendiente |
| 2026-12-09 | Claude Code | Esquema de la base de datos, datos de prueba ficticios, pruebas automáticas y documentación de `datos/` | Pendiente |
| 2026-12-09 | Claude Code | Servidor MCP con sus siete herramientas, pruebas automáticas, evidencia con el MCP Inspector y documentación de `mcp/` | Pendiente |
| 2026-12-10 | Claude Code | Correcciones del túnel, flujo de solicitudes por Telegram en n8n, sus pruebas y su documentación | Pendiente |
| 2026-12-10 | Claude Code | Agente de IA en n8n: regla de urgencias, herramientas, validación de la salida, bitácora, tabla del personal, pruebas y documentación | Pendiente |
| 2026-12-10 | Claude Code | Prueba del agente con el bot y el modelo reales: cambio de modelo, ajuste del prompt, conversación por Telegram, capturas y documento de evidencias | Pendiente |
