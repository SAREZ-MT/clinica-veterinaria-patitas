-- =============================================================================
-- S1 · Esquema: tablas, claves, listas de valores, identificadores y RLS.
--
-- Todo ocurre dentro de una transacción que se deshace al final (rollback),
-- así la prueba no deja nada guardado en la base.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Tablas, columna creado_en y claves
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select array_agg(table_name::text order by table_name::text collate "C")
   from information_schema.tables
   where table_schema = 'public' and table_type = 'BASE TABLE'),
  array['bitacora_agente', 'citas', 'duenos', 'mascotas', 'personal_clinica',
        'plan_vacunacion', 'preguntas_frecuentes', 'recordatorios', 'solicitudes',
        'vacunas_aplicadas', 'veterinarios'],
  'el esquema public tiene las once tablas del diseño y ninguna otra');

select pruebas.igual(
  (select count(*)
   from information_schema.columns
   where table_schema = 'public'
     and column_name = 'creado_en'
     and data_type = 'timestamp with time zone'
     and column_default = 'now()'),
  11::bigint,
  'las once tablas tienen creado_en timestamptz con valor por defecto now()');

select pruebas.igual(
  (select count(*)
   from information_schema.table_constraints
   where constraint_schema = 'public' and constraint_type = 'PRIMARY KEY'),
  11::bigint,
  'las once tablas tienen clave primaria');

-- Claves foráneas: «tabla -> tabla a la que apunta».
select pruebas.igual(
  (select array_agg(relacion order by relacion collate "C")
   from (select conrelid::regclass::text || ' -> ' || confrelid::regclass::text as relacion
         from pg_constraint
         where contype = 'f' and connamespace = 'public'::regnamespace) as claves),
  array['bitacora_agente -> solicitudes',
        'citas -> mascotas',
        'citas -> veterinarios',
        'mascotas -> duenos',
        'recordatorios -> citas',
        'recordatorios -> duenos',
        'recordatorios -> mascotas',
        'solicitudes -> citas',
        'solicitudes -> duenos',
        'vacunas_aplicadas -> mascotas'],
  'están las diez claves foráneas del diseño');

select pruebas.debe_fallar(
  $$ insert into mascotas (dueno_id, nombre, especie, fecha_nacimiento)
     values (-1, 'Sin dueño', 'perro', date '2024-01-01') $$,
  'violates foreign key constraint',
  'no se puede registrar una mascota con un dueño que no existe');

-- Claves únicas del dueño: el documento y el chat de Telegram lo identifican.
insert into duenos (documento, nombre, telegram_chat_id) values ('PRUEBA-UNICO', 'Dueño único', 555000111);

select pruebas.debe_fallar(
  $$ insert into duenos (documento, nombre) values ('PRUEBA-UNICO', 'Otro dueño') $$,
  'duenos_documento_key',
  'no puede haber dos dueños con el mismo documento');

select pruebas.debe_fallar(
  $$ insert into duenos (documento, nombre, telegram_chat_id) values ('PRUEBA-OTRO', 'Otro dueño', 555000111) $$,
  'duenos_telegram_chat_id_key',
  'no puede haber dos dueños con el mismo chat de Telegram');

-- ---------------------------------------------------------------------------
-- 2. Listas de valores permitidos (CHECK)
-- ---------------------------------------------------------------------------

-- Datos de apoyo: dos veterinarios, un perro y un gato.
select pruebas.usar_dos_veterinarios();
select pruebas.crear_mascota('T-001', 'perro', date '2024-01-01');
select pruebas.crear_mascota('T-002', 'gato', date '2024-01-01');

select pruebas.igual(
  (select count(*) from mascotas where id_mascota in ('T-001', 'T-002')),
  2::bigint,
  'se aceptan las especies perro y gato');

select pruebas.debe_fallar(
  $$ select pruebas.crear_mascota('T-003', 'conejo', date '2024-01-01') $$,
  'mascotas_especie_valida',
  'una mascota no puede ser de una especie distinta de perro o gato');

select pruebas.debe_fallar(
  $$ insert into plan_vacunacion (especie, vacuna, dosis_iniciales, refuerzo_meses)
     values ('conejo', 'rabia', 1, 12) $$,
  'plan_vacunacion_especie_valida',
  'el plan de vacunación solo admite perro o gato');

-- Citas: los cuatro estados y los tres canales.
insert into citas (id_mascota, veterinario_id, fecha, hora, estado, canal)
select 'T-001', (select min(id) from veterinarios where activo), pruebas.lunes_futuro(), v.hora, v.estado, v.canal
from (values (time '09:00', 'programada', 'telegram'),
             (time '09:30', 'atendida',   'formulario'),
             (time '10:00', 'no_asistio', 'mcp'),
             (time '10:30', 'cancelada',  'telegram')) as v (hora, estado, canal);

