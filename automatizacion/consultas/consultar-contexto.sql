-- Nodo «Consultar el contexto».
-- Lo que el agente necesita saber antes de leer el mensaje: qué día es hoy en
-- la clínica, cómo se llama quien escribe y cuáles son sus mascotas.
--
-- Parámetro: el dueño del chat.
--
-- Devuelve una fila. Del dueño solo salen su nombre y, de sus mascotas, el
-- nombre y la especie: el documento, el teléfono y la dirección no se consultan.
-- Los próximos 14 días van con su día de la semana para que el modelo no tenga
-- que calcular en qué fecha cae «el lunes».
select to_char(hoy(), 'YYYY-MM-DD') as hoy,
       (array['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'])
         [extract(isodow from hoy())::integer] as dia_de_la_semana,
       (select json_agg(json_build_object(
                 'fecha', to_char(hoy() + n, 'YYYY-MM-DD'),
                 'dia', (array['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'])
                          [extract(isodow from hoy() + n)::integer])
               order by n)
          from generate_series(1, 14) as n) as proximos_dias,
       d.nombre as dueno,
       coalesce(
         (select json_agg(json_build_object('nombre', m.nombre, 'especie', m.especie)
                          order by m.id_mascota)
            from mascotas m
           where m.dueno_id = d.id),
         '[]'::json) as mascotas
  from duenos d
 where d.id = $1::bigint
