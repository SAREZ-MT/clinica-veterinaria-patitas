-- Nodo «Registrar la solicitud».
-- Guarda el mensaje como solicitud. El radicado lo asigna la base de datos.
--
-- Parámetros, en orden: el dueño (vacío si el chat no está vinculado), el texto
-- del mensaje y la intención (vacía hasta que el agente clasifique).
insert into solicitudes (dueno_id, canal, texto, intencion)
values ($1::bigint, 'telegram', $2::text, $3::text)
returning radicado
