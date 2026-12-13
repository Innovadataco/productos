import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { armarRenglonDividendo, armarRenglonPlan, armarRenglonProyeccion } from "@/operar/hoja/renglones";
import { escenariosEspecie } from "@/operar/decision/escenarios-especie";
import { validarParametros } from "@/proyecciones/parametros";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import { SEMILLA_PANTALLA, TRAYECTORIAS_PANTALLA } from "@/app/proyecciones/controles";
import { accion, diasHabiles, entradas, serieAleatoria, dia as diaP } from "../../proyecciones/ficticio";
import { D, dia, especieViva, proximo, proximoUsd, regla } from "./ficticio";
import type { Seccion } from "@/operar/hoja/tipos";

function ok<T>(s: Seccion<T>): T {
  if (s.tipo !== "OK") throw new Error(`se esperaba OK y llegó ${JSON.stringify(s)}`);
  return s.valor;
}

describe("armarRenglonDividendo · «Próximo dividendo: $X · ex DD-mmm»", () => {
  it("toma el primer decreto con ex desde hoy, con su valor, su ex, su pago y el bruto estimado", () => {
    const r = ok(armarRenglonDividendo(especieViva({ proximos: [proximo()] })));
    if (r.moneda !== "COP") throw new Error("debía ser en pesos");
    expect([r.valorPorAccion.toString(), r.fechaEx.toISOString().slice(0, 10), r.fechaPago.toISOString().slice(0, 10), r.brutoEstimado!.toString()]).toEqual(["25", "2027-07-08", "2027-07-20", "1500"]);
  });

  it("con varios decretos, el de ex más cercana (no depende del orden de entrada)", () => {
    const lejos = proximo({ id: "d2", fechaEx: dia("2027-10-01") });
    const cerca = proximo({ id: "d1", fechaEx: dia("2027-07-08") });
    expect(ok(armarRenglonDividendo(especieViva({ proximos: [lejos, cerca] }))).fechaEx).toEqual(dia("2027-07-08"));
  });

  it("ignora los de otra especie y los de ex ya pasada", () => {
    const d = especieViva({ proximos: [proximo({ instrumentoId: "otra" }), proximo({ id: "viejo", fechaEx: dia("2027-06-01") })] });
    expect(armarRenglonDividendo(d)).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_DECRETOS" });
  });

  it("una ex que es hoy cuenta", () => {
    expect(armarRenglonDividendo(especieViva({ proximos: [proximo({ fechaEx: dia("2027-06-15") })] })).tipo).toBe("OK");
  });

  it("sin decretos: datos insuficientes con su motivo", () => {
    expect(armarRenglonDividendo(especieViva())).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_DECRETOS" });
  });
});

