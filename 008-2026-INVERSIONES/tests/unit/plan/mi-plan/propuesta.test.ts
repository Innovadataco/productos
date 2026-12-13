// «Mi plan» · R2 · la propuesta se calcula SOLO leyendo el plan vigente. Pura. Datos inventados (FICT*), 2027.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leerDecisionTexto, SEPARADOR_DETALLE } from "@/plan/importar/filas-plan";
import { leerEspecie, leerGeneralesPropuestos, propuestaDesdePlan } from "@/plan/mi-plan/propuesta";
import { reglasDeFila } from "@/plan/mi-plan/reglas-de-fila";
import type { FilaEspecie } from "@/plan/mi-plan/tipos";
import type { DatosRegla } from "@/plan/validar";

const HOY = new Date("2027-06-09T00:00:00Z");
const A = "FICT-A";
const regla = (c: Partial<DatosRegla> & Pick<DatosRegla, "accion" | "detalle">): DatosRegla => ({ instrumentoId: A, condicion: "NINGUNA", nivel: null, cantidad: null, plazoHasta: null, ...c });
const fila = (c: Partial<FilaEspecie> = {}): FilaEspecie => ({ especieId: A, comprar: "SI", vender: "SI", soloSi: null, hasta: null, hastaPorDefinir: false, nota: "", ...c });

describe("la gramática del importador se exporta, no se copia", () => {
  it("leerDecisionTexto y el separador salen de filas-plan.ts", () => {
    expect(leerDecisionTexto("No tocar")).toMatchObject({ accion: "NO_ACTUAR" });
    expect(leerDecisionTexto("Mantener hasta su dividendo")).toMatchObject({ accion: "NO_ACTUAR", avisos: ["PLAZO_EN_TEXTO"] });
    expect(leerDecisionTexto("Vender las 50")).toMatchObject({ accion: "VENDER", cantidad: 50n });
    expect(leerDecisionTexto("algo raro")).toBe("DECISION_NO_RECONOCIDA");
    expect(SEPARADOR_DETALLE).toBe(" — ");
  });
  it("propuesta.ts no repite las expresiones del importador", () => {
    const fuente = readFileSync(new URL("../../../../src/plan/mi-plan/propuesta.ts", import.meta.url), "utf8");
    expect(fuente).toMatch(/from "\.\.\/importar\/filas-plan"/);
    expect(fuente).not.toMatch(/vender\|comprar|mantener\\b|no\\s\+tocar/i);
  });
});

describe("leerEspecie · lo que ya está en la forma de «Mi plan»", () => {
  it("las reglas que escribe la propia pantalla vuelven como GUARDADA y sin avisos", () => {
    const f = fila({ comprar: "NO", vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "1000", cantidad: "100" }, hasta: "2027-09-01", nota: "revisar" });
    const r = reglasDeFila(f);
    if (!r.ok) throw new Error("fila inválida");
    const l = leerEspecie(A, r.reglas, HOY);
    expect(l.fila).toEqual(f);
    expect(l.origen).toBe("GUARDADA");
    expect(l.conservadas).toEqual([]);
  });
  it("una especie sin reglas es Sí · Sí y GUARDADA (el sistema no frena nada)", () => {
    const l = leerEspecie(A, [], HOY);
    expect(l.fila).toEqual(fila());
    expect(l.origen).toBe("GUARDADA");
  });
  it("una regla con plazo vencido no se lee (queda en la versión anterior)", () => {
    const l = leerEspecie(A, [regla({ accion: "NO_VENDER", detalle: "x", plazoHasta: new Date("2027-06-08T00:00:00Z") })], HOY);
    expect(l.fila).toEqual(fila());
    expect(l.reclamadas).toEqual([]);
  });
});

