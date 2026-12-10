-- =============================================================================
-- S3 · Cancelar una cita libera el horario: función cancelar_cita.
--
-- Todo ocurre dentro de una transacción que se deshace al final (rollback).
-- =============================================================================

begin;

select pruebas.usar_dos_veterinarios();
select pruebas.crear_mascota('T-001', 'perro', date '2024-01-01');
select pruebas.crear_mascota('T-002', 'gato',  date '2023-01-01');
select pruebas.crear_mascota('T-003', 'perro', date '2022-01-01');

select min(id) as vet_1 from veterinarios where activo \gset

-- Se llena el horario de las 10:00: una cita con cada veterinario.
select id_cita as cita_1
from agendar_cita('T-001', pruebas.lunes_futuro(), '10:00', 'Control', 'telegram') \gset
select id_cita as cita_2
from agendar_cita('T-002', pruebas.lunes_futuro(), '10:00', 'Control', 'telegram') \gset

-- ---------------------------------------------------------------------------
-- 1. Cancelar una cita programada
-- ---------------------------------------------------------------------------

select id_cita as cancelada_id, fecha as cancelada_fecha, hora as cancelada_hora
from cancelar_cita(:'cita_1') \gset

select pruebas.igual(:'cancelada_id'::text, :'cita_1'::text,
  'cancelar_cita devuelve el id de la cita cancelada');
select pruebas.igual(:'cancelada_fecha'::date, pruebas.lunes_futuro(),
  'cancelar_cita devuelve la fecha del horario liberado');
select pruebas.igual(:'cancelada_hora'::time, time '10:00',
  'cancelar_cita devuelve la hora del horario liberado');
select pruebas.igual(
  (select estado from citas where id_cita = :'cita_1'),
  'cancelada'::text,
  'la cita queda en estado cancelada');
select pruebas.igual(
  (select estado from citas where id_cita = :'cita_2'),
  'programada'::text,
  'la otra cita del mismo horario no cambia');

-- ---------------------------------------------------------------------------
-- 2. El horario liberado se puede volver a reservar
-- ---------------------------------------------------------------------------

select id_cita as cita_3
from agendar_cita('T-001', pruebas.lunes_futuro(), '10:00', 'Nueva cita', 'telegram') \gset

select pruebas.igual(
  (select count(*) from citas
   where id_cita = :'cita_3' and veterinario_id = :vet_1
     and fecha = pruebas.lunes_futuro() and hora = '10:00' and estado = 'programada'),
  1::bigint,
  'después de cancelar, la misma mascota puede reservar de nuevo el mismo veterinario, fecha y hora');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-003', pruebas.lunes_futuro(), '10:00', 'Otra', 'telegram') $$,
  'No hay veterinario disponible',
  'el horario vuelve a quedar lleno: solo se liberó un cupo');

-- ---------------------------------------------------------------------------
-- 3. Rechazos con mensaje claro
-- ---------------------------------------------------------------------------

select pruebas.debe_fallar(
  format($$ select * from cancelar_cita(%L) $$, :'cita_1'),
  'ya estaba cancelada',
  'cancelar_cita rechaza una cita que ya estaba cancelada');

select pruebas.debe_fallar(
  $$ select * from cancelar_cita('C-9999') $$,
  'La cita C-9999 no existe',
  'cancelar_cita rechaza una cita desconocida');

update citas set estado = 'atendida' where id_cita = :'cita_2';

select pruebas.debe_fallar(
  format($$ select * from cancelar_cita(%L) $$, :'cita_2'),
  'ya fue atendida',
  'cancelar_cita rechaza una cita ya atendida');
select pruebas.igual(
  (select estado from citas where id_cita = :'cita_2'),
  'atendida'::text,
  'la cita atendida conserva su estado');

update citas set estado = 'no_asistio' where id_cita = :'cita_3';

select pruebas.debe_fallar(
  format($$ select * from cancelar_cita(%L) $$, :'cita_3'),
  'quedó como inasistencia',
  'cancelar_cita rechaza una cita marcada como no_asistio');
select pruebas.igual(
  (select estado from citas where id_cita = :'cita_3'),
  'no_asistio'::text,
  'la cita con inasistencia conserva su estado');

rollback;
