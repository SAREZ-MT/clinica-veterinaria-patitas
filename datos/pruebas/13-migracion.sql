-- =============================================================================
-- S11 · Migración de la fase 5 sobre una base que ya estaba cargada.
--
-- Comprueba tres cosas del script datos/migraciones/fase-5-agente.sql:
--   1. Deja la misma estructura que aplicar datos/esquema.sql en una base vacía.
--   2. Se puede ejecutar dos veces sin fallar y sin perder lo ya registrado.
--   3. No toca los datos que la base ya tenía.
--
-- La base «ya cargada» se consigue con el script que deshace la migración:
-- quita lo que la fase 5 agregó y deja la base como estaba antes de ella.
--
-- Este archivo no usa una transacción que se deshace, porque cada script trae
-- la suya. Va de último y deja la base con la misma estructura con la que empezó.
-- ejecutar.sh copia los scripts al contenedor, en /migraciones.
-- =============================================================================

-- Descripción de la estructura del esquema public, una huella por cada parte.
create function pruebas.estructura()
returns table (parte text, huella text)
language sql
stable
as $$
  select 'tablas y columnas',
         md5(string_agg(c.table_name || '.' || c.ordinal_position || ' ' || c.column_name || ' ' || c.data_type
                        || ' ' || c.is_nullable || ' ' || coalesce(c.column_default, '-') || ' ' || c.is_identity,
                        E'\n' order by c.table_name collate "C", c.ordinal_position))
  from information_schema.columns c
  where c.table_schema = 'public'
  union all
  select 'restricciones',
         md5(string_agg(k.conrelid::regclass::text || ' ' || k.conname || ' ' || pg_get_constraintdef(k.oid),
                        E'\n' order by k.conrelid::regclass::text collate "C", k.conname collate "C"))
  from pg_constraint k
  where k.connamespace = 'public'::regnamespace
  union all
  select 'índices',
         md5(string_agg(i.indexdef, E'\n' order by i.indexname collate "C"))
  from pg_indexes i
  where i.schemaname = 'public'
  union all
  select 'seguridad por filas',
         md5(string_agg(t.relname || ' ' || t.relrowsecurity || ' ' || t.relforcerowsecurity,
                        E'\n' order by t.relname collate "C"))
         || ' políticas: ' || (select count(*) from pg_policies where schemaname = 'public')
  from pg_class t
  where t.relnamespace = 'public'::regnamespace and t.relkind = 'r'
  union all
  select 'funciones',
         md5(string_agg(pg_get_functiondef(f.oid), E'\n' order by f.oid::regprocedure::text collate "C"))
  from pg_proc f
  where f.pronamespace = 'public'::regnamespace
  union all
  select 'vistas',
         md5(string_agg(v.viewname || ' ' || v.definition, E'\n' order by v.viewname collate "C"))
  from pg_views v
  where v.schemaname = 'public';
$$;

create temp table estructura_inicial as select * from pruebas.estructura();
create temp table filas_iniciales as
select (select count(*) from duenos) as duenos, (select count(*) from mascotas) as mascotas,
       (select count(*) from citas) as citas, (select count(*) from solicitudes) as solicitudes,
       (select count(*) from vacunas_aplicadas) as vacunas, (select count(*) from preguntas_frecuentes) as preguntas;

-- Compara la estructura actual con la inicial, parte por parte.
create function pruebas.estructura_igual_a_la_inicial()
returns text
language sql
as $$
  select coalesce(string_agg(a.parte, ', ' order by a.parte), 'ninguna diferencia')
  from pruebas.estructura() a
  join estructura_inicial i on i.parte = a.parte
  where a.huella is distinct from i.huella;
$$;

-- ---------------------------------------------------------------------------
-- 1. Sobre una base que ya tiene todo: no falla y no cambia nada
-- ---------------------------------------------------------------------------

\i /migraciones/fase-5-agente.sql

select pruebas.igual(pruebas.estructura_igual_a_la_inicial(), 'ninguna diferencia'::text,
  'aplicar la migración sobre el esquema completo no falla ni cambia la estructura');

-- ---------------------------------------------------------------------------
-- 2. Sobre una base anterior a la fase 5
-- ---------------------------------------------------------------------------

\i /migraciones/fase-5-agente-deshacer.sql

select pruebas.cierto(
  to_regclass('public.personal_clinica') is null
    and to_regprocedure('public.agendar_cita_de_solicitud(text, text, text, text, text)') is null
    and to_regprocedure('public.fecha_valida(text)') is null
    and to_regprocedure('public.hora_valida(text)') is null,
  'deshacer la migración quita la tabla y las funciones de la fase 5');

select pruebas.igual(pruebas.estructura_igual_a_la_inicial(),
  'funciones, restricciones, seguridad por filas, tablas y columnas, índices'::text,
  'la base queda sin lo que agregó la fase 5: esa es la base «ya cargada» de la prueba');

\i /migraciones/fase-5-agente.sql

select pruebas.igual(pruebas.estructura_igual_a_la_inicial(), 'ninguna diferencia'::text,
  'después de migrar, la estructura es idéntica a la de un esquema recién aplicado');

-- ---------------------------------------------------------------------------
-- 3. Ejecutarla otra vez: no falla y conserva lo registrado
-- ---------------------------------------------------------------------------

insert into personal_clinica (nombre, telegram_chat_id) values ('Persona de la prueba de migración', 555000401);

\i /migraciones/fase-5-agente.sql

select pruebas.igual(pruebas.estructura_igual_a_la_inicial(), 'ninguna diferencia'::text,
  'la segunda ejecución no falla ni cambia la estructura');

select pruebas.igual(
  (select count(*) from personal_clinica where telegram_chat_id = 555000401),
  1::bigint,
  'la segunda ejecución conserva el personal ya registrado');

select pruebas.cierto(
  (select agendada is false and mensaje like 'La solicitud no es de un dueño identificado%'
   from agendar_cita_de_solicitud('SOL-NO-EXISTE', 'Tom', '2027-01-01', '10:00', 'Control')),
  'las funciones que crea la migración se pueden llamar');

select pruebas.cierto(
  (select f.duenos = (select count(*) from duenos) and f.mascotas = (select count(*) from mascotas)
      and f.citas = (select count(*) from citas) and f.solicitudes = (select count(*) from solicitudes)
      and f.vacunas = (select count(*) from vacunas_aplicadas) and f.preguntas = (select count(*) from preguntas_frecuentes)
   from filas_iniciales f),
  'la migración no agregó ni borró filas de las tablas que ya existían');

-- Limpieza: la base queda como empezó.
delete from personal_clinica where telegram_chat_id = 555000401;
drop function pruebas.estructura_igual_a_la_inicial();
drop function pruebas.estructura();
