// Señal 2 · agotar el tope del ajuste de `cantidadDesde` es un defecto, no «nunca baja» (eso es una afirmación de dominio). Rojo primero.
// Para forzar el tope, la forma cerrada se reemplaza por una sola rama controlada por la prueba:
// - hacia arriba: rama sin constante (arranca en 1 acción) y precio $ 1: la comisión mínima de $ 12.500 no baja del 1 % hasta más de un
//   millón de acciones y el ajuste solo da TOPE_AJUSTE pasos;
// - hacia abajo: una constante enorme hace que la forma cerrada arranque muy por encima del borde (más de TOPE_AJUSTE pasos de bajada). Datos FICTICIOS.
import { describe, expect, it, vi } from "vitest";

const rama = vi.hoisted(() => ({ constante: "0" }));
vi.mock("@/operar/decision/equilibrio", async (original) => {
  const real = await original<typeof import("@/operar/decision/equilibrio")>();
  const { Prisma } = await import("@prisma/client");
  return { ...real, ramasDeTarifa: () => [{ pendiente: new Prisma.Decimal(0), constante: new Prisma.Decimal(rama.constante) }] };
});

import { senalComision } from "@/operar/senales/comision";
import { D, tarifaTrii } from "./apoyo/tarifas.ficticio";
import { FILA_FICTICIA } from "./apoyo/umbrales.ficticio";

const comision = (precio: string) => () => senalComision({ lado: "COMPRA", cantidad: 1n, precio: D(precio), tarifas: { COMPRA: tarifaTrii() }, umbrales: FILA_FICTICIA });

describe("señal 2 · el tope del ajuste de cantidadDesde", () => {
  it("si el ajuste hacia arriba agota el tope: RangeError con su texto, nunca NUNCA_BAJA", () => {
    rama.constante = "0";
    expect(comision("1")).toThrow(new RangeError("Comisión: el ajuste de cantidadDesde hacia arriba no cerró en el tope."));
  });
  it("si el ajuste hacia abajo agota el tope: RangeError con su texto, no un q de más", () => {
    rama.constante = "12500000";
    expect(comision("15100")).toThrow(new RangeError("Comisión: el ajuste de cantidadDesde hacia abajo no cerró en el tope."));
  });
});
