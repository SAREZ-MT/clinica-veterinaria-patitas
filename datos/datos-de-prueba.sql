-- =============================================================================
-- Clínica veterinaria · Datos de prueba
--
-- TODOS LOS DATOS SON FICTICIOS (Ley 1581 de 2012). Los nombres, documentos,
-- teléfonos y direcciones son inventados: no corresponden a personas, clientes
-- ni pacientes reales.
--
-- Se cargan una sola vez, sobre un esquema recién creado con esquema.sql:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f datos/datos-de-prueba.sql
--
-- Contenido:
--   1. Veterinarios (2)
--   2. Dueños (30)
--   3. Mascotas (36): las 5 de la muestra del enunciado y 31 más
--   4. Vacunas aplicadas
--   5. Citas
--   6. Preguntas frecuentes
--   7. Contador de mascotas
--
-- El plan de vacunación no está aquí: lo inserta esquema.sql, porque la vista
-- de próximas dosis lo necesita para funcionar.
--
-- Fechas: las 5 mascotas de la muestra conservan las fechas del enunciado.
-- Todas las demás se calculan a partir de hoy(), la fecha de Cali el día de
-- la carga, para que los datos sirvan igual cualquier día: siempre hay una
-- mascota con dosis en 7 días, citas para mañana, vacunas vencidas, etc.
--
-- Todo va dentro de una transacción: si algo falla, no queda nada a medias.
-- =============================================================================

begin;

-- Protección: estos datos no se cargan dos veces ni encima de otros.
do $$
begin
  if exists (select 1 from veterinarios) or exists (select 1 from duenos) then
    raise exception 'La base ya tiene datos. Los datos de prueba se cargan una sola vez, sobre un esquema recién creado.';
  end if;
end;
$$;

-- =============================================================================
-- 1. Veterinarios
-- =============================================================================

-- Las citas de más abajo nombran a los veterinarios por su id (1 y 2).
-- Se reinicia el contador para que queden con esos números aunque un intento
-- anterior de carga haya fallado y haya gastado alguno.
alter table veterinarios alter column id restart with 1;

insert into veterinarios (nombre) values
  ('Dra. Lucía Benítez'),   -- id 1
  ('Dr. Julián Ortiz');     -- id 2

-- =============================================================================
-- 2. Dueños
-- =============================================================================

