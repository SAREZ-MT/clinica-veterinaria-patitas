-- Herramienta del agente «escalar_a_persona».
-- Marca la solicitud como escalada. El aviso al personal no lo envía el
-- modelo: lo envía el flujo cuando el agente termina, con lo que quedó guardado.
--
-- Parámetros, en orden: el radicado de la solicitud, que pone el flujo, y el
-- motivo, que escribe el modelo. El motivo se guarda después, en la bitácora.
--
-- Devuelve una fila: la solicitud siempre existe, la guardó el flujo antes de
-- llamar al agente.
update solicitudes
   set escalada = true
 where radicado = $1::text
returning 'La solicitud quedó escalada: una persona de la clínica le dará seguimiento.' as resultado,
          left(btrim($2::text), 300) as motivo
