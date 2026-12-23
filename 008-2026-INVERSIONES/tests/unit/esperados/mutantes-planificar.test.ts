// INV-SPEC-18 · F2b · SOLO PRUEBAS (verdes contra el código actual) del planificador: `exigirClavesUnicas` (dos objetivos con la misma clave natural),
// la huella sha256 de `claveDeEsperado` (con el tipo adentro y sin la versión), la igualdad de fechas nulas y la vigente de mayor versión. Datos ficticios.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { claveDeEsperado, planificar, type EsperadoGuardado } from "@/esperados/planificar";
import { D, F, FICT_A, FICT_B, dia, esperado } from "./apoyo";

const guardado = (cambios: Partial<EsperadoGuardado> = {}): EsperadoGuardado => ({ ...esperado(), clave: claveDeEsperado(esperado()), version: 1, ...cambios });

describe("exigirClavesUnicas: dos objetivos con la misma clave natural", () => {
  const MENSAJE = "Dos objetivos con la misma clave natural.";

  it("el mismo objetivo dos veces: RangeError con mensaje fijo y sin valores", () => {
    expect(() => planificar([esperado(), esperado()], [])).toThrow(RangeError);
    expect(() => planificar([esperado(), esperado()], [])).toThrow(MENSAJE);
    expect(() => planificar([esperado(), esperado()], [])).not.toThrow(/fict-|ORDINARIO|2028/);
  });

  it("misma clave natural con OTRO contenido (otra cantidad y otro decreto): sigue siendo un error de quien llama", () => {
    const otro = esperado({ cantidad: 120n, decretoId: "fict-decreto-1b", decretoVersion: 2, bruto: D("1260") });
    expect(() => planificar([esperado(), otro], [guardado()])).toThrow(MENSAJE);
  });

  it("dos instantes del mismo día de anuncio son la misma clave (la fecha cuenta como día)", () => {
    const tarde = esperado({ fechaAnuncio: new Date("2028-02-20T15:30:00Z") });
    expect(() => planificar([esperado(), tarde], [])).toThrow(MENSAJE);
  });

  it("el error sale aunque los duplicados no estén juntos, y antes de leer lo vigente", () => {
    expect(() => planificar([esperado(), esperado({ cuota: 2 }), esperado({ instrumentoId: FICT_B }), esperado()], [guardado()])).toThrow(MENSAJE);
  });

  it.each([
    ["otro instrumento", { instrumentoId: FICT_B }],
    ["otro tipo de dividendo", { tipoDividendo: "EXTRAORDINARIO" as const }],
    ["otra fecha de anuncio", { fechaAnuncio: dia("2028-02-21") }],
    ["otra cuota", { cuota: 2 }],
  ])("%s es OTRA clave: no lanza y escribe dos NUEVOS", (_campo, cambios) => {
    const plan = planificar([esperado(), esperado(cambios)], []);
    expect(plan.escrituras.map((w) => w.tipo)).toEqual(["NUEVO", "NUEVO"]);
    expect(plan.conteos.nuevos).toBe(2);
  });

  it("sin objetivos no lanza y no escribe", () => {
    const plan = planificar([], [guardado()]);
    expect(plan.escrituras).toEqual([]);
    expect(plan.conteos.sinCambios).toBe(0);
  });
});