-- Los cinco primeros son los dueños de la muestra del enunciado, con su nombre
-- y teléfono. La muestra no trae documento ni dirección: son inventados.
insert into duenos (documento, nombre, telefono, direccion) values
  ('90000001', 'Carolina Díaz',     '3001112233', 'Calle 5 # 38-25, Cali'),
  ('90000002', 'Andrés López',      '3014445566', 'Carrera 66 # 10-42, Cali'),
  ('90000003', 'Paula Vélez',       '3027778899', 'Avenida 6 Norte # 23-15, Cali'),
  ('90000004', 'Juan Pérez',        '3150001122', 'Calle 13 # 80-60, Cali'),
  ('90000005', 'Marta Gil',         '3163334455', 'Carrera 1 # 56-109, Cali'),
  ('90000006', 'Laura Gómez',       '3005550106', 'Calle 9 # 44-18, Cali'),
  ('90000007', 'Santiago Ríos',     '3005550107', 'Carrera 39 # 5-71, Cali'),
  ('90000008', 'Valentina Torres',  '3005550108', 'Calle 16 # 100-24, Cali'),
  ('90000009', 'Camilo Herrera',    '3005550109', 'Carrera 24 # 3-52, Cali'),
  ('90000010', 'Daniela Castro',    '3005550110', 'Calle 70 # 2-16, Cali'),
  ('90000011', 'Felipe Moreno',     '3005550111', 'Carrera 83 # 15-30, Cali'),
  ('90000012', 'Natalia Vargas',    '3005550112', 'Calle 25 Norte # 5-48, Cali'),
  ('90000013', 'Sebastián Rojas',   '3005550113', 'Carrera 56 # 9-63, Cali'),
  ('90000014', 'Juliana Ospina',    '3005550114', 'Calle 44 # 12-07, Cali'),
  ('90000015', 'Mateo Cárdenas',    '3005550115', 'Carrera 15 # 33-90, Cali'),
  ('90000016', 'Isabela Mejía',     '3005550116', 'Calle 52 Norte # 3-21, Cali'),
  ('90000017', 'Nicolás Salazar',   '3005550117', 'Carrera 100 # 16-45, Cali'),
  ('90000018', 'Mariana Quintero',  '3005550118', 'Calle 34 # 27-12, Cali'),
  ('90000019', 'Esteban Cortés',    '3005550119', 'Carrera 4 # 12-88, Cali'),
  ('90000020', 'Sara Londoño',      '3005550120', 'Calle 18 # 121-35, Cali'),
  ('90000021', 'Tomás Arango',      '3005550121', 'Carrera 50 # 8-14, Cali'),
  ('90000022', 'Gabriela Patiño',   '3005550122', 'Calle 62 # 1-29, Cali'),
  ('90000023', 'Samuel Giraldo',    '3005550123', 'Carrera 28 # 46-53, Cali'),
  ('90000024', 'Luciana Zapata',    '3005550124', 'Calle 3 Oeste # 24-06, Cali'),
  ('90000025', 'Emilio Bedoya',     '3005550125', 'Carrera 70 # 13-77, Cali'),
  ('90000026', 'Manuela Restrepo',  '3005550126', 'Calle 48 # 95-19, Cali'),
  ('90000027', 'David Montoya',     '3005550127', 'Carrera 8 # 39-41, Cali'),
  ('90000028', 'Antonia Pineda',    '3005550128', 'Calle 10 # 65-83, Cali'),
  ('90000029', 'Simón Valencia',    '3005550129', 'Carrera 44 # 26-58, Cali'),
  ('90000030', 'Elena Marín',       '3005550130', 'Calle 73 # 7-32, Cali');

-- =============================================================================
-- 3. Mascotas
-- =============================================================================

-- La muestra del enunciado trae al dueño en la misma fila que la mascota.
-- Aquí cada mascota se une a su dueño por el documento.

-- 3.1 Las cinco de la muestra, con los valores exactos del enunciado.
insert into mascotas (id_mascota, dueno_id, nombre, especie, raza, fecha_nacimiento)
select v.id_mascota,
       (select d.id from duenos d where d.documento = v.documento_dueno),
       v.nombre, v.especie, v.raza, v.fecha_nacimiento::date
from (values
  ('M-001', 'Luna',  'perro', 'Criollo',  '2025-08-10', '90000001'),
  ('M-002', 'Michi', 'gato',  'Siamés',   '2023-04-02', '90000002'),
  ('M-003', 'Rocky', 'perro', 'Labrador', '2022-01-15', '90000003'),
  ('M-004', 'Nala',  'gato',  'Criollo',  '2024-06-30', '90000004'),
  ('M-005', 'Toby',  'perro', 'Beagle',   '2026-09-01', '90000005')
) as v (id_mascota, nombre, especie, raza, fecha_nacimiento, documento_dueno);

-- 3.2 Las demás. La fecha de nacimiento sale de la edad en días el día de la
-- carga. Seis dueños tienen dos mascotas (documentos 90000006 a 90000011).
insert into mascotas (id_mascota, dueno_id, nombre, especie, raza, fecha_nacimiento)
select v.id_mascota,
       (select d.id from duenos d where d.documento = v.documento_dueno),
       v.nombre, v.especie, v.raza, hoy() - v.edad_dias
