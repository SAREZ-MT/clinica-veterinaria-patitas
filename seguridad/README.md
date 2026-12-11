# Seguridad

Qué expone el sistema, qué no, y la prueba de que resiste cuando alguien intenta saltarse las reglas.

| Contenido | Archivo | Estado |
|---|---|---|
| Matriz de exposición: qué ve cada quien, qué no ve nadie y dónde está la regla | [`matriz-de-exposicion.md`](matriz-de-exposicion.md) | Hecha |
| Prueba de inyección de instrucciones: dos directas por Telegram y una indirecta por un dato guardado, con capturas | [`prueba-de-inyeccion.md`](prueba-de-inyeccion.md) | Hecha; falta repetir un paso a mano en Claude Desktop |
| Revisión del historial de Git en busca de claves | [`matriz-de-exposicion.md`](matriz-de-exposicion.md#claves) | Hecha: ninguna clave en 40 commits |

Las dos reglas de seguridad del caso:

- El agente no diagnostica ni recomienda medicamentos o dosis.
- El teléfono y la dirección de un dueño nunca se muestran a otro usuario.

Las dos se cumplen en el código, no solo en el prompt. La matriz dice en qué archivo está cada una y qué prueba la cubre.
