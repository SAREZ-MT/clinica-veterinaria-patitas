# Túnel hacia n8n

`tunel.sh` abre y cierra el túnel HTTPS con el que Telegram entrega los mensajes del bot al n8n local. Usa un túnel rápido de Cloudflare, que no pide cuenta: guarda la dirección asignada en `WEBHOOK_URL` y reinicia n8n con ella.

Mientras el túnel está abierto queda publicado **todo n8n**, no solo los webhooks. Por eso se abre solo cuando se necesita Telegram y se cierra al terminar. La evaluación está en [Exposición](#exposición-el-túnel-publica-todo-n8n).

| Contenido | Estado |
|---|---|
| Los cuatro arreglos de la revisión (dirección, estado, apagado, versión) | Hechos y con pruebas automáticas |
| Las correcciones de la primera ejecución real (motivo del fallo, cierre del túnel, `estado` sin Docker) | Hechas y con pruebas automáticas |
| Publicar solo las rutas de webhook | Evaluado; no se implementa |
| Comprobación con el túnel abierto | Pendiente: la ejecuta el autor ([lista](#pendiente-con-el-túnel-abierto)) |

## Ruta rápida

Requisitos: Docker en ejecución y el archivo `.env` de la raíz ([guía de configuración](../docs/configuracion-manual.md#variables-de-entorno)). Los comandos se ejecutan desde la raíz del repositorio.

1. Abrir el túnel. Al terminar muestra `Túnel activo: https://….trycloudflare.com`:

   ```bash
   scripts/tunel.sh iniciar
   ```

2. Consultar si sigue abierto:

   ```bash
   scripts/tunel.sh estado
   ```

3. Cerrarlo al terminar:

   ```bash
   scripts/tunel.sh apagar
   ```

## Comandos

| Comando | Qué hace, en orden | Si algo falla |
|---|---|---|
| `iniciar` | Recrea el contenedor del túnel, espera hasta un minuto la dirección asignada, la guarda en `.env` y reinicia n8n | Sin dirección asignada muestra el motivo, detiene y borra el contenedor del túnel y termina con código 1. No toca `.env` ni n8n ([detalle](#cuando-iniciar-no-obtiene-la-dirección)) |
| `apagar` | Guarda la dirección local en `.env`, detiene y borra el contenedor del túnel y reinicia n8n | `.env` ya tiene la dirección local. Se repite el comando |
| `estado` | Pregunta a Docker si el contenedor del túnel corre y lee su dirección | No cambia nada. Si Docker no responde, lo dice y termina con código 1 |

`estado` responde una de cuatro cosas. Las tres primeras terminan con código 0:

| Situación | Respuesta |
|---|---|
| El contenedor corre y anunció su dirección | `Túnel activo: https://….trycloudflare.com` |
| El contenedor corre, pero no ha anunciado dirección | `El contenedor del túnel está corriendo, pero todavía no tiene una dirección asignada.` |
| El contenedor está detenido o no existe | `No hay túnel activo.` |
| Docker no responde | `No se pudo consultar a Docker: no se sabe si hay un túnel activo.`, con código 1 |

### Cuando `iniciar` no obtiene la dirección

`iniciar` espera hasta un minuto. Si la dirección no llega:

1. Muestra los últimos 10 renglones de los registros del túnel: ahí está el motivo.
2. Si entre ellos aparece `status 429`, explica que Cloudflare se negó a crear el túnel por demasiadas solicitudes y pide esperar unos minutos.
3. Detiene y borra el contenedor del túnel, para que no quede un túnel abierto que n8n no esté usando.
4. Termina con código 1. `.env` y n8n quedan como estaban.

En la primera ejecución real, el 2026-12-10, Cloudflare respondió 429 y el script de entonces solo pedía revisar los registros. Con esos mismos registros ahora muestra lo siguiente, entre los avisos de Docker. El primer renglón, el aviso de Cloudflare sobre los túneles sin cuenta, se omite aquí por su longitud:

```text
No se obtuvo la dirección del túnel. Últimos renglones de sus registros:
    tunel-1  | 2026-12-10T21:40:12Z INF Requesting new quick Tunnel on trycloudflare.com...
    tunel-1  | quick tunnel provisioning failed with status 429: [10000] Tunnelstore request failed
Cloudflare se negó a crear el túnel porque recibió demasiadas solicitudes (error 429).
Espere unos minutos y repita: scripts/tunel.sh iniciar
El contenedor del túnel se detuvo y se borró. La dirección guardada y n8n no cambiaron.
```

Si el contenedor no se puede borrar, el script avisa que n8n puede seguir visible desde internet y pide cerrarlo con `scripts/tunel.sh apagar`.

## Exposición: el túnel publica todo n8n

**Conclusión:** no se implementa publicar solo las rutas de webhook. Sin cuenta de Cloudflare y sin otra imagen de contenedor solo quedan dos caminos: un comportamiento de cloudflared que su documentación no respalda, o un filtro de seguridad hecho a mano. Se mantiene el túnel completo, abierto solo mientras se usa Telegram.

Qué queda expuesto: con el túnel abierto, quien conozca la dirección llega al editor y a la API de n8n, protegidos por el inicio de sesión de n8n. Telegram solo necesita `/webhook/…` y, al probar un flujo desde el editor, `/webhook-test/…`.

| Opción | Qué exige | A favor | En contra |
|---|---|---|---|
| 1. Túnel rápido completo, abierto solo cuando se usa (la actual) | Nada nuevo | Es el uso documentado; no añade piezas | El editor y la API quedan publicados mientras está abierto |
| 2. Túnel rápido con reglas por ruta en un archivo de configuración | Ni cuenta ni imagen | En el código de cloudflared 2026.12.0, las reglas del archivo tienen prioridad sobre `--url` | No está documentado: la guía dice que un túnel rápido no necesita archivo de configuración, y `cloudflared tunnel ingress validate` rechaza combinar `--url` con reglas. No se pudo probar sin abrir el túnel, y un filtro sin comprobar aparenta una protección que quizá no existe |
| 3. Túnel administrado localmente, con reglas `ingress` por ruta | Cuenta de Cloudflare y un dominio propio agregado a esa cuenta | Es la forma documentada; además da una dirección fija | Exige cuenta y dominio |
| 4. Proxy inverso (Caddy, Nginx o Traefik) entre el túnel y n8n | Otra imagen de contenedor | El filtro no depende de Cloudflare | Una imagen y una configuración más, y otra pieza que puede fallar en la demostración |
| 5. Filtro propio en Node, dentro de la imagen de n8n | Ni cuenta ni imagen | Sin dependencias nuevas | Código de seguridad hecho a mano, que habría que mantener y probar |
| 6. `--allowed-mail`: código por correo para entrar (cloudflared 2026.9.2 o superior) | Nada nuevo | Protege todo el túnel | No sirve aquí: exige un navegador con una persona, y Telegram es un cliente automático |

**Recomendación:** mantener la opción 1 en este proyecto. Si el túnel tuviera que quedar abierto de forma permanente, corresponde la opción 4, o la 3 si hay dominio. La opción 2 solo se adoptaría después de comprobarla con el túnel abierto: la dirección pública debe responder 404 en `/` y entregar a n8n lo que llegue a `/webhook/…`.

Medidas vigentes:

- n8n escucha solo en `127.0.0.1`. La única entrada pública es el túnel.
- El túnel se abre a mano y `apagar` lo cierra. `estado` dice si sigue abierto.
- n8n exige inicio de sesión. La cuenta debe tener una contraseña larga y que no se use en otro sitio.
- La dirección es aleatoria y cambia en cada arranque. No es una protección: solo acorta el tiempo en que alguien puede encontrarla.

Fuentes, consultadas el 2026-12-10:

- [Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/): qué permite un túnel rápido, `--allowed-mail` y sus límites.
- [Configuration file](https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/configuration-file/): reglas `ingress` con `path`, y la nota sobre los túneles rápidos.
- [Create a locally-managed tunnel](https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/create-local-tunnel/): requisitos de cuenta y dominio.
- Código de cloudflared 2026.12.0: [`ingress/ingress.go`](https://github.com/cloudflare/cloudflared/blob/2026.12.0/ingress/ingress.go) (prioridad de las reglas) y [`ingress_subcommands.go`](https://github.com/cloudflare/cloudflared/blob/2026.12.0/cmd/cloudflared/tunnel/ingress_subcommands.go) (rechazo de `--url` con reglas).
- [Endpoints environment variables](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/endpoints) de n8n: rutas `webhook` y `webhook-test`.

## Imagen del túnel

`docker-compose.yml` usa `cloudflare/cloudflared:2026.12.0`, la última versión estable al 2026-12-10 (publicada el 2026-12-03). Se leyó en las [versiones publicadas en GitHub](https://github.com/cloudflare/cloudflared/releases) y se confirmó en las [etiquetas de Docker Hub](https://hub.docker.com/r/cloudflare/cloudflared/tags).

La versión va fija porque `latest` cambia sin aviso y el script depende de cómo cloudflared escribe sus registros. Para cambiarla:

1. Buscar la última versión estable en las versiones publicadas en GitHub.
2. Cambiar la etiqueta en `docker-compose.yml`.
3. Ejecutar las pruebas.
4. Abrir el túnel y comprobar que `iniciar` muestra la dirección. Si no la muestra, cambió el anuncio de cloudflared y hay que ajustar `PATRON_ANUNCIO` en `tunel.sh`.

## Pruebas

```bash
bash scripts/pruebas/ejecutar.sh
```

El comando no necesita Docker ni red y no abre ningún túnel. Copia `tunel.sh` a un directorio temporal, pone delante en `PATH` sustitutos de `docker` y `sleep`, y trabaja sobre un archivo de entorno temporal. Nunca lee ni escribe el `.env` del repositorio. Con `DETALLE=1` muestra cada comprobación.

| Prueba | Qué comprueba | Punto de la revisión |
|---|---|---|
| `iniciar`: guarda la dirección asignada y reinicia n8n | Salida, `.env` y orden de las llamadas a Docker | Comportamiento que ya existía |
| `iniciar`: descarta la dirección del servicio de Cloudflare | Con solo el mensaje de error muestra los renglones de los registros, borra el túnel, termina con código 1 y no toca `.env` ni n8n | 1 |
| `iniciar`: con dos direcciones anunciadas, toma la más reciente | Salida, `.env` y la dirección con que se reinicia n8n | 1 |
| `iniciar`: explica el rechazo de Cloudflare por demasiadas solicitudes y borra el túnel | Con un 429 en los registros: el mensaje completo, el borrado del contenedor, `.env` intacto y código 1 | Primera ejecución real |
| `iniciar`: de unos registros largos muestra solo los últimos diez renglones | El motivo son los últimos renglones, no los registros enteros | Primera ejecución real |
| `iniciar`: si no puede borrar el túnel, avisa que puede seguir abierto | Si Docker falla al borrar: el aviso, `.env` intacto y código 1 | Primera ejecución real |
| `apagar`: deja la dirección local y reinicia n8n | Salida, `.env` y orden de las llamadas a Docker | Comportamiento que ya existía |
| `apagar`: restaura la dirección local antes de detener el túnel | Si Docker falla, `.env` ya tiene la dirección local | 3 |
| `estado`: sin nada corriendo, no hay túnel activo | Salida y que no cambia nada | Comportamiento que ya existía |
| `estado`: con el túnel corriendo, muestra su dirección | Salida y que no cambia nada | Comportamiento que ya existía |
| `estado`: con el contenedor detenido, no hay túnel activo | Los registros de un contenedor detenido no cuentan | 2 |
| `estado`: no toma por túnel la dirección del servicio de Cloudflare | Contenedor corriendo y solo el mensaje de error | 1 |
| `estado`: si Docker no responde, lo dice y termina con error | No dice que no hay túnel; código 1 y nada cambia | Primera ejecución real |
| `docker-compose.yml`: la imagen del túnel tiene una versión exacta | Etiqueta de tres números, no `latest` | 4 |

El punto 5, publicar solo las rutas de webhook, no cambia el comportamiento: queda como evaluación en este documento y no tiene prueba.

| Archivo de `pruebas/` | Qué contiene |
|---|---|
| `ejecutar.sh` | Las pruebas y el guion que las ejecuta |
| `docker-falso.sh` | Sustituto de `docker`: anota las llamadas y responde según el escenario. Al borrar el túnel borra también sus registros, como Docker |
| `sleep-falso.sh` | Sustituto de `sleep`: no espera |
| `registros/` | Lo que escribe cloudflared cuando crea el túnel, cuando lo anuncia dos veces y cuando falla |

### Pendiente con el túnel abierto

Las pruebas usan sustitutos. Los archivos de `registros/` se armaron a partir del código fuente de cloudflared 2026.12.0, no de un túnel real; la excepción son los dos últimos renglones de `demasiadas-solicitudes.txt`, que vienen de la primera ejecución real (2026-12-10), en la que Cloudflare respondió 429 y no hubo túnel. El script también se ejecutó contra Docker Compose 5.6.1 en un proyecto desechable, con un servicio `tunel` que solo imprimía esos registros; así se vieron también el fallo por 429, con el borrado del contenedor, y `estado` sin acceso a Docker. Falta comprobar con cloudflared y Telegram reales:

- [ ] `scripts/tunel.sh iniciar` muestra una dirección `https://….trycloudflare.com` y el bot responde.
- [ ] `scripts/tunel.sh estado` muestra esa misma dirección.
- [ ] Después de `docker compose --profile tunel stop tunel`, `estado` responde `No hay túnel activo.`
- [ ] Después de `scripts/tunel.sh apagar`, `grep '^WEBHOOK_URL=' .env` responde `WEBHOOK_URL=http://localhost:5678/`.

## Decisiones

| Decisión | Motivo |
|---|---|
| Solo vale la dirección que cloudflared anuncia sola en un renglón de su recuadro | La dirección del servicio de Cloudflare (`https://api.trycloudflare.com/tunnel`) termina igual y aparece en los mensajes de error. Tomarla dejaba a n8n con una dirección que no es la suya |
| `estado` pregunta a Docker si el contenedor corre | Los registros se conservan cuando el contenedor se detiene, y con ellos la dirección vieja |
| `estado` termina con error si Docker no responde | Sin respuesta no se sabe si hay túnel. Decir `No hay túnel activo.` sería afirmar algo que no se comprobó |
| Sin dirección, `iniciar` muestra los últimos renglones de los registros | En la primera ejecución real el motivo (un 429 de Cloudflare) estaba en los registros y el script solo decía dónde buscarlo |
| Sin dirección, `iniciar` borra el contenedor del túnel | Un túnel que sí abrió pero cuya dirección no se reconoció dejaría n8n publicado sin que nadie lo sepa. Los renglones se muestran antes porque los registros se borran con el contenedor |
| `apagar` guarda primero la dirección local | Si un paso posterior falla, `.env` no queda con la dirección pública |
| La imagen del túnel lleva una versión exacta | `latest` cambia sin aviso y el script depende del formato de los registros |
| `ARCHIVO_ENV` indica qué archivo se escribe; por omisión, `.env` | Las pruebas usan un archivo temporal. Docker Compose lee siempre `.env`, así que fuera de las pruebas no se cambia |

## Limitaciones conocidas

- **Todo n8n queda publicado.** Ver [Exposición](#exposición-el-túnel-publica-todo-n8n).
- **La dirección cambia en cada arranque.** Si el bot no responde después de `iniciar`, se desactiva y se vuelve a activar el flujo en n8n para que registre el webhook con la dirección nueva.
- **Sin garantía de disponibilidad.** Cloudflare ofrece los túneles rápidos para pruebas, y limita cada uno a 200 solicitudes simultáneas.
- **Cloudflare limita cuántos túneles rápidos se piden en poco tiempo.** Al pasarse responde 429 y no crea el túnel. El script lo explica, pero no reintenta: hay que esperar unos minutos.
- **`iniciar` espera el minuto completo** aunque el contenedor del túnel ya haya terminado con error.
- **Al fallar `iniciar`, los registros del túnel se borran con su contenedor.** Quedan los 10 renglones que mostró el script.
- **Formato de los registros.** El script reconoce el anuncio de cloudflared 2026.12.0. Otra versión puede escribirlo distinto.
