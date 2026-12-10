-- =============================================================================
-- S6 · Datos de prueba: lo que debe cumplirse cualquier día en que se carguen.
--
-- Esta prueba no crea datos propios: revisa lo que dejó datos-de-prueba.sql.
-- Solo al final guarda dos filas, y la transacción se deshace (rollback).
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Veterinarios, plan, mascotas y dueños
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select count(*) from veterinarios where activo),
  2::bigint,
  'están los 2 veterinarios de la clínica, activos');

select pruebas.igual(
  (select count(*) from plan_vacunacion),
  4::bigint,
  'el plan sigue con sus cuatro filas: la carga no las repite');

select pruebas.cierto(
  (select count(*) from mascotas) >= 30,
  'hay 30 mascotas o más');

select pruebas.igual(
  (select count(*) from duenos
   where coalesce(trim(documento), '') = ''
      or coalesce(trim(telefono), '') = ''
      or coalesce(trim(direccion), '') = ''),
  0::bigint,
  'todos los dueños tienen documento, teléfono y dirección');

select pruebas.igual(
  (select count(*) from duenos d
   where not exists (select 1 from mascotas m where m.dueno_id = d.id)),
  0::bigint,
  'no hay dueños sin mascota');

-- ---------------------------------------------------------------------------
-- 2. Las cinco filas de la muestra del enunciado, con sus valores exactos
-- ---------------------------------------------------------------------------

-- Mismas columnas y mismo orden que la muestra:
-- id_mascota,nombre,especie,raza,fecha_nacimiento,dueno,telefono
select pruebas.igual(
  (select array_agg(m.id_mascota || ',' || m.nombre || ',' || m.especie || ',' || m.raza
                      || ',' || m.fecha_nacimiento || ',' || d.nombre || ',' || d.telefono
                    order by m.id_mascota)
   from mascotas m
   join duenos d on d.id = m.dueno_id
   where m.id_mascota in ('M-001', 'M-002', 'M-003', 'M-004', 'M-005')),
  array['M-001,Luna,perro,Criollo,2025-08-10,Carolina Díaz,3001112233',
        'M-002,Michi,gato,Siamés,2023-04-02,Andrés López,3014445566',
        'M-003,Rocky,perro,Labrador,2022-01-15,Paula Vélez,3027778899',
        'M-004,Nala,gato,Criollo,2024-06-30,Juan Pérez,3150001122',
        'M-005,Toby,perro,Beagle,2026-09-01,Marta Gil,3163334455'],
  'las cinco mascotas de la muestra y sus dueños tienen los valores del enunciado');

-- «múltiple dosis 2» son dos dosis: la del enunciado y otra 21 días antes.
select pruebas.igual(
  (select array_agg(id_mascota || ',' || vacuna || ',' || dosis || ',' || fecha_aplicacion
                    order by id_mascota, fecha_aplicacion)
   from vacunas_aplicadas
   where id_mascota in ('M-001', 'M-002', 'M-003', 'M-004', 'M-005')),
  array['M-001,multiple,1,2025-09-21',
        'M-001,multiple,2,2025-10-12',
        'M-002,triple_felina,1,2025-11-20',
        'M-003,rabia,1,2025-12-01',
        'M-004,rabia,1,2025-07-15',
        'M-005,multiple,1,2026-10-13'],
  'las vacunas de la muestra están con su número de dosis y su fecha');

select pruebas.igual(
  (select array_agg(id_mascota || ' ' || vacuna || ' ' || proxima_dosis order by id_mascota)
   from v_proximas_dosis
   where (id_mascota, vacuna) in (('M-001', 'multiple'), ('M-002', 'triple_felina'),
                                  ('M-003', 'rabia'), ('M-004', 'rabia'), ('M-005', 'multiple'))),
  array['M-001 multiple 2025-11-02',
        'M-002 triple_felina 2026-11-20',
        'M-003 rabia 2026-12-01',
        'M-004 rabia 2026-07-15',
        'M-005 multiple 2026-11-03'],
  'la vista da las cinco próximas dosis calculadas a mano para la muestra');

-- ---------------------------------------------------------------------------
-- 3. Vacunas: propiedades que se mantienen sin importar el día de la carga
-- ---------------------------------------------------------------------------

