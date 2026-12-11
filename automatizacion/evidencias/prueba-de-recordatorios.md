# Prueba de los recordatorios con el bot real

El 11 de diciembre de 2026, a las 15:24 (hora de Cali), los dos flujos de recordatorios se ejecutaron en el n8n del proyecto contra la base de Supabase: enviaron tres mensajes al chat del dueño. Ejecutados por segunda vez, no enviaron ninguno.

| Pieza | Con qué se probó |
|---|---|
| Flujos | «Clínica Patitas · Recordatorio de cita» y «Clínica Patitas · Aviso de vacuna», importados en n8n 2.4.6 y ejecutados desde el editor con **Execute workflow** |
| Canal | Bot real de Telegram; los mensajes se leyeron en Telegram Web con la cuenta del autor |
| Base de datos | Supabase, con los datos de prueba y las citas que dejó la [prueba de punta a punta](../../docs/evidencias/01-cita-doble-reserva-y-dato-invalido.jpg) |
| Túnel | No hace falta: los flujos solo hacen llamadas de salida, a la base y a Telegram |

Todos los datos son ficticios. El chat está vinculado a la dueña de prueba Laura Gómez (documento `90000006`), con dos mascotas: Max y Canela.

## Qué había en la base

| Dato | Valor | Por qué entra en la ventana |
|---|---|---|
| Cita C-0043 | Max, 2026-12-11 a las 16:00, programada | Empieza dentro de las próximas 24 horas |
| Cita C-0044 | Canela, 2026-12-11 a las 16:00, programada | Empieza dentro de las próximas 24 horas |
| Cita C-0045 | Canela, 2026-12-16 a las 09:00, programada | **No entra:** faltan más de 24 horas |
| Próxima dosis de Canela | vacuna múltiple, 2026-12-12, calculada por la vista `v_proximas_dosis` | Toca dentro de los próximos 7 días |

## Resultado

| # | Flujo | Ejecución | Mensajes enviados | Captura |
|---|---|---|---|---|
| 1 | Recordatorio de cita | Primera | 2: el de C-0043 y el de C-0044 | [08](08-recordatorio-de-cita-primera-ejecucion.jpg) |
| 2 | Recordatorio de cita | Segunda | 0 | [09](09-recordatorio-de-cita-segunda-ejecucion.jpg) |
| 3 | Aviso de vacuna | Primera | 1: la vacuna múltiple de Canela | [10](10-aviso-de-vacuna-primera-ejecucion.jpg) |
| 4 | Aviso de vacuna | Segunda | 0 | [11](11-aviso-de-vacuna-segunda-ejecucion.jpg) |

En la primera ejecución todos los nodos quedan en verde y el último, «Marcar como enviado», recibe tantas filas como mensajes aceptó Telegram:

![Primera ejecución del recordatorio de cita: dos mensajes enviados y marcados](08-recordatorio-de-cita-primera-ejecucion.jpg)

En la segunda, la consulta no encuentra nada pendiente y el nodo que envía no se ejecuta:

![Segunda ejecución: no hay nada que enviar](09-recordatorio-de-cita-segunda-ejecucion.jpg)

Los tres mensajes, en el chat del dueño. Cada recordatorio de cita trae el código, la mascota, la fecha, la hora y el veterinario; el aviso de vacuna, la mascota, la vacuna y la fecha de la próxima dosis:

![Dos recordatorios de cita y un aviso de vacuna en Telegram](12-recordatorios-en-telegram.jpg)

## Qué demuestra

- **Una cita programada para dentro de 24 horas recibe su recordatorio.** Las dos citas de las 16:00 lo recibieron; la del 16 de diciembre, no.
- **Una mascota con una dosis en los próximos 7 días recibe su aviso.** La fecha la calculó la base con el plan de vacunación.
- **Ejecutar el flujo dos veces no repite mensajes.** Cada aviso es una fila de la tabla `recordatorios`, con una restricción única por cita y por dosis.

El caso exacto del enunciado, un refuerzo que toca **en 7 días**, y los casos que no deben recibir mensaje (cita cancelada, atendida o ya empezada, dosis vencida, dueño sin chat, mensaje que Telegram rechaza) están en la prueba automática [`pruebas/08-recordatorios-en-n8n.test.js`](../pruebas/08-recordatorios-en-n8n.test.js), que ejecuta los dos flujos dentro de un n8n desechable. Para repetir el caso de los 7 días con el bot real, [`datos/preparar-demostracion.sql`](../../datos/preparar-demostracion.sql) deja el refuerzo de rabia de Max exactamente a 7 días.
