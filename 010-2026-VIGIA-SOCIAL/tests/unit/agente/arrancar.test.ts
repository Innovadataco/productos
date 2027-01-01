/** El montaje del agente: sin clave maestra no se cae; quedan apagados leer, clasificar y las conexiones. */
import { EventEmitter } from "node:events";
import { expect, test, vi } from "vitest";
import { crearAgente } from "@/agente/agente";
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
    purgarAvisos: async () => 0,
    comprobaciones: async () => [],
    enCliente: () => () => Promise.reject(new Error("aquí no se usa la base")),
  });
  await vi.waitFor(() => expect(lineas.some((l) => l.msg === "estado de la clave maestra")).toBe(true));
  expect(lineas.find((l) => l.msg === "estado de la clave maestra")).toMatchObject({
    nivel: "error", comprobadas: [], sinComprobar: [{ version: null, motivo: "falta_clave" }],
  });
  proceso.emit("SIGTERM");
  await expect(fin).resolves.toBe(0);
  const apagados = lineas.filter((l) => l.msg === "ciclo apagado");
  expect(apagados.map((l) => l.ciclo)).toEqual(["leer", "clasificar", "conexiones", "enviar", "confirmar"]);
  expect(apagados.slice(0, 3).every((l) => String(l.motivo).includes("VIGIA_CLAVE_MAESTRA_ACTIVA"))).toBe(true);
  expect(apagados.slice(3).every((l) => String(l.motivo).includes("VIGIA_AVISO_CANAL"))).toBe(true);
});

test("apagar mientras se mira la clave por primera vez no arranca ningún ciclo ni deja nada colgado", async () => {
  const proceso = new EventEmitter();
  let soltar = (): void => {};
  let miradas = 0;
  const fin = correrAgente({
    proceso,
    entorno: {},
    registro: crearRegistro({ nivel: "info", escribir: () => {} }),
    clientes: () => Promise.reject(new Error("ningún ciclo debía arrancar")),
    purgarAvisos: async () => 0,
    enCliente: () => () => Promise.reject(new Error("aquí no se usa la base")),
    comprobaciones: () => {
      miradas += 1;
      return new Promise((resolver) => void (soltar = () => resolver([])));
    },
  });
  proceso.emit("SIGTERM");
  await expect(fin).resolves.toBe(0);
  soltar();
  await new Promise((r) => setTimeout(r, 20));
  expect(miradas).toBe(1);
});

test("apagado mientras se espera lo previo: al terminar ya no se arranca ningún ciclo", async () => {
  const proceso = new EventEmitter();
  let soltar = (): void => {};
  let corridas = 0;
  const fin = crearAgente({
    proceso,
    registro: crearRegistro({ nivel: "info", escribir: () => {} }),
    ciclos: [{ nombre: "de prueba", despertar: () => {}, correr: async () => void (corridas += 1) }],
    antes: () => new Promise((resolver) => void (soltar = resolver)),
  }).iniciar();
  proceso.emit("SIGTERM");
  await expect(fin).resolves.toBe(0);
  soltar();
  await new Promise((r) => setTimeout(r, 20));
  expect(corridas).toBe(0);
});
