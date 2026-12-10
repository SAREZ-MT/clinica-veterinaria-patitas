-- =============================================================================
-- S2 · Una cita no se puede reservar dos veces: reglas de la tabla citas y
-- función agendar_cita.
--
-- Todo ocurre dentro de una transacción que se deshace al final (rollback).
-- Las citas de la prueba se piden para pruebas.lunes_futuro(), un lunes lejano
-- en el que no hay nada agendado.
-- =============================================================================

begin;

select pruebas.usar_dos_veterinarios();
select pruebas.crear_mascota('T-001', 'perro', date '2024-01-01');
select pruebas.crear_mascota('T-002', 'gato',  date '2023-01-01');
select pruebas.crear_mascota('T-003', 'perro', date '2022-01-01');

-- Los dos veterinarios de la prueba, del menor id al mayor.
select min(id) as vet_1, max(id) as vet_2 from veterinarios where activo \gset
select count(*) as citas_al_empezar from citas \gset

-- ---------------------------------------------------------------------------
-- 1. Reglas de la tabla: se intenta guardar la cita directo, sin la función
-- ---------------------------------------------------------------------------

select pruebas.debe_fallar(
  format($$ insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
            values ('T-001', %s, pruebas.lunes_futuro(), '07:30', 'telegram') $$, :vet_1),
  'citas_horario_de_atencion',
  'la tabla rechaza una cita a las 07:30, antes de abrir');

select pruebas.debe_fallar(
  format($$ insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
            values ('T-001', %s, pruebas.lunes_futuro(), '18:00', 'telegram') $$, :vet_1),
  'citas_horario_de_atencion',
  'la tabla rechaza una cita a las 18:00, la hora de cierre');

select pruebas.debe_fallar(
  format($$ insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
            values ('T-001', %s, pruebas.lunes_futuro(), '10:15', 'telegram') $$, :vet_1),
  'citas_bloque_de_30_minutos',
  'la tabla rechaza una cita a las 10:15, fuera de los bloques de 30 minutos');

select pruebas.debe_fallar(
  format($$ insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
            values ('T-001', %s, pruebas.lunes_futuro() + 6, '10:00', 'telegram') $$, :vet_1),
  'citas_sin_domingos',
  'la tabla rechaza una cita en domingo');

-- La primera y la última cita del día sí se aceptan.
insert into citas (id_mascota, veterinario_id, fecha, hora, canal) values
  ('T-001', :vet_1, pruebas.lunes_futuro(), '08:00', 'telegram'),
  ('T-001', :vet_1, pruebas.lunes_futuro(), '17:30', 'telegram');

select pruebas.igual(
  (select count(*) from citas where fecha = pruebas.lunes_futuro()),
  2::bigint,
  'la tabla acepta la primera cita del día (08:00) y la última (17:30)');

-- Índice único: mismo veterinario, misma fecha y misma hora.
select pruebas.debe_fallar(
  format($$ insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
            values ('T-001', %s, pruebas.lunes_futuro(), '08:00', 'telegram') $$, :vet_1),
  'citas_sin_doble_reserva',
  'la tabla rechaza una segunda cita con el mismo veterinario, fecha y hora');

-- Índice único: misma mascota, misma fecha y misma hora, aunque sea con el otro veterinario.
select pruebas.debe_fallar(
  format($$ insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
            values ('T-001', %s, pruebas.lunes_futuro(), '08:00', 'telegram') $$, :vet_2),
  'citas_una_por_mascota_y_horario',
  'la tabla rechaza una segunda cita de la misma mascota en la misma fecha y hora');

-- Una cita cancelada deja de ocupar el horario.
update citas set estado = 'cancelada'
where fecha = pruebas.lunes_futuro() and hora = '08:00' and veterinario_id = :vet_1;

insert into citas (id_mascota, veterinario_id, fecha, hora, canal)
values ('T-001', :vet_1, pruebas.lunes_futuro(), '08:00', 'telegram');

select pruebas.igual(
  (select count(*) from citas
   where fecha = pruebas.lunes_futuro() and hora = '08:00' and veterinario_id = :vet_1),
  2::bigint,
  'una cita cancelada no cuenta para el índice único: el horario se puede volver a ocupar');

-- Se limpia el día para probar la función desde cero.
delete from citas where fecha = pruebas.lunes_futuro();

-- ---------------------------------------------------------------------------
-- 2. agendar_cita: con 2 veterinarios caben 2 citas por horario
-- ---------------------------------------------------------------------------

select id_cita as cita_1, veterinario as nombre_1
from agendar_cita('T-001', pruebas.lunes_futuro(), '10:00', 'Control general', 'telegram') \gset

select pruebas.cierto(:'cita_1' ~ '^C-[0-9]{4}$',
  'agendar_cita devuelve el id de la cita nueva con el formato C-0001');
select pruebas.igual(:'nombre_1'::text, (select nombre from veterinarios where id = :vet_1),
  'agendar_cita devuelve el nombre del veterinario asignado, que es el de menor id');
select pruebas.igual(
  (select count(*) from citas
   where id_cita = :'cita_1' and id_mascota = 'T-001' and veterinario_id = :vet_1
     and fecha = pruebas.lunes_futuro() and hora = '10:00' and motivo = 'Control general'
     and canal = 'telegram' and estado = 'programada'),
  1::bigint,
  'la cita queda guardada con los datos pedidos y en estado programada');

-- La misma mascota no puede ocupar también el otro cupo del horario.
select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-001', pruebas.lunes_futuro(), '10:00', 'Repetida', 'telegram') $$,
  'ya tiene una cita',
  'agendar_cita rechaza una segunda cita de la misma mascota en el mismo horario');

