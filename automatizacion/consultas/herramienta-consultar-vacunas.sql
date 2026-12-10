-- Herramienta del agente «consultar_vacunas».
-- Vacunas aplicadas y próximas dosis de las mascotas del dueño que escribe.
-- Las fechas salen de la vista v_proximas_dosis: no las calcula el modelo.
--
-- Parámetros, en orden: el dueño, que pone el flujo, y el nombre de una
-- mascota, que escribe el modelo (vacío para todas).
--
-- Solo se leen las mascotas de ese dueño. El nombre que escribe el modelo
-- sirve para elegir entre ellas, nunca para salir de ellas: si no coincide con
-- ninguna, se devuelven todas las del dueño.
--
-- Devuelve siempre una fila con la lista de mascotas y sus vacunas.
with pedido as (
  select $1::bigint as dueno_id, btrim($2::text) as mascota
),
propias as (
  select m.id_mascota,
         m.nombre,
         m.especie,
         (translate(lower(m.nombre), 'áéíóúüñ', 'aeiouun') = translate(lower(p.mascota), 'áéíóúüñ', 'aeiouun')
          or upper(m.id_mascota) = upper(p.mascota)) as pedida
    from mascotas m
    join pedido p on p.dueno_id = m.dueno_id
)
select coalesce(
         json_agg(json_build_object(
                    'mascota', p.nombre,
                    'especie', p.especie,
                    'vacunas', (select coalesce(json_agg(json_build_object(
                                                  'vacuna', v.vacuna,
                                                  'dosis_aplicadas', v.dosis_aplicadas,
                                                  'fecha_ultima_dosis', v.fecha_ultima_dosis,
                                                  'proxima_dosis', v.proxima_dosis,
                                                  'estado', v.estado)
                                                order by v.vacuna), '[]'::json)
                                  from v_proximas_dosis v
                                 where v.id_mascota = p.id_mascota))
                  order by p.id_mascota),
         '[]'::json) as mascotas
  from propias p
 where p.pedida
    or not exists (select 1 from propias otra where otra.pedida)
