-- =============================================================================
-- Funciones de apoyo para las pruebas.
--
-- No hacen parte del sistema: viven en el esquema «pruebas» de la base
-- desechable que crea ejecutar.sh y nunca se cargan en Supabase.
--
-- Cada comprobación que pasa deja un aviso «ok: ...»; la que no pasa lanza un
-- error «FALLO: ...», y con eso psql se detiene y el archivo queda como fallido.
-- =============================================================================

create schema pruebas;

-- Comprueba que el valor obtenido sea igual al esperado.
-- «is distinct from» trata dos nulos como iguales, a diferencia de «<>».
create function pruebas.igual(p_obtenido anyelement, p_esperado anyelement, p_descripcion text)
returns void
language plpgsql
as $$
begin
  if p_obtenido is distinct from p_esperado then
    raise exception 'FALLO: %. Se esperaba «%» y se obtuvo «%».', p_descripcion, p_esperado, p_obtenido;
  end if;
  raise notice 'ok: %', p_descripcion;
end;
$$;

-- Comprueba que una condición se cumpla.
create function pruebas.cierto(p_condicion boolean, p_descripcion text)
returns void
language plpgsql
as $$
begin
  if p_condicion is not true then
    raise exception 'FALLO: %.', p_descripcion;
  end if;
  raise notice 'ok: %', p_descripcion;
end;
$$;

-- Ejecuta una sentencia que DEBE ser rechazada y comprueba el motivo:
-- el mensaje de error tiene que contener p_fragmento.
-- Lo que la sentencia alcance a escribir se deshace solo: un bloque
-- begin/exception de PL/pgSQL revierte sus cambios cuando atrapa un error.
create function pruebas.debe_fallar(p_sentencia text, p_fragmento text, p_descripcion text)
returns void
language plpgsql
as $$
declare
  v_error text;
begin
  begin
    execute p_sentencia;
  exception when others then
    v_error := sqlerrm;
  end;

  if v_error is null then
    raise exception 'FALLO: %. La sentencia debía ser rechazada y fue aceptada.', p_descripcion;
  end if;
  if position(p_fragmento in v_error) = 0 then
    raise exception 'FALLO: %. Se esperaba un error que dijera «%» y el error fue «%».',
      p_descripcion, p_fragmento, v_error;
  end if;
  raise notice 'ok: %', p_descripcion;
end;
$$;

-- Un lunes a 9 semanas de hoy: está en el futuro, no es domingo y queda lejos
-- de las citas de los datos de prueba, que llegan a 2 semanas.
-- isodow numera los días de lunes (1) a domingo (7): al restarle a hoy los
-- días que han pasado desde el lunes se llega al lunes de esta semana.
create function pruebas.lunes_futuro()
returns date
language sql
stable
as $$
  select hoy() - (extract(isodow from hoy())::integer - 1) + 7 * 9;
$$;

-- Fija el reloj de la clínica en un momento dado, para que una prueba dé el
-- mismo resultado a cualquier hora del día en que se ejecute.
-- Reemplaza ahora() por una versión que devuelve siempre ese momento; hoy()
-- la sigue, porque se calcula a partir de ahora(). El cambio ocurre dentro de
-- la transacción de la prueba: el rollback del final devuelve la función original.
create function pruebas.fijar_reloj(p_momento timestamp)
returns void
language plpgsql
as $$
begin
  execute format(
    'create or replace function public.ahora(p_instante timestamptz default now())
     returns timestamp language sql stable as %L',
    format('select timestamp %L', p_momento));
end;
$$;

-- Espera hasta que alguna conexión quede detenida esperando un candado
-- (granted = false en pg_locks). No se confía en una pausa fija: si en 10
-- segundos nadie queda esperando, la prueba falla.
create function pruebas.esperar_sesion_en_espera(p_descripcion text)
returns void
language plpgsql
as $$
declare
  v_limite timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while not exists (select 1 from pg_locks where not granted) loop
    if clock_timestamp() > v_limite then
      raise exception 'FALLO: %.', p_descripcion;
    end if;
    perform pg_sleep(0.05);
  end loop;
  raise notice 'ok: %', p_descripcion;
end;
$$;

-- Crea un dueño y una mascota para usar dentro de una prueba.
create function pruebas.crear_mascota(p_id_mascota text, p_especie text, p_fecha_nacimiento date)
returns void
language plpgsql
as $$
declare
  v_dueno_id bigint;
begin
  insert into duenos (documento, nombre)
  values ('PRUEBA-' || p_id_mascota, 'Dueño de prueba ' || p_id_mascota)
  returning id into v_dueno_id;

  insert into mascotas (id_mascota, dueno_id, nombre, especie, fecha_nacimiento)
  values (p_id_mascota, v_dueno_id, 'Mascota ' || p_id_mascota, p_especie, p_fecha_nacimiento);
end;
$$;

-- Deja exactamente 2 veterinarios activos, creados para la prueba.
-- Así las pruebas de citas no dependen de la agenda de los datos de prueba.
create function pruebas.usar_dos_veterinarios()
returns void
language plpgsql
as $$
begin
  update veterinarios set activo = false;
  insert into veterinarios (nombre) values ('Veterinaria Uno'), ('Veterinario Dos');
end;
$$;
