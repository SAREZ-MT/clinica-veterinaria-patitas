-- Flujo «Bitácora del agente», nodo «Últimas decisiones».
-- Las 20 decisiones más recientes de la bitácora, con su solicitud.
--
-- No recibe parámetros. Del dueño solo sale el nombre: el documento, el
-- teléfono y la dirección no se consultan.
select to_char(ahora(b.creado_en), 'YYYY-MM-DD HH24:MI') as fecha,
       b.radicado,
       d.nombre as dueno,
       s.intencion,
       s.prioridad,
       s.es_urgencia,
       s.escalada,
       s.id_cita,
       b.herramientas_usadas,
       b.motivo_escalamiento,
       b.modelo,
       (b.salida ->> 'confianza')::numeric as confianza,
       left(s.texto, 200) as mensaje,
       left(b.salida ->> 'respuesta_usuario', 200) as respuesta
  from bitacora_agente b
  join solicitudes s on s.radicado = b.radicado
  left join duenos d on d.id = s.dueno_id
 order by b.id desc
 limit 20