select pruebas.igual(
  (select count(*) from citas where id_mascota = 'T-001'),
  4::bigint,
  'se aceptan los cuatro estados de una cita y los tres canales');

select pruebas.debe_fallar(
  $$ insert into citas (id_mascota, veterinario_id, fecha, hora, estado, canal)
     values ('T-001', (select min(id) from veterinarios where activo), pruebas.lunes_futuro(), '11:00', 'pendiente', 'telegram') $$,
  'citas_estado_valido',
  'una cita no admite un estado fuera de la lista');

select pruebas.debe_fallar(
  $$ insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
     values ('T-001', (select min(id) from veterinarios where activo), pruebas.lunes_futuro(), '11:00', 'correo') $$,
  'citas_canal_valido',
  'una cita no admite un canal fuera de la lista');

-- Solicitudes: las seis intenciones, las tres prioridades y los dos canales.
insert into solicitudes (canal, texto, intencion, prioridad) values
  ('telegram',   'texto de prueba', 'agendar_cita',       'alta'),
  ('formulario', 'texto de prueba', 'cancelar_cita',      'media'),
  ('telegram',   'texto de prueba', 'pregunta_frecuente', 'baja'),
  ('telegram',   'texto de prueba', 'vacunas',            'media'),
  ('telegram',   'texto de prueba', 'urgencia',           'alta'),
  ('telegram',   'texto de prueba', 'otro',               'baja');

select pruebas.igual(
  (select count(*) from solicitudes where texto = 'texto de prueba'),
  6::bigint,
  'se aceptan las seis intenciones, las tres prioridades y los dos canales de una solicitud');

select pruebas.debe_fallar(
  $$ insert into solicitudes (canal, texto) values ('correo', 'texto de prueba') $$,
  'solicitudes_canal_valido',
  'una solicitud no admite un canal fuera de la lista');

select pruebas.debe_fallar(
  $$ insert into solicitudes (canal, texto, intencion) values ('telegram', 'texto de prueba', 'saludo') $$,
  'solicitudes_intencion_valida',
  'una solicitud no admite una intención fuera de la lista');

select pruebas.debe_fallar(
  $$ insert into solicitudes (canal, texto, prioridad) values ('telegram', 'texto de prueba', 'urgente') $$,
  'solicitudes_prioridad_valida',
  'una solicitud no admite una prioridad fuera de la lista');

select pruebas.debe_fallar(
  $$ insert into recordatorios (tipo, dueno_id, id_mascota, vacuna, fecha_objetivo)
     values ('vacuna_30d', (select id from duenos where documento = 'PRUEBA-T-001'), 'T-001', 'rabia', date '2030-01-01') $$,
  'recordatorios_tipo_valido',
  'un recordatorio no admite un tipo fuera de la lista');

select pruebas.debe_fallar(
  $$ insert into vacunas_aplicadas (id_mascota, vacuna, dosis, fecha_aplicacion)
     values ('T-001', 'rabia', 0, date '2025-01-01') $$,
  'vacunas_aplicadas_dosis_valida',
  'el número de una dosis empieza en 1');

-- ---------------------------------------------------------------------------
-- 3. Identificadores con formato
-- ---------------------------------------------------------------------------

select pruebas.igual(formato_id('M-', 7, 3), 'M-007'::text,
  'formato_id completa con ceros a la izquierda');
select pruebas.igual(formato_id('C-', 12345, 4), 'C-12345'::text,
  'formato_id no recorta un número que ya no cabe en el ancho');

-- Sin id: lo genera la base.
insert into mascotas (dueno_id, nombre, especie, fecha_nacimiento)
values ((select id from duenos where documento = 'PRUEBA-T-001'), 'Sin id', 'gato', date '2024-05-05')
returning id_mascota as mascota_generada \gset

insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
values ('T-001', (select min(id) from veterinarios where activo), pruebas.lunes_futuro(), '15:00', 'telegram')
returning id_cita as cita_generada \gset

insert into solicitudes (canal, texto) values ('telegram', 'sin radicado')
returning radicado as radicado_generado \gset

select pruebas.cierto(:'mascota_generada' ~ '^M-[0-9]{3}$',
  'la base genera el id de la mascota con el formato M-001');
select pruebas.cierto(:'cita_generada' ~ '^C-[0-9]{4}$',
  'la base genera el id de la cita con el formato C-0001');
