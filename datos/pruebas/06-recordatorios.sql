-- =============================================================================
-- S5 · Los recordatorios no se repiten.
--
-- Todo ocurre dentro de una transacción que se deshace al final (rollback).
-- =============================================================================

begin;

select pruebas.usar_dos_veterinarios();
select pruebas.crear_mascota('T-001', 'perro', date '2024-01-01');

select id as dueno from duenos where documento = 'PRUEBA-T-001' \gset
select id_cita as cita_1
from agendar_cita('T-001', pruebas.lunes_futuro(), '10:00', 'Control', 'telegram') \gset

-- ---------------------------------------------------------------------------
-- 1. Recordatorio de cita: uno por cita y tipo
-- ---------------------------------------------------------------------------

insert into recordatorios (tipo, dueno_id, id_mascota, id_cita, fecha_objetivo)
values ('cita_24h', :dueno, 'T-001', :'cita_1', pruebas.lunes_futuro());

select pruebas.debe_fallar(
  format($$ insert into recordatorios (tipo, dueno_id, id_mascota, id_cita, fecha_objetivo)
            values ('cita_24h', %s, 'T-001', %L, pruebas.lunes_futuro()) $$, :dueno, :'cita_1'),
  'recordatorios_uno_por_cita',
  'no se guarda un segundo recordatorio para la misma cita y el mismo tipo');

select pruebas.igual(
  (select count(*) from recordatorios where id_cita = :'cita_1'),
  1::bigint,
  'la cita queda con un solo recordatorio');

-- ---------------------------------------------------------------------------
-- 2. Recordatorio de vacuna: uno por mascota, vacuna, fecha objetivo y tipo
-- ---------------------------------------------------------------------------

insert into recordatorios (tipo, dueno_id, id_mascota, vacuna, fecha_objetivo)
values ('vacuna_7d', :dueno, 'T-001', 'rabia', date '2030-05-10');

select pruebas.debe_fallar(
  format($$ insert into recordatorios (tipo, dueno_id, id_mascota, vacuna, fecha_objetivo)
            values ('vacuna_7d', %s, 'T-001', 'rabia', date '2030-05-10') $$, :dueno),
  'recordatorios_uno_por_dosis',
  'no se guarda un segundo recordatorio para la misma mascota, vacuna, fecha objetivo y tipo');

-- Lo que sí cambia de un aviso a otro: la fecha objetivo (el refuerzo del año
-- siguiente) o la vacuna.
insert into recordatorios (tipo, dueno_id, id_mascota, vacuna, fecha_objetivo) values
  ('vacuna_7d', :dueno, 'T-001', 'rabia',    date '2031-05-10'),
  ('vacuna_7d', :dueno, 'T-001', 'multiple', date '2030-05-10');

select pruebas.igual(
  (select count(*) from recordatorios where id_mascota = 'T-001' and tipo = 'vacuna_7d'),
  3::bigint,
  'sí se guarda el aviso de otra fecha objetivo o de otra vacuna');

-- ---------------------------------------------------------------------------
-- 3. Cada tipo de recordatorio trae los datos que lo identifican
-- ---------------------------------------------------------------------------

-- Sin estos datos la regla anterior no protegería nada: dos filas con la cita
-- o la vacuna vacías nunca se consideran repetidas.
select pruebas.debe_fallar(
  format($$ insert into recordatorios (tipo, dueno_id, id_mascota, fecha_objetivo)
            values ('cita_24h', %s, 'T-001', pruebas.lunes_futuro()) $$, :dueno),
  'recordatorios_cita_con_su_cita',
  'un recordatorio de cita debe indicar la cita');

select pruebas.debe_fallar(
  format($$ insert into recordatorios (tipo, dueno_id, id_mascota, fecha_objetivo)
            values ('vacuna_7d', %s, 'T-001', date '2030-05-10') $$, :dueno),
  'recordatorios_vacuna_con_sus_datos',
  'un recordatorio de vacuna debe indicar mascota, vacuna y fecha objetivo');

rollback;
