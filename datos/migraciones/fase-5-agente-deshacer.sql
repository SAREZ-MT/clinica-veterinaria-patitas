-- =============================================================================
-- Clínica veterinaria · Deshacer la migración de la fase 5
--
-- Devuelve la base a como estaba antes de datos/migraciones/fase-5-agente.sql.
--
-- ATENCIÓN: borra la tabla personal_clinica con los chats que tenga
-- registrados. El flujo de Telegram de la fase 5 deja de funcionar hasta que la
-- migración se aplique otra vez. No toca ninguna otra tabla: las solicitudes,
-- la bitácora y las citas que ya existan se conservan.
--
-- Se aplica así:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f datos/migraciones/fase-5-agente-deshacer.sql
--
-- Se puede ejecutar más de una vez: lo que ya no existe se omite.
-- =============================================================================

begin;

drop function if exists agendar_cita_de_solicitud(text, text, text, text, text);
drop function if exists hora_valida(text);
drop function if exists fecha_valida(text);
drop table if exists personal_clinica;

commit;
