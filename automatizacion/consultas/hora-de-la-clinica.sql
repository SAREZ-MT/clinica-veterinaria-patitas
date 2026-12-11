-- Nodo «Hora de la clínica» del flujo de indicadores. Sin parámetros.
--
-- La hora en que se genera el reporte sale de ahora(), el reloj de la clínica
-- que define datos/esquema.sql, y no del reloj de n8n: así la página dice la
-- hora de Cali aunque el servidor esté en otra zona horaria.
-- Devuelve siempre una fila.
select to_char(ahora(), 'YYYY-MM-DD HH24:MI') as generado_en
