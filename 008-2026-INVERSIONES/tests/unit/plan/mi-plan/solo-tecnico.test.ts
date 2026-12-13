// «Mi plan» · N1/N2/N3 (enfoque de Fábrica): una especie con una forma que la fila NO representa fielmente es de SOLO LECTURA.
// «Guardar todo» la deja INTACTA (mismo conjunto de reglas por claveRegla y mismo veredicto del motor), «Guardar esta especie»
// la rechaza (ESPECIE_SOLO_TECNICO) y las demás filas sí se guardan. Una sola función pura (`leerEspecie(...).tecnica`) lo decide.
// Para las que NO son raras, la ida y vuelta es exacta. Datos inventados (FICT*), 2027.
import { describe, expect, it } from "vitest";
import { leerEspecie } from "@/plan/mi-plan/propuesta";
import { reglasDeFila } from "@/plan/mi-plan/reglas-de-fila";
import type { DatosRegla } from "@/plan/validar";
import { HOY, claves, dia, fila, guardar, porEspecie, porTodo, regla, veredictos } from "./base-falsa";

const noVender = regla({ accion: "NO_VENDER", detalle: "Mi plan: no vender." });
const noComprar = regla({ accion: "NO_COMPRAR", detalle: "Mi plan: no comprar." });
const ventaSobre = regla({ accion: "VENDER", condicion: "CIERRE_SOBRE", nivel: "1200", cantidad: 50n, detalle: "Si cierra sobre el nivel, vender 50 (ficticia)" });
const ventaBajo = regla({ accion: "VENDER", condicion: "CIERRE_BAJO", nivel: "900", cantidad: 5n, detalle: "Si cierra bajo el nivel, vender 5 (ficticia)" });
const compraBajo = regla({ accion: "COMPRAR", condicion: "CIERRE_BAJO", nivel: "480", cantidad: 10n, detalle: "Comprar 10 si cierra bajo (ficticia)" });
const compraBajo2 = regla({ accion: "COMPRAR", condicion: "CIERRE_BAJO", nivel: "400", detalle: "Otra compra bajo (ficticia)" });

const RARAS: ReadonlyArray<readonly [string, DatosRegla[]]> = [
  ["N1 · NO_VENDER + NO_COMPRAR con texto propio (C2)", [noVender, regla({ accion: "NO_COMPRAR", detalle: "No compro más este año (ficticia)" })]],
  ["N1 · NO_COMPRAR + NO_VENDER con texto propio (C2b)", [noComprar, regla({ accion: "NO_VENDER", detalle: "No vendo hasta el dividendo (ficticia)" })]],
  ["N1 · NO_VENDER + NO_TOCAR (C3)", [noVender, regla({ accion: "NO_TOCAR", detalle: "Congelada (ficticia)" })]],
  ["N2 · NO_VENDER sin plazo + condicional de venta con plazo (C8)", [noVender, regla({ accion: "VENDER", condicion: "CIERRE_SOBRE", nivel: "1200", detalle: "Vender sobre, con plazo (ficticia)", plazoHasta: dia("2027-12-30") })]],
  ["N3 · prohibiciones con plazos distintos (C7)", [noComprar, regla({ accion: "NO_VENDER", detalle: "propia (ficticia)", plazoHasta: dia("2027-09-01") })]],
  ["N3 · dos condicionales de venta del mismo lado (forma del importador, I1c)", [regla({ accion: "NO_ACTUAR", detalle: "Mantener — Si cierra < $ 900, vender 5 (ficticia)" }), ventaBajo, ventaSobre]],
  ["N3 · dos condicionales de compra distintas (C10)", [compraBajo, compraBajo2]],
  ["N3 · NO_VENDER + dos condicionales de venta", [noVender, ventaSobre, ventaBajo]],
  ["otra · NO_COMPRAR + una condicional de compra (la fila no la lee)", [noComprar, compraBajo]],
];

describe("una especie rara es de solo lectura", () => {
  it.each(RARAS)("%s · la función pura la marca técnica", (_t, reglas) => {
    expect(leerEspecie("FICT-A", reglas, HOY).tecnica).toBe(true);
  });

  it.each(RARAS)("%s · «Guardar todo» la deja idéntica (mismo conjunto y mismo veredicto) y guarda la otra fila", async (_t, reglas) => {
    const g = await guardar(reglas, porTodo([fila({ comprar: "SI", vender: "NO" }), fila({ comprar: "NO" }, "FICT-B")]));
    if (!g.ok) throw new Error(`rechazó: ${g.codigo} ${g.campos.join()}`);
    const deA = g.reglas.filter((r) => r.instrumentoId === "FICT-A");
    expect(claves(deA)).toEqual(claves(reglas));
    expect(veredictos(deA)).toEqual(veredictos(reglas));
    expect(g.reglas.filter((r) => r.instrumentoId === "FICT-B").map((r) => r.accion)).toEqual(["NO_COMPRAR"]);
    expect(g.transacciones).toBe(1);
  });

  it.each(RARAS)("%s · «Guardar esta especie» se rechaza (ESPECIE_SOLO_TECNICO) y no escribe nada", async (_t, reglas) => {
    for (const f of [fila(), fila({ vender: "NO" }), fila({ comprar: "NO", vender: "NO" })]) {
      const g = await guardar(reglas, porEspecie(f));
      expect(g).toMatchObject({ ok: false, codigo: "ESPECIE_SOLO_TECNICO", transacciones: 0 });
    }
  });

  it("aunque el pedido a mano traiga la fila rara «por definir», «Guardar todo» no la traduce ni la rechaza", async () => {
    const g = await guardar(RARAS[0]![1], porTodo([fila({ comprar: null }), fila({ vender: "NO" }, "FICT-B")]));
    expect(g.ok).toBe(true);
  });
});

