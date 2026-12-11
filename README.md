# Clínica Veterinaria Patitas — citas y vacunas con IA

Proyecto final del Seminario de Actualización (Ingeniería de Sistemas, 10.º semestre, UNIAJC, 2026-2). Caso 2: **Clínica veterinaria**.

El sistema recibe solicitudes por Telegram, las clasifica con un agente de IA, las registra en una base de datos, calcula indicadores y permite al personal consultar y gestionar la información desde Claude Desktop mediante un servidor MCP propio.

## Estado del proyecto

| Fase | Qué se construye | Entrega del curso | Estado |
|---|---|---|---|
| 0 | Configuración del repositorio y del entorno | — | Hecha |
| 1 | Diseño: arquitectura, modelo de datos, herramientas MCP | Avance 1 | Hecha |
| 2 | Base de datos y datos de prueba | Avance 2 | Hecha |
| 3 | Servidor MCP | Avance 2 | Hecha: probado en el MCP Inspector ([línea de comandos](mcp/evidencias/inspector-cli.md) e [interfaz web](mcp/evidencias/inspector-web.md)) y registrado en Claude Desktop |
| 4 | Automatización: canal de Telegram en n8n | Avance 2 | Hecha: probada con el bot real ([evidencia](automatizacion/evidencias/prueba-con-el-bot.md)) |
| 5 | Agente de IA | Avance 2 | Hecha: probada con el bot y el modelo reales ([evidencia](agente/evidencias/prueba-con-el-bot.md)) |
| 6 | Recordatorios e indicadores | Entrega final | Hecha: recordatorios probados con el bot real ([evidencia](automatizacion/evidencias/prueba-de-recordatorios.md)) e indicadores contados a mano ([evidencia](datos/evidencias/indicadores.md)) |
| 7 | Seguridad | Entrega final | Hecha: [matriz de exposición](seguridad/matriz-de-exposicion.md) y [prueba de inyección](seguridad/prueba-de-inyeccion.md) |
| 8 | Integración y pruebas de punta a punta | Entrega final | Hecha: tres criterios de aceptación comprobados con el bot real; el cuarto, la consulta desde Claude Desktop, se ejecuta con la [guía de sustentación](docs/guia-de-sustentacion.md#paso-8--claude-desktop-consulta-y-modifica) |
| 9 | Documentación final y sustentación en vivo | Entrega final | Hecha: este README, la [guía de sustentación](docs/guia-de-sustentacion.md) y la [guía desde cero](docs/guia-desde-cero.md); falta el ensayo del autor |

El detalle de cada fase está en [docs/plan-de-trabajo.md](docs/plan-de-trabajo.md). Para entender el proyecto desde cero, [docs/guia-desde-cero.md](docs/guia-desde-cero.md); para la demostración en vivo, paso a paso y con capturas, [docs/guia-de-sustentacion.md](docs/guia-de-sustentacion.md).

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

Estos pasos dejan funcionando las cinco piezas: n8n con sus flujos, la base de datos, el agente, el servidor MCP en Claude Desktop y la página de indicadores.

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
7. Importar los cinco flujos en n8n y publicar el de Telegram, con el túnel abierto: los pasos están en [automatizacion/README.md](automatizacion/README.md#importar-y-activar). Los dos flujos de recordatorios y el de indicadores no necesitan el túnel.
8. Registrar el chat del personal que recibe los avisos del agente, con la sentencia de [datos/README.md](datos/README.md#personal-de-la-clínica). Qué hace el agente y cómo probarlo está en [agente/README.md](agente/README.md).
9. Abrir el reporte de indicadores, con su flujo publicado: <http://localhost:5678/webhook/indicadores>. Las cuatro consultas están en [datos/indicadores.sql](datos/indicadores.sql).

### Comprobar que funciona

Cada pieza tiene pruebas automáticas. Usan una base PostgreSQL y un n8n desechables, en Docker: no tocan Supabase ni el n8n del proyecto.

```bash
bash datos/pruebas/ejecutar.sh          # la base de datos y los indicadores
(cd mcp && npm test)                    # el servidor MCP
(cd automatizacion && npm test)         # los flujos de n8n y el agente
bash scripts/pruebas/ejecutar.sh        # el script del túnel
```

La comprobación con el sistema real, mensaje por mensaje, es la [guía de sustentación](docs/guia-de-sustentacion.md).

## Estructura del repositorio

| Carpeta | Contenido |
|---|---|
| [`automatizacion/`](automatizacion/) | Flujos de n8n exportados en JSON, con el código y las consultas de cada nodo, sus pruebas y las evidencias |
| [`agente/`](agente/) | Prompt del sistema, herramientas, esquema de la salida, casos de prueba y bitácora de decisiones |
| [`mcp/`](mcp/) | Código del servidor MCP, `package.json` y configuración de Claude Desktop |
| [`datos/`](datos/) | Esquema de la base, datos de prueba, consultas de los indicadores y preparación de la demostración |
| [`seguridad/`](seguridad/) | Matriz de exposición y prueba de inyección con capturas |
| [`docs/`](docs/) | Diseño, plan de trabajo, guía de configuración, guía desde cero y guía de sustentación |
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
| 2026-12-11 | Claude Code | Seguridad: matriz de exposición, tres pruebas de inyección por Telegram con sus capturas, prueba automática del motivo de la cita y revisión del historial de Git | Pendiente |
| 2026-12-11 | Claude Code | Flujos de recordatorio de cita y de aviso de vacuna, consultas y página de los indicadores, sus pruebas, la ejecución con el bot real y los documentos de evidencia | Pendiente |
| 2026-12-11 | Claude Code | Capturas del MCP Inspector, guía de sustentación en vivo, guía desde cero, script que prepara los datos de la demostración y versión final de este README | Pendiente |
