-- Nodo «Registrar los recordatorios» del flujo del recordatorio de cita.
-- Sin parámetros. Hace dos cosas en una sola sentencia:
--
--   1. Registra un recordatorio (tipo cita_24h) por cada cita programada que
--      empieza dentro de las próximas 24 horas de la clínica y cuyo dueño
--      tiene un chat de Telegram. La clave única de la tabla (cita y tipo)
--      impide registrarlo dos veces: «on conflict do nothing».
--   2. Devuelve los recordatorios que faltan por enviar: los recién
--      registrados y los que una ejecución anterior no pudo entregar
--      (enviado_en vacío), siempre que la cita siga programada y no haya
--      empezado. Lo ya enviado no vuelve a salir.
--
-- La hora sale de ahora(), el reloj de la clínica, y no del reloj de n8n.
-- Una cita cancelada, atendida o con inasistencia no recibe recordatorio.
with nuevos as (
  insert into recordatorios (tipo, dueno_id, id_mascota, id_cita, fecha_objetivo)
  select 'cita_24h', m.dueno_id, c.id_mascota, c.id_cita, c.fecha
    from citas c
    join mascotas m on m.id_mascota = c.id_mascota
    join duenos d on d.id = m.dueno_id
   where c.estado = 'programada'
     and d.telegram_chat_id is not null
     -- fecha + hora es el momento en que empieza la cita, en hora de la clínica.
     and c.fecha + c.hora > ahora()
     and c.fecha + c.hora <= ahora() + interval '24 hours'
  on conflict (id_cita, tipo) do nothing
  returning id, id_cita
),
-- Lo que esta sentencia acaba de insertar todavía no se ve al leer la tabla:
-- por eso los pendientes son los nuevos más los que ya estaban sin enviar.
pendientes as (
  select n.id, n.id_cita from nuevos n
  union all
  select r.id, r.id_cita
    from recordatorios r
   where r.tipo = 'cita_24h'
     and r.enviado_en is null
)
select p.id as id_recordatorio,
       d.telegram_chat_id::text as chat_id,
       c.id_cita,
       m.nombre as mascota,
       c.id_mascota,
       to_char(c.fecha, 'YYYY-MM-DD') as fecha,
       to_char(c.hora, 'HH24:MI') as hora,
       v.nombre as veterinario
  from pendientes p
  join citas c on c.id_cita = p.id_cita
  join mascotas m on m.id_mascota = c.id_mascota
  join duenos d on d.id = m.dueno_id
  join veterinarios v on v.id = c.veterinario_id
 where c.estado = 'programada'
   and c.fecha + c.hora > ahora()
   and d.telegram_chat_id is not null
 order by c.fecha, c.hora, p.id
