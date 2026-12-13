// El plegable «Su plan» de la hoja de vida (HOJA-DP): la regla vigente de la especie, el historial de sus cambios entre versiones
// (aparece, cambia de nivel, de acción o de plazo, o desaparece) y las decisiones con su resultado a 30 y 90 días o «pendiente». Puro.
// Datos inventados: FICTICIA-A, reglas y fechas de 2027.
import { describe, expect, it } from "vitest";
import { armarPlan } from "@/operar/hoja/plan";
import { armarRenglonPlan } from "@/operar/hoja/renglones";
import type { Seccion } from "@/operar/hoja/tipos";
import { D, decision, dia, especieViva, regla, resultado, versionPlan } from "./ficticio";

function ok<T>(s: Seccion<T>): T {
  if (s.tipo !== "OK") throw new Error(`se esperaba OK y llegó ${JSON.stringify(s)}`);
  return s.valor;
}
const r = (id: string, o: Parameters<typeof regla>[0] = {}) => regla({ id, ...o });
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Un resumen corto de cada cambio, para leer las pruebas. */
const resumen = (d: ReturnType<typeof ok<ReturnType<typeof armarPlan> extends Seccion<infer T> ? T : never>>) =>
  d.cambios.map((c) => [`v${c.desde}→v${c.hasta}`, c.cambios.map((x) => (x.tipo === "CAMBIA" ? `${x.tipo}:${x.campos.join("+")}` : x.tipo))]);

describe("armarPlan · la regla vigente", () => {
  it("es la del renglón «Su plan»: la misma versión y las mismas reglas de la especie, con la vigencia de la versión", () => {
    const d = especieViva({
      versionPlan: 2, reglas: [r("r2")],
      versionesPlan: [versionPlan(1, "2027-01-04", [r("r1")]), versionPlan(2, "2027-03-01", [r("r2")])],
    });
    const plan = ok(armarPlan(d));
    const renglon = ok(armarRenglonPlan(d));
    expect([plan.vigente!.version, plan.vigente!.reglas]).toEqual([renglon.version, renglon.reglas]);
    expect(iso(plan.vigente!.vigenteDesde!)).toBe("2027-03-01");
  });

  it("si la especie ya no tiene regla en la versión vigente, no hay vigente, pero el historial queda", () => {
    const d = especieViva({ versionPlan: 2, reglas: [], versionesPlan: [versionPlan(1, "2027-01-04", [r("r1")]), versionPlan(2, "2027-03-01", [])] });
    const plan = ok(armarPlan(d));
    expect(plan.vigente).toBeNull();
    expect(resumen(plan)).toEqual([["v1→v2", ["DESAPARECE"]]]);
  });
});

