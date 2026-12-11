-- =============================================================================
-- Clínica veterinaria · Esquema de la base de datos
--
-- Motor: PostgreSQL 15. Solo usa SQL estándar de PostgreSQL: no depende de
-- extensiones ni de roles propios de Supabase, así que sirve igual en una base
-- local y en Supabase.
--
-- Se aplica una sola vez sobre una base vacía:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f datos/esquema.sql
--
-- Contenido:
--   1. Hora de la clínica: ahora() y hoy()
--   2. Identificadores con formato (M-001, C-0001, SOL-0001)
--   3. Tablas, con sus reglas de integridad y el plan de vacunación
--   4. Seguridad por filas (RLS)
--   5. Funciones: disponibilidad, agendar_cita y cancelar_cita
--   6. Vista v_proximas_dosis
--   7. Funciones para el agente: fecha_valida, hora_valida y agendar_cita_de_solicitud
--
-- Todo va dentro de una transacción: si una sentencia falla, no queda nada a medias.
-- La explicación de cada tabla y de cada regla está en datos/README.md.
-- =============================================================================

begin;

-- =============================================================================
-- 1. Hora de la clínica
-- =============================================================================
--
-- La clínica está en Cali y Supabase trabaja en UTC, cinco horas adelante.
-- Entre las 7 de la noche y la medianoche de Cali, para el servidor ya es el
-- día siguiente. Por eso el esquema no usa la fecha ni la hora del servidor:
-- «hoy» y «ahora» salen siempre de estas dos funciones.

-- Fecha y hora de este momento en Cali.
--   now()             es el instante actual, igual en todo el mundo.
--   at time zone ...  lo expresa como fecha y hora de Cali, sin importar la
--                     zona horaria del servidor ni la de la conexión.
-- Las reglas la llaman sin parámetro: ahora(). El parámetro existe para poder
-- comprobar la conversión con un instante conocido:
--   ahora(timestamptz '2026-12-10 00:30:00+00') devuelve 2026-12-09 19:30:00
create function ahora(p_instante timestamptz default now())
returns timestamp
language sql
stable
as $$
  select p_instante at time zone 'America/Bogota';
$$;

-- Fecha de hoy en Cali.
create function hoy()
returns date
language sql
stable
as $$
  select ahora()::date;
$$;

-- =============================================================================
-- 2. Identificadores con formato
-- =============================================================================

-- Arma un identificador con prefijo y ceros a la izquierda.
--   formato_id('M-', 7, 3)     devuelve 'M-007'
--   formato_id('C-', 12345, 4) devuelve 'C-12345'
-- Si el número ya no cabe en el ancho pedido se deja completo. Con lpad solo,
-- el 1000 quedaría recortado a '100' y chocaría con un id que ya existe.
create function formato_id(p_prefijo text, p_numero bigint, p_ancho integer)
returns text
language sql
immutable
as $$
  select p_prefijo || lpad(p_numero::text, greatest(p_ancho, length(p_numero::text)), '0');
$$;

-- Un contador por cada identificador con formato.
create sequence seq_mascotas;
create sequence seq_citas;
create sequence seq_solicitudes;

-- =============================================================================
-- 3. Tablas
-- =============================================================================

-- Persona responsable de la mascota.
create table duenos (
  id               bigint generated always as identity primary key,
  documento        text not null unique,
  nombre           text not null,
  telefono         text,            -- dato sensible: nunca se muestra a otro usuario
  direccion        text,            -- dato sensible: ninguna función lo devuelve
  telegram_chat_id bigint unique,   -- chat desde el que escribe; vacío hasta que escribe al bot
  creado_en        timestamptz not null default now()
);

-- Ficha de cada mascota.
-- Si no se indica id_mascota, la base genera el siguiente: M-001, M-002...
-- Si se indica, se conserva el que llega (los datos de prueba traen el suyo).
create table mascotas (
  id_mascota       text primary key default formato_id('M-', nextval('seq_mascotas'), 3),
  dueno_id         bigint not null references duenos (id),
  nombre           text not null,
  especie          text not null,
  raza             text,
  fecha_nacimiento date not null,   -- de ella sale la fecha de la primera vacuna
  creado_en        timestamptz not null default now(),
  constraint mascotas_especie_valida check (especie in ('perro', 'gato'))
);