describe("armarRenglonDividendo · M1: «Pago pendiente: $X · pago DD-mmm» (decisión de Desarrollo Inv, confirmada por Fábrica)", () => {
  // La ex ya pasó (2027-06-10, hoy es 2027-06-15) y el pago llega el 2027-06-20: hay dinero por recibir.
  const pendiente = (o: Parameters<typeof proximo>[0] = {}) => proximo({ id: "pend", fechaEx: dia("2027-06-10"), fechaPago: dia("2027-06-20"), tenencia: 60n, brutoEstimado: D(1500), ...o });

  it("caso 1 · hay un decreto con ex ≥ hoy: se toma ese, aunque haya además un pago pendiente", () => {
    const r = ok(armarRenglonDividendo(especieViva({ proximos: [proximo()], pagosPendientes: [pendiente()] })));
    expect([r.estado, r.fechaEx.toISOString().slice(0, 10), r.brutoEstimado!.toString()]).toEqual(["PROXIMO", "2027-07-08", "1500"]);
  });

  it("caso 2 · sin ex ≥ hoy pero con ex pasada y pago ≥ hoy: «Pago pendiente» con el monto por recibir y su fecha de pago", () => {
    const r = ok(armarRenglonDividendo(especieViva({ pagosPendientes: [pendiente()] })));
    if (r.moneda !== "COP") throw new Error("debía ser en pesos");
    expect([r.estado, r.brutoEstimado!.toString(), r.fechaPago.toISOString().slice(0, 10), r.fechaEx.toISOString().slice(0, 10), r.valorPorAccion.toString()]).toEqual(["PAGO_PENDIENTE", "1500", "2027-06-20", "2027-06-10", "25"]);
  });

  it("caso 3 · solo cuando no hay ninguno: «sin decretos próximos»", () => {
    expect(armarRenglonDividendo(especieViva({ proximos: [], pagosPendientes: [] }))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_DECRETOS" });
  });

  it("un proximo normal dice PROXIMO", () => {
    expect(ok(armarRenglonDividendo(especieViva({ proximos: [proximo()] }))).estado).toBe("PROXIMO");
  });

  it("un pago que es hoy cuenta como pendiente; uno de ayer (ya pagado) no, aunque llegue en la lista: se filtra en la hoja", () => {
    expect(ok(armarRenglonDividendo(especieViva({ pagosPendientes: [pendiente({ fechaPago: dia("2027-06-15") })] }))).estado).toBe("PAGO_PENDIENTE");
    expect(armarRenglonDividendo(especieViva({ pagosPendientes: [pendiente({ fechaPago: dia("2027-06-14") })] }))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_DECRETOS" });
  });

  it("uno con ex ≥ hoy en la lista de pendientes no es un pago pendiente (es un próximo y viene por el otro lado)", () => {
    expect(armarRenglonDividendo(especieViva({ pagosPendientes: [pendiente({ fechaEx: dia("2027-06-15") })] }))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_DECRETOS" });
  });

  it("ignora los pendientes de otra especie", () => {
    expect(armarRenglonDividendo(especieViva({ pagosPendientes: [pendiente({ instrumentoId: "otra" })] }))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_DECRETOS" });
  });

  it("sin dinero por recibir (no tenía acciones al cierre previo a la ex, o no se pudo estimar) no es un pago pendiente", () => {
    expect(armarRenglonDividendo(especieViva({ pagosPendientes: [pendiente({ tenencia: 0n, brutoEstimado: D(0) })] })).tipo).toBe("DATOS_INSUFICIENTES");
    expect(armarRenglonDividendo(especieViva({ pagosPendientes: [pendiente({ tenencia: -3n, brutoEstimado: null })] })).tipo).toBe("DATOS_INSUFICIENTES");
  });

  it("con varios pendientes, el de pago más cercano (no depende del orden de entrada)", () => {
    const lejos = pendiente({ id: "p2", fechaPago: dia("2027-07-01") });
    const cerca = pendiente({ id: "p1", fechaPago: dia("2027-06-18") });
    expect(ok(armarRenglonDividendo(especieViva({ pagosPendientes: [lejos, cerca] }))).fechaPago).toEqual(dia("2027-06-18"));
  });
});

describe("armarRenglonDividendo · DIV-USD: el decreto en USD se dice con su moneda, sin convertir", () => {
  it("el próximo es el de ex más cercana entre pesos y USD; el de pesos sale con moneda COP y sin cifra en dólares", () => {
    const r = ok(armarRenglonDividendo(especieViva({ proximos: [proximo({ fechaEx: dia("2027-07-08") })], proximosUsd: [proximoUsd({ fechaEx: dia("2027-08-10"), fechaPago: dia("2027-08-20") })] })));
    if (r.moneda !== "COP") throw new Error("debía ser en pesos");
    expect([r.moneda, r.valorPorAccion.toString(), r.brutoEstimado!.toString(), r.brutoEstimadoUsd]).toEqual(["COP", "25", "1500", null]);
    expect("valorPorAccionUsd" in r).toBe(false);
  });

  it("si el de USD es el más cercano, el renglón es en USD: valor en dólares, sin bruto en pesos y con el bruto en dólares aparte", () => {
    const r = ok(armarRenglonDividendo(especieViva({ proximos: [proximo({ fechaEx: dia("2027-09-01"), fechaPago: dia("2027-09-10") })], proximosUsd: [proximoUsd()] })));
    if (r.moneda !== "USD") throw new Error("debía ser en USD");
    // El nombre dice la unidad: el valor en dólares es `valorPorAccionUsd`; `valorPorAccion` (pesos) no existe en la variante USD.
    expect([r.moneda, r.valorPorAccionUsd.toString(), r.brutoEstimado, r.brutoEstimadoUsd!.toString(), r.estado]).toEqual(["USD", "0.2", null, "12", "PROXIMO"]);
    expect("valorPorAccion" in r).toBe(false);
  });

  it("solo hay decreto en USD: no es «sin decretos»", () => {
    const r = ok(armarRenglonDividendo(especieViva({ proximosUsd: [proximoUsd()] })));
    expect([r.moneda, r.fechaEx.toISOString().slice(0, 10)]).toEqual(["USD", "2027-07-08"]);
  });

  it("un pago pendiente en USD (ex pasada, pago desde hoy, con dinero por recibir) es «Pago pendiente» en USD", () => {
    const pend = proximoUsd({ id: "pend-usd", fechaEx: dia("2027-06-10"), fechaPago: dia("2027-06-20") });
    const r = ok(armarRenglonDividendo(especieViva({ pagosPendientesUsd: [pend] })));
    expect([r.estado, r.moneda, r.brutoEstimado, r.brutoEstimadoUsd!.toString()]).toEqual(["PAGO_PENDIENTE", "USD", null, "12"]);
    const sinDinero = proximoUsd({ id: "p2", fechaEx: dia("2027-06-10"), fechaPago: dia("2027-06-20"), tenencia: 0n, brutoEstimadoUsd: D(0) });
    expect(armarRenglonDividendo(especieViva({ pagosPendientesUsd: [sinDinero] })).tipo).toBe("DATOS_INSUFICIENTES");
  });

  it("de otra especie o con ex pasada: el USD no cuenta", () => {
    expect(armarRenglonDividendo(especieViva({ proximosUsd: [proximoUsd({ instrumentoId: "otra" }), proximoUsd({ id: "v", fechaEx: dia("2027-06-01") })] }))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_DECRETOS" });
  });
});

describe("armarRenglonPlan · «Su plan: <regla>»", () => {
  it("lleva la versión y las reglas de la especie por id", () => {
    const d = especieViva({ versionPlan: 7, reglas: [regla({ id: "r2" }), regla({ id: "r1" })] });
    const r = ok(armarRenglonPlan(d));
    expect([r.version, r.reglas.map((x) => x.id)]).toEqual([7, ["r1", "r2"]]);
  });

  it("deja fuera las reglas de otra especie y las de portafolio", () => {
    const d = especieViva({ versionPlan: 7, reglas: [regla({ id: "r1", instrumentoId: "otra" }), regla({ id: "r2", instrumentoId: null }), regla({ id: "r3" })] });
    expect(ok(armarRenglonPlan(d)).reglas.map((x) => x.id)).toEqual(["r3"]);
  });

  it("sin plan vigente o sin regla de la especie: datos insuficientes, SIN_REGLA", () => {
    expect(armarRenglonPlan(especieViva({ versionPlan: null }))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_REGLA" });
    expect(armarRenglonPlan(especieViva({ versionPlan: 7, reglas: [] }))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_REGLA" });
  });
});

describe("armarRenglonProyeccion · «Proyección 12 m: <mediana> (rango p5–p95)»", () => {
  const festivos = ["2026-05-18", "2026-12-08", "2027-01-11", "2027-05-17"].map(diaP);
  const dias = diasHabiles("2026-01-05", 380, festivos);
  const cierres = serieAleatoria(dias, 100, 7);
  const accionA = accion("id-fict-a", 60, cierres);
  const historia = entradas([accionA], { noHabiles: festivos });
  const datos = especieViva({ entradas: historia });

  it("es la mediana y el rango p5–p95 de escenariosEspecie a 12 meses, desde el precio actual", () => {
    const referencia = D(131.5);
    const r = ok(armarRenglonProyeccion(datos, referencia));
    const parametros = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: TRAYECTORIAS_PANTALLA, semilla: SEMILLA_PANTALLA });
    if (!parametros.ok) throw new Error("parámetros");
    const e = escenariosEspecie({ historia, accion: accionA, referencia: 131.5, parametros: parametros.valor });
    if (e.estado !== "OK") throw new Error("escenarios");
    const a = e.abanicos.get(12)!;
    expect([r.meses, r.referencia.toString(), r.mediana, r.rango]).toEqual([12, "131.5", a.p50, { p5: a.p5, p95: a.p95 }]);
    expect(r.rango.p5).toBeLessThanOrEqual(r.mediana);
    expect(r.mediana).toBeLessThanOrEqual(r.rango.p95);
  });

  it("es determinista: la misma semilla da lo mismo", () => {
    expect(armarRenglonProyeccion(datos, D(131.5))).toEqual(armarRenglonProyeccion(datos, D(131.5)));
  });

  it("sin precio actual: datos insuficientes SIN_CIERRES, sin sortear nada", () => {
    expect(armarRenglonProyeccion(datos, null)).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });

  it("con historia corta, los datos son insuficientes por HISTORIA_CORTA y no hay cifras", () => {
    const corta = especieViva({ entradas: entradas([accion("id-fict-a", 60, cierres.slice(0, 40))], { noHabiles: festivos }) });
    expect(armarRenglonProyeccion(corta, D(100))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "HISTORIA_CORTA" });
  });

  it("sin cierres de Yahoo en la historia: SIN_CIERRES", () => {
    const sin = especieViva({ entradas: entradas([accion("id-fict-a", 60, [])], { noHabiles: festivos }) });
    expect(armarRenglonProyeccion(sin, D(100))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });

  it("una referencia no positiva no se proyecta", () => {
    expect(armarRenglonProyeccion(datos, D(0))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });
});

describe("armarRenglonProyeccion · M3(c): una especie cerrada (cantidad 0) nunca da NaN", () => {
  const festivos = ["2026-05-18", "2026-12-08", "2027-01-11", "2027-05-17"].map(diaP);
  const cierres = serieAleatoria(diasHabiles("2026-01-05", 380, festivos), 100, 7);
  const cerrada = (cantidad: number) => especieViva({ posicion: null, entradas: entradas([accion("id-fict-a", cantidad, cierres)], { noHabiles: festivos }) });
  const finitas = (r: { readonly mediana: number; readonly rango: { readonly p5: number; readonly p95: number } }) => [r.mediana, r.rango.p5, r.rango.p95].every(Number.isFinite);

  it("con base (precio actual): cifras finitas y las mismas que con 60 acciones, porque el precio no depende de la cantidad", () => {
    const r = ok(armarRenglonProyeccion(cerrada(0), D(131.5)));
    expect(finitas(r)).toBe(true);
    expect(r).toEqual(ok(armarRenglonProyeccion(cerrada(60), D(131.5))));
  });

  it("sin base (sin precio actual ni cierre): datos insuficientes SIN_CIERRES, no un 0", () => {
    expect(armarRenglonProyeccion(cerrada(0), null)).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });

  it("sin la acción en las entradas: SIN_CIERRES", () => {
    expect(armarRenglonProyeccion(especieViva({ posicion: null, entradas: entradas([], { noHabiles: festivos }) }), D(5))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });

  it("una base que no es un número finito (Infinity, desborde) no se proyecta: nunca un OK con NaN", () => {
    for (const base of [D("Infinity"), D("1e400"), D("NaN")]) {
      const r = armarRenglonProyeccion(cerrada(0), base);
      expect(r.tipo).not.toBe("OK");
    }
  });
});

describe("armarRenglonProyeccion · B4: recorta la historia a ANIOS_HISTORIA_MAX, igual que leerEntradas", () => {
  const hoy = dia("2027-06-15");
  const desde = dia("2017-06-15"); // hoy − ANIOS_HISTORIA_MAX (10) años
  const largos = serieAleatoria(diasHabiles("2015-01-05", 3300), 100, 11).filter((c) => c.dia < hoy);
  const datos = (cs: typeof largos) => especieViva({ hoy, entradas: entradas([accion("id-fict-a", 60, cs)], { hoy }) });

  it("la historia de más de 10 años no cuenta: sale lo mismo que con solo los últimos 10", () => {
    const enLaVentana = largos.filter((c) => c.dia >= desde);
    expect(largos.length).toBeGreaterThan(enLaVentana.length + 200); // la prueba tiene algo que recortar
    expect(armarRenglonProyeccion(datos(largos), D(131.5))).toEqual(armarRenglonProyeccion(datos(enLaVentana), D(131.5)));
  });

  it("un cierre justo en el borde (hoy − 10 años) cuenta; uno el día anterior, no", () => {
    const borde = largos.filter((c) => c.dia >= desde);
    const conElDeAntes = [largos.filter((c) => c.dia < desde).at(-1)!, ...borde];
    expect(conElDeAntes[0]!.dia < desde).toBe(true);
    expect(armarRenglonProyeccion(datos(conElDeAntes), D(131.5))).toEqual(armarRenglonProyeccion(datos(borde), D(131.5)));
  });

  it("si todos los cierres son anteriores a la ventana, no hay cierres: SIN_CIERRES", () => {
    expect(armarRenglonProyeccion(datos(largos.filter((c) => c.dia < desde)), D(131.5))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });
});

describe("armarRenglonProyeccion · B5: el JSDoc nombra conTurno", () => {
  it("dice que se corre dentro de `conTurno` de `@/app/proyecciones/turno`", () => {
    const fuente = readFileSync(new URL("../../../../src/operar/hoja/renglones.ts", import.meta.url), "utf8");
    const doc = /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*export function armarRenglonProyeccion/.exec(fuente)?.[1] ?? "";
    expect(doc).toContain("conTurno");
    expect(doc).toContain("@/app/proyecciones/turno");
  });
});
