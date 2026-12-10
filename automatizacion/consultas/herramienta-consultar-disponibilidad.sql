-- Herramienta del agente «consultar_disponibilidad».
-- Horarios libres de una fecha. Las reglas (domingos, horario, fechas pasadas,
-- cupos) las aplica la función disponibilidad: esta consulta no las repite.
--
-- Parámetro: la fecha, como texto. La escribe el modelo: puede no ser una fecha.
--
-- Devuelve siempre una fila y nunca falla por lo que escriba el modelo: si la
-- fecha no se puede leer o no tiene horarios, lo dice «mensaje» y «horas_libres»
-- queda vacío.
with pedida as (
  select fecha_valida(btrim($1::text)) as fecha
)
select coalesce(to_char(p.fecha, 'YYYY-MM-DD'), 'no válida') as fecha,
       case
         when p.fecha is null then 'La fecha no es válida. Debe ser una fecha real con el formato AAAA-MM-DD.'
         when h.horas is null then 'No hay horarios libres en esa fecha.'
         else 'Horas libres de esa fecha. Cada cita dura 30 minutos.'
       end as mensaje,
       coalesce(h.horas, '[]'::json) as horas_libres
  from pedida p
  left join lateral (
    select json_agg(to_char(d.hora, 'HH24:MI') order by d.hora) as horas
      from disponibilidad(p.fecha) d
  ) as h on true