-- Los veterinarios de la clínica. Solo los activos reciben citas.
create table veterinarios (
  id        bigint generated always as identity primary key,
  nombre    text not null,
  activo    boolean not null default true,
  creado_en timestamptz not null default now()
);

-- Citas de 30 minutos.
create table citas (
  id_cita        text primary key default formato_id('C-', nextval('seq_citas'), 4),
  id_mascota     text not null references mascotas (id_mascota),
  veterinario_id bigint not null references veterinarios (id),
  fecha          date not null,
  hora           time not null,     -- hora de inicio; la cita dura 30 minutos
  motivo         text,
  estado         text not null default 'programada',
  canal          text not null,     -- por dónde se pidió la cita
  creado_en      timestamptz not null default now(),
  constraint citas_estado_valido check (estado in ('programada', 'atendida', 'no_asistio', 'cancelada')),
  -- mcp: cita creada por el personal desde Claude Desktop.
  constraint citas_canal_valido check (canal in ('telegram', 'formulario', 'mcp')),
  -- La clínica atiende de 8:00 a 18:00: la última cita de 30 minutos empieza a las 17:30.
  constraint citas_horario_de_atencion check (hora >= time '08:00' and hora <= time '17:30'),
  -- Las citas empiezan en punto o a la media hora.
  constraint citas_bloque_de_30_minutos check (
    extract(minute from hora) in (0, 30) and extract(second from hora) = 0),
  -- isodow numera los días de lunes (1) a domingo (7).
  constraint citas_sin_domingos check (extract(isodow from fecha) <> 7)
);

-- No se reserva dos veces el mismo horario: un veterinario no puede tener dos
-- citas vigentes en la misma fecha y hora. Las canceladas quedan fuera del
-- índice, y por eso cancelar una cita libera el horario.
create unique index citas_sin_doble_reserva
  on citas (veterinario_id, fecha, hora)
  where estado <> 'cancelada';

-- Una mascota no puede tener dos citas vigentes en la misma fecha y hora.
-- Sin esta regla, repetir la misma solicitud ocuparía los dos cupos del horario,
-- uno con cada veterinario.
create unique index citas_una_por_mascota_y_horario
  on citas (id_mascota, fecha, hora)
  where estado <> 'cancelada';

-- Plan de vacunación del caso, guardado como datos y no como código.
-- La vista v_proximas_dosis lo lee para calcular la próxima dosis.
create table plan_vacunacion (
  especie                text not null,
  vacuna                 text not null,
  dosis_iniciales        integer not null,   -- cuántas dosis tiene el esquema inicial
  intervalo_inicial_dias integer,            -- días entre las dosis iniciales; vacío si es una sola
  edad_inicio_dias       integer,            -- edad de la primera dosis; vacío si el caso no la fija
  refuerzo_meses         integer not null,   -- cada cuánto se refuerza al terminar el esquema inicial
  creado_en              timestamptz not null default now(),
  primary key (especie, vacuna),
  constraint plan_vacunacion_especie_valida check (especie in ('perro', 'gato'))
);

-- El plan simplificado del caso:
--   perro: 3 dosis de la múltiple cada 21 días desde las 6 semanas (42 días) y
--          luego refuerzo anual; rabia, anual.
--   gato:  triple felina y rabia, con refuerzo anual.
-- Para rabia y triple felina el caso no dice a qué edad se aplica la primera
-- dosis: por eso edad_inicio_dias queda vacía en esas filas.
insert into plan_vacunacion
  (especie, vacuna, dosis_iniciales, intervalo_inicial_dias, edad_inicio_dias, refuerzo_meses)
values
  ('perro', 'multiple',      3, 21,   42,   12),
  ('perro', 'rabia',         1, null, null, 12),
  ('gato',  'triple_felina', 1, null, null, 12),
  ('gato',  'rabia',         1, null, null, 12);

-- Historial: una fila por cada dosis aplicada.
create table vacunas_aplicadas (
  id               bigint generated always as identity primary key,
  id_mascota       text not null references mascotas (id_mascota),
  vacuna           text not null,   -- mismo nombre que en plan_vacunacion
  dosis            integer not null,   -- número de la dosis: 1, 2, 3...
  fecha_aplicacion date not null,
  creado_en        timestamptz not null default now(),
  constraint vacunas_aplicadas_dosis_valida check (dosis >= 1)
);

