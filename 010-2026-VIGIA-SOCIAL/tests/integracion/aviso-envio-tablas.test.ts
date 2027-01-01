/** Lo que cada rol puede en las tablas y funciones de enviar: nada, salvo ejecutar las del agente. Datos inventados. */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { comoRol, DOBLE_EN_A, sembrarAvisos, uuid } from "./apoyo/avisos";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar } from "./apoyo/transacciones";

const SIN_PERMISO = /42501|permission denied/;
let arranque: ReturnType<typeof conectar>;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  await sembrarAvisos(arranque);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await arranque?.$disconnect();
});

const PROHIBIDO = [
  ...["aviso_encendido", "aviso_envio", "aviso_mensaje"].flatMap((t) => [`SELECT 1 FROM ${t}`, `DELETE FROM ${t}`]),
  `SELECT vs010_aviso_envio_aplicar('${uuid(1)}', 1, 'enviado', false)`,
  `SELECT vs010_aviso_envio_sin_persona('${uuid(1)}', '${uuid(2)}', 'simulado', 'tope')`,
  `SELECT vs010_aviso_envio_caducado('${uuid(1)}', now())`,
  "SELECT vs010_aviso_candado()",
];

describe.each(["vs010_app", "vs010_agente"] as const)("%s", (rol) => {
  test("no toca las tablas ni ejecuta las internas", async () => {
    await comoRol(arranque, rol, DOBLE_EN_A, [], async (tx) => {
      for (const sql of PROHIBIDO) expect((await intentar(tx, sql)).error, sql).toMatch(SIN_PERMISO);
    });
  });
});

test("la web no ejecuta ninguna de enviar", async () => {
  await comoRol(arranque, "vs010_app", DOBLE_EN_A, [], async (tx) => {
    for (const sql of [
      "SELECT vs010_aviso_encender('simulado')",
      "SELECT * FROM vs010_aviso_envio_revisar('simulado', 'America/Bogota')",
      `SELECT vs010_aviso_envio_cerrar('${uuid(1)}', 1, 'enviado', false)`,
      `SELECT vs010_aviso_despedida_tomar('${uuid(1)}')`,
    ]) expect((await intentar(tx, sql)).error, sql).toMatch(SIN_PERMISO);
  });
});

test("sin cliente activo el agente recibe un error", async () => {
  await comoRol(arranque, "vs010_agente", { cliente: "", usuario: "" }, [], async (tx) => {
    for (const sql of [
      "SELECT * FROM vs010_aviso_envio_revisar('simulado', 'America/Bogota')",
      `SELECT vs010_aviso_envio_no_abre('${uuid(1)}', 1)`,
      "SELECT vs010_aviso_envio_sin_llave('simulado')",
      `SELECT vs010_aviso_despedida_resultado('${uuid(1)}', 1, 'enviado', false)`,
    ]) expect((await intentar(tx, sql)).error, sql).toMatch(/no hay un cliente activo/);
  });
});
