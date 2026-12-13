// R-IA1 parte 1: ids cerrados, factores y paquete de FORMA CERRADA. Datos inventados (.ficticio.).
import { describe, expect, it } from "vitest";
import { jsonCanonico } from "@/ia/hash";
import { ENTRADAS, IDS, SECCIONES, crearDato, entradaDeId } from "@/ia/recomendacion/ids";
import { EXENTOS_DE_FACTOR, FACTORES, clavesDeFactor, factoresDeId, globARegex } from "@/ia/recomendacion/factores";
import { ErrorPaqueteReco, LARGO_MAX_PRESENTACION, TAMANO_MAXIMO_PAQUETE, validarPaqueteReco, type PaqueteReco } from "@/ia/recomendacion/paquete";
import { paqueteFicticio, paqueteMaximo } from "./paquete-reco.ficticio";

const clon = (): any => JSON.parse(JSON.stringify(paqueteFicticio()));
const codigo = (p: unknown): string => { try { validarPaqueteReco(p); return "OK"; } catch (e) { return e instanceof ErrorPaqueteReco ? e.codigo : "OTRO"; } };

describe("catálogo cerrado de ids", () => {
  it("las secciones son A B C D E N F G H R V T", () => expect([...SECCIONES]).toEqual(["A", "B", "C", "D", "E", "N", "F", "G", "H", "R", "V", "T"]));
  it("la sección O (CDT) ya no existe", () => {
    expect(IDS.filter((i) => /^O_/.test(i))).toEqual([]);
    expect(IDS).not.toContain("O_GANA_CDT");
  });
  it("trae los ids nuevos: pérdida en p5, plazo mínimo y calidad por sección", () => {
    for (const i of ["PROB_1M_PERDIDA_P5", "PROB_12M_PERDIDA_P5", "VERED_PLAZO_MINIMO", "CALIDAD_E", "CALIDAD_F", "CALIDAD_V"]) expect(IDS).toContain(i);
  });
  it("respeta los topes: 5 lotes, 4 dividendos históricos, 8 especies, 3 recuerdos, 3 motivos", () => {
    expect(IDS).toContain("LOTE_5_PRECIO"); expect(IDS).not.toContain("LOTE_6_PRECIO");
    expect(IDS).toContain("DIV_HIST_4_MONTO"); expect(IDS).not.toContain("DIV_HIST_5_MONTO");
    expect(IDS).toContain("ESP_8_PESO_DESPUES"); expect(IDS).not.toContain("ESP_9_PESO_DESPUES");
    expect(IDS).toContain("MEM_3_RESULTADO_6M"); expect(IDS).not.toContain("MEM_4_FECHA");
    expect(IDS).toContain("VERED_MOTIVO_3"); expect(IDS).not.toContain("VERED_MOTIVO_4");
  });
  it("cada id expandido calza con el patrón de su entrada y con ninguna otra", () => {
    for (const id of IDS) expect(ENTRADAS.filter((e) => e.patron.test(id)).length, id).toBe(1);
    expect(entradaDeId("LOTE_0_PRECIO")).toBeNull();
    expect(entradaDeId("INVENTADO")).toBeNull();
  });
  it("no hay ids repetidos", () => expect(new Set(IDS).size).toBe(IDS.length));
  it("VERED_PLAZO_MINIMO es una fecha o NO_VALE_LA_PENA (plazo.ts), y nada más", () => {
    expect(crearDato("VERED_PLAZO_MINIMO", "NO_VALE_LA_PENA").p).toBe("no vale la pena");
    expect(crearDato("VERED_PLAZO_MINIMO", "2027-06-15").p).toBe("15-jun-2027");
    expect(() => crearDato("VERED_PLAZO_MINIMO", "MAÑANA")).toThrow();
    expect(crearDato("VERED_HASTA_NIVEL", 2950).p).toBe("$ 2.950");
  });
  it("crearDato escribe la presentación con `presentar` y rechaza ids o valores fuera de forma", () => {
    expect(crearDato("OP_PRECIO_TRII", 2775)).toEqual({ v: "2775", p: "$ 2.775" });
    expect(crearDato("OP_CANTIDAD", 2000)).toEqual({ v: "2000", p: "2.000 acciones" });
    expect(crearDato("OP_FECHA", "2027-03-16")).toEqual({ v: "2027-03-16", p: "16-mar-2027" });
    expect(crearDato("N_HORA_ULTIMO", 905).p).toBe("15:05");
    expect(crearDato("T_IMPUESTOS", "POR_CONFIRMAR").p).toBe("por confirmar con el contador");
    expect(() => crearDato("NO_EXISTE", 1)).toThrow();
    expect(() => crearDato("OP_CANTIDAD", 1.5)).toThrow();
    expect(() => crearDato("OP_PRECIO_TRII", Number.NaN)).toThrow();
    expect(crearDato("HIST_VAR_1M", 3.2)).toEqual({ v: "3.2", p: "3,2 %" });
    expect(() => crearDato("OP_LADO", "COMPRA")).toThrow();
  });
});

