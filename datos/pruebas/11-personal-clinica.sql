-- =============================================================================
-- S11 · Personal de la clínica: los chats de Telegram que reciben los avisos.
--
-- Todo ocurre dentro de una transacción que se deshace al final (rollback),
-- así la prueba no deja nada guardado en la base.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. La tabla: un nombre y un chat que no se repite
-- ---------------------------------------------------------------------------

select pruebas.igual(
  (select array_agg(column_name::text || ' ' || data_type || ' ' || is_nullable order by ordinal_position)
   from information_schema.columns
   where table_schema = 'public' and table_name = 'personal_clinica'),
  array['id bigint NO',
        'nombre text NO',
        'telegram_chat_id bigint NO',
        'creado_en timestamp with time zone NO'],
  'personal_clinica guarda un nombre y un chat de Telegram, los dos obligatorios');

select pruebas.igual(
  (select count(*) from personal_clinica),
  0::bigint,
  'los datos de prueba no registran ningún chat como personal');

insert into personal_clinica (nombre, telegram_chat_id) values ('Recepción', 555000301);

select pruebas.debe_fallar(
  $$ insert into personal_clinica (nombre, telegram_chat_id) values ('Otra persona', 555000301) $$,
  'personal_clinica_telegram_chat_id_key',
  'un chat no se registra dos veces como personal');

select pruebas.debe_fallar(
  $$ insert into personal_clinica (nombre) values ('Sin chat') $$,
  'null value in column "telegram_chat_id"',
  'una persona del personal no se registra sin chat');

select pruebas.debe_fallar(
  $$ insert into personal_clinica (telegram_chat_id) values (555000302) $$,
  'null value in column "nombre"',
  'una persona del personal no se registra sin nombre');

-- ---------------------------------------------------------------------------
-- 2. Seguridad por filas sin políticas
-- ---------------------------------------------------------------------------

select pruebas.cierto(
  (select relrowsecurity from pg_class where oid = 'public.personal_clinica'::regclass),
  'personal_clinica tiene activada la seguridad por filas (RLS)');

select pruebas.igual(
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'personal_clinica'),
  0::bigint,
  'personal_clinica no tiene ninguna política de acceso');

-- ---------------------------------------------------------------------------
-- 3. Registrar como personal el chat de un dueño ya vinculado
-- ---------------------------------------------------------------------------
--
-- Son las sentencias de datos/README.md. El número del chat no se escribe: sale
-- de la fila del dueño, que ya lo tiene desde que se vinculó por Telegram.

-- El dueño 90000006 se vincula con un chat, como lo haría el flujo de Telegram.
update duenos set telegram_chat_id = 555000306 where documento = '90000006';

insert into personal_clinica (nombre, telegram_chat_id)
select d.nombre, d.telegram_chat_id
from duenos d
where d.documento = '90000006'
  and d.telegram_chat_id is not null
on conflict (telegram_chat_id) do nothing;

select pruebas.igual(
  (select array_agg(p.nombre || ' ' || p.telegram_chat_id order by p.id)
   from personal_clinica p
   where p.telegram_chat_id = 555000306),
  array[(select d.nombre || ' 555000306' from duenos d where d.documento = '90000006')],
  'la sentencia registra como personal el chat del dueño vinculado, con su nombre');

-- Repetirla no falla ni duplica.
insert into personal_clinica (nombre, telegram_chat_id)
select d.nombre, d.telegram_chat_id
from duenos d
where d.documento = '90000006'
  and d.telegram_chat_id is not null
on conflict (telegram_chat_id) do nothing;

select pruebas.igual(
  (select count(*) from personal_clinica where telegram_chat_id = 555000306),
  1::bigint,
  'repetir la sentencia no duplica el registro');

-- Un dueño que todavía no se ha vinculado no tiene chat que registrar.
insert into personal_clinica (nombre, telegram_chat_id)
select d.nombre, d.telegram_chat_id
from duenos d
where d.documento = '90000007'
  and d.telegram_chat_id is not null
on conflict (telegram_chat_id) do nothing;

select pruebas.igual(
  (select count(*) from personal_clinica),
  2::bigint,
  'la sentencia no registra nada si el dueño aún no tiene chat vinculado');

-- Deshacer el registro: el dueño sigue vinculado, solo deja de recibir avisos.
delete from personal_clinica
where telegram_chat_id = (select d.telegram_chat_id from duenos d where d.documento = '90000006');

select pruebas.igual(
  (select count(*) from personal_clinica where telegram_chat_id = 555000306)
    + (select count(*) from duenos where documento = '90000006' and telegram_chat_id = 555000306),
  1::bigint,
  'quitar el registro borra la fila de personal y deja al dueño vinculado');

rollback;
