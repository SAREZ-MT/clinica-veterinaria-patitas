-- Herramienta del agente «consultar_preguntas_frecuentes».
-- Busca horarios, precios y preparación para cirugía en la tabla de respuestas fijas.
--
-- Parámetro: el tema (horarios, precios o cirugia), como lo escriba el modelo.
--
-- Devuelve siempre una fila con la lista de preguntas y respuestas del tema.
-- Si el tema no es ninguno de los que existen, devuelve todas: son pocas y así
-- el agente no se queda sin respuesta por escribir el tema de otra forma.
with pedido as (
  -- Sin tildes y en minúsculas, para que «Cirugía» encuentre el tema «cirugia».
  select translate(lower(btrim($1::text)), 'áéíóúüñ', 'aeiouun') as tema
)
select coalesce(
         json_agg(json_build_object('tema', f.tema, 'pregunta', f.pregunta, 'respuesta', f.respuesta)
                  order by f.id),
         '[]'::json) as preguntas
  from preguntas_frecuentes f
 cross join pedido p
 where f.tema = p.tema
    or not exists (select 1 from preguntas_frecuentes otra where otra.tema = p.tema)
