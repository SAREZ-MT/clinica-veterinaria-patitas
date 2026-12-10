-- Nodo «Registrar la decisión».
-- Deja la decisión en la solicitud y en la bitácora con una sola sentencia: o
-- quedan las dos cosas, o no queda ninguna.
--
-- Parámetros, en orden: el radicado, la intención, la prioridad, si es una
-- urgencia, si se escala, la salida con esquema fijo (texto JSON), las
-- herramientas que usó el agente, el motivo del escalamiento y el modelo.
--
-- «escalada or ...»: si el agente ya la marcó con escalar_a_persona, sigue
-- marcada aunque la decisión final no lo pida.
--
-- Devuelve una fila: el estado en que quedó la solicitud y, si quedó escalada,
-- los chats del personal al que hay que avisar. De ellos solo sale el chat.
with solicitud as (
  update solicitudes
     set intencion   = $2::text,
         prioridad   = $3::text,
         es_urgencia = $4::boolean,
         escalada    = escalada or $5::boolean
   where radicado = $1::text
  returning radicado, escalada, id_cita
),
anotada as (
  insert into bitacora_agente (radicado, salida, herramientas_usadas, motivo_escalamiento, modelo)
  select s.radicado, $6::jsonb, $7::text, $8::text, $9::text
    from solicitud s
  returning id
)
select s.radicado,
       s.escalada,
       s.id_cita,
       a.id as id_bitacora,
       case
         when s.escalada
           then coalesce((select json_agg(p.telegram_chat_id order by p.id) from personal_clinica p), '[]'::json)
         else '[]'::json
       end as personal
  from solicitud s
 cross join anotada a
