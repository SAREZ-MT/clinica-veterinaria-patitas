-- =============================================================================
-- S4 · Los cuatro indicadores coinciden con un conteo hecho a mano.
--
-- Las consultas se leen de datos/indicadores.sql, el mismo archivo del que el
-- flujo de n8n toma las suyas: aquí no se copia ninguna. ejecutar.sh deja ese
-- archivo dentro del contenedor, en /indicadores.sql.
--
-- Los conteos esperados están escritos a mano, mirando datos-de-prueba.sql, y
-- son los mismos que explica datos/README.md.
--
-- Todo ocurre dentro de una transacción que se deshace al final (rollback).
-- =============================================================================

begin;

-- Deja cada consulta del archivo como una vista temporal con su nombre:
-- indicador_citas_por_semana, indicador_porcentaje_de_inasistencia...
--   1. El archivo se parte por los «;» que cierran cada consulta.
--   2. El nombre sale de la línea «-- nombre: ...» que la consulta lleva encima.
--   3. Se quitan las líneas de comentario, y lo que queda es la consulta.
-- Devuelve los nombres que encontró, en el orden del archivo.
create function pruebas.cargar_indicadores(p_archivo text)
returns text[]
language plpgsql
as $$
declare
  v_trozo   text;
  v_nombre  text;
  v_nombres text[] := '{}';
begin
  foreach v_trozo in array string_to_array(p_archivo, ';') loop
    v_nombre := substring(v_trozo from '-- nombre: (\w+)');
    continue when v_nombre is null;
    -- «n»: el «^» y el «$» valen para cada línea; «g»: todas las líneas.
    execute format('create temp view %I as %s',
                   'indicador_' || v_nombre,
                   regexp_replace(v_trozo, '^[ \t]*--.*$', '', 'gn'));
    v_nombres := v_nombres || v_nombre;
  end loop;
  return v_nombres;
end;
$$;

-- Las comillas invertidas ejecutan el comando donde corre psql: dentro del contenedor.
\set archivo `cat /indicadores.sql`

select pruebas.igual(
  pruebas.cargar_indicadores(:'archivo'),
  array['citas_por_semana', 'porcentaje_de_inasistencia', 'vacunas_al_dia_y_vencidas', 'recordatorios_enviados'],
  'datos/indicadores.sql trae las cuatro consultas, cada una con su nombre');

-- El lunes de esta semana y el día de hoy (1 = lunes ... 7 = domingo).
select hoy() - (extract(isodow from hoy())::integer - 1) as lunes,
       extract(isodow from hoy())::integer as dia_de_hoy \gset

-- ---------------------------------------------------------------------------
-- 1. Citas por semana: las no canceladas, agrupadas por el lunes de su semana
-- ---------------------------------------------------------------------------

-- Conteo a mano sobre los datos de prueba (39 citas, 6 canceladas: quedan 33):
--   cada una de las 5 semanas pasadas tiene 6 citas y 1 cancelada: 5;
--   la próxima semana tiene 7 citas y 1 cancelada: 6;
--   las 2 citas «para mañana» caen en esta semana si los datos se cargaron de
--   lunes a viernes; un sábado o un domingo, «mañana» ya es de la próxima semana.
select pruebas.igual(
  (select array_agg(i.semana || ': ' || i.citas order by i.semana) from indicador_citas_por_semana i),
  (select array_agg(to_char(:'lunes'::date + 7 * e.semana, 'YYYY-MM-DD') || ': ' || e.citas order by e.semana)
     from (values (-5, 5), (-4, 5), (-3, 5), (-2, 5), (-1, 5),
                  (0, case when :dia_de_hoy <= 5 then 2 else 0 end),
                  (1, case when :dia_de_hoy <= 5 then 6 else 8 end)) as e (semana, citas)
    -- Una semana sin citas no aparece en el indicador.
    where e.citas > 0),
  'citas por semana: 5 en cada semana pasada, 6 en la próxima y las 2 de mañana en la semana que les toca');

select pruebas.igual(
  (select sum(i.citas) from indicador_citas_por_semana i),
  33::bigint,
  'citas por semana: suman las 33 citas no canceladas de los datos de prueba');

-- ---------------------------------------------------------------------------
-- 2. Porcentaje de inasistencia: no_asistio ÷ (atendida + no_asistio) × 100
-- ---------------------------------------------------------------------------