select pruebas.cierto(:'radicado_generado' ~ '^SOL-[0-9]{4}$',
  'la base genera el radicado con el formato SOL-0001');

-- Con id: se conserva el que llega.
insert into citas (id_cita, id_mascota, veterinario_id, fecha, hora, canal)
values ('C-9000', 'T-001', (select min(id) from veterinarios where activo), pruebas.lunes_futuro(), '15:30', 'telegram');
insert into solicitudes (radicado, canal, texto) values ('SOL-9000', 'telegram', 'con radicado');

select pruebas.igual(
  (select count(*) from mascotas where id_mascota = 'T-001')
    + (select count(*) from citas where id_cita = 'C-9000')
    + (select count(*) from solicitudes where radicado = 'SOL-9000'),
  3::bigint,
  'un id indicado al insertar se conserva (mascota, cita y solicitud)');

-- ---------------------------------------------------------------------------
-- 4. Seguridad por filas (RLS) sin políticas
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select count(*) from pg_class
   where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity),
  11::bigint,
  'las once tablas tienen activada la seguridad por filas (RLS)');

select pruebas.igual(
  (select count(*) from pg_policies where schemaname = 'public'),
  0::bigint,
  'no existe ninguna política de acceso');

-- Efecto práctico, con dos roles corrientes (ninguno es superusuario):
--   rol_dueno  es el dueño de las tablas, como la conexión que usan n8n y el
--              servidor MCP en Supabase. RLS no lo afecta.
--   rol_ajeno  tiene todos los permisos sobre las tablas pero no es el dueño, como
--              los roles de la API de datos de Supabase. No ve ni guarda nada.
create role rol_dueno;
create role rol_ajeno;
grant usage on schema public, pruebas to rol_dueno, rol_ajeno;
grant all on all tables in schema public to rol_ajeno;

-- Una fila de personal, para que la comprobación de «no ve ninguna fila» también
-- diga algo de esa tabla.
insert into personal_clinica (nombre, telegram_chat_id) values ('Persona de prueba', 555000222);

-- Dentro de la transacción de la prueba, las once tablas pasan a ser de rol_dueno.
do $$
declare
  v_tabla text;
begin
  for v_tabla in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I owner to rol_dueno', v_tabla);
  end loop;
end;
$$;

set local role rol_dueno;

select pruebas.cierto(
  (select count(*) from duenos) > 0 and (select count(*) from mascotas) > 0
    and (select count(*) from veterinarios) > 0 and (select count(*) from citas) > 0
    and (select count(*) from plan_vacunacion) > 0 and (select count(*) from solicitudes) > 0,
  'el dueño de las tablas sí ve las filas: RLS no lo afecta');

select pruebas.igual(
  (select count(*) from personal_clinica),
  1::bigint,
  'el dueño de las tablas también ve el personal registrado');

reset role;
set local role rol_ajeno;

select pruebas.igual(
  (select count(*) from duenos) + (select count(*) from mascotas) + (select count(*) from veterinarios)
    + (select count(*) from citas) + (select count(*) from plan_vacunacion)
    + (select count(*) from vacunas_aplicadas) + (select count(*) from solicitudes)
    + (select count(*) from bitacora_agente) + (select count(*) from recordatorios)
    + (select count(*) from preguntas_frecuentes) + (select count(*) from personal_clinica),
  0::bigint,
  'un rol distinto del dueño no ve ninguna fila en ninguna de las once tablas');

select pruebas.debe_fallar(
  $$ insert into preguntas_frecuentes (tema, pregunta, respuesta) values ('horarios', '¿A qué hora abren?', 'A las 8:00') $$,
  'row-level security',
  'un rol distinto del dueño tampoco puede guardar filas');

-- Las funciones se ejecutan con los permisos de quien las llama, así que
-- tampoco sirven para saltarse RLS: ese rol no ve veterinarios, mascotas ni citas.
select pruebas.igual(
  (select count(*) from disponibilidad(pruebas.lunes_futuro())),
  0::bigint,
  'disponibilidad no le muestra horarios a un rol distinto del dueño');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-001', pruebas.lunes_futuro(), '16:00', 'Control', 'telegram') $$,
  'La mascota T-001 no existe',
  'agendar_cita no le agenda a un rol distinto del dueño: no ve la mascota');

select pruebas.debe_fallar(
  $$ select * from cancelar_cita('C-9000') $$,
  'La cita C-9000 no existe',
  'cancelar_cita no le cancela a un rol distinto del dueño: no ve la cita');

reset role;

select pruebas.igual(
  (select estado from citas where id_cita = 'C-9000'),
  'programada'::text,
  'la cita que ese rol intentó cancelar sigue programada');

rollback;
