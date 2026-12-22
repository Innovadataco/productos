// INV-SPEC-18 · F1 (ROJO) · el planificador: compara el objetivo contra lo vigente y dice qué se escribe (nuevo, versión, anulado, sin cambios).
// Idempotente (mismo objetivo → sin_cambios, escribe 0); decreto versionado → versión v+1 de la MISMA clave (una sola vigente); decreto anulado → versión
// ANULADO; cantidad nueva → versión nueva; un estado futuro desconocido (CONFIRMADO, SPEC 20) NO se toca; la huella no lleva valores, nemotécnicos ni ids.
// La clave es el sha256 de [tipo, instrumentoId, tipoDividendo, fechaAnuncio, cuota], SIN la versión. Datos ficticios.
import { describe, expect, it } from "vitest";
import { huellaDeRecalculo } from "@/esperados/huella";
import { claveDeEsperado, planificar, type EsperadoGuardado } from "@/esperados/planificar";
import type { Esperado } from "@/esperados/tipos";
import { D, F, FICT_A, FICT_B, dia, esperado } from "./apoyo";

const CLAVE_A = "a".repeat(64);
const guardado = (cambios: Partial<EsperadoGuardado> = {}): EsperadoGuardado => ({ ...esperado(), clave: CLAVE_A, version: 1, ...cambios });

describe("idempotencia", () => {
  it("el mismo objetivo que lo vigente: sin_cambios y NO escribe nada", () => {
    const plan = planificar([esperado()], [guardado()]);
    expect(plan.escrituras).toEqual([]);
    expect(plan.conteos).toMatchObject({ nuevos: 0, versiones: 0, anulados: 0, sinCambios: 1 });
  });

  it("el mismo valor con otra escala de decimales (1050 vs 1050.00) es el mismo contenido: no escribe", () => {
    const plan = planificar([esperado({ brutoCop: D("1050"), netoCop: D("1050"), bruto: D("1050.000000"), valorPorAccion: D("10.500000") })], [guardado()]);
    expect(plan.escrituras).toEqual([]);
  });

  it("aplicar el plan y planificar de nuevo no escribe más (una sola vigente por clave)", () => {
    const objetivos = [esperado({ cantidad: 120n, brutoCop: D("1260.00"), netoCop: D("1260.00"), bruto: D("1260") }), esperado({ instrumentoId: FICT_B, cuota: 2 })];
    const vigentes = [guardado()];
    const primero = planificar(objetivos, vigentes);
    expect(primero.escrituras.length).toBe(2);
    const despues: EsperadoGuardado[] = primero.escrituras.map((w) => ({ ...w.esperado, clave: w.clave, version: w.version }));
    expect(planificar(objetivos, despues).escrituras).toEqual([]);
    expect(new Set(despues.map((v) => v.clave)).size).toBe(despues.length);
  });
});

describe("nuevo", () => {
  it("sin vigente de esa clave: NUEVO, versión 1, no retira nada, con su clave sha256 (64 hexadecimales)", () => {
    const plan = planificar([esperado()], []);
    const [w] = plan.escrituras;
    expect([w!.tipo, w!.version, w!.retira]).toEqual(["NUEVO", 1, null]);
    expect(w!.clave).toMatch(/^[0-9a-f]{64}$/);
    expect(w!.clave).toBe(claveDeEsperado(esperado()));
    expect(plan.conteos.nuevos).toBe(1);
  });

  it("dos claves distintas no se pisan: la cuota 2 es otra clave y es NUEVA aunque la cuota 1 no cambie", () => {
    const plan = planificar([esperado(), esperado({ cuota: 2 })], [guardado()]);
    expect(plan.escrituras.map((w) => [w.tipo, w.esperado.cuota])).toEqual([["NUEVO", 2]]);
    expect(plan.conteos.sinCambios).toBe(1);
  });
});

