-- =============================================================================
-- S4 · Próxima dosis: plan de vacunación y vista v_proximas_dosis.
--
-- Todo ocurre dentro de una transacción que se deshace al final (rollback).
-- Las mascotas de la prueba repiten las fechas de la muestra del enunciado
-- (T-101 a T-105) y agregan los casos que la muestra no trae.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. El plan del caso está guardado como datos
-- ---------------------------------------------------------------------------

-- Cada fila se lee «especie/vacuna/dosis iniciales/intervalo/edad de inicio/refuerzo».
select pruebas.igual(
  (select array_agg(
            especie || '/' || vacuna || '/' || dosis_iniciales
              || '/' || coalesce(intervalo_inicial_dias::text, '-')
              || '/' || coalesce(edad_inicio_dias::text, '-')
              || '/' || refuerzo_meses
            order by especie collate "C", vacuna collate "C")
   from plan_vacunacion),
  array['gato/rabia/1/-/-/12',
        'gato/triple_felina/1/-/-/12',
        'perro/multiple/3/21/42/12',
        'perro/rabia/1/-/-/12'],
  'plan_vacunacion tiene las cuatro filas del caso');

-- ---------------------------------------------------------------------------
-- 2. Forma de la vista
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select array_agg(column_name::text order by ordinal_position)
   from information_schema.columns
   where table_schema = 'public' and table_name = 'v_proximas_dosis'),
  array['id_mascota', 'vacuna', 'dosis_aplicadas', 'fecha_ultima_dosis', 'proxima_dosis', 'estado'],
  'la vista devuelve las seis columnas pedidas, en ese orden');

-- Mascotas con las fechas de la muestra del enunciado.
select pruebas.crear_mascota('T-101', 'perro', date '2025-08-10');   -- como Luna
select pruebas.crear_mascota('T-102', 'gato',  date '2023-04-02');   -- como Michi
select pruebas.crear_mascota('T-103', 'perro', date '2022-01-15');   -- como Rocky
select pruebas.crear_mascota('T-104', 'gato',  date '2024-06-30');   -- como Nala
select pruebas.crear_mascota('T-105', 'perro', date '2026-09-01');   -- como Toby

insert into vacunas_aplicadas (id_mascota, vacuna, dosis, fecha_aplicacion) values
  ('T-101', 'multiple',      1, date '2025-09-21'),
  ('T-101', 'multiple',      2, date '2025-10-12'),
  ('T-102', 'triple_felina', 1, date '2025-11-20'),
  ('T-103', 'rabia',         1, date '2025-12-01'),
  ('T-104', 'rabia',         1, date '2025-07-15'),
  ('T-105', 'multiple',      1, date '2026-10-13');

select pruebas.igual(
  (select count(*) from v_proximas_dosis),
  2 * (select count(*) from mascotas),
  'la vista tiene una fila por mascota y por vacuna de su plan: 2 por mascota');

select pruebas.igual(
  (select array_agg(vacuna order by vacuna collate "C") from v_proximas_dosis where id_mascota = 'T-101'),
  array['multiple', 'rabia'],
  'a un perro le corresponden múltiple y rabia');

select pruebas.igual(
  (select array_agg(vacuna order by vacuna collate "C") from v_proximas_dosis where id_mascota = 'T-102'),
  array['rabia', 'triple_felina'],
  'a un gato le corresponden rabia y triple felina');

-- ---------------------------------------------------------------------------
-- 3. Las cinco fechas esperadas de la muestra del enunciado
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-101' and vacuna = 'multiple'),
  date '2025-11-02',
  'M-001 Luna: 2 dosis de múltiple, la última el 2025-10-12, próxima el 2025-11-02');

select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-102' and vacuna = 'triple_felina'),
  date '2026-11-20',
  'M-002 Michi: triple felina el 2025-11-20, próxima el 2026-11-20');

select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-103' and vacuna = 'rabia'),
  date '2026-12-01',
  'M-003 Rocky: rabia el 2025-12-01, próxima el 2026-12-01');

select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-104' and vacuna = 'rabia'),
  date '2026-07-15',
  'M-004 Nala: rabia el 2025-07-15, próxima el 2026-07-15');

select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-105' and vacuna = 'multiple'),
  date '2026-11-03',
  'M-005 Toby: 1 dosis de múltiple el 2026-10-13, próxima el 2026-11-03');

-- ---------------------------------------------------------------------------
-- 4. Cada regla del cálculo
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select dosis_aplicadas from v_proximas_dosis where id_mascota = 'T-101' and vacuna = 'multiple'),
  2,
  'dosis_aplicadas cuenta las dosis registradas de esa vacuna');

select pruebas.igual(
  (select fecha_ultima_dosis from v_proximas_dosis where id_mascota = 'T-101' and vacuna = 'multiple'),
  date '2025-10-12',
  'fecha_ultima_dosis es la fecha de la dosis más reciente');

-- Perro sin dosis de múltiple: nacimiento + 42 días (2022-01-15 + 42 = 2022-02-26).
select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-103' and vacuna = 'multiple'),
  date '2022-02-26',
  'perro sin dosis de múltiple: fecha de nacimiento + 42 días');

