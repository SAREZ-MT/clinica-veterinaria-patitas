// Hace de modelo de lenguaje para las pruebas, dentro del contenedor desechable de n8n.
//
// Abre en 127.0.0.1:8082 una API de Gemini de mentira. La credencial de prueba
// del modelo apunta a esta dirección, así que nada sale hacia un modelo real.
//
// Solo imita lo que se observó que hace el nodo «Google Gemini Chat Model» de
// n8n 2.4.6 al atender un mensaje: una petición por cada turno del modelo,
//
//   POST /v1beta/models/<modelo>:generateContent
//
// con el prompt del sistema, la conversación y la declaración de las
// herramientas. La respuesta es la de la API real: un candidato cuyo contenido
// trae un texto (la respuesta final) o llamadas a herramientas (functionCall).
//
// El modelo de mentira no decide nada: responde, turno por turno, lo que dice el
// guion del mensaje que se está atendiendo, y anota cada petición que recibe.
// Un turno del guion es:
//   { partes: [...] }            una respuesta 200 con esas partes
//   { estado: 503, cuerpo: {} }  un fallo de la API con ese código HTTP

import http from "node:http";

const PUERTO = 8082;
const GENERAR = /^\/v1beta\/models\/[\w.-]+:generateContent$/;

/** Peticiones recibidas mientras se atiende el mensaje en curso. */
let peticiones = [];
/** Turnos que le quedan al guion del mensaje en curso. */
let pendientes = [];

function responder(respuesta, estado, cuerpo) {
  respuesta.writeHead(estado, { "content-type": "application/json" });
  respuesta.end(JSON.stringify(cuerpo));
}

const api = http.createServer((peticion, respuesta) => {
  let texto = "";
  peticion.on("data", (trozo) => (texto += trozo));
  peticion.on("end", () => {
    const ruta = peticion.url.split("?")[0];
    let cuerpo = null;
    try {
      cuerpo = texto ? JSON.parse(texto) : null;
    } catch {
      cuerpo = texto;
    }
    peticiones.push({ metodo: peticion.method, ruta, cuerpo });

    if (peticion.method !== "POST" || !GENERAR.test(ruta)) {
      // Una petición que no se observó en n8n 2.4.6: queda anotada y la prueba la ve.
      return responder(respuesta, 404, { error: { code: 404, message: "El modelo de mentira no conoce esta ruta.", status: "NOT_FOUND" } });
    }
    const turno = pendientes.shift();
    if (!turno) {
      // El flujo llamó al modelo más veces de las que la prueba esperaba.
      return responder(respuesta, 500, { error: { code: 500, message: "El guion de la prueba no tiene más turnos.", status: "INTERNAL" } });
    }
    if (turno.estado) {
      return responder(respuesta, turno.estado, turno.cuerpo ?? { error: { code: turno.estado, message: "Fallo del guion de la prueba.", status: "UNAVAILABLE" } });
    }
    return responder(respuesta, 200, {
      candidates: [{ content: { role: "model", parts: turno.partes }, finishReason: "STOP", index: 0 }],
      usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
    });
  });
});

/** Abre la API de mentira. */
export function abrirModelo() {
  return new Promise((listo) => api.listen(PUERTO, "127.0.0.1", listo));
}

/** Empieza a atender un mensaje: lo anotado queda vacío y el guion pasa a ser el de ese mensaje. */
export function empezarMensaje(guion = []) {
  peticiones = [];
  pendientes = [...guion];
}

/** Lo que el flujo le pidió al modelo mientras atendía el mensaje, y los turnos del guion que no usó. */
export function terminarMensaje() {
  return { peticiones, sinUsar: pendientes.length };
}
