-- =============================================================================
-- Clínica veterinaria · Consultas de los indicadores
--
-- Los cuatro indicadores del caso, cada uno en una consulta:
--   1. Citas por semana
--   2. Porcentaje de inasistencia
--   3. Vacunas al día frente a vencidas
--   4. Recordatorios enviados
--
-- Solo leen: no crean tablas, vistas ni funciones, y sirven sobre el esquema
-- de datos/esquema.sql tal como está. Se pueden ejecutar tal cual, en el editor
-- de SQL de Supabase o con psql:
--   psql "$DATABASE_URL" -f datos/indicadores.sql
--
-- Este archivo es la única fuente de las cuatro consultas. De aquí las copia
-- automatizacion/construir.js al flujo de n8n que arma el reporte
-- (automatizacion/flujos/indicadores.json), y de aquí las leen las pruebas.
-- Por eso cada consulta cumple tres reglas:
--   - Lleva encima una línea de comentario con su nombre, que es como se la
--     busca: la segunda línea de cada encabezado de abajo.
--   - Termina en punto y coma, y no hay otro punto y coma en el archivo, ni
--     siquiera dentro de un comentario.
--   - No recibe parámetros.
--
-- Una semana se nombra por su lunes. Los resultados son solo conteos: ninguna
-- consulta devuelve nombres, documentos, teléfonos ni direcciones.
-- La fórmula de cada indicador y un conteo hecho a mano están en datos/README.md.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Citas por semana
-- nombre: citas_por_semana
--
-- Citas no canceladas, agrupadas por semana. Una semana sin citas no aparece.
-- date_trunc('week', ...) devuelve el lunes de la semana de cada fecha.
-- -----------------------------------------------------------------------------
select to_char(date_trunc('week', c.fecha::timestamp), 'YYYY-MM-DD') as semana,
       count(*)::integer as citas
  from citas c
 where c.estado <> 'cancelada'
 group by date_trunc('week', c.fecha::timestamp)
 order by date_trunc('week', c.fecha::timestamp);

-- -----------------------------------------------------------------------------
-- 2. Porcentaje de inasistencia
-- nombre: porcentaje_de_inasistencia
--
-- no_asistio ÷ (atendida + no_asistio) × 100, con un decimal. Las citas
-- programadas y las canceladas no cuentan: todavía no se sabe si el dueño
-- asistirá, o avisó que no iba.
-- nullif evita dividir por cero: sin citas atendidas ni inasistencias el
-- porcentaje queda vacío, y el reporte escribe «sin datos».
-- Devuelve siempre una fila.
-- -----------------------------------------------------------------------------
select count(*) filter (where c.estado = 'atendida')::integer   as atendidas,
       count(*) filter (where c.estado = 'no_asistio')::integer as no_asistio,
       round(100.0 * count(*) filter (where c.estado = 'no_asistio')
             / nullif(count(*) filter (where c.estado in ('atendida', 'no_asistio')), 0), 1) as porcentaje_inasistencia
  from citas c;

-- -----------------------------------------------------------------------------
-- 3. Vacunas al día frente a vencidas
-- nombre: vacunas_al_dia_y_vencidas
--
-- Mascotas sin ninguna vacuna vencida frente a mascotas con al menos una.
-- El estado de cada vacuna lo calcula la vista v_proximas_dosis con el plan de
-- vacunación y la fecha de la clínica. Una vacuna sin registro no es una
-- vacuna vencida: la mascota que solo tiene vacunas al día o sin registro
-- cuenta en la primera columna.
-- Devuelve siempre una fila.
-- -----------------------------------------------------------------------------
select count(*) filter (where not m.con_vencida)::integer as al_dia,
       count(*) filter (where m.con_vencida)::integer     as con_vencidas
  from (select p.id_mascota,
               bool_or(p.estado = 'vencida') as con_vencida
          from v_proximas_dosis p
         group by p.id_mascota) m;

-- -----------------------------------------------------------------------------
-- 4. Recordatorios enviados
-- nombre: recordatorios_enviados
--
-- Conteo por semana y por tipo: cita_24h (aviso de cita) y vacuna_7d (aviso de
-- vacuna). Solo cuentan los que ya se enviaron. Un recordatorio registrado que
-- Telegram todavía no ha aceptado tiene enviado_en vacío y queda fuera.
-- ahora(r.enviado_en) expresa el instante del envío como fecha y hora de la
-- clínica: así la semana es la de Cali y no la del servidor.
-- -----------------------------------------------------------------------------
select to_char(date_trunc('week', ahora(r.enviado_en)), 'YYYY-MM-DD') as semana,
       r.tipo,
       count(*)::integer as enviados
  from recordatorios r
 where r.enviado_en is not null
 group by date_trunc('week', ahora(r.enviado_en)), r.tipo
 order by date_trunc('week', ahora(r.enviado_en)), r.tipo;