-- Cada mensaje recibido, con su radicado y la clasificación que le dio el agente.
create table solicitudes (
  radicado    text primary key default formato_id('SOL-', nextval('seq_solicitudes'), 4),
  dueno_id    bigint references duenos (id),   -- vacío si quien escribe aún no está registrado
  canal       text not null,
  texto       text not null,
  intencion   text,                            -- vacía hasta que el agente clasifica
  prioridad   text,
  es_urgencia boolean not null default false,
  escalada    boolean not null default false,  -- true si se pasó a una persona
  id_cita     text references citas (id_cita), -- cita que generó la solicitud, si generó alguna
  creado_en   timestamptz not null default now(),
  constraint solicitudes_canal_valido check (canal in ('telegram', 'formulario')),
  constraint solicitudes_intencion_valida check (
    intencion in ('agendar_cita', 'cancelar_cita', 'pregunta_frecuente', 'vacunas', 'urgencia', 'otro')),
  constraint solicitudes_prioridad_valida check (prioridad in ('alta', 'media', 'baja'))
);

-- Qué decidió el agente en cada solicitud y por qué.
create table bitacora_agente (
  id                  bigint generated always as identity primary key,
  radicado            text not null references solicitudes (radicado),
  salida              jsonb,   -- el JSON de esquema fijo que devolvió el agente
  herramientas_usadas text,
  motivo_escalamiento text,
  modelo              text,
  creado_en           timestamptz not null default now()
);

-- Avisos enviados: de cita (24 horas antes) y de vacuna (7 días antes).
create table recordatorios (
  id             bigint generated always as identity primary key,
  tipo           text not null,
  dueno_id       bigint not null references duenos (id),
  id_mascota     text references mascotas (id_mascota),
  id_cita        text references citas (id_cita),
  vacuna         text,
  fecha_objetivo date,          -- fecha de la cita o de la dosis que se avisa
  enviado_en     timestamptz,   -- vacío mientras no se haya enviado
  creado_en      timestamptz not null default now(),
  constraint recordatorios_tipo_valido check (tipo in ('cita_24h', 'vacuna_7d')),
  -- Un recordatorio no se envía dos veces: no puede haber dos filas para la
  -- misma cita y tipo, ni para la misma mascota, vacuna, fecha objetivo y tipo.
  constraint recordatorios_uno_por_cita unique (id_cita, tipo),
  constraint recordatorios_uno_por_dosis unique (id_mascota, vacuna, fecha_objetivo, tipo),
  -- Para una clave única dos valores vacíos nunca son iguales. Por eso cada
  -- tipo debe traer los datos que lo identifican: sin ellos, las dos reglas
  -- de arriba no impedirían repetir el aviso.
  -- «tipo <> X or ...» se lee «si el tipo es X, entonces ...».
  constraint recordatorios_cita_con_su_cita check (
    tipo <> 'cita_24h' or id_cita is not null),
  constraint recordatorios_vacuna_con_sus_datos check (
    tipo <> 'vacuna_7d'
    or (id_mascota is not null and vacuna is not null and fecha_objetivo is not null))
);

-- Respuestas fijas: horarios, precios y preparación para cirugía.
create table preguntas_frecuentes (
  id        bigint generated always as identity primary key,
  tema      text not null,
  pregunta  text not null,
  respuesta text not null,
  creado_en timestamptz not null default now()
);

-- Personas de la clínica que reciben por Telegram el aviso de una solicitud
-- escalada. El chat es el número con el que Telegram identifica la conversación
-- de esa persona con el bot. Los datos de prueba no registran a nadie: cada
-- instalación registra sus propios chats (datos/README.md explica cómo).
create table personal_clinica (
  id               bigint generated always as identity primary key,
  nombre           text not null,
  telegram_chat_id bigint not null unique,   -- un chat se registra una sola vez
  creado_en        timestamptz not null default now()
);

-- =============================================================================
-- 4. Seguridad por filas (RLS)
-- =============================================================================

-- Se activa en todas las tablas y no se crea ninguna política.
-- Sin políticas, los roles de la API de datos de Supabase no ven ni escriben
-- ninguna fila. El dueño de las tablas no está sujeto a RLS, y esa es la
-- conexión que usan n8n y el servidor MCP: para ellos nada cambia.
alter table duenos               enable row level security;
alter table mascotas             enable row level security;
alter table veterinarios         enable row level security;
alter table citas                enable row level security;
alter table plan_vacunacion      enable row level security;
alter table vacunas_aplicadas    enable row level security;
alter table solicitudes          enable row level security;
alter table bitacora_agente      enable row level security;
alter table recordatorios        enable row level security;
alter table preguntas_frecuentes enable row level security;
alter table personal_clinica     enable row level security;

