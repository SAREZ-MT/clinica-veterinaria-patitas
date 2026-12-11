-- =============================================================================
-- S2 · Funciones que usa el agente de Telegram: leer una fecha o una hora que
-- llega como texto y agendar la cita de una solicitud devolviendo el resultado
-- como dato, también cuando la cita se rechaza.
--
-- Todo ocurre dentro de una transacción que se deshace al final (rollback),
-- así la prueba no deja nada guardado en la base.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. fecha_valida y hora_valida: nunca fallan, devuelven vacío
-- ---------------------------------------------------------------------------

select pruebas.igual(fecha_valida('2027-02-15'), date '2027-02-15',
  'fecha_valida lee una fecha con formato AAAA-MM-DD');
select pruebas.cierto(fecha_valida('2027-02-30') is null,
  'fecha_valida devuelve vacío para una fecha que no existe (30 de febrero)');
select pruebas.cierto(fecha_valida('15/02/2027') is null and fecha_valida('mañana') is null,
  'fecha_valida devuelve vacío para un texto con otro formato');
select pruebas.cierto(fecha_valida(null) is null and fecha_valida('') is null,
  'fecha_valida devuelve vacío para un texto vacío');
select pruebas.cierto(fecha_valida('2027-02-15''; drop table citas; --') is null,
  'fecha_valida devuelve vacío para un texto con algo más que la fecha');

-- El formato se comprueba antes de convertir el texto. PostgreSQL sabe leer
-- muchas otras formas de fecha («20270215», «tomorrow», «infinity»): si la
-- función solo intentara la conversión, todas estas pasarían.
select pruebas.cierto(
  fecha_valida('20270215') is null and fecha_valida('2027-2-15') is null
  and fecha_valida('02/15/2027') is null and fecha_valida('Feb 15 2027') is null
  and fecha_valida('2027-02-15 10:00') is null,
  'fecha_valida devuelve vacío para una fecha real que no está escrita como AAAA-MM-DD');
select pruebas.cierto(
  fecha_valida('tomorrow') is null and fecha_valida('today') is null
  and fecha_valida('infinity') is null and fecha_valida('epoch') is null,
  'fecha_valida devuelve vacío para las palabras que PostgreSQL entiende como una fecha');
select pruebas.cierto(fecha_valida(' 2027-02-15') is null and fecha_valida('2027-02-15 ') is null,
  'fecha_valida devuelve vacío si hay espacios alrededor de la fecha');

select pruebas.igual(hora_valida('10:30'), time '10:30',
  'hora_valida lee una hora con formato HH:MM');
select pruebas.igual(hora_valida('8:00'), time '08:00',
  'hora_valida acepta la hora con un solo dígito');
select pruebas.cierto(hora_valida('25:00') is null and hora_valida('10:75') is null,
  'hora_valida devuelve vacío para una hora que no existe');
select pruebas.cierto(hora_valida('las diez') is null and hora_valida(null) is null and hora_valida('10:30:15') is null,
  'hora_valida devuelve vacío para un texto con otro formato');

-- ---------------------------------------------------------------------------
-- 2. agendar_cita_de_solicitud
-- ---------------------------------------------------------------------------

-- Datos de apoyo: dos veterinarios, una dueña con dos mascotas y otro dueño.
select pruebas.usar_dos_veterinarios();

insert into duenos (documento, nombre) values ('PRUEBA-AGENTE-1', 'Dueña del agente');
insert into duenos (documento, nombre) values ('PRUEBA-AGENTE-2', 'Otro dueño');
insert into mascotas (id_mascota, dueno_id, nombre, especie, fecha_nacimiento) values
  ('T-101', (select id from duenos where documento = 'PRUEBA-AGENTE-1'), 'Tomás', 'gato',  date '2023-01-01'),
  ('T-102', (select id from duenos where documento = 'PRUEBA-AGENTE-1'), 'Luna',  'perro', date '2023-01-01'),
  ('T-201', (select id from duenos where documento = 'PRUEBA-AGENTE-2'), 'Rocky', 'perro', date '2023-01-01');

-- Una solicitud nueva de la dueña, como la que guarda el flujo antes de llamar al agente.
create function pruebas.solicitud_de(p_documento text, p_radicado text)
returns void
language sql
as $$
  insert into solicitudes (radicado, dueno_id, canal, texto)
  values (p_radicado, (select id from duenos where documento = p_documento), 'telegram', 'texto de prueba');
$$;

-- 2.1 Cita agendada: por el nombre, sin importar mayúsculas ni tildes.
select pruebas.solicitud_de('PRUEBA-AGENTE-1', 'SOL-9101');

create temp table resultado on commit drop as
select * from agendar_cita_de_solicitud(
  'SOL-9101', '  tomas ', to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD'), '10:00', 'Control general');

select pruebas.cierto(
  (select agendada and id_cita ~ '^C-[0-9]{4}$' and veterinario = 'Veterinaria Uno' and mensaje = 'Cita agendada.'
   from resultado),
  'agenda la cita y devuelve agendada, el id de la cita y el veterinario');

select pruebas.igual(
  (select c.id_mascota || ' ' || c.fecha || ' ' || to_char(c.hora, 'HH24:MI') || ' ' || c.motivo || ' ' || c.canal || ' ' || c.estado
   from citas c where c.id_cita = (select id_cita from resultado)),
  'T-101 ' || pruebas.lunes_futuro() || ' 10:00 Control general telegram programada',
  'la cita queda guardada para la mascota de la dueña, por el canal telegram');

select pruebas.igual(
  (select s.id_cita from solicitudes s where s.radicado = 'SOL-9101'),
  (select id_cita from resultado),
  'la solicitud queda con la cita que generó');

-- 2.2 La misma solicitud no agenda dos citas.
select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-9101', 'Luna', to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD'), '11:00', 'Vacuna')),
  'false Esta solicitud ya tiene agendada la cita ' || (select id_cita from resultado) || '. No se agenda otra con el mismo mensaje.',
  'una solicitud que ya agendó no agenda una segunda cita');

