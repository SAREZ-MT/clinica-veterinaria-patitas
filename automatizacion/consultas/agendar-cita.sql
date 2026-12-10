-- Nodo «Agendar la cita».
-- Agenda la cita y la anota en la solicitud, en una sola sentencia. Si la base
-- rechaza la cita, la solicitud queda registrada sin cita. Si la agenda, nunca
-- queda una cita sin anotar.
--
-- Las reglas de la clínica (domingos, horario, cupos, fechas pasadas) las
-- aplica la función agendar_cita. Este flujo no añade ninguna.
--
-- Parámetros, en orden: la mascota, la fecha, la hora, el motivo y el radicado.
with cita as (
  select * from agendar_cita($1, $2::date, $3::time, $4, 'telegram')
)
update solicitudes s
   set id_cita = cita.id_cita
  from cita
 where s.radicado = $5
returning s.radicado, cita.id_cita, cita.veterinario