-- =============================================================================
-- 5. Funciones compartidas por n8n y el servidor MCP
-- =============================================================================
--
-- Las reglas viven aquí para que las dos piezas usen exactamente las mismas.
-- Cuando una regla no se cumple, la función lanza un error con un mensaje en
-- español pensado para mostrarlo tal cual a la persona.
--
-- Nota de lectura: las columnas que devuelve una función («returns table»)
-- son también variables dentro de ella. Por eso las consultas usan siempre un
-- alias de tabla (c.id_cita, v.nombre): así no hay duda de a cuál se refieren.

-- Horarios de una fecha que todavía tienen al menos un veterinario libre.
-- Devuelve una fila por horario, con el número de cupos. No aparecen los
-- horarios llenos ni los que ya pasaron. Un domingo o una fecha que ya pasó
-- no devuelven ninguna fila.
-- Ejemplo: select * from disponibilidad(hoy() + 1);
create function disponibilidad(p_fecha date)
returns table (hora time, cupos_libres integer)
language sql
stable
as $$
  select h.hora, count(*)::integer as cupos_libres
  from (
    -- Los 20 horarios del día: 08:00, 08:30, ... hasta 17:30.
    select time '08:00' + n * interval '30 minutes' as hora
    from generate_series(0, 19) as n
  ) as h
  cross join veterinarios v   -- cada horario con cada veterinario
  where v.activo
    and extract(isodow from p_fecha) <> 7   -- 7 = domingo
    -- Solo lo que todavía no ha pasado en Cali: una fecha futura, o la de hoy
    -- con una hora posterior a la actual.
    and (p_fecha > hoy() or (p_fecha = hoy() and h.hora > ahora()::time))
    -- Se cuentan solo los veterinarios sin cita vigente en ese horario.
    and not exists (
      select 1
      from citas c
      where c.veterinario_id = v.id
        and c.fecha = p_fecha
        and c.hora = h.hora
        and c.estado <> 'cancelada'
    )
  group by h.hora
  order by h.hora;
$$;

-- Agenda una cita de 30 minutos con el primer veterinario libre.
-- Devuelve el id de la cita nueva y el nombre del veterinario asignado.
-- Ejemplo: select * from agendar_cita('M-001', date '2026-12-15', time '10:00', 'Control general', 'telegram');
create function agendar_cita(
  p_id_mascota text,
  p_fecha      date,
  p_hora       time,
  p_motivo     text,
  p_canal      text
)
returns table (id_cita text, veterinario text)
language plpgsql
as $$
declare
  v_veterinario_id     bigint;
  v_veterinario_nombre text;
  v_id_cita            text;
