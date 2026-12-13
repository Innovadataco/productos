// Rótulos del dividendo · D5 (E2'): la nota de la fecha ex iba junto a «Pierde», «Podría perder hasta» y «Equilibrio con el dividendo».
// Esas cifras ya no salen del detalle (lo del próximo dividendo lo dice la señal 1), así que la nota tampoco: aquí queda fijado que NO sale.
// La línea es de redacción propia y corta; se conserva su candado de lenguaje. Datos inventados (FICTICIA-*).
import { describe, expect, it } from "vitest";
import { proximos } from "@/datos-oficiales/decretos/proximos";
import { compra, venta, decreto, D, dia, HOY } from "./apoyo/calculos.ficticio";
import { vistaDe } from "./apoyo/senales-del-motor.ficticio";

const NOTA = "En la fecha ex el precio suele bajar cerca del dividendo; esta cifra no lo descuenta.";
const ROTULOS_RETIRADOS = ["Pierde", "Podría perder hasta", "Equilibrio con el dividendo", "Fecha ex", "Bruto estimado"];

const sinNota = (r: ReturnType<typeof compra>) => {
  const v = vistaDe(r);
  const filas = v.secciones.flatMap((s) => s.filas);
  expect(filas.some((f) => f.texto === NOTA)).toBe(false);
  expect(filas.some((f) => f.rotulo !== null && ROTULOS_RETIRADOS.includes(f.rotulo))).toBe(false);
};

describe("rótulo del dividendo · ya no sale (D5)", () => {
  it("venta con dividendo pendiente: ni «Pierde» ni la nota", () => sinNota(venta()));
  it("venta con la regla de la fecha ex por verificar: ni «Podría perder hasta» ni la nota", () => {
    sinNota(venta("61250", { hoy: dia("2027-06-16"), proximos: proximos([decreto()], new Map(), dia("2027-06-16")) }));
  });
  it("venta con la fecha ex ya pasada: tampoco", () => {
    sinNota(venta("61250", { hoy: dia("2027-06-17"), proximos: proximos([decreto()], new Map(), dia("2027-06-17")) }));
  });
  it("compra: ni «Equilibrio con el dividendo» ni la nota", () => sinNota(compra()));
  it("sin decreto próximo o con una escisión sin dinero: nada", () => {
    sinNota(compra({ proximos: [] }));
    sinNota(compra({ proximos: proximos([decreto({ tipo: "FRACCION_ESCISION", valorPorAccion: D(0) })], new Map(), HOY) }));
  });
  it("venta de escisión sin dinero, antes de la ex y el día de la ex: nada", () => {
    const escision = decreto({ tipo: "FRACCION_ESCISION", valorPorAccion: D(0) });
    for (const hoy of ["2027-06-10", "2027-06-16"]) sinNota(venta("61250", { hoy: dia(hoy), proximos: proximos([escision], new Map(), dia(hoy)) }));
  });
  it("control: la nota existe como texto (una frase corta que no aconseja), para que el «no sale» no sea vacío", () => {
    expect(NOTA.split(/\s+/).length).toBeLessThanOrEqual(16);
    expect(NOTA).not.toMatch(/\b(debe|debería|conviene|recomend|compre|venda)/i);
  });
});