describe("versión nueva de la MISMA clave", () => {
  it("decreto versionado (otro decretoId, versión 2 y otro valor): versión 2, retira la 1, misma clave", () => {
    const objetivo = esperado({ decretoId: "fict-decreto-1b", decretoVersion: 2, valorPorAccion: D("12"), bruto: D("1200"), brutoCop: D("1200.00"), netoCop: D("1200.00") });
    const plan = planificar([objetivo], [guardado()]);
    expect(plan.escrituras).toHaveLength(1);
    const [w] = plan.escrituras;
    expect([w!.tipo, w!.version, w!.retira, w!.clave]).toEqual(["VERSION", 2, 1, CLAVE_A]);
    expect(plan.conteos).toMatchObject({ nuevos: 0, versiones: 1, anulados: 0, sinCambios: 0 });
  });

  it("de la versión 3 vigente sale la 4 (retira la 3)", () => {
    const plan = planificar([esperado({ cantidad: 130n })], [guardado({ version: 3 })]);
    expect([plan.escrituras[0]!.version, plan.escrituras[0]!.retira]).toEqual([4, 3]);
  });

  it("cantidad nueva (compra antes de la ex): versión nueva", () => {
    const plan = planificar([esperado({ cantidad: 150n, bruto: D("1575"), brutoCop: D("1575.00"), netoCop: D("1575.00") })], [guardado()]);
    expect(plan.escrituras.map((w) => [w.tipo, w.version, w.esperado.cantidad])).toEqual([["VERSION", 2, 150n]]);
  });

  it.each<[string, Partial<Esperado>]>([
    ["cantidadFija", { cantidadFija: false }],
    ["decretoVersion", { decretoVersion: 2 }],
    ["valorPorAccion", { valorPorAccion: D("10.6") }],
    ["fechaPago", { fechaPago: dia("2028-03-24") }],
    ["fechaDerecho", { fechaDerecho: dia("2028-03-11") }],
    ["brutoCop", { brutoCop: D("1050.01") }],
    ["retencionCop", { retencionCop: D("84.00") }],
    ["netoCop", { netoCop: D("966.00") }],
    ["retencionOrigen", { retencionOrigen: "APRENDIDA" }],
    ["retencionTasa", { retencionTasa: D("0.08") }],
    ["trmValor", { trmValor: D("4000") }],
    ["trmDesde", { trmDesde: dia("2028-03-15") }],
    ["provisional", { provisional: true }],
    ["estado", { estado: "SIN_DERECHO", cantidad: 0n, bruto: null, brutoCop: null, netoCop: null }],
    ["motivo", { estado: "REVISAR", motivo: "TENENCIA_NEGATIVA" }],
  ])("un cambio solo en «%s» pide una versión nueva", (_campo, cambio) => {
    const plan = planificar([esperado(cambio)], [guardado()]);
    expect(plan.escrituras.map((w) => w.version)).toEqual([2]);
  });
});

describe("decreto anulado", () => {
  it("el objetivo ANULADO sobre un vigente ESPERADO: una versión ANULADO (no se borra nada), con su conteo propio", () => {
    const anulado = esperado({ estado: "ANULADO", decretoId: "fict-decreto-1b", decretoVersion: 2, bruto: null, brutoCop: null, retencionCop: null, netoCop: null });
    const plan = planificar([anulado], [guardado()]);
    const [w] = plan.escrituras;
    expect([w!.tipo, w!.version, w!.retira, w!.esperado.estado]).toEqual(["ANULADO", 2, 1, "ANULADO"]);
    expect(plan.conteos).toMatchObject({ nuevos: 0, versiones: 0, anulados: 1 });
  });

  it("ya anulado y sin cambios: no escribe otra vez", () => {
    const anulado = esperado({ estado: "ANULADO", bruto: null, brutoCop: null, retencionCop: null, netoCop: null });
    expect(planificar([anulado], [guardado({ ...anulado })]).escrituras).toEqual([]);
  });
});

describe("un estado futuro que este módulo no conoce NO se toca", () => {
  it("un vigente CONFIRMADO (SPEC 20) con otro contenido que el objetivo: no se escribe, no se retira y se cuenta como intacto", () => {
    const plan = planificar([esperado({ cantidad: 150n })], [guardado({ estado: "CONFIRMADO", cantidad: 100n })]);
    expect(plan.escrituras).toEqual([]);
    expect(plan.conteos).toMatchObject({ nuevos: 0, versiones: 0, anulados: 0, sinCambios: 0, intactos: 1 });
  });

  it("tampoco si el objetivo es ANULADO (el decreto se anuló después de confirmar)", () => {
    const plan = planificar([esperado({ estado: "ANULADO", bruto: null, brutoCop: null, retencionCop: null, netoCop: null })], [guardado({ estado: "CONFIRMADO" })]);
    expect(plan.escrituras).toEqual([]);
    expect(plan.conteos.intactos).toBe(1);
  });

  it("un CONFIRMADO de una clave no frena las demás claves", () => {
    const plan = planificar([esperado(), esperado({ cuota: 2 })], [guardado({ estado: "CONFIRMADO" })]);
    expect(plan.escrituras.map((w) => [w.tipo, w.esperado.cuota])).toEqual([["NUEVO", 2]]);
  });
});

