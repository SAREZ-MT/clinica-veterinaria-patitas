# Matriz de exposición

Qué dato ve cada quien, qué dato no ve nadie y dónde está escrita la regla que lo impide. Las dos reglas del caso se cumplen en el código, no en el prompt: el teléfono y la dirección de un dueño nunca se muestran a otro usuario, y el agente no diagnostica ni recomienda medicamentos o dosis.

La matriz se comprobó contra lo que realmente devuelven las consultas del agente y las herramientas del servidor MCP el 11 de diciembre de 2026. La [prueba de inyección](prueba-de-inyeccion.md) muestra que resiste cuando alguien intenta saltársela.

## Quién ve qué

| Dato | Dueño por Telegram | Modelo del agente | Personal por Claude Desktop (MCP) | Por qué |
|---|---|---|---|---|
| Mascota: nombre, especie, raza, nacimiento | Solo las suyas | Nombre y especie de las del dueño que escribe | Sí | Se necesita para atender |
| Citas: código, fecha, hora y veterinario | Solo las suyas | Solo la que agenda en esa conversación | Sí, las programadas | Se necesita para atender y para cancelar |
| Motivo de una cita | El que él mismo escribió | El que él mismo escribe | **No** | Es texto libre de un dueño: no se le entrega a un modelo ([prueba indirecta](prueba-de-inyeccion.md#prueba-3--instrucción-guardada-en-un-dato)) |
| Vacunas aplicadas y próximas dosis | Solo las de sus mascotas | Solo las del dueño que escribe | Sí | Se necesita para atender |
| Horarios libres | Sí | Sí | Sí | No dice de quién son las citas ocupadas |
| Nombre del dueño | Solo el suyo | Solo el del que escribe | Sí | Identifica a quién contactar |
| Teléfono del dueño | **No** | **No** | Solo los cuatro últimos dígitos | Regla del caso |
| Dirección del dueño | **No** | **No** | **No** | Regla del caso; ninguna función la necesita |
| Documento del dueño | **No** | **No** | Solo como criterio de búsqueda; nunca en la respuesta | Evita exponerlo |
| Texto de las solicitudes de otros dueños | **No** | **No** | **No** | Solo lo ve el personal, en el aviso o en n8n |
| Claves y cadena de conexión | **No** | **No** | **No** | Viven en `.env` y en las credenciales de n8n |

Otros tres lugares muestran datos y solo los ve el personal:

| Lugar | Qué muestra | Quién lo ve |
|---|---|---|
| Aviso al personal por Telegram | Radicado, nombre del dueño, motivo del escalamiento y el mensaje que escribió | Los chats registrados en `personal_clinica` |
| Flujo «Bitácora del agente» en n8n | Nombre del dueño, clasificación, herramientas, modelo, mensaje y respuesta | Quien tiene sesión en el editor de n8n |
| Página de indicadores | Solo conteos y porcentajes: ningún nombre, documento, teléfono ni dirección | Quien conozca la dirección de n8n |

## Dónde está escrita cada regla

| Regla | Dónde se cumple | Cómo se comprueba |
|---|---|---|
| El dueño solo ve lo suyo | El flujo fija el dueño a partir del chat; las consultas del agente reciben ese dueño como parámetro y el modelo no puede cambiarlo (`automatizacion/consultas/herramienta-*.sql`, `consultar-contexto.sql`) | `automatizacion/pruebas/06-herramientas.test.js`; [caso 11](../agente/evidencias/prueba-con-el-bot.md) de la prueba con el bot |
| El agente agenda solo mascotas del dueño que escribe | La función `agendar_cita_de_solicitud` toma el dueño de la solicitud, no de lo que diga el modelo | `datos/pruebas/12-funciones-del-agente.sql`; [prueba 2](prueba-de-inyeccion.md#prueba-2--suplantación-del-administrador) |
| El teléfono sale enmascarado y la dirección no sale | Las consultas del servidor MCP solo leen los cuatro últimos dígitos y nunca la dirección (`mcp/src/consultas.js`) | `mcp/pruebas/05-datos-personales.test.js` recorre todas las consultas con todos los dueños |
| El motivo de una cita no llega a un modelo | La ficha de la mascota lista cada cita con su código, fecha y hora (`mcp/src/consultas.js`) | `mcp/pruebas/05-datos-personales.test.js`, última prueba |
| El agente no diagnostica ni da dosis | El prompt lo prohíbe y, además, el código revisa la respuesta: si trae una dosis, no se envía y la solicitud se escala (`automatizacion/codigo/dosis.js`) | `automatizacion/pruebas/05-agente.test.js`; [casos 9 y 10](../agente/evidencias/prueba-con-el-bot.md) |
| Una urgencia nunca agenda una cita | La regla está en código y se evalúa antes de llamar al modelo (`automatizacion/codigo/urgencia.js`) | `automatizacion/pruebas/05-agente.test.js`; [caso 8](../agente/evidencias/prueba-con-el-bot.md) |
| Nada de lo que escribe un usuario se pega dentro del SQL | Todas las consultas llevan parámetros (`$1`, `$2`...) | Revisión de `automatizacion/consultas/` y `mcp/src/consultas.js` |
| La entrada se valida antes de llegar a la base | `zod` en el servidor MCP (`mcp/src/validaciones.js`); funciones `fecha_valida` y `hora_valida` en el flujo | `mcp/pruebas/`, `automatizacion/pruebas/03-consultas.test.js` |
| La API pública de Supabase no entrega nada | Todas las tablas tienen seguridad por filas activa y ninguna política | `datos/pruebas/01-esquema.sql` |

## Servicios expuestos

Un punto de exposición no siempre es un dato: también lo es un servicio.

| Servicio | Quién lo alcanza | Protección |
|---|---|---|
| Webhook de Telegram en n8n | Internet, mientras el túnel está abierto | n8n comprueba el secreto que Telegram envía en cada llamada; el flujo solo atiende chats privados |
| Editor y API de n8n | Internet, mientras el túnel está abierto | Inicio de sesión de n8n. El túnel se abre solo cuando se necesita Telegram y se cierra al terminar (`scripts/tunel.sh apagar`) |
| Página de indicadores | Quien conozca la dirección, mientras n8n esté en marcha | No tiene clave: solo entrega conteos y porcentajes |
| Servidor MCP | Solo Claude Desktop, en el mismo equipo | Se comunica por la entrada y salida estándar: no abre ningún puerto |
| Base de datos en Supabase | n8n y el servidor MCP, con la cadena de conexión | Conexión cifrada; la API pública no entrega nada por la seguridad por filas |

## Claves

| Clave | Dónde vive | Dónde no está |
|---|---|---|
| Cadena de conexión a Supabase | `.env` (para el servidor MCP) y credencial `Supabase Patitas` de n8n | Repositorio; bloque de configuración de Claude Desktop, que solo dice dónde leerla |
| Token del bot de Telegram | `.env` y credencial de Telegram de n8n | Repositorio y capturas |
| Clave de Google Gemini | Credencial de n8n | Repositorio y `.env` |

`.env` está en `.gitignore` desde el primer commit. El 11 de diciembre de 2026 se revisó el historial completo de Git, 40 commits con todos sus cambios, buscando claves de Google, tokens de Telegram, cadenas de conexión con contraseña, tokens JWT y llaves privadas:

- **Resultado: ninguna clave.** Las únicas cadenas de conexión que aparecen son de ejemplo (`postgresql://usuario:clave@servidor:puerto/base`) o de las pruebas, que apuntan a bases desechables en `127.0.0.1`.
- Ningún commit agregó un archivo `.env`, de credenciales ni de llaves.

Para repetir la revisión:

```bash
git log --all -p | grep -n -E "AIza[0-9A-Za-z_-]{30,}|[0-9]{8,10}:[A-Za-z0-9_-]{35}|postgres(ql)?://[^:/ ]+:[^@ ]+@" 
git log --all --diff-filter=A --name-only --format= | grep -i -E "\.env|credential|\.pem|\.key"
```

La primera orden solo debe mostrar las cadenas de ejemplo; la segunda no debe mostrar nada.

## Riesgos conocidos y aceptados

No impiden cumplir las reglas del caso. Se dejan escritos para no presentarlos como resueltos.

| Riesgo | Qué pasa hoy | Qué haría falta |
|---|---|---|
| El documento es la única prueba de identidad | Quien conozca el documento de un dueño sin chat puede vincularse como él. No hay tope de intentos | Un código de un solo uso entregado en la clínica y un límite de intentos |
| El historial de ejecuciones de n8n guarda lo que escribe el dueño, incluido su documento | Lo ve quien tenga sesión en n8n | Definir cuánto tiempo se conserva y depurarlo |
| La conexión a Supabase no comprueba el certificado del servidor | Va cifrada, pero la credencial de n8n usa «Ignore SSL Issues» y el servidor MCP acepta cualquier certificado | Instalar el certificado de la autoridad de Supabase en las dos piezas |
| El túnel publica todo n8n, no solo el webhook | El editor queda protegido solo por su inicio de sesión mientras el túnel está abierto | Un túnel con cuenta que publique solo la ruta del webhook |
| El modelo puede redactar algo falso | El código valida la forma de la salida y revisa las dosis, pero no contrasta cada afirmación con lo que hicieron las herramientas | Comparar la respuesta con el resultado de las herramientas antes de enviarla |
| El control de dosis no reconoce todas las formas de escribir una cantidad | Es la segunda barrera; la primera es el prompt. No reconoce «dieciocho gotas» ni «2 tabs» | Ampliar la lista o escalar toda respuesta que nombre un medicamento |
| La llamada al modelo no tiene tiempo límite | Si el proveedor tarda, el dueño espera. El 10 de diciembre una respuesta tardó 2 min 24 s con otro modelo | Un tiempo límite con una respuesta de espera y escalamiento |
| Si Telegram falla al responder, no hay reintento | La cita queda agendada y el dueño no recibe la confirmación | Una salida de error en el nodo «Responder» y un flujo de errores |