select pruebas.igual(
  (select count(*) from citas where fecha = pruebas.lunes_futuro() and hora = '10:00'),
  1::bigint,
  'después de ese rechazo el horario sigue con 1 cita');

select id_cita as cita_2, veterinario as nombre_2
from agendar_cita('T-002', pruebas.lunes_futuro(), '10:00', 'Vacunación', 'mcp') \gset

select pruebas.igual(:'nombre_2'::text, (select nombre from veterinarios where id = :vet_2),
  'la segunda cita del mismo horario queda con el otro veterinario');
select pruebas.igual(
  (select count(*) from citas where id_cita = :'cita_2' and veterinario_id = :vet_2),
  1::bigint,
  'la segunda cita queda guardada con el segundo veterinario');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-003', pruebas.lunes_futuro(), '10:00', 'Tercera', 'telegram') $$,
  'No hay veterinario disponible',
  'agendar_cita rechaza la tercera cita del mismo horario');

select pruebas.igual(
  (select count(*) from citas where fecha = pruebas.lunes_futuro() and hora = '10:00'),
  2::bigint,
  'después del rechazo el horario sigue con 2 citas');

-- ---------------------------------------------------------------------------
-- 3. agendar_cita: rechazos con mensaje claro
-- ---------------------------------------------------------------------------

select count(*) as citas_antes_de_rechazos from citas \gset

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-001', pruebas.lunes_futuro() + 6, '10:00', 'Control', 'telegram') $$,
  'es domingo y la clínica no atiende',
  'agendar_cita rechaza un domingo');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-001', pruebas.lunes_futuro(), '07:30', 'Control', 'telegram') $$,
  'La hora 07:30 está fuera del horario de atención',
  'agendar_cita rechaza las 07:30');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-001', pruebas.lunes_futuro(), '18:00', 'Control', 'telegram') $$,
  'La hora 18:00 está fuera del horario de atención',
  'agendar_cita rechaza las 18:00');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-001', pruebas.lunes_futuro(), '10:15', 'Control', 'telegram') $$,
  'La hora 10:15 no es válida',
  'agendar_cita rechaza las 10:15');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-001', hoy() - 1, '10:00', 'Control', 'telegram') $$,
  'ya pasó',
  'agendar_cita rechaza una fecha pasada');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('M-999', pruebas.lunes_futuro(), '11:00', 'Control', 'telegram') $$,
  'La mascota M-999 no existe',
  'agendar_cita rechaza una mascota desconocida');

select pruebas.igual(
  (select count(*) from citas),
  :citas_antes_de_rechazos::bigint,
  'ninguna de las solicitudes rechazadas dejó una cita guardada');

-- ---------------------------------------------------------------------------
-- 4. agendar_cita: no se agenda un momento que ya pasó
-- ---------------------------------------------------------------------------

-- Para que la prueba dé lo mismo a cualquier hora, se fija el reloj de la
-- clínica: miércoles 13 de marzo de 2030, 10:10 de la mañana.
select pruebas.fijar_reloj(timestamp '2030-03-13 10:10:00');

select pruebas.igual(hoy(), date '2030-03-13',
  'con el reloj fijo, hoy() es el día elegido');

select count(*) as citas_antes_del_reloj from citas \gset

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-001', hoy(), '10:00', 'Control', 'telegram') $$,
  'La hora 10:00 de hoy ya pasó',
  'son las 10:10: agendar_cita rechaza una cita para hoy a las 10:00');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-001', hoy() - 1, '16:00', 'Control', 'telegram') $$,
  'La fecha 2030-03-12 ya pasó',
  'agendar_cita rechaza el día de ayer aunque la hora sea posterior a la actual');

select pruebas.igual(
  (select count(*) from citas),
  :citas_antes_del_reloj::bigint,
  'las solicitudes para un momento que ya pasó no dejaron ninguna cita guardada');

select id_cita as cita_de_hoy
from agendar_cita('T-001', hoy(), '10:30', 'Control', 'telegram') \gset

select pruebas.igual(
  (select count(*) from citas
   where id_cita = :'cita_de_hoy' and fecha = date '2030-03-13' and hora = '10:30'),
  1::bigint,
  'son las 10:10: agendar_cita acepta una cita para hoy a las 10:30');

-- El límite: a las 10:30 en punto la cita de las 10:30 ya no se puede pedir.
select pruebas.fijar_reloj(timestamp '2030-03-13 10:30:00');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-001', hoy(), '10:30', 'Control', 'telegram') $$,
  'La hora 10:30 de hoy ya pasó',
  'son las 10:30 en punto: agendar_cita rechaza una cita para hoy a las 10:30');

select id_cita as cita_siguiente
from agendar_cita('T-001', hoy(), '11:00', 'Control', 'telegram') \gset

select pruebas.igual(
  (select count(*) from citas
   where id_cita = :'cita_siguiente' and fecha = date '2030-03-13' and hora = '11:00'),
  1::bigint,
  'son las 10:30 en punto: agendar_cita acepta la cita de las 11:00');

-- ---------------------------------------------------------------------------
-- 5. agendar_cita: solo asigna veterinarios activos
-- ---------------------------------------------------------------------------

update veterinarios set activo = false where id = :vet_1;

select veterinario as nombre_3
from agendar_cita('T-001', pruebas.lunes_futuro(), '11:00', 'Control', 'telegram') \gset

select pruebas.igual(:'nombre_3'::text, (select nombre from veterinarios where id = :vet_2),
  'con el primer veterinario inactivo, la cita se asigna al que sigue activo');

select pruebas.debe_fallar(
  $$ select * from agendar_cita('T-002', pruebas.lunes_futuro(), '11:00', 'Control', 'telegram') $$,
  'No hay veterinario disponible',
  'un veterinario inactivo no recibe citas aunque tenga el horario libre');

rollback;
