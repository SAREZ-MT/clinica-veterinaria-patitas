-- =============================================================================
-- S8 · Hora de la clínica: «hoy» y «ahora» son la fecha y la hora de Cali,
-- sin importar la zona horaria del servidor ni la de la conexión.
--
-- Todo ocurre dentro de una transacción que se deshace al final (rollback).
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. La conversión, con instantes conocidos
-- ---------------------------------------------------------------------------

-- Cali va 5 horas detrás de UTC todo el año. El caso que motiva la regla:
-- a las 00:30 UTC del 10 de diciembre, en Cali todavía es 9 de diciembre.
select pruebas.igual(
  ahora(timestamptz '2026-12-10 00:30:00+00'),
  timestamp '2026-12-09 19:30:00',
  'a las 00:30 UTC del 10 de diciembre en Cali son las 19:30 del 9 de diciembre');

select pruebas.igual(
  ahora(timestamptz '2026-12-10 04:59:59+00'),
  timestamp '2026-12-09 23:59:59',
  'un segundo antes de las 05:00 UTC en Cali sigue siendo el día anterior');

select pruebas.igual(
  ahora(timestamptz '2026-12-10 05:00:00+00'),
  timestamp '2026-12-10 00:00:00',
  'a las 05:00 UTC empieza el día en Cali');

select pruebas.igual(
  ahora(timestamptz '2026-07-01 12:00:00+00'),
  timestamp '2026-07-01 07:00:00',
  'a mitad de año la diferencia es la misma: Colombia no cambia la hora');

-- ---------------------------------------------------------------------------
-- 2. hoy() y ahora() no dependen de la zona horaria de la conexión
-- ---------------------------------------------------------------------------

-- Dos mascotas en el límite: a una le toca la dosis hoy y a la otra le tocaba
-- ayer. Si el estado se calculara con la fecha de la conexión, alguna de las
-- dos cambiaría de estado al cambiar de zona horaria.
select pruebas.crear_mascota('T-301', 'perro', hoy() - 100);
select pruebas.crear_mascota('T-302', 'perro', hoy() - 100);

insert into vacunas_aplicadas (id_mascota, vacuna, dosis, fecha_aplicacion) values
  ('T-301', 'multiple', 1, hoy() - 21),   -- la segunda dosis toca hoy
  ('T-302', 'multiple', 1, hoy() - 22);   -- la segunda dosis tocaba ayer

-- Se usan las dos zonas horarias más alejadas entre sí: están a 26 horas, así
-- que en ningún momento del día tienen la misma fecha.

-- Conexión en Kiritimati (UTC+14), la zona más adelantada.
set local timezone = 'Pacific/Kiritimati';

select now()::date as fecha_conexion_1, hoy() as hoy_1, ahora() as ahora_1 \gset
select string_agg(id_mascota || ' ' || vacuna || ' ' || estado, ', ' order by id_mascota, vacuna) as estados_1
from v_proximas_dosis \gset
select estado as estado_301_1 from v_proximas_dosis where id_mascota = 'T-301' and vacuna = 'multiple' \gset
select estado as estado_302_1 from v_proximas_dosis where id_mascota = 'T-302' and vacuna = 'multiple' \gset

-- Conexión en Etc/GMT+12 (UTC-12), la zona más atrasada.
set local timezone = 'Etc/GMT+12';

select now()::date as fecha_conexion_2, hoy() as hoy_2, ahora() as ahora_2 \gset
select string_agg(id_mascota || ' ' || vacuna || ' ' || estado, ', ' order by id_mascota, vacuna) as estados_2
from v_proximas_dosis \gset
select estado as estado_301_2 from v_proximas_dosis where id_mascota = 'T-301' and vacuna = 'multiple' \gset
select estado as estado_302_2 from v_proximas_dosis where id_mascota = 'T-302' and vacuna = 'multiple' \gset

set local timezone = 'UTC';

select pruebas.cierto(:'fecha_conexion_1'::date <> :'fecha_conexion_2'::date,
  'las dos conexiones de la prueba están en fechas distintas');

select pruebas.igual(:'hoy_1'::date, :'hoy_2'::date,
  'hoy() devuelve la misma fecha en las dos conexiones');

select pruebas.igual(:'ahora_1'::timestamp, :'ahora_2'::timestamp,
  'ahora() devuelve la misma fecha y hora en las dos conexiones');

-- ---------------------------------------------------------------------------
-- 3. El estado de las vacunas tampoco cambia
-- ---------------------------------------------------------------------------

select pruebas.igual(:'estado_301_1'::text, 'al_dia'::text,
  'conexión adelantada: la dosis que toca hoy está al día');
select pruebas.igual(:'estado_301_2'::text, 'al_dia'::text,
  'conexión atrasada: la dosis que toca hoy está al día');
select pruebas.igual(:'estado_302_1'::text, 'vencida'::text,
  'conexión adelantada: la dosis que tocaba ayer está vencida');
select pruebas.igual(:'estado_302_2'::text, 'vencida'::text,
  'conexión atrasada: la dosis que tocaba ayer está vencida');

select pruebas.igual(:'estados_1'::text, :'estados_2'::text,
  'el estado de todas las vacunas de la vista es el mismo en las dos conexiones');

rollback;
