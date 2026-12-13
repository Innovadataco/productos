// Señal 3 · el ajuste con el oráculo que NO cierra en el tope es un motivo propio (AJUSTE_NO_CIERRA), no «tarifa». Rojo primero.
// Para forzar el tope sin una tarifa imposible, la forma cerrada se reemplaza por un punto de partida que la prueba controla:
// - hacia arriba: $ 1. El ajuste sube de tick en tick y se agota en TOPE_AJUSTE pasos (1 acción de $ 1.500.000: 10.000 ticks no llegan);
// - hacia abajo: $ 1.000.000.000. Ya cubre el costo y bajar 10.000 ticks no llega al borde. Datos FICTICIOS.
import { describe, expect, it, vi } from "vitest";

const inicio = vi.hoisted(() => ({ precio: "1" }));
vi.mock("@/bolsa/tick", async (original) => {
  const real = await original<typeof import("@/bolsa/tick")>();
  const { Prisma } = await import("@prisma/client");
  return { ...real, alSiguienteTick: () => new Prisma.Decimal(inicio.precio) };
});

import { senalNoPerder } from "@/operar/senales/no-perder";
import { D, dosLados } from "./apoyo/tarifas.ficticio";

const venta = () => senalNoPerder({ lado: "VENTA", cantidad: 1n, precio: D("15200"), tarifas: dosLados(), costo: { costoConComision: D("1500000"), cantidad: 1n } });

describe("señal 3 · el tope del ajuste", () => {
  it("si el ajuste hacia arriba agota el tope sin cubrir el costo: SIN_DATO AJUSTE_NO_CIERRA (no TARIFA)", () => {
    inicio.precio = "1";
    expect(venta()).toMatchObject({ estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "AJUSTE_NO_CIERRA" });
  });
  it("si el ajuste hacia abajo agota el tope: SIN_DATO AJUSTE_NO_CIERRA, no un precio que no es el menor", () => {
    inicio.precio = "1000000000";
    expect(venta()).toMatchObject({ estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "AJUSTE_NO_CIERRA" });
  });
});