describe("leerEspecie · lo que el importador dejó (propuesta)", () => {
  it("«No tocar» (NO_ACTUAR·NINGUNA) es Comprar No · Vender No", () => {
    const vieja = regla({ accion: "NO_ACTUAR", detalle: "No tocar — por ahora sin movimiento" });
    const l = leerEspecie(A, [vieja], HOY);
    expect(l.fila).toMatchObject({ comprar: "NO", vender: "NO", hastaPorDefinir: false, nota: "por ahora sin movimiento" });
    expect(l.origen).toBe("PROPUESTA");
    expect(l.reclamadas).toEqual([vieja]);
  });
  it("«Mantener hasta su dividendo»: Vender No, Comprar por definir y Hasta por definir (es una fecha fija)", () => {
    const l = leerEspecie(A, [regla({ accion: "NO_ACTUAR", detalle: "Mantener hasta su dividendo" })], HOY);
    expect(l.fila).toMatchObject({ comprar: null, vender: "NO", hasta: null, hastaPorDefinir: true });
    expect(l.origen).toBe("PROPUESTA");
  });
  it("«Mantener — si cierra …, vender N» con su regla condicionada: Vender solo si el precio …; la frase vieja no pasa a la nota", () => {
    const principal = regla({ accion: "NO_ACTUAR", detalle: "Mantener — Si cierra < $ 1.000, vender las 100" });
    const cond = regla({ accion: "VENDER", condicion: "CIERRE_BAJO", nivel: "1000", cantidad: 100n, detalle: "Si cierra < $ 1.000, vender las 100" });
    const l = leerEspecie(A, [principal, cond], HOY);
    expect(l.fila).toMatchObject({ comprar: null, vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "1000", cantidad: "100" }, nota: "" });
    expect(l.reclamadas).toHaveLength(2);
    expect(l.conservadas).toEqual([]);
  });
  it("«vender» (VENDER·NINGUNA, sin efecto hoy): Vender Sí con su nota y Comprar por definir", () => {
    const l = leerEspecie(A, [regla({ accion: "VENDER", cantidad: 50n, detalle: "Vender las 50 — a medida que suba" })], HOY);
    expect(l.fila).toMatchObject({ comprar: null, vender: "SI", nota: "Vender las 50 — a medida que suba" });
    expect(l.origen).toBe("PROPUESTA");
  });
  it("«comprar» (COMPRAR·NINGUNA): Comprar Sí con su nota y Vender por definir", () => {
    const l = leerEspecie(A, [regla({ accion: "COMPRAR", detalle: "Comprar 20" })], HOY);
    expect(l.fila).toMatchObject({ comprar: "SI", vender: null, nota: "Comprar 20" });
  });
  it("un texto que la gramática no reconoce queda como nota y todo por definir", () => {
    const l = leerEspecie(A, [regla({ accion: "NO_ACTUAR", detalle: "lo que diga el comité" })], HOY);
    expect(l.fila).toMatchObject({ comprar: null, vender: null, nota: "lo que diga el comité" });
  });
  it("una prohibición con texto propio pasa su texto a la nota y se reescribe en la forma canónica", () => {
    const vieja = regla({ accion: "NO_VENDER", detalle: "No vender hasta la ex del decreto", plazoHasta: new Date("2027-08-02T00:00:00Z") });
    const l = leerEspecie(A, [vieja], HOY);
    expect(l.fila).toMatchObject({ comprar: "SI", vender: "NO", hasta: "2027-08-02", nota: "No vender hasta la ex del decreto" });
    expect(l.origen).toBe("PROPUESTA");
    expect(l.reclamadas).toEqual([vieja]);
  });
  it("lo que no cabe en una fila (un mínimo propio de la especie, una compra condicionada) se conserva", () => {
    const minimo = regla({ accion: "NO_ACTUAR", condicion: "MONTO_ORDEN_BAJO", nivel: "50000", detalle: "mínimo propio" });
    const compra = regla({ accion: "COMPRAR", condicion: "CIERRE_SOBRE", nivel: "10", detalle: "compra suelta" });
    const l = leerEspecie(A, [minimo, compra], HOY);
    expect(l.conservadas).toEqual([minimo, compra]);
    expect(l.fila).toEqual(fila());
  });
  it("una propuesta con campos por definir no se puede traducir a reglas", () => {
    const l = leerEspecie(A, [regla({ accion: "NO_ACTUAR", detalle: "Mantener hasta su dividendo" })], HOY);
    expect(reglasDeFila(l.fila).ok).toBe(false);
  });
});

describe("leerEspecie · M1 · la nota unida nunca se corta", () => {
  const largo = (c: string) => `${c}`.repeat(1500);
  it("si las notas unidas pasan de 2000, quedan completas (sin corte) y la fila no se puede guardar así", () => {
    const a = regla({ accion: "VENDER", detalle: largo("a") });
    const b = regla({ accion: "COMPRAR", detalle: largo("b") });
    const l = leerEspecie(A, [a, b], HOY);
    expect(l.fila.nota).toBe(`${a.detalle} · ${b.detalle}`);
    expect(l.fila.nota.length).toBeGreaterThan(2000);
    expect(l.origen).toBe("PROPUESTA");
    const r = reglasDeFila(l.fila);
    expect(r.ok ? [] : r.errores.map((e) => `${e.campo}:${e.codigo}`)).toContain("nota:DEMASIADO_LARGO");
  });
  it("un emoji en el límite no se parte: ninguna nota sale con un par sustituto suelto", () => {
    const e = regla({ accion: "VENDER", detalle: `${"x".repeat(1999)}😀` });
    const l = leerEspecie(A, [e], HOY);
    expect(l.fila.nota).toBe(e.detalle);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(l.fila.nota)).toBe(false);
  });
});