begin
  if not exists (select 1 from mascotas m where m.id_mascota = p_id_mascota) then
    raise exception 'La mascota % no existe.', p_id_mascota;
  end if;

  -- No se agenda un momento que ya pasó en Cali: ni una fecha anterior a hoy,
  -- ni hoy a una hora que no sea posterior a la actual.
  if p_fecha < hoy() then
    raise exception 'La fecha % ya pasó. Elija una fecha de hoy en adelante.',
      to_char(p_fecha, 'YYYY-MM-DD');
  end if;

  if p_fecha = hoy() and p_hora <= ahora()::time then
    raise exception 'La hora % de hoy ya pasó. Elija una hora posterior u otra fecha.',
      to_char(p_hora, 'HH24:MI');
  end if;

  if extract(isodow from p_fecha) = 7 then
    raise exception 'El % es domingo y la clínica no atiende. Elija un día de lunes a sábado.',
      to_char(p_fecha, 'YYYY-MM-DD');
  end if;

  if p_hora < time '08:00' or p_hora > time '17:30' then
    raise exception 'La hora % está fuera del horario de atención. La primera cita es a las 08:00 y la última a las 17:30.',
      to_char(p_hora, 'HH24:MI');
  end if;

  if extract(minute from p_hora) not in (0, 30) or extract(second from p_hora) <> 0 then
    raise exception 'La hora % no es válida. Las citas duran 30 minutos y empiezan en punto o a la media hora, por ejemplo 10:00 o 10:30.',
      to_char(p_hora, 'HH24:MI');
  end if;

  -- Candado del horario. Si dos personas piden la misma fecha y hora en el mismo
  -- instante, la segunda espera aquí hasta que la primera termine; después
  -- busca veterinario y ya ve la cita de la primera.
  --   pg_advisory_xact_lock(a, b) toma un candado identificado por dos números
  --   y lo suelta solo, cuando termina la transacción (commit o rollback).
  -- Los dos números son la fecha y la hora: 2026-12-15 a las 10:30 es (20261215, 1030).
  -- Solo esperan las solicitudes del mismo horario; las demás no se estorban.
  perform pg_advisory_xact_lock(
    to_char(p_fecha, 'YYYYMMDD')::integer,
    to_char(p_hora, 'HH24MI')::integer);

  -- La mascota no puede tener ya una cita vigente en ese mismo horario. Se
  -- revisa después del candado: si la misma solicitud llega dos veces a la vez,
  -- la segunda espera y aquí ya ve la cita de la primera.
  if exists (
    select 1
    from citas c
    where c.id_mascota = p_id_mascota
      and c.fecha = p_fecha
      and c.hora = p_hora
      and c.estado <> 'cancelada'
  ) then
    raise exception 'La mascota % ya tiene una cita el % a las %.',
      p_id_mascota, to_char(p_fecha, 'YYYY-MM-DD'), to_char(p_hora, 'HH24:MI');
  end if;

  -- Primer veterinario activo, del menor id al mayor, sin cita vigente en ese horario.
  select v.id, v.nombre
  into v_veterinario_id, v_veterinario_nombre
  from veterinarios v
  where v.activo
    and not exists (
      select 1
      from citas c
      where c.veterinario_id = v.id
        and c.fecha = p_fecha
        and c.hora = p_hora
        and c.estado <> 'cancelada'
    )
  order by v.id
  limit 1;

  if v_veterinario_id is null then
    raise exception 'No hay veterinario disponible el % a las %. Consulte la disponibilidad y elija otro horario.',
      to_char(p_fecha, 'YYYY-MM-DD'), to_char(p_hora, 'HH24:MI');
  end if;

  -- El candado garantiza que el veterinario elegido sigue libre al guardar.
  -- Los índices citas_sin_doble_reserva y citas_una_por_mascota_y_horario quedan
  -- como segunda protección, para las citas que alguien inserte directamente en
  -- la tabla sin pasar por esta función.
  insert into citas (id_mascota, veterinario_id, fecha, hora, motivo, canal)
  values (p_id_mascota, v_veterinario_id, p_fecha, p_hora, p_motivo, p_canal)
  returning citas.id_cita into v_id_cita;

  return query select v_id_cita, v_veterinario_nombre;
end;
$$;

-- Cancela una cita programada. Devuelve la cita y el horario que quedó libre.
-- La fila no se borra: cambia a estado «cancelada», deja de contar para el
-- índice citas_sin_doble_reserva y el horario se puede volver a reservar.
-- Ejemplo: select * from cancelar_cita('C-0001');
create function cancelar_cita(p_id_cita text)
returns table (id_cita text, fecha date, hora time)
language plpgsql
as $$
declare
  v_estado text;
  v_fecha  date;
  v_hora   time;
begin
  -- «for update» reserva la fila de la cita hasta que termine la transacción.
  -- Si otra conexión está cambiando esa misma cita (por ejemplo, el personal la
  -- marca como atendida, o llega otra cancelación), esta consulta espera a que
  -- termine y lee el estado definitivo. Sin eso, podría leer «programada» y
  -- cancelar una cita que en ese instante dejó de estarlo.
  select c.estado, c.fecha, c.hora
  into v_estado, v_fecha, v_hora
  from citas c
  where c.id_cita = p_id_cita
  for update;

  -- «found» es falso cuando la consulta anterior no encontró ninguna fila.
  if not found then
    raise exception 'La cita % no existe.', p_id_cita;
  end if;

  if v_estado = 'cancelada' then
    raise exception 'La cita % ya estaba cancelada.', p_id_cita;
  end if;

  if v_estado = 'atendida' then
    raise exception 'La cita % ya fue atendida y no se puede cancelar.', p_id_cita;
  end if;

  if v_estado = 'no_asistio' then
    raise exception 'La cita % quedó como inasistencia y no se puede cancelar.', p_id_cita;
  end if;

  -- Aquí solo llega una cita en estado «programada».
  update citas c
  set estado = 'cancelada'
  where c.id_cita = p_id_cita;

  return query select p_id_cita, v_fecha, v_hora;