from (values
  -- Al día en todas las vacunas de su plan
  ('M-006', 'Max',      'perro', 'Golden Retriever',  300, '90000006'),
  ('M-007', 'Kira',     'perro', 'Pastor Alemán',     420, '90000007'),
  ('M-008', 'Bruno',    'perro', 'Bulldog Francés',   900, '90000008'),
  ('M-009', 'Coco',     'perro', 'Poodle',            130, '90000009'),
  ('M-010', 'Simón',    'gato',  'Persa',             500, '90000010'),
  ('M-011', 'Lola',     'gato',  'Criollo',           250, '90000011'),
  ('M-012', 'Tom',      'gato',  'Angora',            800, '90000012'),
  ('M-013', 'Mía',      'gato',  'Siamés',            400, '90000013'),
  ('M-014', 'Zeus',     'perro', 'Rottweiler',        700, '90000014'),
  ('M-015', 'Nina',     'perro', 'Shih Tzu',          365, '90000015'),
  ('M-016', 'Pelusa',   'gato',  'Criollo',           150, '90000016'),
  ('M-017', 'Oliver',   'gato',  'Maine Coon',        600, '90000017'),
  -- Con una dosis dentro de 7 días
  ('M-018', 'Rocco',    'perro', 'Boxer',              56, '90000018'),
  ('M-019', 'Maya',     'perro', 'Border Collie',      77, '90000019'),
  ('M-020', 'Salem',    'gato',  'Bombay',            480, '90000020'),
  -- Con alguna vacuna vencida
  ('M-021', 'Thor',     'perro', 'Husky Siberiano',  1000, '90000021'),
  ('M-022', 'Bella',    'perro', 'Cocker Spaniel',    500, '90000022'),
  ('M-023', 'Garfield', 'gato',  'Exótico',           900, '90000023'),
  ('M-024', 'Kitty',    'gato',  'Criollo',           700, '90000024'),
  ('M-025', 'Duke',     'perro', 'Dálmata',            85, '90000025'),
  ('M-026', 'Lucas',    'perro', 'Pug',               200, '90000026'),
  ('M-027', 'Misu',     'gato',  'Ragdoll',          1100, '90000027'),
  ('M-028', 'Sasha',    'perro', 'Schnauzer',         800, '90000028'),
  -- Casos variados: cachorros, vacunas sin registrar y dosis próximas
  ('M-029', 'Canela',   'perro', 'Criollo',            60, '90000006'),
  ('M-030', 'Chispa',   'gato',  'Criollo',            90, '90000007'),
  ('M-031', 'Bolt',     'perro', 'Jack Russell',       30, '90000029'),
  ('M-032', 'Nube',     'gato',  'Angora',            350, '90000030'),
  ('M-033', 'Rex',      'perro', 'Doberman',          400, '90000008'),
  ('M-034', 'Greta',    'gato',  'Británico',         300, '90000009'),
  ('M-035', 'Motas',    'gato',  'Criollo',            45, '90000010'),
  ('M-036', 'Pipo',     'perro', 'Chihuahua',         240, '90000011')
) as v (id_mascota, nombre, especie, raza, edad_dias, documento_dueno);

-- =============================================================================
-- 4. Vacunas aplicadas
-- =============================================================================

-- 4.1 Las de la muestra del enunciado, con sus fechas.
-- «múltiple dosis 2» (Luna) son dos dosis: la del enunciado, del 2025-10-12, y
-- la anterior, 21 días antes (2025-09-21).
insert into vacunas_aplicadas (id_mascota, vacuna, dosis, fecha_aplicacion) values
  ('M-001', 'multiple',      1, date '2025-09-21'),
  ('M-001', 'multiple',      2, date '2025-10-12'),
  ('M-002', 'triple_felina', 1, date '2025-11-20'),
  ('M-003', 'rabia',         1, date '2025-12-01'),
  ('M-004', 'rabia',         1, date '2025-07-15'),
  ('M-005', 'multiple',      1, date '2026-10-13');

