/** El montaje del agente: sin clave maestra no se cae; quedan apagados leer, clasificar y las conexiones. */
import { EventEmitter } from "node:events";
import { expect, test } from "vitest";
import { correrAgente } from "@/agente/arrancar";
import { crearRegistro } from "@/registro/log";

test("sin clave maestra ni llaves de la app arranca igual, dice qué falta y se apaga limpio", async () => {
  const proceso = new EventEmitter();
  const lineas: Array<Record<string, unknown>> = [];
  const fin = correrAgente({
    proceso,
    entorno: { VIGIA_CICLO_X_DIA: "1", VIGIA_IA_URL: "http://localhost:11435" },
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    clientes: async () => [],
    enCliente: () => () => Promise.reject(new Error("aquí no se usa la base")),
  });
  proceso.emit("SIGTERM");
  await expect(fin).resolves.toBe(0);
  const apagados = lineas.filter((l) => l.msg === "ciclo apagado");
  expect(apagados.map((l) => l.ciclo)).toEqual(["leer", "clasificar", "conexiones"]);
  expect(apagados.every((l) => String(l.motivo).includes("VIGIA_CLAVE_MAESTRA_ACTIVA"))).toBe(true);
});
