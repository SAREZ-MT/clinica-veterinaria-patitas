-- Nodo «Registrar los avisos» del flujo del aviso de vacuna.
-- Sin parámetros. Hace dos cosas en una sola sentencia:
--
--   1. Registra un recordatorio (tipo vacuna_7d) por cada dosis de la vista
--      v_proximas_dosis que toca entre hoy y dentro de 7 días, de una mascota
--      cuyo dueño tiene un chat de Telegram. La clave única de la tabla
--      (mascota, vacuna, fecha de la dosis y tipo) impide registrarlo dos
--      veces: «on conflict do nothing».
--   2. Devuelve los avisos que faltan por enviar: los recién registrados y los
--      que una ejecución anterior no pudo entregar (enviado_en vacío), siempre
--      que la dosis siga pendiente para esa misma fecha. Lo ya enviado no
--      vuelve a salir.
--
-- La fecha de la próxima dosis la calcula la vista con el plan de vacunación:
-- aquí no se calcula ninguna fecha y ningún modelo de lenguaje interviene.
-- «Hoy» sale de hoy(), el reloj de la clínica, y no del reloj de n8n.
-- Una dosis que ya venció no recibe aviso.
with nuevos as (
  insert into recordatorios (tipo, dueno_id, id_mascota, vacuna, fecha_objetivo)
  select 'vacuna_7d', m.dueno_id, p.id_mascota, p.vacuna, p.proxima_dosis
    from v_proximas_dosis p
    join mascotas m on m.id_mascota = p.id_mascota
    join duenos d on d.id = m.dueno_id
   where p.proxima_dosis between hoy() and hoy() + 7
     and d.telegram_chat_id is not null
  on conflict (id_mascota, vacuna, fecha_objetivo, tipo) do nothing
  returning id, id_mascota, vacuna, fecha_objetivo
),
-- Lo que esta sentencia acaba de insertar todavía no se ve al leer la tabla:
-- por eso los pendientes son los nuevos más los que ya estaban sin enviar.
pendientes as (
  select n.id, n.id_mascota, n.vacuna, n.fecha_objetivo from nuevos n
  union all
  select r.id, r.id_mascota, r.vacuna, r.fecha_objetivo
    from recordatorios r
   where r.tipo = 'vacuna_7d'
     and r.enviado_en is null
)
select p.id as id_recordatorio,
       d.telegram_chat_id::text as chat_id,
       m.nombre as mascota,
       p.id_mascota,
       p.vacuna,
       to_char(p.fecha_objetivo, 'YYYY-MM-DD') as fecha
  from pendientes p
  join mascotas m on m.id_mascota = p.id_mascota
  join duenos d on d.id = m.dueno_id
  -- La dosis sigue pendiente para esa fecha: si ya se aplicó, la vista calcula otra.
  join v_proximas_dosis v on v.id_mascota = p.id_mascota
                         and v.vacuna = p.vacuna
                         and v.proxima_dosis = p.fecha_objetivo
 where p.fecha_objetivo between hoy() and hoy() + 7
   and d.telegram_chat_id is not null
 order by p.fecha_objetivo, p.id