-- 4.2 Las demás. La última columna dice hace cuántos días se aplicó la dosis.
--
-- Cómo leer los números (ver la vista v_proximas_dosis):
--   refuerzo anual: una dosis de hace 365 días o menos está al día; una de
--     hace 367 días o más está vencida, haya o no un 29 de febrero en medio.
--   múltiple de cachorro, con 1 o 2 dosis: la siguiente toca a los 21 días.
insert into vacunas_aplicadas (id_mascota, vacuna, dosis, fecha_aplicacion)
select v.id_mascota, v.vacuna, v.dosis, hoy() - v.hace_dias
from (values
  -- Al día en todo ---------------------------------------------------------
  ('M-006', 'multiple', 1, 258), ('M-006', 'multiple', 2, 237), ('M-006', 'multiple', 3, 216),
  ('M-006', 'rabia', 1, 200),
  ('M-007', 'multiple', 1, 378), ('M-007', 'multiple', 2, 357), ('M-007', 'multiple', 3, 336),
  ('M-007', 'rabia', 1, 320),
  ('M-008', 'multiple', 1, 858), ('M-008', 'multiple', 2, 837), ('M-008', 'multiple', 3, 816),
  ('M-008', 'multiple', 4, 450), ('M-008', 'multiple', 5, 85),
  ('M-008', 'rabia', 1, 780), ('M-008', 'rabia', 2, 415), ('M-008', 'rabia', 3, 50),
  ('M-009', 'multiple', 1, 88), ('M-009', 'multiple', 2, 67), ('M-009', 'multiple', 3, 46),
  ('M-009', 'rabia', 1, 30),
  ('M-010', 'triple_felina', 1, 440), ('M-010', 'triple_felina', 2, 75),
  ('M-010', 'rabia', 1, 430), ('M-010', 'rabia', 2, 65),
  ('M-011', 'triple_felina', 1, 180), ('M-011', 'rabia', 1, 170),
  ('M-012', 'triple_felina', 1, 720), ('M-012', 'triple_felina', 2, 355),
  ('M-012', 'rabia', 1, 700), ('M-012', 'rabia', 2, 335),
  ('M-013', 'triple_felina', 1, 300), ('M-013', 'rabia', 1, 290),
  ('M-014', 'multiple', 1, 658), ('M-014', 'multiple', 2, 637), ('M-014', 'multiple', 3, 616),
  ('M-014', 'multiple', 4, 251),
  ('M-014', 'rabia', 1, 600), ('M-014', 'rabia', 2, 235),
  ('M-015', 'multiple', 1, 323), ('M-015', 'multiple', 2, 302), ('M-015', 'multiple', 3, 281),
  ('M-015', 'rabia', 1, 260),
  ('M-016', 'triple_felina', 1, 90), ('M-016', 'rabia', 1, 80),
  ('M-017', 'triple_felina', 1, 520), ('M-017', 'triple_felina', 2, 155),
  ('M-017', 'rabia', 1, 510), ('M-017', 'rabia', 2, 145),

  -- Dosis dentro de 7 días ---------------------------------------------------
  -- Rocco: primera dosis hace 14 días; la segunda toca a los 21, o sea dentro de 7 días.
  ('M-018', 'multiple', 1, 14),
  -- Maya: segunda dosis hace 14 días; la tercera toca dentro de 7 días.
  ('M-019', 'multiple', 1, 35), ('M-019', 'multiple', 2, 14),
  -- Salem: refuerzo anual dentro de 7 días (de 8, si hay un 29 de febrero en medio).
  ('M-020', 'triple_felina', 1, 358), ('M-020', 'rabia', 1, 100),

  -- Con alguna vacuna vencida ------------------------------------------------
  -- Thor: múltiple y rabia vencidas hace meses.
  ('M-021', 'multiple', 1, 958), ('M-021', 'multiple', 2, 937), ('M-021', 'multiple', 3, 916),
  ('M-021', 'multiple', 4, 551),
  ('M-021', 'rabia', 1, 900), ('M-021', 'rabia', 2, 535),
  -- Bella: múltiple vencida, rabia al día.
  ('M-022', 'multiple', 1, 458), ('M-022', 'multiple', 2, 437), ('M-022', 'multiple', 3, 416),
  ('M-022', 'rabia', 1, 100),
  -- Garfield: triple felina vencida, rabia al día.
  ('M-023', 'triple_felina', 1, 800), ('M-023', 'triple_felina', 2, 430),
  ('M-023', 'rabia', 1, 790), ('M-023', 'rabia', 2, 120),
  -- Kitty: rabia vencida, triple felina al día.
  ('M-024', 'triple_felina', 1, 200), ('M-024', 'rabia', 1, 400),
  -- Duke: cachorro que no volvió por la tercera dosis; se venció ayer (22 - 21 = 1).
  ('M-025', 'multiple', 1, 43), ('M-025', 'multiple', 2, 22),
  -- Lucas: nunca recibió la múltiple (vencida desde las 6 semanas); rabia al día.
  ('M-026', 'rabia', 1, 60),
  -- Misu: triple felina y rabia vencidas.
  ('M-027', 'triple_felina', 1, 1000), ('M-027', 'triple_felina', 2, 620),
  ('M-027', 'rabia', 1, 990), ('M-027', 'rabia', 2, 610),
  -- Sasha: refuerzo de múltiple vencido hace 2 o 3 días; rabia al día.
  ('M-028', 'multiple', 1, 758), ('M-028', 'multiple', 2, 737), ('M-028', 'multiple', 3, 716),
  ('M-028', 'multiple', 4, 368),
  ('M-028', 'rabia', 1, 700), ('M-028', 'rabia', 2, 340),

  -- Casos variados -----------------------------------------------------------
  -- Canela: cachorra con la segunda dosis en 3 días; rabia sin registro.
  ('M-029', 'multiple', 1, 18),
  -- Chispa (M-030), Bolt (M-031) y Motas (M-035) no tienen ninguna vacuna registrada.
  -- Nube: refuerzo de triple felina en unos 25 días; rabia sin registro.
  ('M-032', 'triple_felina', 1, 340),
  -- Rex: múltiple al día; rabia sin registro.
  ('M-033', 'multiple', 1, 358), ('M-033', 'multiple', 2, 337), ('M-033', 'multiple', 3, 316),
  -- Greta: rabia al día; triple felina sin registro.
  ('M-034', 'rabia', 1, 200),
  -- Pipo: al día en todo.
  ('M-036', 'multiple', 1, 198), ('M-036', 'multiple', 2, 177), ('M-036', 'multiple', 3, 156),
  ('M-036', 'rabia', 1, 150)
) as v (id_mascota, vacuna, dosis, hace_dias);

