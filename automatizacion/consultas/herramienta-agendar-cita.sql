-- Herramienta del agente «agendar_cita».
-- Reserva una cita para una mascota del dueño que escribe y la anota en la
-- solicitud, todo dentro de la función agendar_cita_de_solicitud.
--
-- Parámetros, en orden: el radicado de la solicitud, que pone el flujo, y la
-- mascota, la fecha, la hora y el motivo, que escribe el modelo.
--
-- El dueño no es un parámetro: la función lo toma de la solicitud y busca la
-- mascota solo entre las suyas. Las reglas de la cita las aplica agendar_cita.
--
-- Devuelve siempre una fila. Si la cita no se agenda, «agendada» es false y
-- «mensaje» dice por qué: el agente lo lee y la ejecución no se interrumpe.
select a.agendada, a.mensaje, a.id_cita, a.veterinario
  from agendar_cita_de_solicitud($1::text, $2::text, $3::text, $4::text, $5::text) as a