select pruebas.igual(
  (select dosis_aplicadas from v_proximas_dosis where id_mascota = 'T-103' and vacuna = 'multiple'),
  0,
  'una vacuna sin dosis registradas aparece con dosis_aplicadas = 0');

-- Perro con el esquema inicial completo (3 dosis) y perro con un refuerzo (4 dosis).
select pruebas.crear_mascota('T-106', 'perro', date '2024-01-01');
select pruebas.crear_mascota('T-107', 'perro', date '2023-01-01');

insert into vacunas_aplicadas (id_mascota, vacuna, dosis, fecha_aplicacion) values
  ('T-106', 'multiple', 1, date '2024-02-12'),
  ('T-106', 'multiple', 2, date '2024-03-04'),
  ('T-106', 'multiple', 3, date '2024-03-25'),
  ('T-107', 'multiple', 1, date '2023-02-12'),
  ('T-107', 'multiple', 2, date '2023-03-05'),
  ('T-107', 'multiple', 3, date '2023-03-26'),
  ('T-107', 'multiple', 4, date '2024-03-26');

select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-106' and vacuna = 'multiple'),
  date '2025-03-25',
  'perro con 3 dosis de múltiple: última dosis + 1 año');

select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-107' and vacuna = 'multiple'),
  date '2025-03-26',
  'perro con más de 3 dosis de múltiple: última dosis + 1 año');

-- Rabia y triple felina sin dosis previa: no hay fecha.
select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-101' and vacuna = 'rabia'),
  null::date,
  'rabia sin dosis previa: proxima_dosis queda vacía');

select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-104' and vacuna = 'triple_felina'),
  null::date,
  'triple felina sin dosis previa: proxima_dosis queda vacía');

-- «+ 1 año» es la misma fecha del año siguiente, no 365 días: entre el
-- 2023-06-01 y el 2024-06-01 hay un 29 de febrero (366 días).
select pruebas.crear_mascota('T-108', 'gato', date '2022-01-01');
insert into vacunas_aplicadas (id_mascota, vacuna, dosis, fecha_aplicacion)
values ('T-108', 'triple_felina', 1, date '2023-06-01');

select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-108' and vacuna = 'triple_felina'),
  date '2024-06-01',
  'el refuerzo anual cae en la misma fecha del año siguiente, también en año bisiesto');

-- ---------------------------------------------------------------------------
-- 5. Los tres estados
-- ---------------------------------------------------------------------------

select pruebas.crear_mascota('T-201', 'perro', hoy() - 100);
select pruebas.crear_mascota('T-202', 'perro', hoy() - 100);
select pruebas.crear_mascota('T-203', 'gato',  hoy() - 400);

insert into vacunas_aplicadas (id_mascota, vacuna, dosis, fecha_aplicacion) values
  ('T-201', 'multiple',      1, hoy() - 22),   -- la segunda tocaba ayer
  ('T-202', 'multiple',      1, hoy() - 21),   -- la segunda toca hoy
  ('T-203', 'triple_felina', 1, hoy() - 10);   -- el refuerzo toca en casi un año

select pruebas.igual(
  (select proxima_dosis from v_proximas_dosis where id_mascota = 'T-201' and vacuna = 'multiple'),
  hoy() - 1,
  'una dosis aplicada hace 22 días deja la siguiente para ayer');

select pruebas.igual(
  (select estado from v_proximas_dosis where id_mascota = 'T-201' and vacuna = 'multiple'),
  'vencida'::text,
  'estado vencida: la próxima dosis es anterior a hoy');

select pruebas.igual(
  (select estado from v_proximas_dosis where id_mascota = 'T-202' and vacuna = 'multiple'),
  'al_dia'::text,
  'estado al_dia: la próxima dosis es hoy');

select pruebas.igual(
  (select estado from v_proximas_dosis where id_mascota = 'T-203' and vacuna = 'triple_felina'),
  'al_dia'::text,
  'estado al_dia: la próxima dosis es en el futuro');

select pruebas.igual(
  (select estado from v_proximas_dosis where id_mascota = 'T-203' and vacuna = 'rabia'),
  'sin_registro'::text,
  'estado sin_registro: no hay próxima dosis porque la vacuna nunca se registró');

-- ---------------------------------------------------------------------------
-- 6. La vista no abre un hueco en la seguridad por filas
-- ---------------------------------------------------------------------------

-- Una vista corriente lee las tablas con los permisos de su dueño y se saltaría
-- RLS. Esta debe leerlas con los permisos de quien consulta.
create role rol_ajeno;
grant usage on schema public, pruebas to rol_ajeno;
grant select on all tables in schema public to rol_ajeno;

select pruebas.cierto(
  (select count(*) from v_proximas_dosis) > 0,
  'el dueño de las tablas sí ve filas en la vista');

set local role rol_ajeno;

select pruebas.igual(
  (select count(*) from v_proximas_dosis),
  0::bigint,
  'un rol distinto del dueño no ve ninguna fila a través de la vista');

reset role;

rollback;