describe("claveDeEsperado: sha256 de [TIPO_ESPERADO, instrumentoId, tipoDividendo, día de anuncio, cuota]", () => {
  // Valor fijado con la especificación, calculado aparte: sha256 hex de JSON.stringify(["DIVIDENDO","fict-especie-a","ORDINARIO","2028-02-20",1]).
  const CLAVE_CONOCIDA = "e14c97c86428204603b112a3172ff0ee256d66bb0421837792deb7d7e0318e95";
  // La misma entrada SIN el tipo: distinta. Si el tipo saliera del hash, la clave conocida de arriba dejaría de ser la que da el código.
  const CLAVE_SIN_TIPO = "839a0c73b863176bb1cde188a91032802619638ec28dd44c3cf11093ce954b96";

  it("una entrada conocida da el hash fijado (64 hexadecimales en minúscula)", () => {
    const clave = claveDeEsperado({ instrumentoId: FICT_A, tipoDividendo: "ORDINARIO", fechaAnuncio: dia("2028-02-20"), cuota: 1 });
    expect(clave).toBe(CLAVE_CONOCIDA);
    expect(clave).toMatch(/^[0-9a-f]{64}$/);
  });

  it("coincide con el sha256 de la serialización de la especificación, con el tipo DIVIDENDO como primer elemento", () => {
    const serializacion = JSON.stringify(["DIVIDENDO", FICT_A, "ORDINARIO", "2028-02-20", 1]);
    expect(createHash("sha256").update(serializacion).digest("hex")).toBe(CLAVE_CONOCIDA);
    expect(CLAVE_CONOCIDA).not.toBe(CLAVE_SIN_TIPO);
    expect(claveDeEsperado(esperado())).not.toBe(CLAVE_SIN_TIPO);
  });

  it("el esperado completo da la misma clave que su clave natural", () => {
    expect(claveDeEsperado(esperado())).toBe(CLAVE_CONOCIDA);
  });

  it.each([
    ["el instrumento", { instrumentoId: FICT_B }],
    ["el tipo de dividendo", { tipoDividendo: "EXTRAORDINARIO" as const }],
    ["el día del anuncio", { fechaAnuncio: dia("2028-02-21") }],
    ["la cuota", { cuota: 2 }],
  ])("cambiar %s cambia la clave", (_campo, cambios) => {
    const otra = claveDeEsperado(esperado(cambios));
    expect(otra).toMatch(/^[0-9a-f]{64}$/);
    expect(otra).not.toBe(CLAVE_CONOCIDA);
  });

  it("la versión NO entra: otra versión, otro decreto, otra cantidad u otro estado dan la MISMA clave", () => {
    expect(claveDeEsperado(esperado({ decretoVersion: 7, decretoId: "fict-decreto-9", cantidad: 5n, estado: "ANULADO" }))).toBe(CLAVE_CONOCIDA);
    expect(claveDeEsperado(guardado({ version: 12 }))).toBe(CLAVE_CONOCIDA);
  });

  it("la hora dentro del día de anuncio no cambia la clave", () => {
    expect(claveDeEsperado(esperado({ fechaAnuncio: new Date("2028-02-20T23:59:59Z") }))).toBe(CLAVE_CONOCIDA);
  });

  it("un NUEVO lleva esa clave en la escritura", () => {
    expect(planificar([esperado()], []).escrituras[0]!.clave).toBe(CLAVE_CONOCIDA);
  });

  it("dos campos distintos que concatenados darían el mismo texto no chocan (el JSON los separa)", () => {
    const a = claveDeEsperado({ instrumentoId: "ab", tipoDividendo: "ORDINARIO", fechaAnuncio: F.anuncio, cuota: 1 });
    const b = claveDeEsperado({ instrumentoId: "a", tipoDividendo: "ORDINARIO", fechaAnuncio: F.anuncio, cuota: 1 });
    expect(a).not.toBe(b);
  });
});

describe("igualdad de fechas con valores nulos (mismaFecha): trmDesde nulo contra fecha", () => {
  const conTrm = { trmDesde: F.pago, trmValor: D("4000"), monedaDecreto: "USD" as const };

  it("vigente con trmDesde nulo y objetivo con fecha: cambió → VERSION", () => {
    const plan = planificar([esperado(conTrm)], [guardado({ trmValor: D("4000"), monedaDecreto: "USD" })]);
    expect(plan.escrituras.map((w) => [w.tipo, w.version, w.retira])).toEqual([["VERSION", 2, 1]]);
  });

  it("vigente con fecha y objetivo con trmDesde nulo: cambió → VERSION", () => {
    const plan = planificar([esperado({ trmValor: D("4000"), monedaDecreto: "USD" })], [guardado(conTrm)]);
    expect(plan.escrituras.map((w) => [w.tipo, w.version, w.retira])).toEqual([["VERSION", 2, 1]]);
  });

  it("los dos nulos: igual (sin cambios); las dos con la misma fecha en otro objeto Date: igual; fechas distintas: VERSION", () => {
    expect(planificar([esperado()], [guardado()]).escrituras).toEqual([]);
    expect(planificar([esperado(conTrm)], [guardado({ ...conTrm, trmDesde: new Date(F.pago.getTime()) })]).escrituras).toEqual([]);
    const otraFecha = planificar([esperado(conTrm)], [guardado({ ...conTrm, trmDesde: F.exMas1 })]);
    expect(otraFecha.escrituras.map((w) => w.tipo)).toEqual(["VERSION"]);
  });
});

describe("varias vigentes de la misma clave: cuenta la de mayor versión", () => {
  const v1 = guardado({ version: 1, cantidad: 100n });
  const v2 = guardado({ version: 2, cantidad: 120n, bruto: D("1260"), brutoCop: D("1260.00"), netoCop: D("1260.00") });
  const objetivo120 = esperado({ cantidad: 120n, bruto: D("1260"), brutoCop: D("1260.00"), netoCop: D("1260.00") });

  it("el objetivo igual a la v2 no escribe, vengan las vigentes en el orden que vengan", () => {
    expect(planificar([objetivo120], [v1, v2]).escrituras).toEqual([]);
    expect(planificar([objetivo120], [v2, v1]).escrituras).toEqual([]);
  });

  it("un objetivo distinto se versiona contra la v2: versión 3 y retira la 2", () => {
    const [w] = planificar([esperado({ cantidad: 130n })], [v1, v2]).escrituras;
    expect([w!.tipo, w!.version, w!.retira]).toEqual(["VERSION", 3, 2]);
    const [w2] = planificar([esperado({ cantidad: 130n })], [v2, v1]).escrituras;
    expect([w2!.version, w2!.retira]).toEqual([3, 2]);
  });
});
