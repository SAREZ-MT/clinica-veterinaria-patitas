-- =============================================================================
-- S2 · Función disponibilidad: horarios del día que todavía tienen cupo.
--
-- Todo ocurre dentro de una transacción que se deshace al final (rollback).
-- =============================================================================

begin;

select pruebas.usar_dos_veterinarios();
select pruebas.crear_mascota('T-001', 'gato', date '2024-01-01');
select pruebas.crear_mascota('T-002', 'perro', date '2023-01-01');

-- ---------------------------------------------------------------------------
-- 1. Un día sin citas: 20 horarios, cada uno con 2 cupos
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select count(*) from disponibilidad(pruebas.lunes_futuro())),
  20::bigint,
  'un día sin citas tiene 20 horarios de 30 minutos');

select pruebas.igual(
  (select min(hora) from disponibilidad(pruebas.lunes_futuro())),
  time '08:00',
  'el primer horario es a las 08:00');

select pruebas.igual(
  (select max(hora) from disponibilidad(pruebas.lunes_futuro())),
  time '17:30',
  'el último horario es a las 17:30');

select pruebas.igual(
  (select count(*) from disponibilidad(pruebas.lunes_futuro()) where cupos_libres = 2),
  20::bigint,
  'con 2 veterinarios, cada horario libre tiene 2 cupos');

select pruebas.igual(
  (select count(*) from disponibilidad(pruebas.lunes_futuro())
   where extract(minute from hora) not in (0, 30)),
  0::bigint,
  'todos los horarios empiezan en punto o a la media hora');

-- ---------------------------------------------------------------------------
-- 2. Las citas van quitando cupos
-- ---------------------------------------------------------------------------

select id_cita as cita_1
from agendar_cita('T-001', pruebas.lunes_futuro(), '10:00', 'Control', 'telegram') \gset

select pruebas.igual(
  (select cupos_libres from disponibilidad(pruebas.lunes_futuro()) where hora = '10:00'),
  1,
  'con una cita a las 10:00 queda 1 cupo en ese horario');

select pruebas.igual(
  (select cupos_libres from disponibilidad(pruebas.lunes_futuro()) where hora = '10:30'),
  2,
  'los demás horarios siguen con 2 cupos');

select * from agendar_cita('T-002', pruebas.lunes_futuro(), '10:00', 'Control', 'telegram');

select pruebas.igual(
  (select count(*) from disponibilidad(pruebas.lunes_futuro()) where hora = '10:00'),
  0::bigint,
  'con 2 citas a las 10:00 ese horario ya no aparece');

select pruebas.igual(
  (select count(*) from disponibilidad(pruebas.lunes_futuro())),
  19::bigint,
  'quedan 19 horarios con cupo');

-- ---------------------------------------------------------------------------
-- 3. Una cita cancelada devuelve el cupo
-- ---------------------------------------------------------------------------

update citas set estado = 'cancelada' where id_cita = :'cita_1';

select pruebas.igual(
  (select cupos_libres from disponibilidad(pruebas.lunes_futuro()) where hora = '10:00'),
  1,
  'una cita cancelada no ocupa cupo: el horario de las 10:00 vuelve a aparecer');

-- ---------------------------------------------------------------------------
-- 4. Domingos y veterinarios inactivos
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select count(*) from disponibilidad(pruebas.lunes_futuro() + 6)),
  0::bigint,
  'un domingo no tiene horarios');

update veterinarios set activo = false
where id = (select max(id) from veterinarios where activo);

select pruebas.igual(
  (select max(cupos_libres) from disponibilidad(pruebas.lunes_futuro() + 1)),
  1,
  'un veterinario inactivo no suma cupos');

-- ---------------------------------------------------------------------------
-- 5. Fechas y horas que ya pasaron
-- ---------------------------------------------------------------------------

-- Para que la prueba dé lo mismo a cualquier hora, se fija el reloj de la
-- clínica: miércoles 13 de marzo de 2030, 10:10 de la mañana.
select pruebas.fijar_reloj(timestamp '2030-03-13 10:10:00');

select pruebas.igual(
  (select count(*) from disponibilidad(hoy() - 1)),
  0::bigint,
  'una fecha que ya pasó no tiene horarios');

select pruebas.igual(
  (select min(hora) from disponibilidad(hoy())),
  time '10:30',
  'son las 10:10: el primer horario de hoy es el de las 10:30');

select pruebas.igual(
  (select count(*) from disponibilidad(hoy())),
  15::bigint,
  'son las 10:10: hoy quedan los 15 horarios que van de 10:30 a 17:30');

select pruebas.igual(
  (select count(*) from disponibilidad(hoy() + 1)),
  20::bigint,
  'mañana conserva sus 20 horarios');

-- El límite: a las 10:30 en punto el horario de las 10:30 ya no se ofrece.
select pruebas.fijar_reloj(timestamp '2030-03-13 10:30:00');

select pruebas.igual(
  (select min(hora) from disponibilidad(hoy())),
  time '11:00',
  'son las 10:30 en punto: el primer horario de hoy es el de las 11:00');

-- Antes de abrir y después de cerrar.
select pruebas.fijar_reloj(timestamp '2030-03-13 07:00:00');

select pruebas.igual(
  (select count(*) from disponibilidad(hoy())),
  20::bigint,
  'son las 07:00: hoy todavía tiene sus 20 horarios');

select pruebas.fijar_reloj(timestamp '2030-03-13 17:45:00');

select pruebas.igual(
  (select count(*) from disponibilidad(hoy())),
  0::bigint,
  'son las 17:45: hoy ya no tiene horarios');

rollback;
