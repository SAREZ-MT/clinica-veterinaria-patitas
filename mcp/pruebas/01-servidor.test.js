// El servidor en conjunto: qué publica, cómo arranca y cómo responde cuando la base falla.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { abrirServidor, RUTA_SERVIDOR } from "./apoyo.js";

// Las siete herramientas del diseño: cinco de consulta y dos que modifican datos.
const HERRAMIENTAS = [
  "agendar_cita",
  "buscar_mascota",
  "cancelar_cita",
  "disponibilidad",
  "historial_vacunas",
  "vacunas_proximas",
  "vacunas_vencidas",
];

/** Arranca el servidor solo con las variables indicadas y espera a que termine. */
function arrancarCon(entorno) {
  return spawnSync(process.execPath, [RUTA_SERVIDOR], {
    env: { PATH: process.env.PATH, ...entorno },
    encoding: "utf8",
    timeout: 10_000,
  });
}

test("publica las siete herramientas con su descripción y la de cada parámetro", async () => {
  const servidor = await abrirServidor();
  try {
    const herramientas = await servidor.herramientas();
    assert.deepEqual(herramientas.map((herramienta) => herramienta.name).sort(), HERRAMIENTAS);
    for (const nombre of HERRAMIENTAS) {
      const herramienta = herramientas.find((candidata) => candidata.name === nombre);
      assert.ok(herramienta.description.length >= 40, `${nombre} necesita una descripción clara`);
      for (const [parametro, esquema] of Object.entries(herramienta.inputSchema.properties ?? {})) {
        assert.ok(esquema.description, `${nombre}.${parametro} necesita una descripción`);
      }
    }
  } finally {
    await servidor.cerrar();
  }
});

test("sin DATABASE_URL se detiene al iniciar, con un mensaje claro y código 1", () => {
  const proceso = arrancarCon({});

  assert.equal(proceso.status, 1);
  assert.match(proceso.stderr, /Falta la variable de entorno DATABASE_URL/);
  assert.equal(proceso.stdout, "");
});

test("con una DATABASE_URL mal escrita se detiene sin mostrar su contenido", () => {
  const proceso = arrancarCon({ DATABASE_URL: "servidor clave-secreta sin formato" });

  assert.equal(proceso.status, 1);
  assert.match(proceso.stderr, /DATABASE_URL no es una dirección válida/);
  assert.ok(!proceso.stderr.includes("clave-secreta"), "el mensaje no debe repetir la cadena");
  assert.equal(proceso.stdout, "");
});

test("si la base no responde, devuelve un error controlado sin datos de la conexión", async () => {
  // En el puerto 1 de este equipo no escucha nadie: la conexión se rechaza enseguida.
  const servidor = await abrirServidor({
    DATABASE_URL: "postgresql://usuario-oculto:clave-secreta@127.0.0.1:1/clinica",
  });
  try {
    const respuesta = await servidor.llamar("buscar_mascota", { termino: "Luna" });

    assert.equal(respuesta.esError, true);
    assert.match(respuesta.texto, /No se pudo conectar con la base de datos/);
    for (const dato of ["clave-secreta", "usuario-oculto", "127.0.0.1"]) {
      assert.ok(!respuesta.texto.includes(dato), `la respuesta no debe mostrar «${dato}»`);
    }
    assert.ok(!servidor.registro().includes("clave-secreta"), "el registro no debe mostrar la clave");

    // El servidor sigue atendiendo después del fallo.
    const segunda = await servidor.llamar("vacunas_vencidas");
    assert.equal(segunda.esError, true);
  } finally {
    await servidor.cerrar();
  }
});

test("una base local se usa sin cifrado y una remota siempre con cifrado", async () => {
  const { opcionesDeConexion } = await import("../src/base-de-datos.js");

  assert.equal(opcionesDeConexion("postgresql://u:c@127.0.0.1:5432/clinica").ssl, false);
  assert.equal(opcionesDeConexion("postgresql://u:c@localhost:5432/clinica").ssl, false);
  assert.ok(opcionesDeConexion("postgresql://u:c@db.ejemplo.com:5432/postgres").ssl);
});

test("lo que la cadena diga sobre el cifrado no cambia esa regla", async () => {
  const { opcionesDeConexion } = await import("../src/base-de-datos.js");

  const remota = opcionesDeConexion(
    "postgresql://u:c@db.ejemplo.com:5432/postgres?sslmode=disable&application_name=clinica",
  );

  assert.ok(remota.ssl, "una base remota va cifrada aunque la cadena pida lo contrario");
  assert.ok(!remota.connectionString.includes("sslmode"));
  assert.ok(remota.connectionString.includes("application_name=clinica"));
});
