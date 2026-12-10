-- =============================================================================
-- S2 · Dos solicitudes para el mismo horario al mismo tiempo.
--
-- La prueba usa dos conexiones reales, además de la que la ejecuta:
--   sesión 1  agenda un horario y deja su transacción abierta;
--   sesión 2  pide el mismo horario mientras la sesión 1 no ha terminado.
-- La sesión 2 debe esperar su turno y recibir al otro veterinario, nunca un
-- error de clave duplicada.
--
-- Las conexiones adicionales se abren con dblink, una extensión incluida en
-- PostgreSQL que permite abrir otra conexión a la base desde SQL. Se instala
-- solo en la base desechable de las pruebas, dentro del esquema «pruebas».
--
-- Esta prueba no va dentro de una transacción con rollback: lo que hace cada
-- conexión tiene que quedar confirmado para que las otras lo vean. Usa las
-- mascotas y los veterinarios de los datos de prueba, y al final borra las
-- citas que creó.
-- =============================================================================

create extension if not exists dblink with schema pruebas;

select pruebas.igual(
  (select count(*) from veterinarios where activo),
  2::bigint,
  'los datos de prueba dejan 2 veterinarios activos');

select pruebas.igual(
  (select count(*) from citas where fecha = pruebas.lunes_futuro()),
  0::bigint,
  'el día de la prueba empieza sin citas');

-- Las dos conexiones adicionales, a esta misma base.
select pruebas.dblink_connect('sesion_1', 'dbname=' || current_database());
select pruebas.dblink_connect('sesion_2', 'dbname=' || current_database());

-- Si algo saliera mal, ninguna conexión se queda esperando para siempre.
select pruebas.dblink_exec('sesion_1', $$ set statement_timeout = '20s' $$);
select pruebas.dblink_exec('sesion_2', $$ set statement_timeout = '20s' $$);

-- ---------------------------------------------------------------------------
-- 1. La sesión 1 agenda y deja su transacción abierta
-- ---------------------------------------------------------------------------

select pruebas.dblink_exec('sesion_1', 'begin');

select veterinario as veterinario_1
from pruebas.dblink('sesion_1',
  $$ select veterinario
     from agendar_cita('M-001', pruebas.lunes_futuro(), '10:00', 'Prueba simultánea 1', 'telegram') $$)
  as respuesta (veterinario text) \gset

-- pg_locks muestra los candados de todas las conexiones. Los de tipo
-- «advisory» son los que toma agendar_cita para el horario.
select pruebas.igual(
  (select count(*) from pg_locks
   where locktype = 'advisory' and granted and pid <> pg_backend_pid()),
  1::bigint,
  'la sesión 1 tiene el candado del horario mientras su transacción sigue abierta');

-- ---------------------------------------------------------------------------
-- 2. La sesión 2 pide el mismo horario y tiene que esperar
-- ---------------------------------------------------------------------------

-- La consulta se envía sin esperar la respuesta, para poder seguir con la prueba.
select pruebas.dblink_send_query('sesion_2',
  $$ select veterinario
     from agendar_cita('M-002', pruebas.lunes_futuro(), '10:00', 'Prueba simultánea 2', 'telegram') $$);

-- No se confía en una pausa fija: se mira pg_locks hasta ver que la sesión 2
-- está esperando el candado (granted = false). Si en 10 segundos no aparece,
-- la prueba falla.
do $$
declare
  v_limite timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while not exists (select 1 from pg_locks where locktype = 'advisory' and not granted) loop
    if clock_timestamp() > v_limite then
      raise exception 'FALLO: la sesión 2 no quedó esperando el candado del horario.';
    end if;
    perform pg_sleep(0.05);
  end loop;
  raise notice 'ok: la sesión 2 espera el candado mientras la sesión 1 no termina';
end;
$$;

select pruebas.igual(
  (select count(*) from citas where fecha = pruebas.lunes_futuro()),
  0::bigint,
  'mientras las dos sesiones siguen en curso, ninguna cita está confirmada todavía');

-- ---------------------------------------------------------------------------
-- 3. La sesión 1 termina y la sesión 2 recibe al otro veterinario
-- ---------------------------------------------------------------------------

-- Al confirmar, la sesión 1 suelta el candado y la sesión 2 continúa.
select pruebas.dblink_exec('sesion_1', 'commit');

-- Respuesta de la sesión 2. Si hubiera terminado con un error (por ejemplo,
-- de clave duplicada), esta consulta fallaría con ese mismo error.
select veterinario as veterinario_2
from pruebas.dblink_get_result('sesion_2') as respuesta (veterinario text) \gset

select pruebas.igual(:'veterinario_1'::text,
  (select nombre from veterinarios where activo order by id limit 1),
  'la sesión 1 recibe al primer veterinario');

select pruebas.igual(:'veterinario_2'::text,
  (select nombre from veterinarios where activo order by id desc limit 1),
  'la sesión 2 recibe al otro veterinario, sin error de clave duplicada');

select pruebas.igual(
  (select count(distinct veterinario_id) from citas
   where fecha = pruebas.lunes_futuro() and hora = '10:00' and estado = 'programada'),
  2::bigint,
  'el horario queda con 2 citas, una con cada veterinario');

select pruebas.dblink_disconnect('sesion_1');
select pruebas.dblink_disconnect('sesion_2');

-- ---------------------------------------------------------------------------
-- 4. La tercera solicitud recibe el mensaje en español
-- ---------------------------------------------------------------------------

select pruebas.debe_fallar(
  $$ select * from agendar_cita('M-003', pruebas.lunes_futuro(), '10:00', 'Prueba simultánea 3', 'telegram') $$,
  'No hay veterinario disponible',
  'la tercera solicitud del mismo horario recibe el mensaje de que no hay veterinario');

-- ---------------------------------------------------------------------------
-- 5. Limpieza
-- ---------------------------------------------------------------------------

delete from citas
where fecha = pruebas.lunes_futuro() and motivo like 'Prueba simultánea%';

select pruebas.igual(
  (select count(*) from citas where fecha = pruebas.lunes_futuro()),
  0::bigint,
  'la prueba borra las citas que creó');