describe("armarPlan · cómo cambió entre versiones", () => {
  const nivel = (n: number) => ({ nivel: D(n) });

  it("aparece: una regla que la versión anterior no tenía", () => {
    const d = especieViva({ versionPlan: 2, reglas: [r("b")], versionesPlan: [versionPlan(1, "2027-01-04", []), versionPlan(2, "2027-03-01", [r("b", nivel(9))])] });
    const [c] = ok(armarPlan(d)).cambios;
    expect([c!.desde, c!.hasta, iso(c!.vigenteDesde), c!.cambios.map((x) => x.tipo)]).toEqual([1, 2, "2027-03-01", ["APARECE"]]);
    expect(c!.cambios[0]).toMatchObject({ tipo: "APARECE", regla: { id: "b" } });
  });

  it("cambia de nivel: con el antes y el después y el campo que cambió", () => {
    const d = especieViva({ versionPlan: 2, reglas: [r("b")], versionesPlan: [versionPlan(1, "2027-01-04", [r("a", nivel(9))]), versionPlan(2, "2027-03-01", [r("b", nivel(10))])] });
    const c = ok(armarPlan(d)).cambios[0]!.cambios[0]!;
    expect(c).toMatchObject({ tipo: "CAMBIA", campos: ["nivel"] });
    if (c.tipo !== "CAMBIA") throw new Error("cambia");
    expect([c.antes.nivel!.toString(), c.despues.nivel!.toString()]).toEqual(["9", "10"]);
  });

  it("cambia de acción, de plazo y de cantidad (cada campo, por su nombre)", () => {
    const base = { condicion: "CIERRE_SOBRE" as const, nivel: D(9) };
    const casos: [string, Parameters<typeof regla>[0], string[]][] = [
      ["acción", { accion: "NO_ACTUAR" }, ["accion"]],
      ["plazo", { plazoHasta: dia("2027-12-31") }, ["plazo"]],
      ["cantidad", { cantidad: 7n }, ["cantidad"]],
      ["nivel y plazo", { nivel: D(11), plazoHasta: dia("2027-12-31") }, ["nivel", "plazo"]],
    ];
    for (const [, cambio, campos] of casos) {
      const d = especieViva({ versionPlan: 2, versionesPlan: [versionPlan(1, "2027-01-04", [r("a", { ...base, accion: "VENDER", cantidad: null, plazoHasta: null })]), versionPlan(2, "2027-03-01", [r("b", { ...base, accion: "VENDER", cantidad: null, plazoHasta: null, ...cambio })])] });
      const c = ok(armarPlan(d)).cambios[0]!.cambios[0]!;
      expect(c.tipo === "CAMBIA" && c.campos).toEqual(campos);
    }
  });

  it("desaparece: una regla que la versión siguiente ya no trae", () => {
    const d = especieViva({ versionPlan: 2, versionesPlan: [versionPlan(1, "2027-01-04", [r("a")]), versionPlan(2, "2027-03-01", [])] });
    expect(ok(armarPlan(d)).cambios[0]!.cambios.map((x) => x.tipo)).toEqual(["DESAPARECE"]);
  });

  it("lo que no cambió no es un cambio: se cuenta como igual y una versión sin cambios no abre un renglón", () => {
    const d = especieViva({
      versionPlan: 3,
      versionesPlan: [
        versionPlan(1, "2027-01-04", [r("a", { nivel: D(9) }), r("x", { condicion: "CIERRE_SOBRE", nivel: D(20) })]),
        versionPlan(2, "2027-02-01", [r("a2", { nivel: D(9) }), r("x2", { condicion: "CIERRE_SOBRE", nivel: D(20) })]),
        versionPlan(3, "2027-03-01", [r("a3", { nivel: D(9) }), r("x3", { condicion: "CIERRE_SOBRE", nivel: D(22) })]),
      ],
    });
    const plan = ok(armarPlan(d));
    expect(resumen(plan)).toEqual([["v2→v3", ["CAMBIA:nivel"]]]);
    expect(plan.cambios[0]!.iguales).toBe(1);
  });

  it("las reglas se emparejan por su condición, no por su id (el id es distinto en cada versión)", () => {
    const d = especieViva({ versionPlan: 2, versionesPlan: [versionPlan(1, "2027-01-04", [r("v1-a", { condicion: "CIERRE_BAJO", nivel: D(9) })]), versionPlan(2, "2027-03-01", [r("v2-zzz", { condicion: "CIERRE_BAJO", nivel: D(8) })])] });
    expect(resumen(ok(armarPlan(d)))).toEqual([["v1→v2", ["CAMBIA:nivel"]]]);
  });

  it("cambiar de condición es que una desaparece y otra aparece", () => {
    const d = especieViva({ versionPlan: 2, versionesPlan: [versionPlan(1, "2027-01-04", [r("a", { condicion: "CIERRE_BAJO" })]), versionPlan(2, "2027-03-01", [r("b", { condicion: "CIERRE_SOBRE" })])] });
    expect(ok(armarPlan(d)).cambios[0]!.cambios.map((x) => x.tipo).sort()).toEqual(["APARECE", "DESAPARECE"]);
  });

  it("con dos reglas de la misma condición, las idénticas son iguales y no se cruzan con la que cambió", () => {
    const antes = [r("a", { nivel: D(9) }), r("b", { nivel: D(12) })];
    const despues = [r("c", { nivel: D(12) }), r("d", { nivel: D(9.5) })];
    const d = especieViva({ versionPlan: 2, versionesPlan: [versionPlan(1, "2027-01-04", antes), versionPlan(2, "2027-03-01", despues)] });
    const c = ok(armarPlan(d)).cambios[0]!;
    expect([c.iguales, c.cambios.map((x) => x.tipo)]).toEqual([1, ["CAMBIA"]]);
    const cambio = c.cambios[0]!;
    expect(cambio.tipo === "CAMBIA" && [cambio.antes.nivel!.toString(), cambio.despues.nivel!.toString()]).toEqual(["9", "9.5"]);
  });

  it("lo más reciente arriba, y una versión que todavía no rige (vigente desde después de hoy) no cuenta", () => {
    const d = especieViva({
      versionPlan: 2,
      versionesPlan: [versionPlan(1, "2027-01-04", []), versionPlan(2, "2027-03-01", [r("a")]), versionPlan(3, "2027-05-01", []), versionPlan(4, "2027-07-01", [r("z")])],
    });
    expect(resumen(ok(armarPlan(d)))).toEqual([["v2→v3", ["DESAPARECE"]], ["v1→v2", ["APARECE"]]]);
  });

  it("ignora las reglas de portafolio o de otra especie que llegaran en una versión", () => {
    const d = especieViva({ versionPlan: 2, versionesPlan: [versionPlan(1, "2027-01-04", []), versionPlan(2, "2027-03-01", [r("p", { instrumentoId: null }), r("o", { instrumentoId: "otra" })])] });
    expect(armarPlan(d)).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_REGLA" }); // ninguna es de la especie: no hay nada que contar
    const conUna = especieViva({ versionPlan: 2, versionesPlan: [versionPlan(1, "2027-01-04", [r("p", { instrumentoId: null })]), versionPlan(2, "2027-03-01", [r("p2", { instrumentoId: null }), r("a")])] });
    expect(ok(armarPlan(conUna)).cambios.map((c) => c.cambios.map((x) => x.tipo))).toEqual([["APARECE"]]);
  });
});