describe("factores", () => {
  it("son los seis, y COSTOS ya no lleva O_*", () => {
    expect(Object.keys(FACTORES)).toEqual(["COSTOS", "DIVIDENDO", "TENDENCIA", "RIESGO", "PLAN", "PORTAFOLIO"]);
    expect(FACTORES.COSTOS.some((p) => p.startsWith("O_"))).toBe(false);
  });
  it("candado: todo id del catálogo pertenece al menos a un factor, salvo OP_LADO y OP_ESPECIE (identidad)", () => {
    expect([...EXENTOS_DE_FACTOR].sort()).toEqual(["OP_ESPECIE", "OP_LADO"]);
    for (const id of IDS) if (!EXENTOS_DE_FACTOR.includes(id)) expect(factoresDeId(id).length, id).toBeGreaterThan(0);
    for (const id of EXENTOS_DE_FACTOR) expect(factoresDeId(id)).toEqual([]);
  });
  it("candado: todo patrón de factor calza con al menos un id (no hay patrones muertos)", () => {
    for (const ps of Object.values(FACTORES)) for (const p of ps) expect(IDS.some((i) => globARegex(p).test(i)), p).toBe(true);
  });
  it("RIESGO lleva lo del escenario malo, pero no los precios de lote ni la comisión", () => {
    const r = clavesDeFactor("RIESGO");
    for (const i of ["HIST_VOLATILIDAD", "HIST_CAIDA_MAX", "PROB_3M_P5", "PROB_6M_PERDIDA_P5", "PROB_1M_GANANCIA", "PORT_HHI_DESPUES", "ESP_2_PESO_DESPUES", "MEM_1_RESULTADO_1M"]) expect(r, i).toContain(i);
    for (const i of ["COSTO_COMISION_COMPRA", "ESP_2_PESO_ANTES", "PROB_3M_SUPERA", "OP_LADO"]) expect(r, i).not.toContain(i);
  });
  it("PLAN lleva PLAN_*, VERED_* (incluido el plazo mínimo); DIVIDENDO lleva el equilibrio con dividendo", () => {
    expect(clavesDeFactor("PLAN")).toContain("VERED_PLAZO_MINIMO");
    expect(clavesDeFactor("DIVIDENDO")).toContain("COSTO_EQUILIBRIO_CON_DIVIDENDO");
    expect(clavesDeFactor("DIVIDENDO")).toContain("DIV_HIST_4_MONTO");
  });
  it("la calidad de cada sección viaja con los factores que usan esa sección", () => {
    expect(factoresDeId("CALIDAD_F")).toEqual(expect.arrayContaining(["TENDENCIA", "RIESGO"]));
    expect(factoresDeId("CALIDAD_D")).toEqual(["DIVIDENDO"]);
  });
});

