-- =============================================================================
-- Clínica veterinaria · Migración de la fase 5 (agente de Telegram)
--
-- Para una base que ya tenía aplicado datos/esquema.sql antes de la fase 5,
-- como la de Supabase. Una base nueva no la necesita: datos/esquema.sql ya
-- trae todo lo que aparece aquí.
--
-- Se aplica así:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f datos/migraciones/fase-5-agente.sql
--
-- Qué agrega:
--   1. La tabla personal_clinica, con seguridad por filas y sin políticas.
--   2. Las funciones fecha_valida, hora_valida y agendar_cita_de_solicitud.
--
-- Se puede ejecutar más de una vez: la tabla solo se crea si no existe, y
-- conserva las filas que ya tenga; las funciones se vuelven a definir iguales.
-- No modifica ni borra ningún dato existente.
--
-- Todo va dentro de una transacción: si una sentencia falla, no queda nada a medias.
-- Las definiciones son las mismas de datos/esquema.sql; la prueba
-- datos/pruebas/13-migracion.sql comprueba que las dos dejan la misma estructura.
-- =============================================================================

begin;

-- =============================================================================
-- 1. Personal de la clínica
-- =============================================================================

-- Personas de la clínica que reciben por Telegram el aviso de una solicitud
-- escalada. datos/README.md explica cómo registrar un chat.
create table if not exists personal_clinica (
  id               bigint generated always as identity primary key,
  nombre           text not null,
  telegram_chat_id bigint not null unique,   -- un chat se registra una sola vez
  creado_en        timestamptz not null default now()
);

-- Activar la seguridad por filas en una tabla que ya la tiene no cambia nada.
alter table personal_clinica enable row level security;

-- =============================================================================
-- 2. Funciones para el agente de Telegram
-- =============================================================================

-- Convierte un texto en fecha. Devuelve vacío si no es una fecha real con el
-- formato AAAA-MM-DD.
--   fecha_valida('2027-02-15') devuelve 2027-02-15
--   fecha_valida('2027-02-30') devuelve vacío: el 30 de febrero no existe
create or replace function fecha_valida(p_texto text)
returns date
language plpgsql
stable
as $$
begin
  if p_texto is null or p_texto !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    return null;
  end if;
  return p_texto::date;
exception when data_exception then
  -- El texto tiene el formato pero no es una fecha del calendario.
  return null;
end;
$$;

-- Convierte un texto en hora. Devuelve vacío si no es una hora real con el
-- formato HH:MM. La hora puede venir con un solo dígito.
--   hora_valida('10:30') devuelve 10:30
--   hora_valida('9:30')  devuelve 09:30
--   hora_valida('25:00') devuelve vacío
create or replace function hora_valida(p_texto text)
returns time
language plpgsql
stable
as $$
begin
  if p_texto is null or p_texto !~ '^[0-9]{1,2}:[0-9]{2}$' then
    return null;
  end if;
  return p_texto::time;
exception when data_exception then
  return null;
end;
$$;

-- Agenda la cita que pide una solicitud y la anota en esa solicitud.
--
-- El dueño no llega como parámetro: sale de la solicitud, que el flujo guardó
-- antes de llamar al agente. La mascota se busca solo entre las de ese dueño,
-- por nombre (sin importar mayúsculas ni tildes) o por identificador.
--
-- Las reglas de la cita no se repiten aquí: las aplica agendar_cita. Cuando
-- esa función rechaza la cita, el mensaje vuelve en la columna «mensaje» y
-- «agendada» queda en false. Una solicitud agenda como máximo una cita.
-- Ejemplo: select * from agendar_cita_de_solicitud('SOL-0001', 'Tom', '2026-12-15', '10:00', 'Control general');
create or replace function agendar_cita_de_solicitud(
  p_radicado text,
  p_mascota  text,
  p_fecha    text,
  p_hora     text,
  p_motivo   text
)
returns table (agendada boolean, mensaje text, id_cita text, veterinario text)
language plpgsql
as $$
declare
  v_dueno_id      bigint;
  v_cita_anterior text;
  v_coincidencias integer;
  v_id_mascota    text;
  v_fecha         date;
  v_hora          time;
  v_id_cita       text;
  v_veterinario   text;
begin
  -- «for update» reserva la fila de la solicitud: si el agente pidiera dos
  -- citas a la vez para el mismo mensaje, la segunda espera y ve la primera.
  select s.dueno_id, s.id_cita
  into v_dueno_id, v_cita_anterior
  from solicitudes s
  where s.radicado = p_radicado
  for update;

  if v_dueno_id is null then
    return query select false, 'La solicitud no es de un dueño identificado: no se puede agendar.'::text,
                        null::text, null::text;
    return;
  end if;

  if v_cita_anterior is not null then
    return query select false,
      format('Esta solicitud ya tiene agendada la cita %s. No se agenda otra con el mismo mensaje.', v_cita_anterior),
      null::text, null::text;
    return;
  end if;

  -- La mascota, solo entre las del dueño de la solicitud. translate quita las
  -- tildes para que «tomas» encuentre a «Tomás».
  select count(*)::integer, min(m.id_mascota)
  into v_coincidencias, v_id_mascota
  from mascotas m
  where m.dueno_id = v_dueno_id
    and (upper(m.id_mascota) = upper(btrim(p_mascota))
         or translate(lower(m.nombre), 'áéíóúüñ', 'aeiouun')
            = translate(lower(btrim(p_mascota)), 'áéíóúüñ', 'aeiouun'));

  if v_coincidencias <> 1 then
    -- El mensaje es el mismo si el nombre no existe o si es de otro dueño, y
    -- solo nombra las mascotas propias.
    return query
      select false,
             case
               when v_coincidencias = 0
                 then 'Quien escribe no tiene una mascota con ese nombre. Sus mascotas son: '
               else 'Quien escribe tiene más de una mascota con ese nombre. Indique cuál: '
             end
             || coalesce(string_agg(
                  case when v_coincidencias = 0 then m.nombre else m.nombre || ' (' || m.id_mascota || ')' end,
                  ', ' order by m.nombre, m.id_mascota), 'ninguna')
             || '.',
             null::text, null::text
      from mascotas m
      where m.dueno_id = v_dueno_id;
    return;
  end if;

  v_fecha := fecha_valida(btrim(p_fecha));
  if v_fecha is null then
    return query select false, 'La fecha no es válida. Debe ser una fecha real con el formato AAAA-MM-DD.'::text,
                        null::text, null::text;
    return;
  end if;

  v_hora := hora_valida(btrim(p_hora));
  if v_hora is null then
    return query select false, 'La hora no es válida. Debe tener el formato HH:MM, por ejemplo 10:30.'::text,
                        null::text, null::text;
    return;
  end if;

  if btrim(coalesce(p_motivo, '')) = '' then
    return query select false, 'Falta el motivo de la cita.'::text, null::text, null::text;
    return;
  end if;

  -- El bloque atrapa solo los rechazos de agendar_cita (raise exception). Un
  -- fallo de otro tipo, como una base caída, sigue siendo un error.
  begin
    select a.id_cita, a.veterinario
    into v_id_cita, v_veterinario
    from agendar_cita(v_id_mascota, v_fecha, v_hora, btrim(p_motivo), 'telegram') a;
  exception when raise_exception then
    return query select false, sqlerrm, null::text, null::text;
    return;
  end;

  update solicitudes s
  set id_cita = v_id_cita
  where s.radicado = p_radicado;

  return query select true, 'Cita agendada.'::text, v_id_cita, v_veterinario;
end;
$$;

commit;