describe("armarPlan · las decisiones y su resultado a 30 y 90 días", () => {
  const con = (decisiones: ReturnType<typeof decision>[], resultados: ReturnType<typeof resultado>[]) =>
    especieViva({ versionPlan: 1, reglas: [r("a")], versionesPlan: [versionPlan(1, "2027-01-04", [r("a")])], decisiones, resultadosDecisiones: new Map(resultados.map((x) => [x.decisionId, x])) });

  it("cada decisión con su resultado medido: veredicto y pesos a 30 y a 90 días", () => {
    const [x] = ok(armarPlan(con([decision({ id: "d1" })], [resultado("d1", { veredicto: "FUNCIONO", resultadoPesos: D(120) }, { veredicto: "NO_FUNCIONO", resultadoPesos: D(-40) })]))).decisiones;
    expect([x!.id, iso(x!.fecha), x!.accion, x!.cantidad]).toEqual(["d1", "2027-03-09", "COMPRAR", 100n]);
    expect(x!.d30).toMatchObject({ estado: "MEDIDO", veredicto: "FUNCIONO" });
    expect(x!.d90).toMatchObject({ estado: "MEDIDO", veredicto: "NO_FUNCIONO" });
    expect([x!.d30.estado === "MEDIDO" && x!.d30.resultadoPesos!.toString(), x!.d90.estado === "MEDIDO" && x!.d90.resultadoPesos!.toString()]).toEqual(["120", "-40"]);
  });

  it("pendiente: sin veredicto ni cifras, no un 0", () => {
    const [x] = ok(armarPlan(con([decision({ id: "d1" })], [resultado("d1", { estado: "CALCULADO" }, { estado: "PENDIENTE", veredicto: null, resultadoPesos: null, resultadoPrecio: null })]))).decisiones;
    expect(x!.d90).toEqual({ estado: "PENDIENTE" });
  });

  it("sin precio o sin orden: lo dice; sin resultado calculado para la decisión, «sin resultado», nunca un veredicto inventado", () => {
    const plan = ok(armarPlan(con(
      [decision({ id: "d1" }), decision({ id: "d2", fechaDecision: dia("2027-03-08") }), decision({ id: "d3", fechaDecision: dia("2027-03-07") })],
      [resultado("d1", { estado: "SIN_PRECIO", veredicto: null, resultadoPesos: null }, { estado: "SIN_ORDEN", veredicto: null, resultadoPesos: null }), resultado("d2")],
    )));
    expect([plan.decisiones[0]!.d30, plan.decisiones[0]!.d90]).toEqual([{ estado: "SIN_PRECIO" }, { estado: "SIN_ORDEN" }]);
    expect([plan.decisiones[2]!.d30, plan.decisiones[2]!.d90]).toEqual([{ estado: "SIN_RESULTADO" }, { estado: "SIN_RESULTADO" }]);
  });

  it("una escisión en la ventana: se mide sin veredicto y lo avisa", () => {
    const [x] = ok(armarPlan(con([decision({ id: "d1" })], [resultado("d1", { veredicto: null, escisionEnVentana: true })]))).decisiones;
    expect(x!.d30).toMatchObject({ estado: "MEDIDO", veredicto: null, escisionEnVentana: true });
  });

  it("lo más reciente arriba; la decisión que otra corrigió no se lista (se mide la corrección)", () => {
    const plan = ok(armarPlan(con([
      decision({ id: "vieja", fechaDecision: dia("2027-01-10") }),
      decision({ id: "nueva", fechaDecision: dia("2027-05-10") }),
      decision({ id: "corregida", fechaDecision: dia("2027-05-11"), reemplazadaPor: { id: "nueva", fechaDecision: dia("2027-05-10") } }),
    ], [])));
    expect(plan.decisiones.map((x) => x.id)).toEqual(["nueva", "vieja"]);
  });

  it("la regla que cita y si es una excepción se pasan tal cual", () => {
    const [x] = ok(armarPlan(con([decision({ id: "d1", excepcion: true, regla: { id: "a", condicion: "CIERRE_BAJO", nivel: D(9), accion: "VENDER", nemotecnico: "FICTICIA-A" } })], []))).decisiones;
    expect([x!.excepcion, x!.reglaId]).toEqual([true, "a"]);
  });

  it("si el diario se cortó (más decisiones que el tope), la hoja lo dice", () => {
    expect(ok(armarPlan({ ...con([decision({ id: "d1" })], []), decisionesCortadas: true })).decisionesCortadas).toBe(true);
    expect(ok(armarPlan(con([decision({ id: "d1" })], []))).decisionesCortadas).toBe(false);
  });
});

describe("armarPlan · sin nada", () => {
  it("sin regla en ninguna versión y sin decisiones: datos insuficientes SIN_REGLA", () => {
    expect(armarPlan(especieViva({ versionesPlan: [versionPlan(1, "2027-01-04", [])] }))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_REGLA" });
    expect(armarPlan(especieViva())).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_REGLA" });
  });

  it("sin regla pero con decisiones: la sección existe (el diario cuenta)", () => {
    expect(armarPlan(especieViva({ decisiones: [decision({ id: "d1" })] })).tipo).toBe("OK");
  });
});