select pruebas.cierto(
  (select count(distinct id_mascota) from v_proximas_dosis
   where proxima_dosis = hoy() + 7) >= 1,
  'al menos una mascota tiene una dosis exactamente dentro de 7 días');

select pruebas.cierto(
  (select count(*)
   from (select id_mascota
         from v_proximas_dosis
         group by id_mascota
         having bool_and(estado = 'al_dia')) as al_dia_en_todo) >= 8,
  'al menos 8 mascotas tienen al día todas las vacunas de su plan');

select pruebas.cierto(
  (select count(distinct id_mascota) from v_proximas_dosis
   where estado = 'vencida'
     and id_mascota not in ('M-001', 'M-002', 'M-003', 'M-004', 'M-005')) >= 5,
  'al menos 5 mascotas, sin contar las de la muestra, tienen una vacuna vencida');

-- ---------------------------------------------------------------------------
-- 4. Citas
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select array_agg(distinct estado order by estado) from citas),
  array['atendida', 'cancelada', 'no_asistio', 'programada'],
  'hay citas en los cuatro estados');

select pruebas.cierto(
  (select min(fecha) from citas) >= hoy() - 42,
  'ninguna cita es anterior a las últimas 6 semanas');

select pruebas.igual(
  (select array_agg(distinct estado order by estado) from citas
   where fecha between hoy() - 42 and hoy() - 1),
  array['atendida', 'cancelada', 'no_asistio'],
  'las citas ya pasadas de las últimas 6 semanas quedaron atendidas, canceladas o con inasistencia');

select pruebas.cierto(
  (select count(*) from citas
   where estado = 'no_asistio' and fecha between hoy() - 42 and hoy() - 1) >= 5,
  'hay al menos 5 inasistencias en las últimas 6 semanas');

-- La clínica no atiende los domingos: si mañana es domingo, la cita de
-- «mañana» queda para el lunes.
select pruebas.cierto(
  (select count(*) from citas
   where estado = 'programada'
     and fecha = case when extract(isodow from hoy() + 1) = 7
                      then hoy() + 2
                      else hoy() + 1
                 end) >= 1,
  'hay al menos una cita programada para mañana (o para el lunes, si mañana es domingo)');

select pruebas.cierto(
  (select count(*) from citas
   where estado = 'programada' and fecha between hoy() + 1 and hoy() + 14) >= 3,
  'hay varias citas programadas en las próximas 2 semanas');

-- ---------------------------------------------------------------------------
-- 5. Preguntas frecuentes
-- ---------------------------------------------------------------------------

select pruebas.cierto(
  (select count(*) from preguntas_frecuentes where tema = 'horarios') >= 1,
  'hay preguntas frecuentes sobre horarios');
select pruebas.cierto(
  (select count(*) from preguntas_frecuentes where tema = 'precios') >= 1,
  'hay preguntas frecuentes sobre precios');
select pruebas.cierto(
  (select count(*) from preguntas_frecuentes where tema = 'cirugia') >= 1,
  'hay preguntas frecuentes sobre la preparación para cirugía');

-- ---------------------------------------------------------------------------
-- 6. Después de la carga la base sigue generando identificadores y agendando
-- ---------------------------------------------------------------------------

-- Los datos traen su propio id_mascota. Si el contador no quedara al día, la
-- siguiente mascota recibiría M-001 y chocaría con Luna.
-- No se espera exactamente el número siguiente: un contador no retrocede con
-- rollback, y las pruebas anteriores ya gastaron algunos números.
select max(substring(id_mascota from 3)::integer) as mayor_numero from mascotas \gset

insert into mascotas (dueno_id, nombre, especie, fecha_nacimiento)
values ((select min(id) from duenos), 'Mascota nueva', 'gato', hoy() - 100)
returning id_mascota as mascota_nueva \gset

select pruebas.cierto(substring(:'mascota_nueva' from 3)::integer > :mayor_numero,
  'una mascota nueva recibe un id posterior a todos los de los datos cargados');

select veterinario as veterinario_asignado
from agendar_cita('M-001', pruebas.lunes_futuro(), '09:00', 'Control general', 'telegram') \gset

select pruebas.igual(:'veterinario_asignado'::text,
  (select nombre from veterinarios order by id limit 1),
  'agendar_cita funciona sobre los datos cargados y asigna al primer veterinario');

rollback;
