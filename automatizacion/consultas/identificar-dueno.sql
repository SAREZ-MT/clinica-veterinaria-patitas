-- Nodo «Identificar al dueño».
-- Reconoce al dueño por su chat de Telegram y, la primera vez, vincula el chat.
--
-- Parámetros, en orden: el chat de Telegram y el documento que trae el mensaje,
-- solo con sus dígitos (vacío cuando el mensaje no es un documento).
--
-- Devuelve siempre una fila: el dueño con sus mascotas, o los datos vacíos si el
-- chat sigue sin dueño. De un dueño solo salen su nombre y los nombres de sus
-- propias mascotas.
with vinculado as (
  -- Vincula solo si ese dueño existe y no tiene chat, y si este chat no es ya
  -- de otro dueño: así un chat pertenece a un solo dueño y nadie le quita el
  -- suyo a otro. Si no se cumple, no cambia nada.
  update duenos
     set telegram_chat_id = $1::bigint
   where documento = $2::text
     and telegram_chat_id is null
     and not exists (select 1 from duenos otro where otro.telegram_chat_id = $1::bigint)
  returning id, nombre
),
dueno as (
  select id, nombre, true as recien_vinculado from vinculado
  union all
  -- El chat ya tenía dueño antes de este mensaje.
  select id, nombre, false from duenos where telegram_chat_id = $1::bigint
)
select d.id as dueno_id,
       d.nombre,
       d.recien_vinculado,
       coalesce(
         (select json_agg(json_build_object('id_mascota', m.id_mascota, 'nombre', m.nombre)
                          order by m.id_mascota)
            from mascotas m
           where m.dueno_id = d.id),
         '[]'::json) as mascotas
  -- Una fila fija a la que se une el dueño, si lo hay: así el flujo recibe
  -- siempre un resultado y puede responderle también a un chat sin dueño.
  from (values (true)) as siempre (fila)
  left join dueno d on true
