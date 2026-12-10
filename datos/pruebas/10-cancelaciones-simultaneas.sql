-- =============================================================================
-- S3 · Dos sesiones cambian la misma cita al mismo tiempo.
--
-- cancelar_cita solo cancela una cita «programada». Esta prueba comprueba que
-- eso se cumple también cuando otra conexión está cambiando la cita en ese
-- mismo instante:
--   caso 1  el personal marca la cita como atendida y, antes de que termine,
--           llega una cancelación;
--   caso 2  llegan dos cancelaciones de la misma cita a la vez.
-- En los dos casos la segunda sesión debe esperar a la primera y recibir el
-- rechazo que corresponde al estado en que quedó la cita.
--
-- Usa dblink, igual que 09-reservas-simultaneas.sql, y tampoco va dentro de
-- una transacción con rollback. Al final borra las citas que creó.
-- =============================================================================

create extension if not exists dblink with schema pruebas;

select pruebas.igual(
  (select count(*) from citas where fecha = pruebas.lunes_futuro()),
  0::bigint,
  'el día de la prueba empieza sin citas');

-- Dos citas programadas, una para cada caso.
select id_cita as cita_a
from agendar_cita('M-001', pruebas.lunes_futuro(), '11:00', 'Prueba de cancelación simultánea A', 'telegram') \gset

select id_cita as cita_b
from agendar_cita('M-002', pruebas.lunes_futuro(), '11:30', 'Prueba de cancelación simultánea B', 'telegram') \gset

-- ---------------------------------------------------------------------------
-- 1. La cita se marca como atendida mientras llega una cancelación
-- ---------------------------------------------------------------------------

select pruebas.dblink_connect('sesion_1', 'dbname=' || current_database());
select pruebas.dblink_connect('sesion_2', 'dbname=' || current_database());

-- Si algo saliera mal, ninguna conexión se queda esperando para siempre.
select pruebas.dblink_exec('sesion_1', $$ set statement_timeout = '20s' $$);
select pruebas.dblink_exec('sesion_2', $$ set statement_timeout = '20s' $$);

-- Sesión 1: el personal marca la cita como atendida y su transacción sigue abierta.
select pruebas.dblink_exec('sesion_1', 'begin');
select pruebas.dblink_exec('sesion_1',
  format($$ update citas set estado = 'atendida' where id_cita = %L $$, :'cita_a'));

-- Sesión 2: pide cancelar esa misma cita. La consulta se envía sin esperar la
-- respuesta, para poder seguir con la prueba.
select pruebas.dblink_send_query('sesion_2',
  format($$ select id_cita from cancelar_cita(%L) $$, :'cita_a'));

select pruebas.esperar_sesion_en_espera(
  'la cancelación espera mientras la otra sesión no termina de cambiar la cita');

select pruebas.dblink_exec('sesion_1', 'commit');

-- Al pedir la respuesta de la sesión 2 se recibe el error con el que terminó.
select pruebas.debe_fallar(
  $$ select * from pruebas.dblink_get_result('sesion_2') as respuesta (id_cita text) $$,
  'ya fue atendida',
  'la cancelación que esperaba es rechazada: la cita ya fue atendida');

select pruebas.igual(
  (select estado from citas where id_cita = :'cita_a'),
  'atendida'::text,
  'la cita queda como atendida, no como cancelada');

-- Las conexiones se cierran y se abren de nuevo para empezar limpio el caso 2.
select pruebas.dblink_disconnect('sesion_1');
select pruebas.dblink_disconnect('sesion_2');

-- ---------------------------------------------------------------------------
-- 2. Dos cancelaciones de la misma cita a la vez
-- ---------------------------------------------------------------------------

select pruebas.dblink_connect('sesion_1', 'dbname=' || current_database());
select pruebas.dblink_connect('sesion_2', 'dbname=' || current_database());
select pruebas.dblink_exec('sesion_1', $$ set statement_timeout = '20s' $$);
select pruebas.dblink_exec('sesion_2', $$ set statement_timeout = '20s' $$);

-- Sesión 1: cancela la cita y su transacción sigue abierta.
select pruebas.dblink_exec('sesion_1', 'begin');

select id_cita as cancelada_por_1
from pruebas.dblink('sesion_1',
  format($$ select id_cita from cancelar_cita(%L) $$, :'cita_b'))
  as respuesta (id_cita text) \gset

-- Sesión 2: pide cancelar la misma cita.
select pruebas.dblink_send_query('sesion_2',
  format($$ select id_cita from cancelar_cita(%L) $$, :'cita_b'));

select pruebas.esperar_sesion_en_espera(
  'la segunda cancelación espera a que termine la primera');

select pruebas.dblink_exec('sesion_1', 'commit');

select pruebas.igual(:'cancelada_por_1'::text, :'cita_b'::text,
  'la primera cancelación devuelve la cita que canceló');

select pruebas.debe_fallar(
  $$ select * from pruebas.dblink_get_result('sesion_2') as respuesta (id_cita text) $$,
  'ya estaba cancelada',
  'la segunda cancelación es rechazada: la cita ya estaba cancelada');

select pruebas.igual(
  (select estado from citas where id_cita = :'cita_b'),
  'cancelada'::text,
  'la cita queda cancelada una sola vez');

select pruebas.dblink_disconnect('sesion_1');
select pruebas.dblink_disconnect('sesion_2');

-- ---------------------------------------------------------------------------
-- 3. Limpieza
-- ---------------------------------------------------------------------------

delete from citas
where fecha = pruebas.lunes_futuro() and motivo like 'Prueba de cancelación simultánea%';

select pruebas.igual(
  (select count(*) from citas where fecha = pruebas.lunes_futuro()),
  0::bigint,
  'la prueba borra las citas que creó');
