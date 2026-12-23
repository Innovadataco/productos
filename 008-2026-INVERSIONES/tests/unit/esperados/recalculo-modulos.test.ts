// INV-SPEC-18 · F3b · los módulos puros del recálculo: la cabida de las columnas (cabida.ts), los códigos de error y la huella de un fallo (errores.ts),
// los argumentos y la salida del CLI (argumentos.ts) y los objetivos que salen del contexto leído (objetivos.ts). Datos ficticios.
import { describe, expect, it } from "vitest";
import { leerArgumentosRecalculo, salidaExito, salidaFallo, salidaUso, USO_RECALCULAR_ESPERADOS } from "@/esperados/argumentos";
import { cabeEnLasColumnas, exigirCabidaDelPlan } from "@/esperados/cabida";
import type { ContextoRecalculo } from "@/esperados/contexto";
import { ErrorEsperados, codigoDeError, comoErrorEsperados, huellaDeFallo } from "@/esperados/errores";
import { calcularObjetivos } from "@/esperados/objetivos";
import { claveDeEsperado, planificar } from "@/esperados/planificar";
import { D, F, FICT_A, FICT_B, TENENCIA_100, decreto, dia, esperado, grupo, trmDelDia } from "./apoyo";

describe("cabida: lo que entra en las columnas (NUMERIC(24,6), (20,6), (12,10), (20,8) y BIGINT)", () => {
  it("un esperado normal cabe", () => expect(cabeEnLasColumnas(esperado())).toBe(true));

  it.each([
    ["monto de 18 cifras enteras", { bruto: D("999999999999999999.999999") }, true],
    ["monto de 19 cifras enteras", { bruto: D("1000000000000000000") }, false],
    ["monto con 7 decimales (la base lo redondearía en silencio)", { brutoCop: D("1.0000001") }, false],
    ["neto con 19 cifras enteras", { netoCop: D("1000000000000000000.00") }, false],
    ["valor por acción de 15 cifras enteras", { valorPorAccion: D("100000000000000") }, false],
    ["tasa con 11 decimales", { retencionTasa: D("0.33333333333") }, false],
    ["tasa de 10 decimales", { retencionTasa: D("0.3333333333") }, true],
    ["TRM con 9 decimales", { trmValor: D("3950.123456789") }, false],
    ["TRM de 13 cifras enteras", { trmValor: D("1000000000000") }, false],
    ["cantidad en el tope de BIGINT", { cantidad: 9_223_372_036_854_775_807n }, true],
    ["cantidad un paso sobre el tope de BIGINT", { cantidad: 9_223_372_036_854_775_808n }, false],
    ["cantidad un paso bajo el piso de BIGINT", { cantidad: -9_223_372_036_854_775_809n }, false],
    ["un monto que no es un número (NaN)", { bruto: D(NaN) }, false],
  ] as const)("%s → %s", (_caso, cambios, cabe) => {
    expect(cabeEnLasColumnas(esperado(cambios))).toBe(cabe);
  });

  it("exigirCabidaDelPlan: VALOR_FUERA_DE_RANGO sin repetir el valor; un plan que cabe pasa", () => {
    const grande = esperado({ bruto: D("1000000000000000000") });
    const plan = planificar([grande], []);
    const error = (() => { try { exigirCabidaDelPlan(plan); return null; } catch (e) { return e; } })();
    expect(error).toBeInstanceOf(ErrorEsperados);
    expect(error).toMatchObject({ codigo: "VALOR_FUERA_DE_RANGO", message: "VALOR_FUERA_DE_RANGO" });
    expect(() => exigirCabidaDelPlan(planificar([esperado()], []))).not.toThrow();
  });
});

