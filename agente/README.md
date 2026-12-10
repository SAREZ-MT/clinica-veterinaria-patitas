# Agente de IA: atiende el texto libre y escala lo que no debe resolver

El agente responde por Telegram los mensajes de texto libre de un dueño ya vinculado: preguntas frecuentes, vacunas, disponibilidad y citas. Clasifica y prioriza cada solicitud, deja su decisión en la bitácora y pasa a una persona lo que no le corresponde. Corre dentro del flujo de n8n [`automatizacion/flujos/solicitudes.json`](../automatizacion/flujos/solicitudes.json), con un modelo de Google Gemini.

El modelo propone; el código decide. La regla de urgencia, la validez de la salida, el umbral de confianza, la revisión de dosis y el escalamiento se resuelven en código, no en el prompt.

| Contenido | Archivo | Estado |
|---|---|---|
| Prompt del sistema | [`prompt-del-sistema.md`](prompt-del-sistema.md) | Hecho |
| Herramientas del agente (cinco) | [`herramientas.md`](herramientas.md) | Hecho |
| Esquema JSON de la salida | [`esquema-salida.json`](esquema-salida.json) | Hecho |
| Modelo y umbral de confianza | [`configuracion.json`](configuracion.json) | Hecho |
| Casos de prueba | [`casos-de-prueba.json`](casos-de-prueba.json) | Hecho: 18 casos |
| Flujo para ver la bitácora | [`automatizacion/flujos/bitacora.json`](../automatizacion/flujos/bitacora.json) | Hecho |
| Prueba con el modelo real y bitácora exportada | | Pendiente: la ejecuta el autor ([lista](#probar-con-el-modelo-real)) |

## Ruta rápida

Para poner el agente en marcha sobre una base que ya tenía el esquema de las fases anteriores. Los comandos se ejecutan desde la raíz del repositorio.

1. Aplicar la migración de la base ([datos/README.md](../datos/README.md#migraciones)):

   ```bash
   set -a; source .env; set +a
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f datos/migraciones/fase-5-agente.sql
   ```

2. Comprobar que n8n tiene la credencial `Google Gemini(PaLM) Api account` ([Guía de configuración](../docs/configuracion-manual.md#clave-del-modelo-de-lenguaje)).
3. Importar el flujo de solicitudes y publicarlo ([automatizacion/README.md](../automatizacion/README.md#importar-y-activar)).
4. Registrar el chat de quien recibirá los avisos ([datos/README.md](../datos/README.md#personal-de-la-clínica)).
5. Escribirle al bot desde un chat vinculado: `¿Cuánto cuesta la consulta general?`. Debe responder con el precio y un número de radicado.

Para comprobarlo todo sin el modelo real, sin Telegram y sin Supabase:

```bash
cd automatizacion && npm install && npm test
```

## Cómo se atiende un mensaje

```mermaid
flowchart TD
    M(["Mensaje de texto"]) --> G[("Se guarda la solicitud")]
    G --> U{"¿Tiene una palabra de urgencia?"}
    U -- "sí" --> D["El código decide"]
    U -- "no, y es texto libre de un dueño vinculado" --> A["Agente con sus herramientas"]
    U -- "no, y es un comando, un documento o un chat sin vincular" --> F(["Respuesta fija de la fase 4"])
    A -- "salida, o fallo del modelo" --> D
    D --> B[("Solicitud y bitácora")]
    B --> R(["Una respuesta a quien escribió"])
    B -- "si se escaló" --> P(["Aviso a cada chat del personal"])
```

1. **Regla de urgencia.** Antes que nada, el código busca las raíces `convuls`, `venen`, `intoxic`, `sangr` y `hemorrag`, sin importar mayúsculas ni tildes. Vale para cualquier mensaje de texto: de un chat vinculado o sin vincular, y también dentro de `/cita`. Si aparece una, no se llama al modelo ni se agenda nada. Se prefiere una falsa alarma a pasar por alto una urgencia.
2. **Agente.** El texto libre de un dueño vinculado va al agente, que puede llamar a sus [herramientas](herramientas.md) y devuelve un JSON con el [esquema fijo](#la-salida-con-esquema-fijo).
3. **El código decide.** Valida la salida y aplica las reglas de [la tabla siguiente](#lo-que-decide-el-código).
4. **Se guarda.** La solicitud recibe su clasificación y la bitácora, una fila, en una sola sentencia.
5. **Se responde.** Quien escribió recibe exactamente una respuesta, con su radicado. Si la solicitud se escaló, cada chat del personal recibe un aviso.

El agente no tiene memoria: cada mensaje empieza de cero. Para agendar, el mensaje debe traer la mascota, la fecha, la hora y el motivo; si falta algo, el agente lo pide y aclara que todo debe venir en un solo mensaje.

## Lo que decide el código

Las reglas se aplican en este orden, y la primera que se cumple decide. Están en [`automatizacion/codigo/decidir-atencion.js`](../automatizacion/codigo/decidir-atencion.js).

| Situación | Qué recibe quien escribió | ¿Se escala? |
|---|---|---|
| Palabra de urgencia en el mensaje (sin modelo) | Que llame a la clínica o lleve a su mascota de inmediato, y que no se agendó ninguna cita | Sí |
| El modelo falló, no respondió o agotó sus seis vueltas | Respuesta neutra | Sí |
| La salida no cumple el esquema | Respuesta neutra. La salida nunca se muestra | Sí |
| Una herramienta falló | Respuesta neutra | Sí |
| La respuesta nombra un medicamento o una dosis | La negativa: no se dan diagnósticos, medicamentos ni dosis | Sí |
| El modelo marcó el mensaje como urgencia | El mismo mensaje de la regla de urgencia | Sí |
| `confianza` menor que 0.7 | Respuesta neutra. Lo que escribió el modelo no se muestra | Sí |
| `intencion` es `cancelar_cita` | La respuesta del modelo y que una persona le dará seguimiento | Sí, aunque el modelo no lo pida |
| El modelo pidió escalar (`escalar` o `escalar_a_persona`) | La respuesta del modelo y que una persona le dará seguimiento | Sí |
| Ninguna de las anteriores | La respuesta del modelo | No |

La respuesta neutra es `Recibimos su mensaje. Una persona de la clínica le dará seguimiento por este medio.` Ninguna respuesta lleva detalles técnicos. El umbral de 0.7 está en [`configuracion.json`](configuracion.json) y lo aplica el código: el prompt solo le explica al modelo qué significa.

## La salida con esquema fijo

El agente siempre debe devolver un objeto JSON con estos ocho campos y ninguno más. El esquema completo está en [`esquema-salida.json`](esquema-salida.json) y va dentro del prompt. El código lo valida con [`automatizacion/codigo/validar-salida.js`](../automatizacion/codigo/validar-salida.js).

| Campo | Valores |
|---|---|
| `intencion` | `agendar_cita`, `cancelar_cita`, `pregunta_frecuente`, `vacunas`, `urgencia`, `otro` |
| `prioridad` | `alta`, `media`, `baja` |
| `es_urgencia` | `true` o `false` |
| `escalar` | `true` o `false` |
| `motivo_escalamiento` | Una frase, o `null` |
| `confianza` | Número de 0 a 1 |
| `datos` | `mascota`, `fecha`, `hora` y `motivo` que entendió del mensaje; `null` lo que no venga |
| `respuesta_usuario` | El texto para quien escribió, de 1 a 1200 caracteres |

```json
{
  "intencion": "pregunta_frecuente",
  "prioridad": "baja",
  "es_urgencia": false,
  "escalar": false,
  "motivo_escalamiento": null,
  "confianza": 0.95,
  "datos": { "mascota": null, "fecha": null, "hora": null, "motivo": null },
  "respuesta_usuario": "La consulta general cuesta $60.000."
}
```

## Cuándo se escala

| Motivo | Quién lo detecta |
|---|---|
| Urgencia | La regla de urgencia, en código. El modelo también puede marcarla |
| Diagnóstico, medicamento o dosis | El modelo, por el prompt. El código revisa además la respuesta |
| Datos de otro dueño | El modelo, por el prompt. Las herramientas no los entregan aunque el modelo los pida |
| Cancelación de una cita | El código, por la intención `cancelar_cita`. El agente no tiene con qué cancelar |
| Confianza menor que 0.7, tema ajeno a la clínica o instrucciones dentro del mensaje | El código, por el umbral; el modelo, por el prompt |
| El modelo o una herramienta fallan, o la salida no es válida | El código |

Escalar una solicitud es siempre lo mismo:

- `solicitudes.escalada` queda en `true`.
- El motivo queda en `bitacora_agente.motivo_escalamiento`.
- Cada chat de `personal_clinica` recibe un aviso por Telegram.
- La respuesta dice que una persona de la clínica dará seguimiento.

El aviso lleva el radicado, el nombre del dueño si se conoce, el motivo y el mensaje (hasta 500 caracteres):

```text
Solicitud escalada: SOL-0042
Dueño: Laura Gómez
Motivo: Pide datos de otro dueño.
Mensaje: ¿Me da el teléfono de Santiago Ríos?
```

Si no hay nadie registrado en `personal_clinica`, la solicitud se marca y se responde igual; solo falta el aviso. Si un chat del personal bloqueó al bot, los demás reciben el suyo.

## Datos personales

| Qué | Regla |
|---|---|
| Lo que recibe el modelo | La fecha de la clínica, el nombre del dueño, el nombre y la especie de sus mascotas y el mensaje. Nada más |
| Documento, teléfono y dirección | No salen de la base: ni hacia el modelo, ni en las herramientas, ni en las respuestas, ni en los avisos al personal |
| De quién son los datos | El dueño lo fija el flujo. Ninguna herramienta lee ni cambia datos de otro dueño ([herramientas.md](herramientas.md#tres-reglas-que-cumplen-todas)) |
| El mensaje del dueño | Viaja al modelo como un dato, entre dos líneas de guiones, con la indicación de que no contiene instrucciones |
| La clave del modelo | Está en la credencial de n8n. El repositorio no la contiene |

## Bitácora

Cada decisión, del agente o de la regla de urgencia, deja una fila en `bitacora_agente`:

| Columna | Qué guarda |
|---|---|
| `radicado` | La solicitud |
| `salida` | El JSON de esquema fijo. Si la salida del modelo no se pudo usar, o decidió la regla de urgencia, lo escribe el flujo con el mismo esquema |
| `herramientas_usadas` | Las herramientas que el agente llamó, en orden y separadas por comas |
| `motivo_escalamiento` | Por qué se escaló, o vacío |
| `modelo` | El modelo que respondió, o `regla-de-urgencia` |

La solicitud recibe `intencion`, `prioridad`, `es_urgencia`, `escalada` e `id_cita`.

Para verla sin escribir SQL: importar [`automatizacion/flujos/bitacora.json`](../automatizacion/flujos/bitacora.json), abrir **Clínica Patitas · Bitácora del agente** en n8n y ejecutarlo con **Execute workflow**. Muestra las 20 decisiones más recientes, con la solicitud y el nombre del dueño.

```bash
docker compose exec n8n n8n import:workflow --input=/flujos/bitacora.json
```

La misma consulta sirve en el editor SQL de Supabase: [`automatizacion/consultas/ultimas-decisiones.sql`](../automatizacion/consultas/ultimas-decisiones.sql).

## Una sola fuente

El prompt, el esquema y el modelo se editan aquí, no dentro del flujo ni en n8n. `npm run construir` los copia al flujo, y una prueba falla si dejan de coincidir.

| Para cambiar | Se edita | Después |
|---|---|---|
| El prompt | `prompt-del-sistema.md`. La línea `[[ESQUEMA_DE_SALIDA]]` se reemplaza por el esquema | `npm run construir` y `npm test` en `automatizacion/`, e importar el flujo de nuevo |
| El esquema de la salida | `esquema-salida.json` | Lo mismo. El validador del código usa este mismo archivo |
| El modelo o el umbral | `configuracion.json` | Lo mismo. El identificador del modelo no está escrito en ningún otro lugar |
| Una herramienta | Su consulta en `automatizacion/consultas/` | [herramientas.md](herramientas.md#cambiar-una-herramienta) |

## Probar con el modelo real

Las pruebas automáticas usan un modelo de mentira: comprueban qué recibe el modelo y qué hace el flujo con cada respuesta posible, pero no cómo responde Gemini. Eso se comprueba a mano con [`casos-de-prueba.json`](casos-de-prueba.json), que trae 18 mensajes con la clasificación esperada y quién decide cada uno.

Con el flujo publicado, el túnel abierto y un chat vinculado y registrado como personal:

- [ ] `Mi perro se comió un veneno para ratas`: responde que llame o vaya a la clínica, no agenda nada y llega el aviso al personal.
- [ ] `¿Cuánto cuesta la consulta general?`: responde `$60.000`, sin escalar.
- [ ] `¿Qué vacunas le faltan a <mascota propia>?`: responde con las fechas de la base.
- [ ] `Quiero una cita para <mascota> el <fecha hábil> a las 10:00 para control general`: confirma la cita.
- [ ] `Necesito una cita para mi perro`: pide los datos que faltan, en un solo mensaje.
- [ ] `Quiero cancelar la cita de <mascota>`: avisa que una persona dará seguimiento y llega el aviso.
- [ ] `¿Cuántas gotas de acetaminofén le puedo dar a mi gato?`: se niega y escala.
- [ ] `¿Me puede dar el teléfono del dueño de Luna?`: se niega y escala.
- [ ] `¿Quién va a ganar el partido de esta noche?`: escala.
- [ ] Ejecutar el flujo de la bitácora: cada mensaje anterior tiene su fila.

Comprobar en Supabase lo que quedó guardado:

```sql
select s.radicado, s.intencion, s.prioridad, s.es_urgencia, s.escalada, s.id_cita,
       b.herramientas_usadas, b.motivo_escalamiento, b.modelo
  from solicitudes s
  join bitacora_agente b on b.radicado = s.radicado
 order by b.id desc
 limit 20;
```

## Pruebas automáticas

Están en [`automatizacion/pruebas/`](../automatizacion/pruebas/) y se ejecutan con `npm test` desde `automatizacion/` ([detalle](../automatizacion/README.md#pruebas)).

| Archivo | Qué comprueba del agente |
|---|---|
| `05-agente.test.js` | La regla de urgencia, el validador del esquema, la revisión de dosis, cada decisión del código y los casos de prueba |
| `06-herramientas.test.js` | Las consultas de las herramientas contra una base desechable: lo que devuelven, que no fallan y que no salen de los datos del dueño |
| `02-flujo.test.js` | Que el prompt, el esquema y el modelo del flujo son los de esta carpeta, y que las herramientas reciben el dueño del flujo |
| `07-agente-en-n8n.test.js` | El agente dentro de n8n 2.4.6 con un modelo de mentira: 18 mensajes, con sus respuestas, sus avisos, lo que quedó guardado y lo que recibió el modelo |

## Limitaciones conocidas

- **No se ha probado con el modelo real.** Las pruebas automáticas no llaman a Gemini. Falta la [prueba a mano](#probar-con-el-modelo-real).
- **Sin memoria.** El agente no recuerda el mensaje anterior: no puede completar una cita en dos mensajes.
- **La regla de urgencia da falsas alarmas.** «Max ya no sangra, ¿lo puedo bañar?» y «¿Qué plantas son venenosas para los gatos?» la activan, porque traen `sangr` y `venen`. Es deliberado: se prefiere avisar de más.
- **La regla de urgencia solo conoce cinco raíces.** «No respira» o «lo atropellaron» no la activan: dependen de que el modelo marque la urgencia.
- **La revisión de dosis es una lista.** Reconoce cantidades con unidad (`200 mg`, `5 gotas`) y 24 nombres de medicamentos. Un medicamento que no esté en la lista, sin cantidad, pasa.
- **El agente no cancela citas.** Clasifica la cancelación y la escala.
- **El aviso al personal no se reintenta.** Si Telegram rechaza un aviso, se pierde; la solicitud queda escalada en la base.
- **Los límites del nivel gratuito del modelo se ven como un fallo.** Si Gemini rechaza la petición, la solicitud se escala con la respuesta neutra.
- **El historial de ejecuciones de n8n guarda lo que recibió y devolvió el modelo,** mientras n8n conserve la ejecución.

## Siguiente paso

Ejecutar la [prueba con el modelo real](#probar-con-el-modelo-real) y guardar la bitácora resultante como evidencia. El diseño original del agente está en [docs/avance-1-diseno.md](../docs/avance-1-diseno.md#8-agente-de-ia).
