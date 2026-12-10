# Prueba con el bot real

El 10 de diciembre de 2026 el flujo atendió siete mensajes enviados por Telegram al bot del proyecto: respondió los siete y n8n registró siete ejecuciones exitosas.

| Pieza | Con qué se probó |
|---|---|
| Canal | Bot real de Telegram, escrito desde Telegram Web con la cuenta del autor |
| Entrada pública | Túnel de Cloudflare abierto con `scripts/tunel.sh iniciar` |
| Flujo | «Clínica Patitas · Solicitudes por Telegram», publicado en n8n 2.4.6 |
| Base de datos | Supabase, con los datos de prueba de `datos/datos-de-prueba.sql` |

Todos los datos son ficticios. El chat quedó vinculado a la dueña de prueba Laura Gómez (documento `90000006`), que tiene dos mascotas: Max y Canela.

## Conversación

| # | Mensaje enviado | Respuesta del bot | Radicado | Captura |
|---|---|---|---|---|
| 1 | `/start`, desde un chat sin vincular | Explica cómo pedir una cita y pide el número de documento | SOL-0001 | [02](02-primer-contacto.jpg) |
| 2 | `90000006` | «Hola, Laura Gómez. Este chat quedó vinculado a su registro en la clínica.» Lista sus mascotas: Max (M-006) y Canela (M-029) | SOL-0002 | [03](03-chat-vinculado.jpg) |
| 3 | `/cita Max 2026-12-14 09:00 Control general` | «Su cita quedó agendada.» Cita C-0040 con el Dr. Julián Ortiz | SOL-0003 | [04](04-cita-y-sin-veterinario.jpg) |
| 4 | `/cita Canela 2026-12-14 09:00 Vacunación` | «No hay veterinario disponible el 2026-12-14 a las 09:00. Consulte la disponibilidad y elija otro horario.» La solicitud queda registrada sin cita | SOL-0004 | [04](04-cita-y-sin-veterinario.jpg) |
| 5 | `/cita Max 2026-12-13 10:00 Control general` | «El 2026-12-13 es domingo y la clínica no atiende. Elija un día de lunes a sábado.» | SOL-0005 | [05](05-domingo.jpg) |
| 6 | `¿Qué vacunas le faltan a Canela?` | «Recibimos su mensaje. El personal de la clínica le responderá por este medio.» | SOL-0006 | [06](06-texto-libre-y-formato.jpg) |
| 7 | `/cita Max mañana 10 Control` | «No pude agendar la cita», con el motivo de cada dato inválido (la fecha y la hora) y el formato correcto | SOL-0007 | [06](06-texto-libre-y-formato.jpg) |

En el caso 4 no quedaba veterinario porque la clínica tiene dos: los datos de prueba ya traían una cita con la Dra. Lucía Benítez en ese horario y la cita de Max (caso 3) ocupó al Dr. Julián Ortiz.

Las otras dos capturas son de n8n: el flujo [publicado](01-flujo-publicado.jpg) y sus [siete ejecuciones exitosas](07-ejecuciones-n8n.jpg).

## Qué demuestra

| Criterio de la fase 4 | Casos |
|---|---|
| Un mensaje al bot crea una solicitud con radicado y el dueño recibe la confirmación | 1 a 7: cada respuesta trae su radicado |
| Un dato inválido recibe un mensaje claro y el flujo no falla | 5 y 7 |
| Una cita pedida por Telegram queda registrada | 3 |
| Pedir el mismo horario cuando ya no hay veterinario libre es rechazado con un mensaje claro | 4 |
| El chat se identifica una sola vez, con el documento | 1 y 2 |

## Qué dejó en la base

- Siete solicitudes, de SOL-0001 a SOL-0007.
- La cita C-0040: Max, lunes 14 de diciembre de 2026 a las 09:00, canal `telegram`.
- El chat del autor vinculado a la dueña de prueba `90000006`.

Para repetir la prueba desde el primer contacto hay que desvincular el chat. Lo más simple es volver a cargar la base con `datos/esquema.sql` y `datos/datos-de-prueba.sql` ([datos/README.md](../../datos/README.md)).

## Qué no cubre

- Esta prueba no leyó la base: que cada radicado y la cita existan se deduce de las respuestas, que salen de lo que devuelve la base al guardar. La consulta directa queda para la prueba de punta a punta de la fase 8.
- Los demás rechazos de la base, el fallo inesperado y los mensajes que no son texto están cubiertos por las pruebas automáticas ([README](../README.md#pruebas)), no por esta conversación.

## El túnel

Los tres comandos de `scripts/tunel.sh` se ejecutaron con el túnel real:

| Comando | Resultado |
|---|---|
| `iniciar` | Abrió el túnel, guardó la dirección pública y reinició n8n con ella. Desde fuera, `/healthz` respondió 200 |
| `estado` | «Túnel activo», con la misma dirección |
| `apagar` | Borró el contenedor del túnel y reinició n8n: «Túnel cerrado. n8n vuelve a ser solo local: http://localhost:5678/» |

Después de `apagar`, la dirección pública dejó de responder (error 530 de Cloudflare), n8n respondió en su dirección local y no quedó ningún flujo publicado. El flujo se despublicó antes de cerrar el túnel.

## Incidencias

- El primer intento de abrir el túnel falló: Cloudflare respondió con un error 429 (demasiadas solicitudes). El segundo intento, una hora después, funcionó. Desde entonces `scripts/tunel.sh iniciar` muestra ese motivo.
- La carpeta `/flujos` aparecía vacía dentro del contenedor de n8n hasta que se reinició. Está explicado en el [README](../README.md#importar-y-activar).
