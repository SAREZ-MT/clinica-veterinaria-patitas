-- =============================================================================
-- Clínica veterinaria · Preparar la demostración en vivo
--
-- Deja listos los datos de la dueña de prueba con la que se hace la
-- demostración (documento 90000006, mascotas Max y Canela), para poder
-- repetirla cualquier día:
--
--   1. Borra sus recordatorios ya enviados. Un recordatorio no se envía dos
--      veces; sin este paso, los flujos no tendrían nada que avisarle.
--   2. Mueve la última dosis de rabia de Max para que su refuerzo anual toque
--      exactamente dentro de 7 días. Es el criterio de aceptación del caso:
--      «Una mascota con refuerzo en 7 días recibe su recordatorio».
--   3. Muestra cómo quedaron sus próximas dosis, para comprobarlo.
--
-- TODOS LOS DATOS SON FICTICIOS. Solo cambia datos de prueba; no toca el
-- esquema ni los datos de los demás dueños.
--
-- Uso, en el editor SQL de Supabase: pegar el archivo completo y ejecutar.
-- Con psql:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f datos/preparar-demostracion.sql
--
-- Se puede ejecutar las veces que haga falta: siempre deja el mismo resultado.
-- =============================================================================

begin;

-- Protección: si la dueña de la demostración no existe, no hay nada que preparar.
do $$
begin
  if not exists (select 1 from duenos where documento = '90000006') then
    raise exception 'No existe la dueña de prueba 90000006. Cargue antes datos/datos-de-prueba.sql.';
  end if;
end;
$$;

-- 1. Recordatorios de la dueña de la demostración.
delete from recordatorios
 where dueno_id = (select id from duenos where documento = '90000006');

-- 2. Refuerzo de rabia de Max en 7 días.
-- La vista v_proximas_dosis suma 12 meses a la última dosis. Restar 1 año a
-- «hoy + 7 días» deja esa suma justo en la fecha buscada.
update vacunas_aplicadas
   set fecha_aplicacion = (hoy() + 7 - interval '1 year')::date
 where id_mascota = 'M-006'
   and vacuna = 'rabia'
   and dosis = (select max(dosis) from vacunas_aplicadas
                 where id_mascota = 'M-006' and vacuna = 'rabia');

commit;

-- 3. Comprobación: la fila de Max y rabia debe decir 7 en «faltan_dias».
select m.nombre                     as mascota,
       p.vacuna,
       p.proxima_dosis,
       p.proxima_dosis - hoy()      as faltan_dias,
       p.estado
  from v_proximas_dosis p
  join mascotas m on m.id_mascota = p.id_mascota
  join duenos d on d.id = m.dueno_id
 where d.documento = '90000006'
 order by m.nombre, p.vacuna;
