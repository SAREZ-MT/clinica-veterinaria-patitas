-- Nodo «Marcar como enviado» de los dos flujos de recordatorios.
-- Parámetro: $1 identificador del recordatorio.
--
-- Solo le llegan los mensajes que Telegram aceptó: el nodo que envía tiene una
-- salida de error aparte, y esa salida no llega aquí. Por eso un recordatorio
-- que no se pudo entregar conserva enviado_en vacío y lo intenta de nuevo la
-- ejecución siguiente.
-- «enviado_en is null» evita cambiar la fecha de un recordatorio ya marcado.
update recordatorios
   set enviado_en = now()
 where id = $1::bigint
   and enviado_en is null
returning id as id_recordatorio, tipo