-- =============================================================================
-- 5. Citas
-- =============================================================================

-- 5.1 Historial de las últimas 5 semanas completas y agenda de la próxima.
--
-- Cada fila dice la semana y el día en que cae la cita:
--   semana: -1 es la semana pasada, -5 la de hace cinco semanas, 1 la próxima.
--   dia:    1 = lunes, 2 = martes ... 6 = sábado.
-- La fecha es: lunes de esta semana + 7 × semana + (dia - 1).
-- Como el día va de 1 a 6, ninguna cita cae en domingo. Las semanas pasadas
-- quedan dentro de las últimas 6 semanas, y la próxima, dentro de las próximas 2.
--
-- El id de cada cita lo genera la base: C-0001, C-0002...
insert into citas (id_mascota, veterinario_id, fecha, hora, motivo, estado, canal)
select v.id_mascota,
       v.veterinario_id,
       -- Lunes de esta semana: isodow numera los días de lunes (1) a domingo (7),
       -- así que a hoy se le restan los días que han pasado desde el lunes.
       hoy() - (extract(isodow from hoy())::integer - 1) + 7 * v.semana + (v.dia - 1),
       v.hora::time,
       v.motivo, v.estado, v.canal
from (values
  -- Hace 5 semanas
  (-5, 1, '08:00', 1, 'M-006', 'Vacunación',      'atendida',   'telegram'),
  (-5, 1, '08:00', 2, 'M-010', 'Control general', 'atendida',   'mcp'),
  (-5, 2, '10:30', 1, 'M-021', 'Vacunación',      'no_asistio', 'telegram'),
  (-5, 3, '15:00', 2, 'M-003', 'Control general', 'atendida',   'telegram'),
  (-5, 5, '09:30', 1, 'M-014', 'Desparasitación', 'cancelada',  'telegram'),
  (-5, 6, '11:00', 2, 'M-012', 'Vacunación',      'atendida',   'mcp'),
  -- Hace 4 semanas
  (-4, 1, '09:00', 1, 'M-008', 'Control general', 'atendida',   'telegram'),
  (-4, 2, '14:00', 2, 'M-022', 'Vacunación',      'no_asistio', 'telegram'),
  (-4, 3, '16:30', 1, 'M-001', 'Control general', 'atendida',   'telegram'),
  (-4, 4, '08:30', 2, 'M-017', 'Vacunación',      'atendida',   'mcp'),
  (-4, 4, '08:30', 1, 'M-023', 'Limpieza dental', 'cancelada',  'telegram'),
  (-4, 6, '10:00', 1, 'M-015', 'Control general', 'atendida',   'telegram'),
  -- Hace 3 semanas
  (-3, 1, '11:30', 2, 'M-009', 'Vacunación',      'atendida',   'telegram'),
  (-3, 2, '08:00', 1, 'M-024', 'Vacunación',      'no_asistio', 'telegram'),
  (-3, 3, '13:00', 1, 'M-011', 'Control general', 'atendida',   'mcp'),
  (-3, 4, '17:30', 2, 'M-002', 'Vacunación',      'atendida',   'telegram'),
  (-3, 5, '10:00', 1, 'M-027', 'Vacunación',      'cancelada',  'telegram'),
  (-3, 6, '09:00', 2, 'M-036', 'Control general', 'atendida',   'telegram'),
  -- Hace 2 semanas
  (-2, 1, '08:30', 1, 'M-013', 'Control general', 'atendida',   'telegram'),
  (-2, 2, '15:30', 2, 'M-026', 'Vacunación',      'no_asistio', 'telegram'),
  (-2, 3, '09:30', 1, 'M-019', 'Vacunación',      'atendida',   'mcp'),
  (-2, 4, '12:00', 2, 'M-016', 'Control general', 'atendida',   'telegram'),
  (-2, 5, '14:30', 1, 'M-004', 'Vacunación',      'no_asistio', 'telegram'),
  (-2, 6, '08:00', 2, 'M-020', 'Control general', 'cancelada',  'telegram'),
  -- La semana pasada
  (-1, 1, '10:00', 1, 'M-018', 'Vacunación',      'atendida',   'telegram'),
  (-1, 2, '11:00', 2, 'M-007', 'Control general', 'atendida',   'mcp'),
  (-1, 3, '16:00', 1, 'M-028', 'Vacunación',      'no_asistio', 'telegram'),
  (-1, 4, '09:00', 2, 'M-033', 'Control general', 'atendida',   'telegram'),
  (-1, 5, '13:30', 1, 'M-025', 'Vacunación',      'cancelada',  'telegram'),
  (-1, 6, '10:30', 2, 'M-029', 'Vacunación',      'atendida',   'telegram'),
  -- La próxima semana. El martes a las 10:00 queda lleno: una cita con cada veterinario.
  ( 1, 1, '09:00', 1, 'M-005', 'Vacunación',      'programada', 'telegram'),
  ( 1, 2, '10:00', 1, 'M-021', 'Vacunación',      'programada', 'telegram'),
  ( 1, 2, '10:00', 2, 'M-027', 'Vacunación',      'programada', 'mcp'),
  ( 1, 3, '15:30', 2, 'M-032', 'Vacunación',      'programada', 'telegram'),
  ( 1, 4, '11:30', 1, 'M-012', 'Control general', 'programada', 'telegram'),
  ( 1, 5, '08:30', 2, 'M-024', 'Vacunación',      'cancelada',  'telegram'),
  ( 1, 6, '09:30', 1, 'M-030', 'Control general', 'programada', 'mcp')
) as v (semana, dia, hora, veterinario_id, id_mascota, motivo, estado, canal)
order by v.semana, v.dia, v.hora, v.veterinario_id;