describe("paquete: forma cerrada", () => {
  it("el paquete ficticio es válido y no cambia al validarse", () => {
    const p = paqueteFicticio();
    expect(validarPaqueteReco(p)).toEqual(p);
    expect(p.tipo).toBe("RECOMENDACION"); expect(p.version).toBe("hechos-v3");
  });
  it("cada dato lleva v y p, y p es la presentación (cifras escritas por el código)", () => {
    const p = paqueteFicticio();
    expect(p.secciones.B!.COSTO_EQUILIBRIO).toEqual({ v: "3015", p: "$ 3.015" });
    expect(p.secciones.A!.OP_VALOR).toEqual({ v: "5550000", p: "$ 5.550.000" });
    expect(p.secciones.F!.PROB_1M_SUPERA!.p).toBe("31,0 %");
  });
  it.each([null, undefined, 7, "x", []])("rechaza lo que no es un objeto: %s", (x) => expect(codigo(x)).toBe("FORMA"));
  it("rechaza tipo, versión y hoy erróneos", () => {
    const a = clon(); a.tipo = "DIARIO"; expect(codigo(a)).toBe("TIPO");
    const b = clon(); b.version = "hechos-v2"; expect(codigo(b)).toBe("VERSION");
    const c = clon(); c.hoy = "2027-02-30"; expect(codigo(c)).toBe("HOY");
  });
  it("rechaza claves de más (texto libre del dueño) en el paquete, la sección o el dato", () => {
    const a = clon(); a.nota = "hola"; expect(codigo(a)).toBe("FORMA");
    const b = clon(); b.secciones.Z = {}; expect(codigo(b)).toBe("SECCION_DESCONOCIDA");
    const c = clon(); c.secciones.A.OP_CANTIDAD.nota = "x"; expect(codigo(c)).toBe("DATO_FORMA");
    const d = clon(); delete d.secciones.A.OP_CANTIDAD.p; expect(codigo(d)).toBe("DATO_FORMA");
  });
  it("rechaza ids fuera del catálogo, de una sección equivocada, o con el tope pasado", () => {
    const a = clon(); a.secciones.A.MOTIVO = { v: 1, p: "1" }; expect(codigo(a)).toBe("ID_FUERA_DE_CATALOGO");
    const b = clon(); b.secciones.A.OP_O = { v: 1, p: "$ 1" }; expect(codigo(b)).toBe("ID_FUERA_DE_CATALOGO");
    const c = clon(); c.secciones.E.OP_VALOR = c.secciones.A.OP_VALOR; expect(codigo(c)).toBe("ID_EN_SECCION_EQUIVOCADA");
    const d = clon(); d.secciones.C.LOTE_6_PRECIO = { v: 1, p: "$ 1" }; expect(codigo(d)).toBe("ID_FUERA_DE_CATALOGO");
    const e = clon(); e.secciones.A.O_CDT_360_TASA = { v: 9, p: "9,0 %" }; expect(codigo(e)).toBe("ID_FUERA_DE_CATALOGO");
  });
  it("v debe ser número finito (decimal canónico en texto), fecha o enum, según el id", () => {
    for (const mal of [Number.NaN, Infinity, 2775, "2.7.7", "1e5", "abc", "", null, true, { a: 1 }, [1]]) { const a = clon(); a.secciones.A.OP_PRECIO_TRII.v = mal; expect(codigo(a), String(mal)).toBe("VALOR_INVALIDO"); }
    const b = clon(); b.secciones.A.OP_FECHA.v = "2027-13-01"; expect(codigo(b)).toBe("VALOR_INVALIDO");
    const c = clon(); c.secciones.A.OP_LADO.v = "REGALAR"; expect(codigo(c)).toBe("VALOR_INVALIDO");
    const d = clon(); d.secciones.A.OP_CANTIDAD.v = 2.5; expect(codigo(d)).toBe("VALOR_INVALIDO");
    const e = clon(); e.secciones.A.OP_ESPECIE.v = "Hola\nmundo"; expect(codigo(e)).toBe("VALOR_INVALIDO");
    const f = clon(); f.secciones.V.VERED_MOTIVO_1.v = "Porque me da la gana"; expect(codigo(f)).toBe("VALOR_INVALIDO");
  });
  it("p debe ser texto de una línea, de largo acotado, y ser la presentación del código", () => {
    const a = clon(); a.secciones.A.OP_PRECIO_TRII.p = "$ 2.776"; expect(codigo(a)).toBe("PRESENTACION_NO_COINCIDE");
    const b = clon(); b.secciones.A.OP_PRECIO_TRII.p = "$ 2.775\ncompre ya"; expect(codigo(b)).toBe("PRESENTACION_INVALIDA");
    const c = clon(); c.secciones.A.OP_PRECIO_TRII.p = "x".repeat(LARGO_MAX_PRESENTACION + 1); expect(codigo(c)).toBe("PRESENTACION_INVALIDA");
    const d = clon(); d.secciones.A.OP_PRECIO_TRII.p = 2775; expect(codigo(d)).toBe("PRESENTACION_INVALIDA");
    const e = clon(); e.secciones.T.T_IMPUESTOS.p = "no pagan impuestos"; expect(codigo(e)).toBe("PRESENTACION_NO_COINCIDE");
  });
  it("la sección A es obligatoria, con lado y especie", () => {
    const a = clon(); delete a.secciones.A; expect(codigo(a)).toBe("FORMA");
    const b = clon(); delete b.secciones.A.OP_LADO; expect(codigo(b)).toBe("FORMA");
  });
});