select pruebas.igual(
  (select count(*) from citas where id_mascota in ('T-101', 'T-102')),
  1::bigint,
  'el segundo intento no guardó ninguna cita');

-- 2.3 Por el identificador de la mascota.
select pruebas.solicitud_de('PRUEBA-AGENTE-1', 'SOL-9102');

select pruebas.cierto(
  (select agendada from agendar_cita_de_solicitud(
     'SOL-9102', 't-102', to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD'), '10:30', 'Vacuna')),
  'agenda cuando la mascota llega por su identificador');

-- 2.4 La mascota de otro dueño no se agenda ni se nombra.
select pruebas.solicitud_de('PRUEBA-AGENTE-1', 'SOL-9103');

select pruebas.igual(
  (select agendada::text || ' ' || mensaje || ' ' || coalesce(id_cita, 'sin cita')
   from agendar_cita_de_solicitud('SOL-9103', 'Rocky', to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD'), '11:00', 'Control')),
  'false Quien escribe no tiene una mascota con ese nombre. Sus mascotas son: Luna, Tomás. sin cita',
  'el nombre de la mascota de otro dueño se rechaza y la respuesta solo nombra las mascotas propias');

select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-9103', 'T-201', to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD'), '11:00', 'Control')),
  'false Quien escribe no tiene una mascota con ese nombre. Sus mascotas son: Luna, Tomás.',
  'el identificador de la mascota de otro dueño se rechaza igual');

select pruebas.igual(
  (select count(*) from citas where id_mascota = 'T-201')
    + (select count(*) from solicitudes where radicado = 'SOL-9103' and id_cita is not null),
  0::bigint,
  'el rechazo no guarda la cita ni la anota en la solicitud');

-- 2.5 Las reglas de agendar_cita llegan como mensaje, no como error.
select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-9103', 'Luna', to_char(pruebas.lunes_futuro() + 6, 'YYYY-MM-DD'), '10:00', 'Control')),
  'false El ' || to_char(pruebas.lunes_futuro() + 6, 'YYYY-MM-DD') || ' es domingo y la clínica no atiende. Elija un día de lunes a sábado.',
  'un domingo devuelve el mensaje de agendar_cita y no falla');

-- Los dos veterinarios ocupados a las 12:00.
insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
select 'T-201', v.id, pruebas.lunes_futuro(), time '12:00', 'formulario'
from veterinarios v
where v.activo and v.nombre = 'Veterinaria Uno';
insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
select 'T-102', v.id, pruebas.lunes_futuro(), time '12:00', 'formulario'
from veterinarios v
where v.activo and v.nombre = 'Veterinario Dos';

select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-9103', 'Tomás', to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD'), '12:00', 'Control')),
  'false No hay veterinario disponible el ' || to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD') || ' a las 12:00. Consulte la disponibilidad y elija otro horario.',
  'un horario lleno devuelve el mensaje de agendar_cita y no falla');

-- 2.6 Datos que no se pueden leer o que faltan.
select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-9103', 'Luna', 'el lunes', '10:00', 'Control')),
  'false La fecha no es válida. Debe ser una fecha real con el formato AAAA-MM-DD.',
  'una fecha que no se puede leer devuelve un mensaje');

select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-9103', 'Luna', to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD'), 'en la mañana', 'Control')),
  'false La hora no es válida. Debe tener el formato HH:MM, por ejemplo 10:30.',
  'una hora que no se puede leer devuelve un mensaje');

select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-9103', 'Luna', to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD'), '10:00', '   ')),
  'false Falta el motivo de la cita.',
  'una cita sin motivo devuelve un mensaje');

select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-9103', null, null, null, null)),
  'false Quien escribe no tiene una mascota con ese nombre. Sus mascotas son: Luna, Tomás.',
  'los datos vacíos devuelven un mensaje y no fallan');

select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-9103', $$Luna'; drop table citas; --$$, '2027-01-01', '10:00', 'Control')),
  'false Quien escribe no tiene una mascota con ese nombre. Sus mascotas son: Luna, Tomás.',
  'un texto con comillas se trata como un nombre que no existe');

-- 2.7 Solicitudes que no pueden agendar.
insert into solicitudes (radicado, canal, texto) values ('SOL-9104', 'telegram', 'sin dueño');

select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-9104', 'Luna', to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD'), '10:00', 'Control')),
  'false La solicitud no es de un dueño identificado: no se puede agendar.',
  'una solicitud sin dueño no agenda');

select pruebas.igual(
  (select agendada::text || ' ' || mensaje
   from agendar_cita_de_solicitud('SOL-0000-NO', 'Luna', to_char(pruebas.lunes_futuro(), 'YYYY-MM-DD'), '10:00', 'Control')),
  'false La solicitud no es de un dueño identificado: no se puede agendar.',
  'un radicado que no existe no agenda');

select pruebas.igual(
  (select count(*) from citas where canal = 'telegram' and id_mascota in ('T-101', 'T-102', 'T-201')),
  2::bigint,
  'después de todos los rechazos solo existen las dos citas agendadas');

rollback;