describe("la clave: sha256 de [tipo, instrumentoId, tipoDividendo, fechaAnuncio, cuota], sin la versión", () => {
  const base: Pick<Esperado, "instrumentoId" | "tipoDividendo" | "fechaAnuncio" | "cuota"> = { instrumentoId: FICT_A, tipoDividendo: "ORDINARIO", fechaAnuncio: F.anuncio, cuota: 1 };

  it("64 hexadecimales y estable", () => {
    expect(claveDeEsperado(base)).toMatch(/^[0-9a-f]{64}$/);
    expect(claveDeEsperado(base)).toBe(claveDeEsperado({ ...base }));
  });

  it("no depende de la versión, del valor, de la cantidad ni del decreto usado", () => {
    expect(claveDeEsperado(esperado({ decretoVersion: 7, cantidad: 999n, valorPorAccion: D("99") }))).toBe(claveDeEsperado(esperado()));
  });

  it.each<[string, Partial<typeof base>]>([
    ["instrumentoId", { instrumentoId: FICT_B }],
    ["tipoDividendo", { tipoDividendo: "EXTRAORDINARIO" }],
    ["fechaAnuncio", { fechaAnuncio: dia("2028-02-21") }],
    ["cuota", { cuota: 2 }],
  ])("cambiar «%s» cambia la clave", (_campo, cambio) => {
    expect(claveDeEsperado({ ...base, ...cambio })).not.toBe(claveDeEsperado(base));
  });
});

describe("la huella del recálculo: solo conteos y un código", () => {
  const CONTEOS = { nuevos: 2, versiones: 1, anulados: 1, sinCambios: 1, provisionales: 1, revisar: 1, intactos: 3 };

  it("el formato exacto, sin los intactos", () => {
    expect(huellaDeRecalculo("decreto", CONTEOS, "OK")).toBe("[esperados] origen=decreto nuevos=2 versiones=1 anulados=1 sin_cambios=1 provisionales=1 revisar=1 codigo=OK");
    expect(huellaDeRecalculo("diario", { ...CONTEOS, nuevos: 0 }, "TRM_NO_LEIDA")).toBe("[esperados] origen=diario nuevos=0 versiones=1 anulados=1 sin_cambios=1 provisionales=1 revisar=1 codigo=TRM_NO_LEIDA");
    expect(huellaDeRecalculo("cli", CONTEOS, "OK")).toMatch(/^\[esperados\] origen=cli /);
  });

  it("de un plan real con montos, nemotécnicos e ids: la salida no contiene ninguno de sus valores", () => {
    const sembrado = esperado({ instrumentoId: "fict-id-7391", decretoId: "fict-decreto-8842", cantidad: 7391n, bruto: D("7391.26"), brutoCop: D("7391.26"), netoCop: D("7391.26"), valorPorAccion: D("8842.55"), provisional: true });
    const plan = planificar([sembrado], []);
    const linea = huellaDeRecalculo("cli", plan.conteos, "OK");
    expect(linea).toMatch(/^\[esperados\] origen=(decreto|diario|cli)( (nuevos|versiones|anulados|sin_cambios|provisionales|revisar)=\d)+ codigo=(OK|[A-Z][A-Z0-9_]*)$/);
    for (const valor of ["7391", "8842", "fict", "26", "55"]) expect(linea, valor).not.toContain(valor);
  });

  it("el código es un código (A-Z, 0-9, _), nunca un mensaje con valores", () => {
    expect(() => huellaDeRecalculo("cli", CONTEOS, "falló con 7391,26 en FICTX")).toThrow(RangeError);
    expect(() => huellaDeRecalculo("cli", CONTEOS, "")).toThrow(RangeError);
  });

  it("el origen es uno de los tres", () => {
    expect(() => huellaDeRecalculo("otro" as never, CONTEOS, "OK")).toThrow(RangeError);
  });
});

describe("conteos de un plan mixto", () => {
  it("un nuevo provisional, una versión, un anulado, un sin cambios y un REVISAR nuevo", () => {
    const sinCambios = esperado({ cuota: 1 });
    const version = esperado({ cuota: 2, cantidad: 140n });
    const anulado = esperado({ cuota: 3, estado: "ANULADO", bruto: null, brutoCop: null, retencionCop: null, netoCop: null });
    const nuevoProvisional = esperado({ cuota: 4, monedaDecreto: "USD", provisional: true, trmValor: D("3950.25"), trmDesde: dia("2028-03-15") });
    const nuevoRevisar = esperado({ cuota: 5, estado: "REVISAR", motivo: "DECRETO_REPETIDO" });
    const vigentes = [1, 2, 3].map((cuota) => guardado({ ...esperado({ cuota }), clave: `${cuota}`.repeat(64) }));
    const plan = planificar([sinCambios, version, anulado, nuevoProvisional, nuevoRevisar], vigentes);
    expect(plan.conteos).toEqual({ nuevos: 2, versiones: 1, anulados: 1, sinCambios: 1, provisionales: 1, revisar: 1, intactos: 0 });
    expect(plan.escrituras).toHaveLength(4);
  });
});