describe("B4 · guardarMiPlan rechaza por sí mismo las especies repetidas (sin depender del lector)", () => {
  it("dos filas de la misma especie: DATOS_INVALIDOS con filas[1].especie:ESPECIE_REPETIDA y nada escrito", async () => {
    const g = await guardar([noVender], porTodo([fila({ vender: "NO" }), fila({ comprar: "NO" })]));
    expect(g).toMatchObject({ ok: false, codigo: "DATOS_INVALIDOS", campos: ["filas[1].especie:ESPECIE_REPETIDA"], transacciones: 0 });
  });
});

/** Especies que la fila SÍ representa: lo que hace el sistema al guardar, y lo que deja el importador. */
const NORMALES: ReadonlyArray<readonly [string, DatosRegla[]]> = [
  ["sin reglas", []],
  ["NO_VENDER", [noVender]],
  ["NO_COMPRAR", [noComprar]],
  ["NO_TOCAR con plazo", [regla({ accion: "NO_TOCAR", detalle: "Mi plan: no comprar ni vender.", plazoHasta: dia("2027-09-30") })]],
  ["NO_VENDER propio + su condicional del mismo plazo", [regla({ accion: "NO_VENDER", detalle: "Mi plan: no vender.", plazoHasta: dia("2027-09-30") }), regla({ accion: "VENDER", condicion: "CIERRE_BAJO", nivel: "1250", cantidad: 300n, detalle: "Vender si el precio de su orden es menor o igual que $ 1.250: 300 acciones.", plazoHasta: dia("2027-09-30") })]],
  ["NO_VENDER + nota", [noVender, regla({ accion: "NO_ACTUAR", condicion: "LIBRE", detalle: "revisar en junio" })]],
  ["una condicional suelta de compra, sin prohibición", [compraBajo]],
  ["una condicional suelta de venta, sin prohibición", [ventaSobre]],
  ["un mínimo propio de la especie", [regla({ accion: "NO_ACTUAR", condicion: "MONTO_ORDEN_BAJO", nivel: "50000", detalle: "mínimo propio (ficticia)" })]],
  ["NO_VENDER duplicado con otro texto (misma huella)", [noVender, regla({ accion: "NO_VENDER", detalle: "otro texto" })]],
];

describe("las especies que la fila representa: ida y vuelta exacta", () => {
  it.each(NORMALES)("%s · no es técnica y guardar la fila tal como se lee no cambia el veredicto", async (_t, reglas) => {
    const l = leerEspecie("FICT-A", reglas, HOY);
    expect(l.tecnica).toBe(false);
    const f = { ...l.fila, especieId: "FICT-A" };
    const conOtra = [...reglas, regla({ accion: "NO_COMPRAR", detalle: "Mi plan: no comprar." }, "FICT-B")]; // un plan sin ninguna regla no se guarda
    const g = await guardar(conOtra, porEspecie(f));
    if (!g.ok) throw new Error(`rechazó: ${g.codigo}`);
    expect(veredictos(g.reglas)).toEqual(veredictos(conOtra));
  });

  it.each(NORMALES.filter(([t]) => !t.includes("duplicado")))("%s · lo que la fila escribe es EXACTAMENTE lo que reclama (mismo conjunto por claveRegla)", (_t, reglas) => {
    const l = leerEspecie("FICT-A", reglas, HOY);
    if (l.origen !== "GUARDADA") return;
    const re = reglasDeFila(l.fila);
    expect(re.ok && claves(re.reglas)).toEqual(claves(l.reclamadas));
  });

  it("guardar la fila tal como se propone NUNCA deja EN_REGLA lo que antes prohibía (cualquier especie)", async () => {
    for (const [, reglas] of [...NORMALES, ...RARAS]) {
      const l = leerEspecie("FICT-A", reglas, HOY);
      if (l.fila.comprar === null || l.fila.vender === null) continue;
      const g = await guardar(reglas, porTodo([{ ...l.fila, especieId: "FICT-A" }]));
      if (!g.ok) continue;
      const antes = veredictos(reglas);
      const despues = veredictos(g.reglas);
      antes.forEach((a, i) => { if (a.endsWith("PLAN_PROHIBE")) expect(despues[i]).toBe(a); });
    }
  });
});
