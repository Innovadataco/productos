/** El tope de pedidos de «Ahora» por usuario, en memoria. El reloj es de mentira. */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { conTope, crearTope, DemasiadosPedidos, PEDIDOS_POR_MINUTO, VENTANA_MS } from "@/conexion/ahora/tope";

let ahora: number;
let tope: ReturnType<typeof crearTope>;
beforeEach(() => {
  ahora = 1000;
  tope = crearTope({ reloj: () => ahora });
});
/** Si cupieron todos. */
const pedir = (usuario: string, veces = 1) => Array.from({ length: veces }, () => tope.contar(usuario)).every(Boolean);

describe("pedidos por minuto", () => {
  test("son 30: el siguiente se rechaza", () => {
    expect(PEDIDOS_POR_MINUTO).toBe(30);
    pedir("uno", PEDIDOS_POR_MINUTO);

    expect(pedir("uno")).toBe(false);
  });

  test("cada usuario tiene los suyos", () => {
    pedir("uno", PEDIDOS_POR_MINUTO);

    expect(pedir("dos", PEDIDOS_POR_MINUTO)).toBe(true);
  });

  test("el minuto corre con cada pedido, no por bloques: no caben 60 alrededor de un cambio de minuto", () => {
    pedir("uno");
    ahora += VENTANA_MS - 1;
    pedir("uno", PEDIDOS_POR_MINUTO - 1);
    expect(pedir("uno")).toBe(false);

    ahora += 1;
    pedir("uno");

    expect(pedir("uno")).toBe(false);
  });

  test("lo rechazado no cuenta: quien insiste no alarga su espera", () => {
    pedir("uno", PEDIDOS_POR_MINUTO);
    ahora += VENTANA_MS / 2;
    for (let i = 0; i < PEDIDOS_POR_MINUTO; i += 1) expect(pedir("uno")).toBe(false);
    ahora += VENTANA_MS / 2;

    expect(pedir("uno", PEDIDOS_POR_MINUTO)).toBe(true);
  });
});

test("no guarda a quien lleva un minuto sin pedir", () => {
  pedir("uno");
  pedir("dos");
  ahora += VENTANA_MS / 2;
  pedir("uno");
  ahora += VENTANA_MS / 2;
  pedir("tres");

  expect(tope.cuantos()).toBe(2);
});

test("dos copias del módulo gastan del mismo tope, y cada una lanza el error que sabe reconocer", async () => {
  const contexto = { usuarioId: randomUUID(), clienteId: randomUUID() };
  const nada = {} as Parameters<ReturnType<typeof conTope>>[0];
  for (let i = 0; i < PEDIDOS_POR_MINUTO; i += 1) await conTope(async () => "leído")(nada, contexto);
  vi.resetModules();
  const otra = await import("@/conexion/ahora/tope");
  expect(otra.DemasiadosPedidos).not.toBe(DemasiadosPedidos);

  await expect(otra.conTope(async () => "leído")(nada, contexto)).rejects.toBeInstanceOf(otra.DemasiadosPedidos);
});