-- Conteo a mano: en las 5 semanas pasadas hay 4 + 4 + 4 + 3 + 4 = 19 citas
-- atendidas y 1 + 1 + 1 + 2 + 1 = 6 inasistencias. 6 ÷ (19 + 6) × 100 = 24,0.
select pruebas.igual(
  (select array[i.atendidas::text, i.no_asistio::text, i.porcentaje_inasistencia::text]
     from indicador_porcentaje_de_inasistencia i),
  array['19', '6', '24.0'],
  'porcentaje de inasistencia: 19 atendidas, 6 inasistencias, 24,0 %');

-- ---------------------------------------------------------------------------
-- 3. Vacunas al día frente a vencidas: mascotas sin ninguna vacuna vencida
--    frente a mascotas con al menos una
-- ---------------------------------------------------------------------------

-- Conteo a mano sobre las 36 mascotas:
--   con al menos una vencida: las 5 de la muestra del enunciado (sus fechas son
--   fijas y ya pasaron) y las 8 del grupo «con alguna vacuna vencida»
--   (M-021 a M-028): 13;
--   sin ninguna vencida: las 12 al día en todo (M-006 a M-017), las 3 con una
--   dosis dentro de 7 días (M-018 a M-020) y las 8 de casos variados
--   (M-029 a M-036), que tienen dosis futuras o vacunas sin registro: 23.
select pruebas.igual(
  (select array[i.al_dia, i.con_vencidas] from indicador_vacunas_al_dia_y_vencidas i),
  array[23, 13],
  'vacunas: 23 mascotas sin ninguna vacuna vencida y 13 con al menos una');

-- ---------------------------------------------------------------------------
-- 4. Recordatorios enviados: conteo por tipo y por semana
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select count(*) from indicador_recordatorios_enviados),
  0::bigint,
  'recordatorios enviados: los datos de prueba no traen ninguno');

-- Seis recordatorios de la prueba. La semana es la de la clínica: el que se
-- envió el lunes 7 a las 02:00 UTC salió el domingo 6 a las 21:00 de Cali, y
-- cuenta en la semana del lunes 30 de noviembre. El último no se ha enviado.
insert into recordatorios (tipo, dueno_id, id_mascota, id_cita, vacuna, fecha_objetivo, enviado_en)
select v.tipo, m.dueno_id, v.id_mascota, v.id_cita, v.vacuna, v.fecha_objetivo::date, v.enviado_en::timestamptz
from (values
  ('cita_24h',  'M-006', 'C-0001', null,       '2026-12-01', '2026-11-30 10:00:00-05'),
  ('cita_24h',  'M-010', 'C-0002', null,       '2026-12-03', '2026-12-02 09:00:00-05'),
  ('vacuna_7d', 'M-018', null,     'multiple', '2026-12-10', '2026-12-03 08:00:00-05'),
  ('vacuna_7d', 'M-019', null,     'multiple', '2026-12-13', '2026-12-07 02:00:00+00'),
  ('cita_24h',  'M-021', 'C-0003', null,       '2026-12-08', '2026-12-07 08:00:00-05'),
  ('cita_24h',  'M-003', 'C-0004', null,       '2026-12-09', null)
) as v (tipo, id_mascota, id_cita, vacuna, fecha_objetivo, enviado_en)
join mascotas m on m.id_mascota = v.id_mascota;

select pruebas.igual(
  (select array_agg(i.semana || ' ' || i.tipo || ': ' || i.enviados order by i.semana, i.tipo)
     from indicador_recordatorios_enviados i),
  array['2026-11-30 cita_24h: 2', '2026-11-30 vacuna_7d: 2', '2026-12-07 cita_24h: 1'],
  'recordatorios enviados: por tipo y por semana de la clínica, sin contar el que no se ha enviado');

-- ---------------------------------------------------------------------------
-- 5. Sin citas atendidas ni inasistencias no hay porcentaje: no se divide por cero
-- ---------------------------------------------------------------------------

update citas set estado = 'cancelada' where estado in ('atendida', 'no_asistio');

select pruebas.igual(
  (select array[i.atendidas::text, i.no_asistio::text, coalesce(i.porcentaje_inasistencia::text, 'sin datos')]
     from indicador_porcentaje_de_inasistencia i),
  array['0', '0', 'sin datos'],
  'porcentaje de inasistencia: sin citas atendidas ni inasistencias queda vacío, no falla');

rollback;
