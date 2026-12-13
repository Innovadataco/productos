/**
 * La plantilla publica IGUAL que antes del refactor de `frasesParaLosHechos` (T4): la salida cruda de `salidaDePlantilla`
 * para los casos inventados originales (los 40) y 211 paquetes al azar con semilla fija no cambia ni un carácter. La huella
 * se tomó con el código anterior; si cambia, la plantilla cambió de conducta (y, con ella, lo que publica el nivel 0).
 * B2a: la huella de los 40 cambió a propósito (REGLAS: los obligatorios son solo ALTA y, sin ninguno, la plantilla cita un hecho de la
 * regla en vez del cierre de la especie); la de los 211 al azar no cambió. DIARIO y ESCENARIOS publican igual.
 * REGLAS-SUJETO (validador-v6): la plantilla de REGLAS cambió a propósito (sale sin «{nombre}: »: el código antepone el sujeto, con el ordinal de la regla),
 * así que las huellas se separan: la de DIARIO y ESCENARIOS (25 casos y 133 paquetes al azar) es la de SIEMPRE (tomada con el código de antes del arreglo)
 * y la de REGLAS (15 casos y 78 al azar) es la nueva.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { casosInventados } from "@/ia/evaluacion/casos";
import { salidaDePlantilla } from "@/ia/validador/plantilla";
import { crearPrng } from "@/proyecciones/prng";
import { paqueteAlAzarConTope } from "./apoyo/salidas.ficticio";

/** DIARIO y ESCENARIOS: las huellas de siempre (el arreglo de REGLAS no las toca). */
const HUELLA_25_SIN_REGLAS = "e5cfb41d7acb6071951f2cdc2c4b039a3b7326291485d9681f09f1a22cb1c1c9";
const HUELLA_133_AL_AZAR_SIN_REGLAS = "b3b86d2de7ef57598ec81dd75abd0cf09ec5558709972a0f68dc7df04a9b17ba";
/** REGLAS: las huellas nuevas (validador-v6). Las de antes eran fe5a4921… (15 casos) y 47a49675… (78 al azar). */
const HUELLA_15_REGLAS = "0ef21f662dedcc7a86a4936a977fbc588d9f7d5e95a5107664bdb80fe2da2dd4";
const HUELLA_78_AL_AZAR_REGLAS = "0b45b30fdc669859ddfc3c78a6f94745e015d0432f336f903a8e72f63aee314c";
const CANTIDAD_AL_AZAR = 211;
const SEMILLA = 40_961;
const sha = (partes: readonly string[]): string => createHash("sha256").update(JSON.stringify(partes)).digest("hex");
/** Los casos que existían antes de T6 (DIARIO-16 y siguientes son nuevos). */
const ORIGINALES = (id: string): boolean => !/^DIARIO-(1[6-9]|[2-9][0-9])$/u.test(id);
const salidasAlAzar = () => {
  const prng = crearPrng(SEMILLA);
  return Array.from({ length: CANTIDAD_AL_AZAR }, () => paqueteAlAzarConTope(prng));
};

describe("la plantilla publica igual que hoy (DIARIO y ESCENARIOS)", () => {
  it("los casos inventados originales que no son de REGLAS dan la misma salida cruda", () => {
    const casos = casosInventados().filter((c) => ORIGINALES(c.id) && c.tipo !== "REGLAS");
    expect(casos).toHaveLength(25);
    expect(sha(casos.map((c) => salidaDePlantilla(c.paquete)))).toBe(HUELLA_25_SIN_REGLAS);
  });

  it("los paquetes al azar con semilla fija que no son de REGLAS dan la misma salida cruda", () => {
    const paquetes = salidasAlAzar().filter((p) => p.tipo !== "REGLAS");
    expect(paquetes).toHaveLength(133);
    expect(new Set(paquetes.map((p) => salidaDePlantilla(p))).size).toBeGreaterThan(60);
    expect(sha(paquetes.map((p) => salidaDePlantilla(p)))).toBe(HUELLA_133_AL_AZAR_SIN_REGLAS);
  });
});

describe("la plantilla de REGLAS (validador-v6: el sujeto lo antepone el código)", () => {
  it("los 15 casos inventados dan la salida cruda nueva", () => {
    const casos = casosInventados().filter((c) => c.tipo === "REGLAS");
    expect(casos).toHaveLength(15);
    expect(sha(casos.map((c) => salidaDePlantilla(c.paquete)))).toBe(HUELLA_15_REGLAS);
  });

  it("los 78 paquetes al azar con semilla fija dan la salida cruda nueva", () => {
    const paquetes = salidasAlAzar().filter((p) => p.tipo === "REGLAS");
    expect(paquetes).toHaveLength(78);
    expect(sha(paquetes.map((p) => salidaDePlantilla(p)))).toBe(HUELLA_78_AL_AZAR_REGLAS);
  });

  it("la salida de la plantilla de REGLAS ya no cita el nombre de la especie delante de los datos (el sujeto lo pone el código)", () => {
    for (const c of casosInventados().filter((x) => x.tipo === "REGLAS")) {
      const nombres = new Set<string>(c.paquete.hechos.filter((h) => h.unidad === "NOMBRE").map((h) => h.id));
      const frases = (JSON.parse(salidaDePlantilla(c.paquete)) as { frases: { segmentos: { ref?: string }[] }[] }).frases;
      const citas = frases.flatMap((f) => f.segmentos.flatMap((s) => (s.ref === undefined ? [] : [s.ref])));
      expect(citas.length, c.id).toBeGreaterThan(0);
      for (const id of citas) expect(nombres.has(id), `${c.id} ${id}`).toBe(false);
    }
  });
});
