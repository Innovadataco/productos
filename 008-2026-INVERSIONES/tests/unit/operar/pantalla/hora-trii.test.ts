// E3' · T6 · la hora de trii prellenada: la hora de Bogotá (UTC−5, sin horario de verano) como «HH:MM», la que acepta leerPunta. Rojo primero: el módulo no existe.
import { describe, expect, it } from "vitest";
import { horaDeTrii } from "@/app/operar/hora-trii";
import { leerPunta } from "@/operar/pantalla/punta";

describe("horaDeTrii · la hora de Bogotá como «HH:MM»", () => {
  it.each([
    ["2027-06-10T16:35:00Z", "11:35"],
    ["2027-06-10T05:00:00Z", "00:00"],
    ["2027-06-10T04:59:00Z", "23:59"],
    ["2027-06-10T14:05:59Z", "09:05"],
  ])("%s es %s", (instante, esperada) => {
    expect(horaDeTrii(new Date(instante))).toBe(esperada);
  });
  it("lo que da, el servidor lo lee como una hora válida (con una compra y una venta)", () => {
    expect(leerPunta("1.295", "1.305", horaDeTrii(new Date("2027-06-10T16:35:00Z")))).toMatchObject({ estado: "OK", punta: { hora: "11:35" } });
  });
});
