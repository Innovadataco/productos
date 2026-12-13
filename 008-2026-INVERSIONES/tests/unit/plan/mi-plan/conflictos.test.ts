// «Mi plan» · H1 · una regla conservada no puede anular el «No» ni el «solo si» de la fila. Pura. Datos inventados (FICT*), 2027.
// La fila fija los dos lados. Al guardar reclama, además de las que ya lee, TODA prohibición sin condición de la especie y las
// condicionales (VENDER/COMPRAR con CIERRE_BAJO/CIERRE_SOBRE) del lado que la fila prohíbe. Si lo reclamado no cabe en una fila
// (prohibiciones con plazos distintos, o dos condicionales distintas del mismo lado) se rechaza: CONDICIONAL_FUERA_DE_FILA.
import { describe, expect, it } from "vitest";
import { repartirConservadas } from "@/plan/mi-plan/conflictos";
import { filaDeReglas } from "@/plan/mi-plan/fila-de-reglas";
import { leerEspecie } from "@/plan/mi-plan/propuesta";
import { reglasDeFila } from "@/plan/mi-plan/reglas-de-fila";
import type { FilaEspecie } from "@/plan/mi-plan/tipos";
import type { DatosRegla } from "@/plan/validar";

const HOY = new Date("2027-06-09T00:00:00Z");
const A = "FICT-A";
const regla = (c: Partial<DatosRegla> & Pick<DatosRegla, "accion" | "detalle">): DatosRegla => ({ instrumentoId: A, condicion: "NINGUNA", nivel: null, cantidad: null, plazoHasta: null, ...c });
const fila = (c: Partial<FilaEspecie> = {}): FilaEspecie => ({ especieId: A, comprar: "SI", vender: "SI", soloSi: null, hasta: null, hastaPorDefinir: false, nota: "", ...c });
const nuevas = (f: FilaEspecie): DatosRegla[] => {
  const r = reglasDeFila(f);
  if (!r.ok) throw new Error("fila inválida");
  return [...r.reglas];
};
const ventaSobre = regla({ accion: "VENDER", condicion: "CIERRE_SOBRE", nivel: "1200", cantidad: 50n, detalle: "Vender sobre 1200 (ficticia)" });
const compraBajo = regla({ accion: "COMPRAR", condicion: "CIERRE_BAJO", nivel: "480", detalle: "Comprar bajo 480 (ficticia)" });

describe("repartirConservadas · lo que la fila reclama", () => {
  it("«Vender: No» reclama la condicional de venta conservada (y no queda nada fuera)", () => {
    const r = repartirConservadas(nuevas(fila({ vender: "NO" })), [], [ventaSobre]);
    expect(r).toEqual({ absorbidas: [ventaSobre], fuera: [] });
  });
  it("«Comprar: No» reclama la condicional de compra conservada", () => {
    expect(repartirConservadas(nuevas(fila({ comprar: "NO" })), [], [compraBajo])).toEqual({ absorbidas: [compraBajo], fuera: [] });
  });
  it("con Vender Sí y sin prohibición del lado, la condicional se conserva (es solo un nivel)", () => {
    expect(repartirConservadas(nuevas(fila()), [], [ventaSobre, compraBajo])).toEqual({ absorbidas: [], fuera: [] });
  });
  it("una condicional de compra no se reclama por un «No» de venta", () => {
    expect(repartirConservadas(nuevas(fila({ vender: "NO" })), [], [compraBajo]).absorbidas).toEqual([]);
  });
  it("una prohibición conservada se reclama siempre (la fila dice Sí o No, nunca calla)", () => {
    const extra = regla({ accion: "NO_VENDER", detalle: "otra prohibición" });
    expect(repartirConservadas(nuevas(fila()), [], [extra]).absorbidas).toEqual([extra]);
  });
  it("dos condicionales distintas del mismo lado no caben en una fila: quedan fuera con su regla", () => {
    const otra = regla({ accion: "VENDER", condicion: "CIERRE_BAJO", nivel: "900", detalle: "Vender bajo 900 (ficticia)" });
    const r = repartirConservadas(nuevas(fila({ vender: "NO" })), [ventaSobre], [otra]);
    expect(r.fuera).toEqual([otra]);
  });
  it("prohibiciones con plazos distintos no caben en una fila: quedan fuera", () => {
    const picada = regla({ accion: "NO_COMPRAR", detalle: "x" });
    const hasta = regla({ accion: "NO_VENDER", detalle: "y", plazoHasta: new Date("2027-09-01T00:00:00Z") });
    expect(repartirConservadas(nuevas(fila({ comprar: "NO", vender: "NO" })), [picada], [hasta]).fuera).toEqual([hasta]);
  });
  it("una condicional igual a la nueva se absorbe (no es otra)", () => {
    const f = fila({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "SOBRE", nivel: "1200", cantidad: "50" } });
    expect(repartirConservadas(nuevas(f), [], [ventaSobre])).toEqual({ absorbidas: [ventaSobre], fuera: [] });
  });
});

describe("filaDeReglas · una sola condicional por lado y los duplicados se absorben", () => {
  it("un duplicado de la prohibición leída se reclama con ella, no queda conservado", () => {
    const a = regla({ accion: "NO_VENDER", detalle: "Mi plan: no vender." });
    const b = regla({ accion: "NO_VENDER", detalle: "otro texto" });
    const l = filaDeReglas(A, [a, b]);
    expect(l.reclamadas).toEqual([a, b]);
    expect(l.conservadas).toEqual([]);
  });
  it("leerEspecie deja una prohibición real suelta como conservada (no la borra sin avisar)", () => {
    const a = regla({ accion: "NO_COMPRAR", detalle: "Mi plan: no comprar." });
    const suelta = regla({ accion: "NO_VENDER", detalle: "texto propio", plazoHasta: new Date("2027-09-01T00:00:00Z") });
    const l = leerEspecie(A, [a, suelta], HOY);
    expect(l.conservadas).toContain(suelta);
  });
});
