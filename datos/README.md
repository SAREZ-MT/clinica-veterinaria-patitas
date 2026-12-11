# Base de datos de la clínica

Base de datos compartida por n8n y por el servidor MCP. Es PostgreSQL 15: se prueba en una base local desechable y se carga en Supabase.

Todos los datos son ficticios (Ley 1581 de 2012): los nombres, documentos, teléfonos y direcciones son inventados.

| Archivo | Qué es |
|---|---|
| [`esquema.sql`](esquema.sql) | Hora de la clínica, tablas, reglas de integridad, plan de vacunación, funciones y vista |
| [`datos-de-prueba.sql`](datos-de-prueba.sql) | 2 veterinarios, 30 dueños, 36 mascotas, 98 dosis, 39 citas y 8 preguntas frecuentes |
| [`indicadores.sql`](indicadores.sql) | Las cuatro consultas de los indicadores del caso. Solo leen ([fórmulas y conteo a mano](#indicadores)) |
| [`preparar-demostracion.sql`](preparar-demostracion.sql) | Deja los datos listos para mostrar los recordatorios en vivo: pone el refuerzo de rabia de Max (M-006) exactamente a 7 días y borra los recordatorios de su dueña, la de la demostración. Se ejecuta en el editor de SQL de Supabase antes de la [sustentación](../docs/guia-de-sustentacion.md#antes-de-empezar) y se puede repetir |
| [`migraciones/fase-5-agente.sql`](migraciones/fase-5-agente.sql) | Lo que la fase 5 añade a una base que ya tenía el esquema, como la de Supabase ([cómo se aplica](#migraciones)) |
| [`migraciones/fase-5-agente-deshacer.sql`](migraciones/fase-5-agente-deshacer.sql) | Devuelve la base a como estaba antes de esa migración |
| [`pruebas/ejecutar.sh`](pruebas/ejecutar.sh) | Ejecuta todas las pruebas en una base desechable |
| `pruebas/NN-nombre.sql` | Una prueba por cada grupo de reglas |
| [`pruebas/utilidades.sql`](pruebas/utilidades.sql) | Funciones de apoyo de las pruebas; no se cargan en Supabase |

El diseño está en [docs/avance-1-diseno.md](../docs/avance-1-diseno.md#6-modelo-de-datos) y describe lo mismo que hay aquí. Este documento lo detalla.

Las consultas de los indicadores están en [`indicadores.sql`](#indicadores); la página que las muestra la arma un flujo de n8n ([automatizacion/README.md](../automatizacion/README.md#la-página-de-indicadores)).

## Tablas

Todas las tablas tienen `creado_en`, que guarda la fecha y hora en que se insertó la fila.

| Tabla | Para qué sirve |
|---|---|
| `duenos` | Persona responsable de la mascota |
| `mascotas` | Ficha de cada mascota |
| `veterinarios` | Los veterinarios de la clínica |
| `citas` | Citas de 30 minutos, con su estado |
| `plan_vacunacion` | El plan de vacunación del caso, guardado como datos |
| `vacunas_aplicadas` | Historial: una fila por cada dosis aplicada |
| `solicitudes` | Cada mensaje recibido, con su radicado y su clasificación |
| `bitacora_agente` | Qué decidió el agente en cada solicitud y por qué |
| `recordatorios` | Avisos de cita y de vacuna |
| `preguntas_frecuentes` | Respuestas fijas sobre horarios, precios y cirugía |
| `personal_clinica` | Chats de Telegram del personal que recibe el aviso de una solicitud escalada ([cómo se registra](#personal-de-la-clínica)) |

### Columnas que no se explican solas

**`duenos`**

| Columna | Significado |
|---|---|
| `documento` | Único. Es el criterio para buscar a un dueño; no se muestra en las respuestas |
| `telefono`, `direccion` | Datos sensibles. Ninguna función ni vista de este esquema los devuelve |
| `telegram_chat_id` | Chat de Telegram del dueño. Único. Queda vacío hasta que el dueño le escribe al bot |

**`mascotas`**

| Columna | Significado |
|---|---|
| `id_mascota` | Identificador con formato `M-001`. Ver [Identificadores](#identificadores) |
| `especie` | `perro` o `gato` |
| `fecha_nacimiento` | Obligatoria: de ella sale la fecha de la primera vacuna del cachorro |

**`veterinarios`**

| Columna | Significado |
|---|---|
| `activo` | Solo los veterinarios activos reciben citas y cuentan como cupo |

**`citas`**

| Columna | Significado |
|---|---|
| `id_cita` | Identificador con formato `C-0001` |
| `veterinario_id` | Veterinario que atiende. Lo asigna `agendar_cita` |
| `hora` | Hora de inicio. La cita dura 30 minutos |
| `estado` | `programada`, `atendida`, `no_asistio` o `cancelada`. Empieza en `programada` |
| `canal` | Por dónde se pidió: `telegram`, `formulario` o `mcp` (el personal, desde Claude Desktop) |

**`plan_vacunacion`**

| Columna | Significado |
|---|---|
| `especie`, `vacuna` | Juntas forman la clave: una fila por vacuna de cada especie |
| `dosis_iniciales` | Cuántas dosis tiene el esquema inicial |
| `intervalo_inicial_dias` | Días entre las dosis iniciales. Vacío cuando es una sola |
| `edad_inicio_dias` | Edad a la que se aplica la primera dosis. Vacío cuando el caso no la fija |
| `refuerzo_meses` | Cada cuántos meses se refuerza al terminar el esquema inicial |

Las cuatro filas del plan las inserta `esquema.sql`:

| especie | vacuna | dosis_iniciales | intervalo_inicial_dias | edad_inicio_dias | refuerzo_meses |
|---|---|---|---|---|---|
| perro | `multiple` | 3 | 21 | 42 | 12 |
| perro | `rabia` | 1 | | | 12 |
| gato | `triple_felina` | 1 | | | 12 |
| gato | `rabia` | 1 | | | 12 |

**`vacunas_aplicadas`**

| Columna | Significado |
|---|---|
| `vacuna` | El mismo nombre que en el plan: `multiple`, `rabia` o `triple_felina`, sin tildes ni espacios. Una dosis con otro nombre no entra en el cálculo |
| `dosis` | Número de la dosis: 1, 2, 3... |

**`solicitudes`**

| Columna | Significado |
|---|---|
| `radicado` | Identificador con formato `SOL-0001` |
| `dueno_id` | Vacío cuando quien escribe todavía no está registrado |
| `canal` | `telegram` o `formulario` |
| `intencion` | `agendar_cita`, `cancelar_cita`, `pregunta_frecuente`, `vacunas`, `urgencia` u `otro`. Vacía hasta que el agente clasifica |
| `prioridad` | `alta`, `media` o `baja` |
| `es_urgencia` | Verdadero cuando el mensaje activó la ruta de urgencia |
| `escalada` | Verdadero cuando la solicitud se pasó a una persona |
| `id_cita` | La cita que generó la solicitud, si generó alguna |

**`bitacora_agente`**

| Columna | Significado |
|---|---|
| `radicado` | La solicitud a la que pertenece la decisión |
| `salida` | El JSON de esquema fijo que devolvió el agente. Si su salida no se pudo usar, o decidió la regla de urgencia, lo escribe el flujo con el mismo esquema |
| `herramientas_usadas` | Herramientas que el agente llamó para responder, separadas por comas |
| `motivo_escalamiento` | Por qué pasó la solicitud a una persona, si lo hizo |
| `modelo` | Modelo de lenguaje que respondió, o `regla-de-urgencia` cuando decidió la regla sin llamar a un modelo |

**`recordatorios`**

| Columna | Significado |
|---|---|
| `tipo` | `cita_24h` (aviso un día antes de la cita) o `vacuna_7d` (aviso 7 días antes de la dosis) |
| `id_cita` | Obligatoria en los avisos de cita |
| `id_mascota`, `vacuna`, `fecha_objetivo` | Obligatorias en los avisos de vacuna. `fecha_objetivo` es la fecha de la dosis que se avisa |
| `enviado_en` | Cuándo se envió. Vacío mientras no se haya enviado |

**`preguntas_frecuentes`**

| Columna | Significado |
|---|---|
| `tema` | Los datos de prueba usan `horarios`, `precios` y `cirugia` |

**`personal_clinica`**

| Columna | Significado |
|---|---|
| `nombre` | Nombre de la persona, para saber de quién es el chat |
| `telegram_chat_id` | Chat de Telegram que recibe los avisos. Único: un chat se registra una sola vez |

## Identificadores

Tres tablas tienen un identificador con formato, que genera la base de datos:

| Tabla | Columna | Formato |
|---|---|---|
| `mascotas` | `id_mascota` | `M-001` |
| `citas` | `id_cita` | `C-0001` |
| `solicitudes` | `radicado` | `SOL-0001` |

- Si la fila se inserta sin identificador, la base asigna el siguiente.
- Si la fila trae su identificador, se conserva. Así entran las mascotas de los datos de prueba, que traen el suyo (`M-001` a `M-036`).
- Quien inserte filas con identificador propio debe adelantar el contador, como hace la última sentencia de `datos-de-prueba.sql`. Si no, la siguiente fila sin identificador recibiría uno que ya existe.
- Cuando el número supera el ancho del formato se deja completo: después de `M-999` sigue `M-1000`.

## Hora de la clínica

La clínica está en Cali y Supabase trabaja en UTC, cinco horas adelante. Entre las 7:00 p. m. y la medianoche de Cali, para el servidor ya es el día siguiente. Por eso ninguna regla usa la fecha ni la hora del servidor: «hoy» y «ahora» salen siempre de dos funciones.

| Función | Devuelve |
|---|---|
| `ahora()` | La fecha y la hora de este momento en Cali (`America/Bogota`) |
| `hoy()` | La fecha de hoy en Cali. Es la parte de fecha de `ahora()` |

El resultado no depende de la zona horaria del servidor ni de la de la conexión.

```sql
select ahora(), hoy();

-- Con un instante conocido: a las 00:30 UTC del 10 de diciembre, en Cali todavía es 9 de diciembre.
select ahora(timestamptz '2026-12-10 00:30:00+00');   -- 2026-12-09 19:30:00
```

- Las funciones, la vista y los datos de prueba usan `hoy()` y `ahora()`. Una consulta nueva (de n8n, del servidor MCP o de los indicadores) debe usarlas también, en lugar de la fecha del servidor.
- `creado_en` sigue siendo `timestamptz`: guarda el instante exacto. Para verlo en hora de Cali se usa `ahora(creado_en)`.

## Reglas de integridad

Las reglas viven en la base de datos. Así n8n y el servidor MCP no pueden saltárselas ni tener versiones distintas.

| Regla | Cómo se garantiza | Nombre en el esquema |
|---|---|---|
| No se reserva dos veces el mismo horario | Índice único sobre veterinario, fecha y hora, que no cuenta las citas canceladas | `citas_sin_doble_reserva` |
| Una mascota no tiene dos citas vigentes en la misma fecha y hora | Índice único sobre mascota, fecha y hora, que no cuenta las citas canceladas. `agendar_cita` lo comprueba antes y responde con un mensaje claro | `citas_una_por_mascota_y_horario` |
| Cancelar una cita libera el horario | La cita pasa a `cancelada` y sale de los dos índices únicos | `citas_sin_doble_reserva`, `citas_una_por_mascota_y_horario` |
| Solo se cancela una cita programada, aunque dos conexiones la cambien a la vez | `cancelar_cita` reserva la fila con `for update` antes de leer su estado | función `cancelar_cita` |
| Las citas van de 8:00 a 17:30 | `CHECK` sobre la hora | `citas_horario_de_atencion` |
| Las citas empiezan en punto o a la media hora | `CHECK` sobre los minutos | `citas_bloque_de_30_minutos` |
| No hay citas los domingos | `CHECK` sobre la fecha | `citas_sin_domingos` |
| Con 2 veterinarios caben 2 citas por horario | `agendar_cita` asigna el primer veterinario libre y rechaza si no hay | función `agendar_cita` |
| No se agenda un momento que ya pasó | `agendar_cita` compara la fecha y la hora con `hoy()` y `ahora()`; `disponibilidad` no ofrece esos horarios | funciones `agendar_cita` y `disponibilidad` |
| Dos solicitudes simultáneas del mismo horario no chocan | `agendar_cita` toma un candado por fecha y hora antes de buscar veterinario | función `agendar_cita` |
| Un recordatorio no se repite | Clave única por cita y tipo, y por mascota, vacuna, fecha objetivo y tipo | `recordatorios_uno_por_cita`, `recordatorios_uno_por_dosis` |
| Cada recordatorio trae los datos que lo identifican | `CHECK` según el tipo | `recordatorios_cita_con_su_cita`, `recordatorios_vacuna_con_sus_datos` |
| Solo valores permitidos | `CHECK` con la lista de especies, estados, canales, intenciones, prioridades y tipos | restricciones terminadas en `_valida` o `_valido` |
| Una mascota tiene dueño; una cita, mascota y veterinario | Claves foráneas | |

La regla de los datos del recordatorio existe porque, para una clave única, dos valores vacíos nunca son iguales. Sin ella se podrían guardar dos avisos de cita sin cita, y la regla de no repetir no los detectaría.

La regla de una cita por mascota y horario existe porque, con dos veterinarios, repetir la misma solicitud ocuparía los dos cupos del horario: la segunda quedaría con el otro veterinario.

La regla del momento que ya pasó vive solo en las funciones. Como `CHECK` de la tabla no serviría: impediría guardar el historial de citas de días anteriores.

## Funciones

`disponibilidad`, `agendar_cita` y `cancelar_cita` son la única vía prevista para consultar cupos, agendar y cancelar. Cuando una regla no se cumple, lanzan un error con un mensaje en español que se puede mostrar tal cual.

Las fechas de los ejemplos son de diciembre de 2026. Al probarlos hay que usar una fecha de hoy en adelante que no sea domingo.

### `disponibilidad(p_fecha date)`

Devuelve una fila por cada horario de 30 minutos que todavía tiene un veterinario libre, con el número de cupos.

- Un horario lleno no aparece.
- Si la fecha es hoy, solo aparecen los horarios posteriores a la hora actual de Cali.
- Un domingo o una fecha que ya pasó no devuelven filas.

```sql
select * from disponibilidad(date '2026-12-21');
```

```text
   hora   | cupos_libres
----------+--------------
 08:00:00 |            2
 08:30:00 |            2
 09:00:00 |            2
 ...
```

### `agendar_cita(p_id_mascota text, p_fecha date, p_hora time, p_motivo text, p_canal text)`

Agenda una cita con el primer veterinario activo que esté libre, empezando por el de menor `id`. Devuelve el identificador de la cita y el nombre del veterinario.

```sql
select * from agendar_cita('M-001', date '2026-12-21', time '10:00', 'Control general', 'telegram');
```

```text
 id_cita |    veterinario
---------+--------------------
 C-0040  | Dra. Lucía Benítez
```

Las validaciones se hacen en este orden:

| Situación | Mensaje |
|---|---|
| La mascota no existe | `La mascota M-999 no existe.` |
| La fecha es anterior a hoy | `La fecha 2026-12-09 ya pasó. Elija una fecha de hoy en adelante.` |
| La fecha es hoy y la hora no es posterior a la actual | `La hora 10:00 de hoy ya pasó. Elija una hora posterior u otra fecha.` |
| La fecha es domingo | `El 2026-12-27 es domingo y la clínica no atiende. Elija un día de lunes a sábado.` |
| La hora está fuera del horario | `La hora 18:00 está fuera del horario de atención. La primera cita es a las 08:00 y la última a las 17:30.` |
| La hora no es en punto ni a la media | `La hora 10:15 no es válida. Las citas duran 30 minutos y empiezan en punto o a la media hora, por ejemplo 10:00 o 10:30.` |
| La mascota ya tiene una cita vigente en ese horario | `La mascota M-001 ya tiene una cita el 2026-12-21 a las 10:00.` |
| Los dos veterinarios están ocupados | `No hay veterinario disponible el 2026-12-21 a las 10:00. Consulte la disponibilidad y elija otro horario.` |

Una solicitud rechazada no guarda nada.

«Hoy» y «la hora actual» son los de Cali. Una cita para hoy a las 10:30 se puede pedir hasta las 10:29; a las 10:30 en punto ya no.

**Solicitudes simultáneas.** Antes de buscar veterinario, la función toma un candado para esa fecha y hora, con `pg_advisory_xact_lock`. Si dos personas piden el mismo horario en el mismo instante:

1. La primera toma el candado y sigue.
2. La segunda espera a que la primera termine.
3. Al continuar, la segunda ya ve la cita de la primera: recibe al otro veterinario o, si no queda ninguno, el mensaje de que no hay veterinario disponible. Si las dos solicitudes eran de la misma mascota, recibe el mensaje de que ya tiene una cita.

El candado se suelta solo cuando termina la transacción, y solo hace esperar a quienes piden ese mismo horario. Los índices `citas_sin_doble_reserva` y `citas_una_por_mascota_y_horario` quedan como segunda protección, para las citas que se inserten directamente en la tabla.

### `cancelar_cita(p_id_cita text)`

Cancela una cita que está `programada`. Devuelve la cita y el horario que quedó libre. La fila no se borra: cambia de estado, y por eso queda en el historial.

```sql
select * from cancelar_cita('C-0040');
```

```text
 id_cita |   fecha    |   hora
---------+------------+----------
 C-0040  | 2026-12-21 | 10:00:00
```

| Situación | Mensaje |
|---|---|
| La cita no existe | `La cita C-9999 no existe.` |
| Ya estaba cancelada | `La cita C-0040 ya estaba cancelada.` |
| Ya fue atendida | `La cita C-0001 ya fue atendida y no se puede cancelar.` |
| Quedó como inasistencia | `La cita C-0003 quedó como inasistencia y no se puede cancelar.` |

**Cambios simultáneos.** La función lee la cita con `for update`, que reserva esa fila hasta que termina la transacción. Si otra conexión está cambiando la misma cita en ese instante (el personal la marca como atendida, o llega otra cancelación), la función espera a que termine y decide con el estado definitivo. Así una cita que acaba de ser atendida no termina cancelada, y de dos cancelaciones simultáneas solo la primera tiene éxito.

### `formato_id(p_prefijo text, p_numero bigint, p_ancho integer)`

Función interna que arma los identificadores: `formato_id('M-', 7, 3)` devuelve `M-007`.

### Funciones para el agente

El agente de Telegram ([agente/README.md](../agente/README.md)) escribe la mascota, la fecha y la hora como texto, y ese texto puede no ser válido. Estas tres funciones reciben texto y nunca lanzan un error por lo que traiga: responden con un dato que el agente puede leer.

| Función | Devuelve |
|---|---|
| `fecha_valida(p_texto text)` | La fecha, si el texto es exactamente `AAAA-MM-DD` y el día existe. Si no, vacío: tampoco vale una fecha real escrita de otra forma (`20270118`, `18/01/2027`, `tomorrow`) |
| `hora_valida(p_texto text)` | La hora, si el texto es `HH:MM` o `H:MM` y esa hora existe: `09:30` y `9:30` valen igual. Si no, vacío: no vale `9.30`, `10:30:15` ni `25:00` |
| `agendar_cita_de_solicitud(p_radicado, p_mascota, p_fecha, p_hora, p_motivo)` | Una fila con `agendada`, `mensaje`, `id_cita` y `veterinario` |

`agendar_cita_de_solicitud` es la única vía por la que el agente agenda:

- **El dueño sale de la solicitud.** Lee `dueno_id` de la solicitud del radicado y busca la mascota solo entre las de ese dueño, por nombre (sin importar mayúsculas ni tildes) o por identificador. El agente no puede elegir otro dueño.
- **Agenda con `agendar_cita(..., 'telegram')`.** Las reglas de la clínica no se repiten: si `agendar_cita` rechaza la cita, su mensaje vuelve en `mensaje`, con `agendada = false`.
- **Anota la cita en la solicitud en la misma sentencia.** La cita y `solicitudes.id_cita` quedan las dos, o ninguna.
- **Una solicitud, una cita.** Si la solicitud ya tiene cita, no agenda otra.

```sql
select * from agendar_cita_de_solicitud('SOL-0042', 'Max', '2026-12-21', '10:00', 'Control general');
```

```text
 agendada |    mensaje     | id_cita |    veterinario
----------+----------------+---------+--------------------
 t        | Cita agendada. | C-0041  | Dra. Lucía Benítez
```

Además de los mensajes de `agendar_cita`, puede responder con estos, siempre con `agendada = false`:

| Situación | Mensaje |
|---|---|
| La solicitud no existe o no tiene dueño | `La solicitud no es de un dueño identificado: no se puede agendar.` |
| La solicitud ya tiene una cita | `Esta solicitud ya tiene agendada la cita C-0041. No se agenda otra con el mismo mensaje.` |
| La mascota no es del dueño de la solicitud | `Quien escribe no tiene una mascota con ese nombre. Sus mascotas son: Canela, Max.` |
| El dueño tiene dos mascotas con ese nombre | `Quien escribe tiene más de una mascota con ese nombre. Indique cuál: ...` |
| La fecha no se puede leer | `La fecha no es válida. Debe ser una fecha real con el formato AAAA-MM-DD.` |
| La hora no se puede leer | `La hora no es válida. Debe tener el formato HH:MM, por ejemplo 10:30.` |
| No hay motivo | `Falta el motivo de la cita.` |

## Vista `v_proximas_dosis`

Una fila por mascota y por cada vacuna del plan de su especie: dos filas por mascota. La fecha la calcula SQL, no el modelo de lenguaje.

| Columna | Significado |
|---|---|
| `id_mascota` | La mascota |
| `vacuna` | Vacuna del plan de su especie |
| `dosis_aplicadas` | Cuántas dosis de esa vacuna tiene registradas |
| `fecha_ultima_dosis` | Fecha de la más reciente. Vacía si no tiene ninguna |
| `proxima_dosis` | Fecha en que le toca la siguiente. Vacía si no se puede calcular |
| `estado` | `al_dia`, `vencida` o `sin_registro` |

Cálculo de `proxima_dosis`:

| Situación | Próxima dosis |
|---|---|
| Perro sin ninguna dosis de múltiple | Fecha de nacimiento + 42 días |
| Perro con 1 o 2 dosis de múltiple | Última dosis + 21 días |
| Perro con 3 dosis o más de múltiple | Última dosis + 1 año |
| Rabia o triple felina con dosis previa | Última dosis + 1 año |
| Rabia o triple felina sin dosis previa | Sin fecha |

«Más 1 año» es la misma fecha del año siguiente, no 365 días: una dosis del 1 de junio se refuerza el 1 de junio, también cuando hay un 29 de febrero en medio.

Cálculo de `estado`:

| Estado | Cuándo |
|---|---|
| `sin_registro` | No hay `proxima_dosis`: la vacuna nunca se registró y el caso no dice cuándo empieza |
| `vencida` | `proxima_dosis` es anterior a `hoy()`, la fecha de Cali |
| `al_dia` | `proxima_dosis` es hoy o una fecha futura |

Resultado para la muestra del enunciado, que coincide con el cálculo a mano:

| Mascota | Vacuna | Última dosis | Próxima dosis |
|---|---|---|---|
| M-001 Luna | `multiple` (2 dosis) | 2025-10-12 | 2025-11-02 |
| M-002 Michi | `triple_felina` | 2025-11-20 | 2026-11-20 |
| M-003 Rocky | `rabia` | 2025-12-01 | 2026-12-01 |
| M-004 Nala | `rabia` | 2025-07-15 | 2026-07-15 |
| M-005 Toby | `multiple` (1 dosis) | 2026-10-13 | 2026-11-03 |

Consultas de ejemplo:

```sql
-- Mascotas con una dosis exactamente dentro de 7 días (aviso al dueño)
select id_mascota, vacuna, proxima_dosis
from v_proximas_dosis
where proxima_dosis = hoy() + 7;

-- Vacunas que vencieron este mes
select id_mascota, vacuna, proxima_dosis
from v_proximas_dosis
where estado = 'vencida'
  and proxima_dosis >= date_trunc('month', hoy())::date;
```

## Seguridad

- **Seguridad por filas (RLS).** Está activada en las once tablas y no se creó ninguna política. Sin políticas, los roles de la API de datos de Supabase no ven ni escriben ninguna fila.
- **Conexión de n8n y del servidor MCP.** Usan la conexión del dueño de las tablas, que no está sujeta a RLS. Para ellos nada cambia.
- **La vista no abre un hueco.** Está creada con `security_invoker = true`: lee las tablas con los permisos de quien consulta. Una vista corriente las leería con los permisos de su dueño y se saltaría RLS.
- **Las funciones tampoco.** Se ejecutan con los permisos de quien las llama.

Los cuatro puntos están comprobados en `pruebas/01-esquema.sql` y `pruebas/05-proximas-dosis.sql`, con un rol que no es el dueño de las tablas.

## Personal de la clínica

`personal_clinica` guarda los chats de Telegram que reciben el aviso cuando una solicitud se escala. Empieza vacía: los datos de prueba no registran a nadie. Mientras esté vacía, las solicitudes se escalan igual (quedan con `escalada = true` y su motivo en la bitácora), pero nadie recibe el aviso.

Para registrar a una persona hace falta el número de su chat. La forma más simple es que primero vincule su chat con el bot, enviándole el documento de un dueño de prueba, y después registrar ese chat. Con el dueño de documento `90000006`:

```sql
insert into personal_clinica (nombre, telegram_chat_id)
select d.nombre, d.telegram_chat_id
from duenos d
where d.documento = '90000006'
  and d.telegram_chat_id is not null
on conflict (telegram_chat_id) do nothing;
```

- Si ese dueño todavía no vinculó su chat, la sentencia no registra nada.
- Repetirla no falla ni duplica el registro.
- Con el número del chat a la mano, también sirve un `insert` directo: `insert into personal_clinica (nombre, telegram_chat_id) values ('Recepción', 123456789);`

Para ver quién está registrado y para dejar de avisarle a alguien:

```sql
select nombre, telegram_chat_id, creado_en from personal_clinica order by id;

delete from personal_clinica
where telegram_chat_id = (select d.telegram_chat_id from duenos d where d.documento = '90000006');
```

Borrar el registro no desvincula el chat del dueño: solo deja de recibir avisos. La sentencia de registro, su repetición y el borrado están comprobados en `pruebas/11-personal-clinica.sql`.

## Datos de prueba

`datos-de-prueba.sql` se carga una sola vez, sobre un esquema recién creado. Si la base ya tiene datos, se detiene con un mensaje y no cambia nada.

Incluye las cinco mascotas de la muestra del enunciado con sus valores exactos. La muestra trae una fila por mascota; al cargarla se reparte así:

| Columnas de la muestra | Tabla |
|---|---|
| `id_mascota`, `nombre`, `especie`, `raza`, `fecha_nacimiento` | `mascotas` |
| `dueno`, `telefono` | `duenos` (el documento y la dirección son inventados) |
| `ultima_vacuna`, `fecha_ultima_vacuna` | `vacunas_aplicadas` |

«múltiple dosis 2» se carga como dos dosis de `multiple`: la del enunciado y otra 21 días antes.

Las demás fechas se calculan a partir de `hoy()`, el día de la carga en Cali. Por eso los datos sirven igual cualquier día y a cualquier hora:

| Qué hay siempre | Para qué sirve |
|---|---|
| Al menos una mascota con una dosis exactamente dentro de 7 días (Rocco y Maya) | Aviso de vacuna 7 días antes |
| Al menos 8 mascotas con todas sus vacunas al día | Indicador de vacunas al día |
| Al menos 5 mascotas con una vacuna vencida, sin contar las de la muestra | Indicador y consulta de vacunas vencidas |
| Citas de las últimas 5 semanas completas: atendidas, canceladas y 6 inasistencias | Indicadores de citas e inasistencia |
| Citas programadas para mañana y para la próxima semana | Recordatorio de cita y agenda |
| Preguntas frecuentes de horarios, precios y cirugía | Respuestas del agente |

Si mañana es domingo, las citas de «mañana» quedan para el lunes: la clínica no atiende los domingos.

## Indicadores

`indicadores.sql` trae las cuatro consultas de los indicadores del caso. Es su única fuente: el flujo **Clínica Patitas · Indicadores** de n8n las copia de este archivo y las pruebas las leen de aquí.

Solo leen y solo cuentan. No crean nada en la base, no reciben parámetros y ninguna devuelve nombres, documentos, teléfonos ni direcciones.

| Indicador | Nombre en el archivo | Fórmula | Columnas |
|---|---|---|---|
| 1. Citas por semana | `citas_por_semana` | Citas cuyo estado no es `cancelada`, agrupadas por la semana de su fecha | `semana`, `citas` |
| 2. Porcentaje de inasistencia | `porcentaje_de_inasistencia` | `no_asistio` ÷ (`atendida` + `no_asistio`) × 100, con un decimal | `atendidas`, `no_asistio`, `porcentaje_inasistencia` |
| 3. Vacunas al día frente a vencidas | `vacunas_al_dia_y_vencidas` | Mascotas sin ninguna vacuna vencida frente a mascotas con al menos una, según [`v_proximas_dosis`](#vista-v_proximas_dosis) | `al_dia`, `con_vencidas` |
| 4. Recordatorios enviados | `recordatorios_enviados` | Filas de `recordatorios` con `enviado_en`, agrupadas por la semana del envío y por tipo | `semana`, `tipo`, `enviados` |

Para ejecutarlas, pegar el archivo en el editor de SQL de Supabase o usar `psql "$DATABASE_URL" -f datos/indicadores.sql`. No hace falta cargarlo en la base: no define nada.

Cómo se lee cada resultado:

- **Semana.** Va de lunes a domingo y se nombra por la fecha de su lunes, `AAAA-MM-DD`. Una semana sin filas no aparece.
- **Citas por semana.** Cuenta las citas atendidas, las inasistencias y las programadas, también las de semanas futuras.
- **Porcentaje de inasistencia.** Las citas programadas y las canceladas no entran: todavía no se sabe si el dueño asistió, o ya no aplica. Si no hay citas atendidas ni inasistencias, el porcentaje queda vacío en lugar de dividir por cero, y la página escribe `sin datos`.
- **Vacunas.** Cada mascota cuenta una sola vez. Una vacuna `sin_registro` no es una vacuna vencida: la mascota que solo tiene vacunas al día o sin registro cuenta como al día. «Vencida» se decide con `hoy()`, la fecha de Cali.
- **Recordatorios enviados.** Un recordatorio registrado que Telegram no ha aceptado no cuenta. La semana es la de la hora de Cali en que se envió, no la del servidor.

### Conteo hecho a mano

Con los datos de prueba recién cargados, las consultas deben dar esto. `pruebas/14-indicadores.sql` lo comprueba.

**1. Citas por semana.** Hay 39 citas y 6 están canceladas: 33.

| Semanas | Citas | Canceladas | Resultado |
|---|---|---|---|
| Cada una de las 5 semanas pasadas | 6 | 1 | 5 por semana, 25 en total |
| La próxima semana | 7 | 1 | 6 |
| Las citas «para mañana» | 2 | 0 | 2 |
| **Total** | **39** | **6** | **33** |

Las 2 citas de mañana caen en esta semana si los datos se cargaron de lunes a viernes. Si se cargaron un sábado o un domingo, mañana ya es de la próxima semana, que pasa a tener 8.

**2. Porcentaje de inasistencia.** Las citas atendidas y las inasistencias están en las 5 semanas pasadas:

| | Semana −5 | Semana −4 | Semana −3 | Semana −2 | Semana −1 | Total |
|---|---|---|---|---|---|---|
| Atendidas | 4 | 4 | 4 | 3 | 4 | 19 |
| Inasistencias | 1 | 1 | 1 | 2 | 1 | 6 |

6 ÷ (19 + 6) × 100 = **24,0 %**.

**3. Vacunas al día frente a vencidas.** Son 36 mascotas:

| Grupo | Mascotas | Con alguna vencida | Sin ninguna vencida |
|---|---|---|---|
| La muestra del enunciado, con fechas fijas que ya pasaron | M-001 a M-005 | 5 | |
| Al día en todo | M-006 a M-017 | | 12 |
| Con una dosis dentro de 7 días | M-018 a M-020 | | 3 |
| Con alguna vacuna vencida | M-021 a M-028 | 8 | |
| Casos variados, con dosis futuras o vacunas sin registro | M-029 a M-036 | | 8 |
| **Total** | **36** | **13** | **23** |

**4. Recordatorios enviados.** Los datos de prueba no traen ninguno: la consulta no devuelve filas hasta que un flujo de recordatorios envía el primero. La prueba inserta seis para comprobar el conteo:

| Tipo | Enviado (hora de Cali) | Semana |
|---|---|---|
| `cita_24h` | Lunes 2026-11-30, 10:00 | 2026-11-30 |
| `cita_24h` | Miércoles 2026-12-02, 09:00 | 2026-11-30 |
| `vacuna_7d` | Jueves 2026-12-03, 08:00 | 2026-11-30 |
| `vacuna_7d` | Domingo 2026-12-06, 21:00 (lunes 7 a las 02:00 en UTC) | 2026-11-30 |
| `cita_24h` | Lunes 2026-12-07, 08:00 | 2026-12-07 |
| `cita_24h` | Sin enviar | No cuenta |

Resultado: en la semana `2026-11-30`, 2 de `cita_24h` y 2 de `vacuna_7d`; en la semana `2026-12-07`, 1 de `cita_24h`.

## Pruebas

Solo se necesita Docker, con la imagen `postgres:15-alpine` descargada.

```bash
bash datos/pruebas/ejecutar.sh
```

```text
Iniciando PostgreSQL 15 desechable (clinica-pruebas-12345-1796862195)...
OK      esquema.sql
OK      datos-de-prueba.sql
OK      pruebas/utilidades.sql
OK      01-esquema.sql (35 comprobaciones)
OK      02-agendar-cita.sql (33 comprobaciones)
OK      03-disponibilidad.sql (19 comprobaciones)
OK      04-cancelar-cita.sql (13 comprobaciones)
OK      05-proximas-dosis.sql (26 comprobaciones)
OK      06-recordatorios.sql (6 comprobaciones)
OK      07-datos-de-prueba.sql (22 comprobaciones)
OK      08-hora-de-la-clinica.sql (12 comprobaciones)
OK      09-reservas-simultaneas.sql (10 comprobaciones)
OK      10-cancelaciones-simultaneas.sql (9 comprobaciones)
OK      11-personal-clinica.sql (11 comprobaciones)
OK      12-funciones-del-agente.sql (31 comprobaciones)
OK      13-migracion.sql (8 comprobaciones)
OK      14-indicadores.sql (8 comprobaciones)
Resultado: 14 de 14 archivos de prueba pasaron.
```

Para ver cada comprobación por su nombre:

```bash
DETALLE=1 bash datos/pruebas/ejecutar.sh
```

Qué hace el script:

1. Levanta un PostgreSQL 15 en un contenedor nuevo, sin puerto publicado y sin volumen.
2. Aplica `esquema.sql` y después `datos-de-prueba.sql`.
3. Copia `migraciones/` e `indicadores.sql` dentro del contenedor, para las pruebas que los leen.
4. Ejecuta cada archivo de prueba, en orden.
5. Borra el contenedor al terminar, también cuando algo falla.

Termina con código 0 si todo pasó y con 1 si algo falló. Las pruebas nunca tocan Supabase ni el contenedor de n8n.

| Archivo | Qué comprueba |
|---|---|
| `01-esquema.sql` | Las once tablas, sus claves, las listas de valores, los identificadores y RLS |
| `02-agendar-cita.sql` | Horario, bloques de 30 minutos, domingos, índice único y `agendar_cita` con todos sus rechazos, incluido el de un momento que ya pasó |
| `03-disponibilidad.sql` | Los 20 horarios del día, cómo bajan los cupos y que no se ofrecen fechas ni horas que ya pasaron |
| `04-cancelar-cita.sql` | `cancelar_cita`, sus rechazos y que el horario se puede reservar de nuevo |
| `05-proximas-dosis.sql` | El plan, cada regla del cálculo, los tres estados y las cinco fechas de la muestra |
| `06-recordatorios.sql` | Que un recordatorio no se repite |
| `07-datos-de-prueba.sql` | Las propiedades de los datos de prueba |
| `08-hora-de-la-clinica.sql` | Que `hoy()`, `ahora()` y el estado de las vacunas no cambian con la zona horaria de la conexión |
| `09-reservas-simultaneas.sql` | Dos conexiones que piden el mismo horario a la vez: la segunda espera y recibe al otro veterinario |
| `10-cancelaciones-simultaneas.sql` | Dos conexiones que cambian la misma cita a la vez: `cancelar_cita` decide con el estado definitivo |
| `11-personal-clinica.sql` | La tabla del personal: chat único, RLS sin políticas y la sentencia de registro de este documento |
| `12-funciones-del-agente.sql` | `fecha_valida`, `hora_valida` y `agendar_cita_de_solicitud`: el formato exacto de la fecha, la cita válida, cada rechazo como dato, la mascota de otro dueño y el texto que intenta cambiar la consulta |
| `13-migracion.sql` | Que la migración de la fase 5 deja la misma estructura que `esquema.sql`, que se puede repetir sin perder datos y que se puede deshacer |
| `14-indicadores.sql` | Las cuatro consultas de `indicadores.sql`, leídas del archivo: cada una da lo mismo que el [conteo hecho a mano](#conteo-hecho-a-mano), y el porcentaje queda vacío cuando no hay con qué calcularlo |

Los archivos 01 a 08, 11, 12 y 14 trabajan dentro de una transacción que se deshace al final, así que una prueba no afecta a la siguiente. Una prueba que espera un rechazo comprueba que la sentencia falle y que falle por el motivo esperado.

Tres casos necesitan algo más:

- **Pruebas que dependen de la hora.** Para que den lo mismo a cualquier hora del día, fijan el reloj con `pruebas.fijar_reloj`, que reemplaza `ahora()` por una versión que devuelve siempre el mismo momento. El cambio se deshace con la transacción.
- **`13-migracion.sql`.** Los archivos de `migraciones/` abren y cierran su propia transacción, así que la prueba no va dentro de una. Deja la base como la encontró: compara la estructura (columnas, restricciones, índices, RLS, funciones y vistas) antes y después. Por eso la prueba de los indicadores, que va después, encuentra los mismos datos.
- **`09-reservas-simultaneas.sql`.** Abre dos conexiones más con `dblink`, una extensión incluida en PostgreSQL que se instala solo en la base de pruebas. No usa una pausa fija: consulta `pg_locks` hasta ver que la segunda conexión está esperando el candado. Como cada conexión debe confirmar sus cambios para que las otras los vean, no va dentro de una transacción; al final borra las citas que creó.

## Cargar en Supabase

Requisitos: el proyecto de Supabase creado y `DATABASE_URL` en `.env`, como indica [docs/configuracion-manual.md](../docs/configuracion-manual.md#supabase).

Desde la raíz del repositorio:

```bash
# 1. Dejar DATABASE_URL disponible en la terminal, sin mostrarla en pantalla
set -a; source .env; set +a

# 2. Crear el esquema (una sola vez, sobre la base vacía)
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f datos/esquema.sql

# 3. Cargar los datos de prueba (una sola vez)
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f datos/datos-de-prueba.sql

# 4. Comprobar: debe responder 36
psql "$DATABASE_URL" -c "select count(*) as mascotas from mascotas;"
```

`ON_ERROR_STOP=1` hace que `psql` se detenga en el primer error. Cada archivo va dentro de una transacción, así que un error no deja nada a medias.

Si `psql` no está instalado, se puede usar el de la imagen de Docker. El archivo entra por la entrada estándar:

```bash
docker run --rm -i postgres:15-alpine psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f - < datos/esquema.sql
docker run --rm -i postgres:15-alpine psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f - < datos/datos-de-prueba.sql
```

Los dos archivos se aplican una sola vez. Al repetirlos se detienen sin cambiar nada: el esquema, con un error de objeto ya existente; los datos, con el mensaje «La base ya tiene datos».

## Migraciones

Una base que ya tenía el esquema antes de la fase 5, como la de Supabase, no puede volver a aplicar `esquema.sql`. Lo que falta se añade con la migración. Una base nueva no la necesita: `esquema.sql` ya lo trae.

```bash
set -a; source .env; set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f datos/migraciones/fase-5-agente.sql

# Comprobar: debe responder 0 la primera vez, sin error
psql "$DATABASE_URL" -c "select count(*) as personal from personal_clinica;"
```

| Qué añade | Detalle |
|---|---|
| Tabla `personal_clinica` | Con RLS activada y sin políticas, como las demás |
| Funciones `fecha_valida`, `hora_valida` y `agendar_cita_de_solicitud` | Las mismas definiciones de `esquema.sql` |

- **Se puede repetir.** La tabla solo se crea si no existe y conserva sus filas; las funciones se vuelven a definir iguales. No modifica ni borra ningún dato.
- **Va dentro de una transacción.** Si algo falla, no queda nada a medias.
- **Después de aplicarla,** registrar al personal que recibirá los avisos ([Personal de la clínica](#personal-de-la-clínica)).

Para deshacerla:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f datos/migraciones/fase-5-agente-deshacer.sql
```

Borra las tres funciones y la tabla `personal_clinica` con los chats registrados. Las solicitudes, la bitácora y las citas se conservan. El flujo de Telegram de la fase 5 deja de funcionar hasta que la migración se aplique otra vez.

## Limitaciones conocidas

- **Canal no válido.** Si `agendar_cita` recibe un canal que no está en la lista, la cita no se guarda, pero el rechazo llega con el mensaje de la restricción `citas_canal_valido` y no con uno en español. El canal no lo escribe la persona: lo fija cada pieza (n8n envía `telegram`; el servidor MCP, `mcp`).
- **Datos vacíos.** Si `agendar_cita` recibe la fecha o la hora vacías, la cita no se guarda, pero el rechazo llega con el mensaje de la restricción de la tabla y no con uno en español. Quien llama a la función debe comprobar antes que tiene los dos datos. `agendar_cita_de_solicitud` lo hace: responde con su propio mensaje antes de llamar a `agendar_cita`.
- **El personal se registra a mano.** No hay un comando del bot para registrarse como personal: se hace con la sentencia de [Personal de la clínica](#personal-de-la-clínica). Si alguien del personal bloquea al bot, su aviso se pierde y los demás lo reciben.
- **Historial de vacunas incompleto.** La vista cuenta las dosis por filas, no por el número guardado en `dosis`. El historial se debe registrar completo, una fila por cada dosis aplicada: si de un perro solo se guarda la tercera dosis de la múltiple, la vista la cuenta como una y calcula la siguiente a 21 días.
- **Nombres de vacuna.** `vacunas_aplicadas.vacuna` no se valida contra el plan. Una dosis guardada con otro nombre (por ejemplo `Rabia` o `múltiple`) no entra en el cálculo de la vista.
- **El candado supone el modo de transacción normal de PostgreSQL** (`read committed`), que es el que usan n8n y el servidor MCP si no se cambia. En un modo más estricto, la segunda solicitud no vería la cita de la primera después de esperar, y la rechazaría el índice único con un error de clave duplicada. En ningún caso quedan dos citas en el mismo horario.
- **Los indicadores no rellenan las semanas vacías.** Una semana sin citas, o sin recordatorios enviados, no aparece en el resultado en lugar de aparecer con un cero.
- **Los indicadores no tienen filtro de fechas.** Cuentan todo lo que hay en la base. El porcentaje de inasistencia es el de toda la historia, no el de un mes.
