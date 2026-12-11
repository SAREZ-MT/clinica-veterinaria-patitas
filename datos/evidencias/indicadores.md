# Evidencia: los indicadores calculados sobre la base real

El 11 de diciembre de 2026, a las 15:38 (hora de Cali), el flujo «Clínica Patitas · Indicadores» de n8n generó el reporte con los datos de Supabase. Los cuatro indicadores coinciden con el conteo hecho a mano.

| Pieza | Con qué se probó |
|---|---|
| Consultas | Las cuatro de [`datos/indicadores.sql`](../indicadores.sql), sin cambios |
| Flujo | «Clínica Patitas · Indicadores», publicado en n8n 2.4.6 ([captura](02-flujo-de-indicadores-publicado.jpg)) |
| Dirección | <http://localhost:5678/webhook/indicadores>, abierta en el navegador |
| Base de datos | Supabase: los datos de prueba cargados el 9 de diciembre y lo que dejaron las pruebas con el bot |

El reporte, tal como lo entregó el flujo, está guardado en [`reporte-de-indicadores.html`](reporte-de-indicadores.html).

![La página de indicadores](01-pagina-de-indicadores.jpg)

## Conteo a mano

Los datos de prueba traen 39 citas, de C-0001 a C-0039; su conteo está en [datos/README.md](../README.md#conteo-hecho-a-mano). Las pruebas con el bot agregaron seis, todas programadas: C-0040 a C-0045.

| Indicador | Resultado del reporte | Conteo a mano |
|---|---|---|
| 1. Citas por semana | 5 en cada una de las cinco semanas del 2 al 30 de noviembre; 4 en la del 7 de diciembre; 9 en la del 14; 1 en la del 18 de enero de 2027. Total: 39 | 33 citas no canceladas de los datos de prueba más las 6 de las pruebas: 39. Semana del 7 de diciembre: las 2 citas «para mañana» de los datos de prueba, C-0043 y C-0044. Semana del 14: las 6 de los datos de prueba, C-0040, C-0042 y C-0045. Enero de 2027: C-0041 |
| 2. Porcentaje de inasistencia | 19 atendidas, 6 inasistencias, 24,0 % | 6 ÷ (19 + 6) × 100 = 24,0 %. Las pruebas no agregaron citas atendidas ni inasistencias |
| 3. Vacunas al día frente a vencidas | 23 mascotas sin ninguna vencida, 13 con alguna | 36 mascotas: 13 con alguna vacuna vencida (M-001 a M-005 y M-021 a M-028) y 23 sin ninguna |
| 4. Recordatorios enviados | Semana del 7 de diciembre: 2 recordatorios de cita y 1 aviso de vacuna | Los tres mensajes de la [prueba de los recordatorios](../../automatizacion/evidencias/prueba-de-recordatorios.md), enviados ese mismo día |

## Qué demuestra

- **Los cuatro indicadores del caso se calculan y se muestran en un reporte.** Citas por semana, porcentaje de inasistencia, mascotas con vacunas al día frente a vencidas y recordatorios enviados.
- **Coinciden con un conteo hecho a mano**, sobre la base real y sobre los datos de prueba recién cargados: la prueba automática [`pruebas/14-indicadores.sql`](../pruebas/14-indicadores.sql) comprueba ese segundo conteo.
- **El reporte no expone datos personales.** Solo trae conteos y porcentajes: ningún nombre, documento, teléfono ni dirección.