describe("errores: solo un código, nunca el mensaje", () => {
  it("un ErrorEsperados con código válido lo conserva; cualquier otro error es ERROR_INTERNO", () => {
    expect(codigoDeError(new ErrorEsperados("VALOR_FUERA_DE_RANGO"))).toBe("VALOR_FUERA_DE_RANGO");
    expect(codigoDeError(new Error("falló con FICT 4.29"))).toBe("ERROR_INTERNO");
    expect(codigoDeError(new ErrorEsperados("código con espacios 4.29"))).toBe("ERROR_INTERNO");
    expect(codigoDeError(null)).toBe("ERROR_INTERNO");
    expect(codigoDeError("texto")).toBe("ERROR_INTERNO");
  });

  it("la huella de un fallo lleva los conteos en 0 y solo el código", () => {
    expect(huellaDeFallo("decreto", new Error("secreto 4.29"))).toBe("[esperados] origen=decreto nuevos=0 versiones=0 anulados=0 sin_cambios=0 provisionales=0 revisar=0 codigo=ERROR_INTERNO");
    expect(huellaDeFallo("cli", new ErrorEsperados("CONFLICTO_CONCURRENTE"))).toContain("origen=cli ");
    expect(huellaDeFallo("cli", new ErrorEsperados("CONFLICTO_CONCURRENTE"))).toMatch(/codigo=CONFLICTO_CONCURRENTE$/);
  });

  it("comoErrorEsperados conserva el propio y vuelve ERROR_INTERNO a los demás sin su mensaje", () => {
    const propio = new ErrorEsperados("X1");
    expect(comoErrorEsperados(propio)).toBe(propio);
    const otro = comoErrorEsperados(new Error("falló con FICT"));
    expect([otro.codigo, otro.message]).toEqual(["ERROR_INTERNO", "ERROR_INTERNO"]);
  });
});

describe("argumentos y salida del CLI", () => {
  it("sin argumentos es ensayo; --aplicar escribe", () => {
    expect(leerArgumentosRecalculo([])).toEqual({ ok: true, aplicar: false });
    expect(leerArgumentosRecalculo(["--aplicar"])).toEqual({ ok: true, aplicar: true });
  });

  it.each([[["--desconocido"]], [["suelto"]], [["--aplicar", "--aplicar"]], [["--especie", "FICT"]], [["--"]], [["--aplicar=1"]]])("%j sale con uso", (args) => {
    expect(leerArgumentosRecalculo(args)).toEqual({ ok: false });
  });

  it("el uso sale por stderr con código 2 y no repite lo escrito", () => {
    expect(salidaUso()).toEqual({ codigoSalida: 2, lineas: [], errores: [USO_RECALCULAR_ESPERADOS] });
    expect(USO_RECALCULAR_ESPERADOS.startsWith("Uso: npx tsx scripts/recalcular-esperados.ts [--aplicar]")).toBe(true);
  });

  it("éxito: la huella y, solo con conteos, lo que hizo o haría", () => {
    const conteos = { nuevos: 2, versiones: 1, anulados: 1, sinCambios: 5, provisionales: 0, revisar: 0, intactos: 0 };
    const r = { conteos, escritas: 4, huella: "[esperados] origen=cli nuevos=2 versiones=1 anulados=1 sin_cambios=5 provisionales=0 revisar=0 codigo=OK" };
    expect(salidaExito(r, true)).toEqual({ codigoSalida: 0, lineas: [r.huella, "Escritas 4 versiones de esperados."], errores: [] });
    expect(salidaExito({ ...r, escritas: 0 }, false).lineas[1]).toBe("Ensayo: no se escribió nada. Con --aplicar se escribirían 4 versiones de esperados.");
  });

  it("fallo: código 1 y la huella con el código, sin el mensaje del error", () => {
    const s = salidaFallo(new Error("Can't reach database server at 127.0.0.1"));
    expect(s.codigoSalida).toBe(1);
    expect(s.errores.join("\n")).toMatch(/codigo=ERROR_INTERNO/);
    expect(s.errores.join("\n")).not.toContain("127.0.0.1");
  });
});

