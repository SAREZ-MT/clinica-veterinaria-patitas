// Consultas a la base de la clínica. Todas llevan parámetros ($1, $2...): ningún
// dato que escribe el usuario se pega dentro del SQL.
//
// Las fechas y las horas salen ya como texto (AAAA-MM-DD y HH:MM): así no
// dependen de la zona horaria del equipo donde corre el servidor.

// Solo viajan los cuatro últimos dígitos del teléfono: el número completo no sale de la base.
const TELEFONO_FINAL = `(select case when length(digitos) > 4 then right(digitos, 4) end
            from regexp_replace(coalesce(d.telefono, ''), '[^0-9]', '', 'g') as digitos)`;

// Citas que la mascota tiene por delante, en una sola línea: «C-0012 (2026-12-21 10:00), ...».
// Con ellas el personal conoce el identificador que pide cancelar_cita.
const CITAS_PROGRAMADAS = `(select string_agg(
                   c.id_cita || ' (' || to_char(c.fecha, 'YYYY-MM-DD') || ' ' || to_char(c.hora, 'HH24:MI') || ')',
                   ', ' order by c.fecha, c.hora)
            from citas c
           where c.id_mascota = m.id_mascota and c.estado = 'programada' and c.fecha >= hoy())`;

// Ficha de una mascota con el nombre de su dueño. No incluye documento ni dirección.
const FICHA = `
  select m.id_mascota, m.nombre, m.especie, m.raza,
         to_char(m.fecha_nacimiento, 'YYYY-MM-DD') as fecha_nacimiento,
         d.nombre as dueno,
         ${TELEFONO_FINAL} as telefono_final,
         ${CITAS_PROGRAMADAS} as citas_programadas
    from mascotas m
    join duenos d on d.id = m.dueno_id`;

// Una dosis de la vista de próximas dosis, con la mascota y su dueño.
// «dias» es la distancia entre hoy y la fecha de la dosis, hacia adelante o hacia atrás.
const DOSIS = `
  select p.id_mascota, m.nombre, m.especie, p.vacuna,
         to_char(p.proxima_dosis, 'YYYY-MM-DD') as fecha,
         abs(p.proxima_dosis - hoy()) as dias,
         d.nombre as dueno,
         ${TELEFONO_FINAL} as telefono_final
    from v_proximas_dosis p
    join mascotas m on m.id_mascota = p.id_mascota
    join duenos d on d.id = m.dueno_id`;

/** Cuántas mascotas muestra una búsqueda como máximo. */
export const LIMITE_DE_BUSQUEDA = 20;

/** Fecha de hoy en la clínica (hora de Cali), como AAAA-MM-DD. */
export async function fechaDeHoy(base) {
  const [fila] = await base.filas("select to_char(hoy(), 'YYYY-MM-DD') as hoy");
  return fila.hoy;
}

/**
 * Mascotas cuyo nombre contiene el término o cuyo dueño tiene ese documento.
 * Trae una más que el límite, para saber si quedaron coincidencias por fuera.
 */
export function buscarMascotas(base, termino) {
  // «%» y «_» son comodines de LIKE: se escapan para que se busquen como texto.
  const patron = `%${termino.replace(/[\\%_]/g, "\\$&")}%`;
  return base.filas(
    `${FICHA}
      where m.nombre ilike $1 or d.documento = $2
      order by m.nombre, m.id_mascota
      limit $3`,
    [patron, termino, LIMITE_DE_BUSQUEDA + 1],
  );
}

export function mascotaPorIdentificador(base, idMascota) {
  return base.filas(`${FICHA} where m.id_mascota = $1`, [idMascota]);
}

export function mascotasPorNombre(base, nombre) {
  return base.filas(`${FICHA} where lower(m.nombre) = lower($1) order by m.id_mascota`, [nombre]);
}

/** Qué fecha es hoy, si la fecha consultada ya pasó y qué día de la semana es (1 lunes, 7 domingo). */
export async function situacionDeLaFecha(base, fecha) {
  const [fila] = await base.filas(
    `select to_char(hoy(), 'YYYY-MM-DD') as hoy,
            $1::date < hoy() as ya_paso,
            extract(isodow from $1::date)::int as dia_de_la_semana`,
    [fecha],
  );
  return fila;
}

/** Horarios con algún veterinario libre, según la función disponibilidad() de la base. */
export function horariosLibres(base, fecha) {
  return base.filas(
    `select to_char(hora, 'HH24:MI') as hora, cupos_libres::int as cupos
       from disponibilidad($1::date)
      order by 1`,
    [fecha],
  );
}

/**
 * Reserva la cita con la función agendar_cita() de la base, que aplica todas las
 * reglas y asigna el veterinario. Si una regla no se cumple, la base lanza el error.
 */
export async function agendarCita(base, { idMascota, fecha, hora, motivo }) {
  const [cita] = await base.filas(
    `select id_cita, veterinario, extract(isodow from $2::date)::int as dia_de_la_semana
       from agendar_cita($1, $2::date, $3::time, $4, 'mcp')`,
    [idMascota, fecha, hora, motivo],
  );
  return cita;
}

/** Cancela la cita con la función cancelar_cita() de la base y devuelve el horario que liberó. */
export async function cancelarCita(base, idCita) {
  const [cita] = await base.filas(
    `select id_cita, to_char(fecha, 'YYYY-MM-DD') as fecha, to_char(hora, 'HH24:MI') as hora,
            extract(isodow from fecha)::int as dia_de_la_semana
       from cancelar_cita($1)`,
    [idCita],
  );
  return cita;
}

export function dosisAplicadas(base, idMascota) {
  return base.filas(
    `select vacuna, dosis, to_char(fecha_aplicacion, 'YYYY-MM-DD') as fecha
       from vacunas_aplicadas
      where id_mascota = $1
      order by fecha_aplicacion, vacuna, dosis`,
    [idMascota],
  );
}

/** Próxima dosis de cada vacuna del plan de la mascota, según la vista de la base. */
export function proximasDosisDe(base, idMascota) {
  return base.filas(
    `select vacuna, to_char(proxima_dosis, 'YYYY-MM-DD') as proxima_dosis, estado
       from v_proximas_dosis
      where id_mascota = $1
      order by vacuna`,
    [idMascota],
  );
}

/** Dosis que tocan entre hoy y dentro de tantos días. */
export function dosisProximas(base, dias) {
  return base.filas(
    `${DOSIS}
      where p.proxima_dosis between hoy() and hoy() + $1::int
      order by p.proxima_dosis, m.nombre, p.vacuna`,
    [dias],
  );
}

/** Dosis vencidas. Con mes (AAAA-MM), solo las que tocaban en ese mes. */
export function dosisVencidas(base, mes) {
  return base.filas(
    `${DOSIS}
      where p.estado = 'vencida'
        and ($1::text is null or to_char(p.proxima_dosis, 'YYYY-MM') = $1)
      order by p.proxima_dosis, m.nombre, p.vacuna`,
    [mes ?? null],
  );
}