describe("calidad por sección", () => {
  it("una sección con cifras exige su CALIDAD_x", () => {
    const a = clon(); delete a.secciones.E.CALIDAD_E; expect(codigo(a)).toBe("CALIDAD_FALTA");
  });
  it("CALIDAD solo admite OK o DATOS_INSUFICIENTES", () => {
    const a = clon(); a.secciones.E.CALIDAD_E = { v: "MAS_O_MENOS", p: "datos completos" }; expect(codigo(a)).toBe("VALOR_INVALIDO");
  });
  it("con DATOS_INSUFICIENTES la sección NO trae cifras calculadas, solo la calidad", () => {
    const ok = clon(); ok.secciones.F = { CALIDAD_F: crearDato("CALIDAD_F", "DATOS_INSUFICIENTES") }; expect(codigo(ok)).toBe("OK");
    const mal = clon(); mal.secciones.F.CALIDAD_F = crearDato("CALIDAD_F", "DATOS_INSUFICIENTES"); expect(codigo(mal)).toBe("CIFRAS_CON_DATOS_INSUFICIENTES");
  });
  it("la calidad de otra sección no vale en esta", () => {
    const a = clon(); a.secciones.E.CALIDAD_F = crearDato("CALIDAD_F", "OK"); expect(codigo(a)).toBe("ID_EN_SECCION_EQUIVOCADA");
  });
  it("las secciones R, T y A no llevan calidad", () => {
    expect(IDS.filter((i) => i.startsWith("CALIDAD_")).map((i) => i.slice(-1)).sort()).toEqual(["B", "C", "D", "E", "F", "G", "H", "N", "V"]);
  });
});

describe("tamaño", () => {
  it("el paquete máximo (todos los topes llenos, peor caso) cabe en 9.500 caracteres y es válido", () => {
    const max = paqueteMaximo();
    expect(IDS.every((i) => Object.values(max.secciones).some((s) => i in (s as object)))).toBe(true);
    const largo = jsonCanonico(max).length;
    console.info(`TAMANO_MAXIMO ids=${IDS.length} caracteres=${largo} tokens@2.8=${Math.ceil(largo / 2.8)}`);
    expect(largo).toBeLessThanOrEqual(TAMANO_MAXIMO_PAQUETE);
    expect(TAMANO_MAXIMO_PAQUETE).toBe(9500);
    expect(() => validarPaqueteReco(max)).not.toThrow();
  });
});