describe("objetivos: del contexto leído a los esperados", () => {
  const base = (c: Partial<ContextoRecalculo> = {}): ContextoRecalculo => ({
    decretos: { vigentes: [], anulados: [] }, movimientos: new Map([[FICT_A, TENENCIA_100], [FICT_B, TENENCIA_100]]), grupos: [],
    trmPorFechaDePago: new Map(), trmDePagosReales: new Map(), parametro: null, guardados: [], ...c,
  });

  it("sin decretos no hay esperados", () => expect(calcularObjetivos(base(), F.hoy)).toEqual([]));

  it("un esperado por clave de decreto, también el anulado", () => {
    const c = base({ decretos: { vigentes: [decreto({ cuota: 1 }), decreto({ id: "d2", cuota: 2, instrumentoId: FICT_B })], anulados: [decreto({ id: "d3", cuota: 3, anulada: true })] } });
    const r = calcularObjetivos(c, F.hoy);
    expect(r.map((e) => [e.instrumentoId, e.cuota, e.estado])).toEqual([[FICT_A, 1, "ESPERADO"], [FICT_B, 2, "ESPERADO"], [FICT_A, 3, "ANULADO"]]);
  });

  it("una especie sin tenencia no crea un SIN_DERECHO ni un ANULADO nuevo; con un esperado vigente previo, sí lo actualiza", () => {
    const sinTenencia = new Map([[FICT_A, []]]);
    const vigentes = [decreto()];
    const anulados = [decreto({ id: "d3", cuota: 3, anulada: true })];
    expect(calcularObjetivos(base({ movimientos: sinTenencia, decretos: { vigentes, anulados } }), F.hoy)).toEqual([]);
    const previo = { ...esperado({ cantidad: 100n }), clave: claveDeEsperado(esperado()), version: 1 };
    const e = calcularObjetivos(base({ movimientos: sinTenencia, decretos: { vigentes, anulados }, guardados: [previo] }), F.hoy);
    expect(e.map((x) => [x.cuota, x.estado])).toEqual([[1, "SIN_DERECHO"]]);
    // Un anulado de una especie que SÍ tiene tenencia se crea aunque no hubiera esperado (el recálculo estuvo caído).
    expect(calcularObjetivos(base({ decretos: { vigentes: [], anulados } }), F.hoy).map((x) => [x.cuota, x.estado, x.cantidad])).toEqual([[3, "ANULADO", 100n]]);
  });

  it("sin pagos ni parámetro la retención es SIN_DATO; con el parámetro vigente, POR_DEFECTO a 10 decimales", () => {
    const vigentes = [decreto()];
    expect(calcularObjetivos(base({ decretos: { vigentes, anulados: [] } }), F.hoy)[0]).toMatchObject({ retencionOrigen: "SIN_DATO", retencionTasa: null });
    const parametro = { id: "p2", retencionPorDefectoPct: D("33.3333333333333") };
    const e = calcularObjetivos(base({ decretos: { vigentes, anulados: [] }, parametro }), F.hoy)[0]!;
    expect([e.retencionOrigen, e.retencionTasa?.toFixed()]).toEqual(["POR_DEFECTO", "0.3333333333"]);
  });

  it("aprende la tasa del último pago real de ESA especie (grupo RECIBIDO anterior)", () => {
    const g = grupo({ estado: "RECIBIDO", instrumentoId: FICT_A, fechaPago: dia("2028-01-17"), bruto: "1000.00", neto: "920.00" });
    const e = calcularObjetivos(base({ decretos: { vigentes: [decreto()], anulados: [] }, grupos: [g] }), F.hoy)[0]!;
    expect([e.retencionOrigen, e.retencionTasa?.toFixed(), e.retencionCop?.toFixed(2), e.netoCop?.toFixed(2)]).toEqual(["APRENDIDA", "0.08", "84.00", "966.00"]);
    const otra = calcularObjetivos(base({ decretos: { vigentes: [decreto({ instrumentoId: FICT_B })], anulados: [] }, grupos: [g] }), F.hoy)[0]!;
    expect(otra.retencionOrigen).toBe("SIN_DATO");
  });

  it("un decreto en USD usa la TRM leída para SU fecha de pago; sin ella es provisional sin pesos; uno en COP ignora la TRM", () => {
    const usd = decreto({ moneda: "USD", valorPorAccion: D("0.5") });
    const conTrm = base({ decretos: { vigentes: [usd], anulados: [] }, trmPorFechaDePago: new Map([["2028-03-17", trmDelDia("4000")]]) });
    expect(calcularObjetivos(conTrm, F.hoy)[0]).toMatchObject({ brutoCop: D("200000.00"), provisional: false });
    const sinTrm = base({ decretos: { vigentes: [usd], anulados: [] }, trmPorFechaDePago: new Map([["2028-03-17", null]]) });
    expect(calcularObjetivos(sinTrm, F.hoy)[0]).toMatchObject({ brutoCop: null, provisional: true });
    const cop = base({ decretos: { vigentes: [decreto()], anulados: [] }, trmPorFechaDePago: new Map([["2028-03-17", trmDelDia("4000")]]) });
    expect(calcularObjetivos(cop, F.hoy)[0]).toMatchObject({ trmValor: null, provisional: false });
  });
});