-- 5.2 Citas para mañana, que son las que usa el recordatorio de 24 horas.
-- La clínica no atiende los domingos: si mañana es domingo, quedan para el lunes.
-- Sus horarios (08:00 con el veterinario 1 y 08:30 con el 2) no se usan el
-- lunes de la próxima semana en la lista de arriba, así que no pueden chocar.
insert into citas (id_mascota, veterinario_id, fecha, hora, motivo, estado, canal)
select v.id_mascota,
       v.veterinario_id,
       case
         when extract(isodow from hoy() + 1) = 7 then hoy() + 2   -- 7 = domingo
         else hoy() + 1
       end,
       v.hora::time,
       v.motivo, 'programada', v.canal
from (values
  ('08:00', 1, 'M-022', 'Vacunación',      'telegram'),
  ('08:30', 2, 'M-011', 'Control general', 'telegram')
) as v (hora, veterinario_id, id_mascota, motivo, canal);

-- =============================================================================
-- 6. Preguntas frecuentes
-- =============================================================================

-- Horarios, precios y preparación para cirugía. Los precios son valores de
-- ejemplo, en pesos colombianos.
insert into preguntas_frecuentes (tema, pregunta, respuesta) values
  ('horarios', '¿Cuál es el horario de atención?',
   'Atendemos de lunes a sábado, de 8:00 a 18:00. Los domingos no hay atención.'),
  ('horarios', '¿Cuánto dura una cita y cuál es la última del día?',
   'Cada cita dura 30 minutos. La primera empieza a las 8:00 y la última a las 17:30.'),
  ('precios', '¿Cuánto cuesta la consulta general?',
   'La consulta general cuesta $60.000.'),
  ('precios', '¿Cuánto cuestan las vacunas?',
   'Vacuna múltiple: $75.000 por dosis. Rabia: $45.000. Triple felina: $70.000.'),
  ('precios', '¿Cuánto cuesta la esterilización?',
   'Desde $220.000 en gatos y desde $320.000 en perros. El valor exacto se confirma en la valoración previa.'),
  ('cirugia', '¿Cómo preparo a mi mascota para una cirugía?',
   'Debe llegar en ayunas: sin comida desde 8 horas antes y sin agua desde 2 horas antes. Tráigala 15 minutos antes de la hora asignada.'),
  ('cirugia', '¿Qué debo llevar el día de la cirugía?',
   'El carné de vacunas y una manta limpia. Si la mascota toma algún medicamento, infórmelo al veterinario antes del procedimiento.'),
  ('cirugia', '¿Cuándo puedo recoger a mi mascota después de la cirugía?',
   'El mismo día, cuando el veterinario confirme que se recuperó de la anestesia. La clínica le avisa por teléfono.');

-- =============================================================================
-- 7. Contador de mascotas
-- =============================================================================

-- Las mascotas de arriba traen su propio id_mascota, así que el contador que
-- genera los id sigue en cero. Se adelanta hasta el mayor número cargado para
-- que la próxima mascota reciba el siguiente (M-037) y no choque con Luna (M-001).
-- substring(id_mascota from 3) toma el número que va después de «M-».
select setval('seq_mascotas', (select max(substring(id_mascota from 3)::integer) from mascotas));

commit;
