// Hace una petición GET al n8n desechable desde dentro de su contenedor, que no
// publica ningún puerto, e imprime en JSON lo que respondió:
//   { estado, tipo, cuerpo }
//
// n8n tarda unos segundos en arrancar y en registrar los webhooks de los flujos
// publicados. Mientras no responde, o responde 404 porque el webhook todavía no
// está registrado, se vuelve a intentar, hasta dos minutos. Si el tiempo se
// acaba, imprime {} y la prueba lo informa.
//
// Uso: node pedir-a-n8n.mjs /webhook/indicadores

const ESPERA_ARRANQUE = 120_000;
const ENTRE_INTENTOS = 500;

const direccion = `http://127.0.0.1:5678${process.argv[2]}`;
const limite = Date.now() + ESPERA_ARRANQUE;
let resultado = {};

while (Date.now() < limite) {
  try {
    const respuesta = await fetch(direccion);
    if (respuesta.status !== 404) {
      resultado = { estado: respuesta.status, tipo: respuesta.headers.get("content-type"), cuerpo: await respuesta.text() };
      break;
    }
  } catch {
    // n8n todavía no escucha: se intenta de nuevo.
  }
  await new Promise((seguir) => setTimeout(seguir, ENTRE_INTENTOS));
}

process.stdout.write(`${JSON.stringify(resultado)}\n`);