describe("generales", () => {
  const general = (c: Partial<DatosRegla> & Pick<DatosRegla, "detalle">): DatosRegla => ({ instrumentoId: null, condicion: "LIBRE", nivel: null, accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, ...c });
  it("sin reglas de portafolio, no hay generales", () => {
    expect(leerGeneralesPropuestos([], HOY).generales).toEqual({ minimo: null, excepciones: [], sinTopeDePeso: false });
  });
  it("el mínimo del importador con su excepción en el texto: el mínimo sale por nivel y el texto queda como excepción", () => {
    const vieja = general({ condicion: "MONTO_ORDEN_BAJO", nivel: "100000", detalle: "no vender < $ 100.000 por orden (excepción: venta total)" });
    const l = leerGeneralesPropuestos([vieja], HOY);
    expect(l.generales).toEqual({ minimo: "100000", excepciones: ["no vender < $ 100.000 por orden (excepción: venta total)"], sinTopeDePeso: false });
    expect(l.origen).toBe("PROPUESTA");
    expect(l.reclamadas).toEqual([vieja]);
  });
  it("un mínimo sin excepción en su texto es GUARDADA si ya es el texto canónico", () => {
    const l = leerGeneralesPropuestos([general({ condicion: "MONTO_ORDEN_BAJO", nivel: "100000", detalle: "Mínimo por orden: $ 100.000" })], HOY);
    expect(l.origen).toBe("GUARDADA");
  });
  it("B1 · el texto propio del mínimo no se pierde sin verse: sale como textoPropio (y el canónico, no)", () => {
    const propio = general({ condicion: "MONTO_ORDEN_BAJO", nivel: "100000", detalle: "no vender por menos de cien mil (criterio del dueño)" });
    const l = leerGeneralesPropuestos([propio], HOY);
    expect(l.textoPropio).toBe(propio.detalle);
    expect(l.generales.excepciones).toEqual([]);
    expect(leerGeneralesPropuestos([general({ condicion: "MONTO_ORDEN_BAJO", nivel: "100000", detalle: "Mínimo por orden: $ 100.000" })], HOY).textoPropio).toBeNull();
    expect(leerGeneralesPropuestos([general({ condicion: "MONTO_ORDEN_BAJO", nivel: "100000", detalle: "no vender < $ 100.000 (excepción: venta total)" })], HOY).textoPropio).toBeNull();
    expect(propuestaDesdePlan([propio], HOY).generalesTextoMinimo).toBe(propio.detalle);
  });
  it("las otras reglas de portafolio se conservan", () => {
    const otra = general({ detalle: "criterio general" });
    expect(leerGeneralesPropuestos([otra], HOY).conservadas).toEqual([otra]);
  });
});

describe("propuestaDesdePlan", () => {
  it("una fila por cada especie con reglas vigentes, ordenadas, más los generales; no inventa especies", () => {
    const reglas = [
      regla({ instrumentoId: "FICT-B", accion: "NO_COMPRAR", detalle: "Mi plan: no comprar." }),
      regla({ instrumentoId: "FICT-A", accion: "NO_ACTUAR", detalle: "No tocar" }),
      regla({ instrumentoId: "FICT-C", accion: "NO_VENDER", detalle: "x", plazoHasta: new Date("2027-01-01T00:00:00Z") }),
    ];
    const p = propuestaDesdePlan(reglas, HOY);
    expect(p.especies.map((e) => e.fila.especieId)).toEqual(["FICT-A", "FICT-B"]);
    expect(p.especies.map((e) => e.origen)).toEqual(["PROPUESTA", "GUARDADA"]);
  });
  it("es pura: no cambia lo que lee", () => {
    const reglas = [regla({ accion: "NO_ACTUAR", detalle: "No tocar" })];
    const antes = JSON.stringify(reglas, (_k, v) => (typeof v === "bigint" ? String(v) : v));
    propuestaDesdePlan(reglas, HOY);
    expect(JSON.stringify(reglas, (_k, v) => (typeof v === "bigint" ? String(v) : v))).toBe(antes);
  });
});