end;
$$;

-- =============================================================================
-- 6. Vista de próximas dosis
-- =============================================================================

-- Una fila por mascota y por cada vacuna del plan de su especie.
-- La fecha se calcula aquí, con SQL, y no se le pide al modelo de lenguaje.
--
-- Reglas del cálculo, leídas de plan_vacunacion:
--   sin dosis                          nacimiento + edad_inicio_dias
--                                      (vacía si el plan no fija edad de inicio)
--   esquema inicial sin terminar       última dosis + intervalo_inicial_dias
--   esquema inicial completo           última dosis + refuerzo_meses
--
-- Con el plan del caso eso significa:
--   perro, múltiple, 0 dosis           nacimiento + 42 días
--   perro, múltiple, 1 o 2 dosis       última dosis + 21 días
--   perro, múltiple, 3 dosis o más     última dosis + 1 año
--   rabia o triple felina con dosis    última dosis + 1 año
--   rabia o triple felina sin dosis    sin fecha
--
-- Estado: sin_registro si no hay fecha, vencida si la fecha ya pasó, al_dia en
-- los demás casos (incluido cuando la dosis toca hoy).
--
-- security_invoker = true: la vista lee las tablas con los permisos de quien
-- la consulta. Sin esa opción las leería con los permisos de su dueño, se
-- saltaría RLS y dejaría los datos a la vista en la API de Supabase.
create view v_proximas_dosis
with (security_invoker = true)
as
with dosis as (
  -- Cuántas dosis tiene cada mascota de cada vacuna y cuándo fue la última.
  select va.id_mascota,
         va.vacuna,
         count(*)                 as dosis_aplicadas,
         max(va.fecha_aplicacion) as fecha_ultima_dosis
  from vacunas_aplicadas va
  group by va.id_mascota, va.vacuna
),
calculo as (
  select m.id_mascota,
         p.vacuna,
         coalesce(d.dosis_aplicadas, 0)::integer as dosis_aplicadas,
         d.fecha_ultima_dosis,
         case
           -- Sin dosis. fecha + número suma días; si edad_inicio_dias está
           -- vacía, el resultado también queda vacío.
           when d.dosis_aplicadas is null
             then m.fecha_nacimiento + p.edad_inicio_dias
           -- Faltan dosis del esquema inicial.
           when d.dosis_aplicadas < p.dosis_iniciales
             then d.fecha_ultima_dosis + p.intervalo_inicial_dias
           -- Esquema inicial completo: refuerzo. Sumar meses conserva el día
           -- del mes, así «1 año después» es la misma fecha del año siguiente.
           else (d.fecha_ultima_dosis + make_interval(months => p.refuerzo_meses))::date
         end as proxima_dosis
  from mascotas m
  join plan_vacunacion p on p.especie = m.especie
  -- left join: la vacuna aparece aunque la mascota no tenga ninguna dosis.
  left join dosis d on d.id_mascota = m.id_mascota and d.vacuna = p.vacuna
)
select c.id_mascota,
       c.vacuna,
       c.dosis_aplicadas,
       c.fecha_ultima_dosis,
       c.proxima_dosis,
       case
         when c.proxima_dosis is null then 'sin_registro'
         when c.proxima_dosis < hoy() then 'vencida'
         else 'al_dia'
       end as estado
from calculo c;

-- =============================================================================
-- 7. Funciones para el agente de Telegram
-- =============================================================================
--
-- El agente recibe la fecha, la hora y el nombre de la mascota como texto, tal
-- como los entendió el modelo de lenguaje. Estas funciones nunca lanzan un
-- error por ese texto: devuelven el resultado como dato, para que el agente
-- pueda leer por qué no se agendó y decírselo a la persona.

-- Convierte un texto en fecha. Devuelve vacío si no es una fecha real con el
-- formato AAAA-MM-DD.
--   fecha_valida('2027-02-15') devuelve 2027-02-15
--   fecha_valida('2027-02-30') devuelve vacío: el 30 de febrero no existe
create function fecha_valida(p_texto text)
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
create function hora_valida(p_texto text)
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
create function agendar_cita_de_solicitud(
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
