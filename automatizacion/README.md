# Automatización (n8n)

Flujos de n8n del proyecto, exportados en JSON.

| Contenido | Estado |
|---|---|
| `flujos/` — flujo de solicitudes por Telegram (valida, radica, confirma) | Pendiente · fase 4 |
| `flujos/` — flujos programados de recordatorios (cita 24 h, vacuna 7 días) | Pendiente · fase 6 |

La carpeta `flujos/` está montada dentro del contenedor de n8n en `/flujos`,
así que un flujo se exporta directo al repositorio:

```bash
docker compose exec n8n n8n export:workflow --id=<id-del-flujo> --output=/flujos/<nombre>.json
```

Los archivos exportados no incluyen el valor de las credenciales, solo su nombre.
