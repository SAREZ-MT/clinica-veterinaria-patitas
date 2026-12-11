-- Nodo «Registrar la decisión».
-- Deja la decisión en la solicitud y en la bitácora con una sola sentencia: o
-- quedan las dos cosas, o no queda ninguna.
--
-- Parámetros, en orden: el radicado, la intención, la prioridad, si es una
-- urgencia, si se escala, la salida con esquema fijo (texto JSON), las
-- herramientas que usó el agente, el motivo del escalamiento, el modelo y si
-- la intención sale de una clasificación válida (la del modelo o la de la
-- regla de urgencia).
--
-- «escalada or ...»: si el agente ya la marcó con escalar_a_persona, sigue
-- marcada aunque la decisión final no lo pida.
--
-- La cita de la solicitud se lee aquí, de la base, y no de lo que escribió el
-- modelo: cuando el agente agenda y después falla, lo que entrega no trae las
-- herramientas que llamó. Si la solicitud tiene una cita:
--   - sin una clasificación válida, la intención es agendar_cita, en la
--     solicitud y en la salida que se anota en la bitácora;
--   - si entre las herramientas no está agendar_cita, se añade al final,
--     diciendo que se dedujo de la cita.
--
-- Devuelve una fila: el estado en que quedó la solicitud, los datos de su cita
-- para confirmarla (vacío si no tiene) y, si quedó escalada, los chats del
-- personal al que hay que avisar. De ellos solo sale el chat.
with decision as (
  select $1::text as radicado, $2::text as intencion, $3::text as prioridad, $4::boolean as es_urgencia,
         $5::boolean as escalar, $6::jsonb as salida, $7::text as herramientas, $8::text as motivo,
         $9::text as modelo, $10::boolean as clasificada
),
previa as (
  select d.*,
         (s.id_cita is not null and d.clasificada is false) as sin_clasificar,
         (s.id_cita is not null
          and not ('agendar_cita' = any (string_to_array(coalesce(d.herramientas, ''), ', ')))) as sin_anotar
    from decision d
    join solicitudes s on s.radicado = d.radicado
),
solicitud as (
  update solicitudes s
     set intencion   = case when p.sin_clasificar then 'agendar_cita' else p.intencion end,
         prioridad   = p.prioridad,
         es_urgencia = p.es_urgencia,
         escalada    = s.escalada or p.escalar
    from previa p
   where s.radicado = p.radicado
  returning s.radicado, s.escalada, s.id_cita
),
anotada as (
  insert into bitacora_agente (radicado, salida, herramientas_usadas, motivo_escalamiento, modelo)
  select p.radicado,
         case when p.sin_clasificar then jsonb_set(p.salida, array['intencion'], to_jsonb('agendar_cita'::text)) else p.salida end,
         case
           when p.sin_anotar then concat_ws(', ', p.herramientas, 'agendar_cita (deducida de la cita de la solicitud)')
           else p.herramientas
         end,
         p.motivo,
         p.modelo
    from previa p
    join solicitud s on s.radicado = p.radicado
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
       end as personal,
       (select json_build_object(
                 'id_cita', c.id_cita,
                 'mascota', m.nombre,
                 'id_mascota', c.id_mascota,
                 'fecha', to_char(c.fecha, 'YYYY-MM-DD'),
                 'hora', to_char(c.hora, 'HH24:MI'),
                 'veterinario', v.nombre)
          from citas c
          join mascotas m on m.id_mascota = c.id_mascota
          join veterinarios v on v.id = c.veterinario_id
         where c.id_cita = s.id_cita) as cita
  from solicitud s
 cross join anotada a
