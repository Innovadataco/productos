/** El tope de pedidos de «Ahora» por usuario, en memoria. El reloj es de mentira. */
import { beforeEach, describe, expect, test } from "vitest";
import { crearTope, DemasiadosPedidos, PEDIDOS_POR_MINUTO, VENTANA_MS } from "@/conexion/ahora/tope";

let ahora: number;
let tope: ReturnType<typeof crearTope>;
beforeEach(() => {
  ahora = 1000;
  tope = crearTope({ reloj: () => ahora });
});
const pedir = (usuario: string, veces = 1) => {
  for (let i = 0; i < veces; i += 1) tope.contar(usuario);
};

describe("pedidos por minuto", () => {
  test("son 30: el siguiente se rechaza", () => {
    expect(PEDIDOS_POR_MINUTO).toBe(30);
    pedir("uno", PEDIDOS_POR_MINUTO);

    expect(() => pedir("uno")).toThrow(DemasiadosPedidos);
  });

  test("cada usuario tiene los suyos", () => {
    pedir("uno", PEDIDOS_POR_MINUTO);

    expect(() => pedir("dos", PEDIDOS_POR_MINUTO)).not.toThrow();
  });

  test("el minuto corre con cada pedido, no por bloques: no caben 60 alrededor de un cambio de minuto", () => {
    pedir("uno");
    ahora += VENTANA_MS - 1;
    pedir("uno", PEDIDOS_POR_MINUTO - 1);
    expect(() => pedir("uno")).toThrow(DemasiadosPedidos);

    ahora += 1;
    pedir("uno");

    expect(() => pedir("uno")).toThrow(DemasiadosPedidos);
  });

  test("lo rechazado no cuenta: quien insiste no alarga su espera", () => {
    pedir("uno", PEDIDOS_POR_MINUTO);
    ahora += VENTANA_MS / 2;
    for (let i = 0; i < PEDIDOS_POR_MINUTO; i += 1) expect(() => pedir("uno")).toThrow(DemasiadosPedidos);
    ahora += VENTANA_MS / 2;

    expect(() => pedir("uno", PEDIDOS_POR_MINUTO)).not.toThrow();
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
