// INV-SPEC-18 · F4 · VERDE (ALTO-1) · mutación REAL de las reglas de montos de src/esperados/union.ts (PESOS, TRM, RETENCION). Como union-mutada.test.ts: se carga una COPIA mutada del texto
// en un archivo temporal dentro de tests/ (se borra al final; nunca se escribe en src) y se comprueba que la batería la MATA. La batería es la tabla de casos de motivo y los casos felices
// de los montos (apoyo-union.ts) MÁS casos propios de borde sub-centavo y de escala, que son los que matan los mutantes de «tolerancia» (cada `.eq` cambiado por |a − b| < 0,005 o similar).
// Los mutantes de tolerancia son los que Fábrica Inv pidió explícitamente. Solo datos ficticios.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { D, dia, trmDelDia } from "./apoyo";
import { trmAbierta } from "./apoyo-trm-abierta";
import {
  CASOS_DE_MOTIVO, CASOS_FELICES_DE_MONTOS, OFICIAL_DEL_PAGO, RETENCION_8, RUTA_UNION, SIN_RETENCION_ESTIMADA, decretoBase, decretoUsd, entradaDe, esperadoConMontos, esperadoDe, trmDelPago, trmOficialDe,
  unirEntrada, type EntradaUnion, type ModuloUnion,
} from "./apoyo-union";
import { CASOS as CASOS_PROVISIONAL, entradaProvisional } from "./apoyo-provisional-acotado";

const CARPETA = join(dirname(fileURLToPath(import.meta.url)), `mutados-union-montos-tmp-${process.pid}`);
const original = (): string => readFileSync(RUTA_UNION, "utf8");

type Comprobacion = readonly [nombre: string, cumple: (m: ModuloUnion) => boolean];
const soloMotivo = (m: ModuloUnion, e: EntradaUnion, motivo: string): boolean => {
  const r = unirEntrada(m, e);
  return r.unidos.length === 0 && r.descartados.length === 1 && r.descartados[0] === motivo;
};
const seUne = (m: ModuloUnion, e: EntradaUnion): boolean => {
  const r = unirEntrada(m, e);
  return r.unidos.length === 1 && r.descartados.length === 0;
};

const cop = decretoBase();
const usd = decretoUsd();
const bueno = esperadoConMontos(cop, null, RETENCION_8);
const buenoUsd = esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA);

/** Los bordes por debajo del centavo y por debajo de la escala de la TRM: lo que una tolerancia deja pasar y `.eq` no. */
const PROPIOS: readonly Comprobacion[] = [
  ["PROPIO · brutoCop COP con 0,004 de más (sub-centavo) → PESOS", (m) => soloMotivo(m, entradaDe(cop, esperadoConMontos(cop, null, SIN_RETENCION_ESTIMADA, { brutoCop: D("1750.004"), netoCop: D("1750.004") })), "PESOS_INCOHERENTE")],
  ["PROPIO · netoCop con 0,004 de más (sub-centavo) → PESOS", (m) => soloMotivo(m, entradaDe(cop, esperadoConMontos(cop, null, RETENCION_8, { netoCop: bueno.netoCop!.add("0.004") })), "PESOS_INCOHERENTE")],
  ["PROPIO · retencionCop con 0,004 de más (sub-centavo, neto coherente con ella) → RETENCION", (m) => {
    const retencionCop = bueno.retencionCop!.add("0.004");
    return soloMotivo(m, entradaDe(cop, esperadoConMontos(cop, null, RETENCION_8, { retencionCop, netoCop: bueno.brutoCop!.sub(retencionCop) })), "RETENCION_INCOHERENTE");
  }],
  ["PROPIO · brutoCop USD con 0,004 de más → PESOS", (m) => soloMotivo(m, entradaDe(usd, esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, { brutoCop: buenoUsd.brutoCop!.add("0.004"), netoCop: buenoUsd.brutoCop!.add("0.004") }), OFICIAL_DEL_PAGO), "PESOS_INCOHERENTE")],
  ["PROPIO · trmValor con 0,00000001 de más (la escala de la columna) → TRM", (m) => soloMotivo(m, entradaDe(usd, esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, { trmValor: D("4000.12345701") }), trmOficialDe(["2028-03-17", "2028-03-20", "4000.12345700"])), "TRM_INCOHERENTE")],
  ["PROPIO · el oficial con 0,00000001 de menos → TRM", (m) => soloMotivo(m, entradaDe(usd, buenoUsd, trmOficialDe(["2028-03-17", "2028-03-20", "4000.12345699"])), "TRM_INCOHERENTE")],
  ["PROPIO · vigencia abierta (hasta nulo) que cubre → se une", (m) => seUne(m, entradaDe(usd, buenoUsd, trmAbierta("2028-03-17", D("4000.123457"))))],
  ["PROPIO · vigencia abierta con un pago anterior al desde → TRM", (m) => soloMotivo(m, entradaDe(decretoUsd({ fechaPago: dia("2028-03-16") }), esperadoConMontos(decretoUsd({ fechaPago: dia("2028-03-16") }), trmDelDia("4000.123457", dia("2028-03-17")), SIN_RETENCION_ESTIMADA), trmAbierta("2028-03-17", D("4000.123457"))), "TRM_INCOHERENTE")],
  ["PROPIO · pago anterior al desde con vigencia cerrada → TRM", (m) => soloMotivo(m, entradaDe(decretoUsd({ fechaPago: dia("2028-03-16") }), esperadoConMontos(decretoUsd({ fechaPago: dia("2028-03-16") }), trmDelDia("4000.123457", dia("2028-03-17")), SIN_RETENCION_ESTIMADA), OFICIAL_DEL_PAGO), "TRM_INCOHERENTE")],
  ["PROPIO · USD provisional con vigencia oficial de otro valor → TRM", (m) => soloMotivo(m, entradaDe(usd, esperadoConMontos(usd, { valor: D("3999.5"), desde: dia("2028-03-15"), esDelDia: false }, SIN_RETENCION_ESTIMADA), trmOficialDe(["2028-03-15", "2028-03-16", "3999.6"])), "TRM_INCOHERENTE")],
  ["PROPIO · COP sin retención con retencionCop 0,00 (nulo ≠ cero) → RETENCION", (m) => soloMotivo(m, entradaDe(cop, esperadoConMontos(cop, null, SIN_RETENCION_ESTIMADA, { retencionCop: D("0.00") })), "RETENCION_INCOHERENTE")],
  ["PROPIO · cantidad distinta de la de los demás casos y montos coherentes con ella → se une", (m) => seUne(m, entradaDe(cop, esperadoDe(cop, { cantidad: 250n })))],
  ["PROPIO · montos más allá de la precisión de Number: el neto con 0,01 de más sigue siendo PESOS", (m) => {
    const grande = decretoBase({ valorPorAccion: D("1000000000000000") });
    const sano = esperadoConMontos(grande, null, SIN_RETENCION_ESTIMADA);
    return soloMotivo(m, entradaDe(grande, esperadoConMontos(grande, null, SIN_RETENCION_ESTIMADA, { netoCop: sano.netoCop!.add("0.01") })), "PESOS_INCOHERENTE") && seUne(m, entradaDe(grande, sano));
  }],
  ["PROPIO · USD sin TRM con tasa y retencionCop no nula → RETENCION o PESOS, nunca se une", (m) => unirEntrada(m, entradaDe(usd, esperadoConMontos(usd, null, RETENCION_8, { retencionCop: D("140.00") }))).unidos.length === 0],
];

const BATERIA: readonly Comprobacion[] = [
  ...CASOS_DE_MOTIVO.filter((c) => /^(PESOS|TRM|RETENCION)_INCOHERENTE$/.test(c.motivo)).map((c): Comprobacion => [`${c.motivo} · ${c.nombre}`, (m) => soloMotivo(m, c.armar(), c.motivo)]),
  ...CASOS_FELICES_DE_MONTOS.map((c): Comprobacion => [`FELIZ · ${c.nombre}`, (m) => seUne(m, c.armar())]),
  ...PROPIOS,
  // BAJO-1: la rama provisional=true acotada (desde ≤ pago Y hasta < pago; hasta nulo descarta), los mismos casos de union-provisional-acotado.test.ts contra el union.ts REAL.
  ...CASOS_PROVISIONAL.map((c): Comprobacion => [`PROVISIONAL · ${c.nombre}`, (m) => (c.une ? seUne(m, entradaProvisional(c)) : soloMotivo(m, entradaProvisional(c), "TRM_INCOHERENTE"))]),
];

function fallas(m: ModuloUnion): string[] {
  return BATERIA.filter(([, cumple]) => {
    try {
      return !cumple(m);
    } catch {
      return true;
    }
  }).map(([nombre]) => nombre);
}

interface Mutante {
  readonly nombre: string;
  readonly desde: string;
  readonly hacia: string;
}

const NETO = "e.netoCop.eq(e.retencionCop === null ? e.brutoCop : restar(e.brutoCop, e.retencionCop))";
const MUTANTES: readonly Mutante[] = [
  // Tolerancia en cada comparación de montos (el `.eq` cambiado por |a − b| < 0,005)
  { nombre: "nulosIguales (brutoCop y retencionCop) con tolerancia de medio centavo", desde: ": a.eq(b));", hacia: ": a.sub(b).abs().lt(0.005));" },
  { nombre: "nulosIguales con tolerancia de un centavo", desde: ": a.eq(b));", hacia: ": a.sub(b).abs().lte(0.01));" },
  { nombre: "netoCop con tolerancia de medio centavo", desde: NETO, hacia: "e.netoCop.sub(e.retencionCop === null ? e.brutoCop : restar(e.brutoCop, e.retencionCop)).abs().lt(0.005)" },
  { nombre: "netoCop se compara con Number", desde: NETO, hacia: "Number(e.netoCop.toFixed()) === Number((e.retencionCop === null ? e.brutoCop : restar(e.brutoCop, e.retencionCop)).toFixed())" },
  { nombre: "el valor de la TRM con tolerancia", desde: "!vigencia.valor.eq(trmValor)", hacia: "vigencia.valor.sub(trmValor).abs().gte(0.005)" },
  { nombre: "el valor de la TRM con tolerancia de 1e-6", desde: "!vigencia.valor.eq(trmValor)", hacia: "vigencia.valor.sub(trmValor).abs().gt(0.0000011)" },
  { nombre: "el valor de la TRM no se cruza", desde: " || !vigencia.valor.eq(trmValor)", hacia: "" },
  // Pesos
  { nombre: "brutoCop no se cruza (se compara consigo mismo)", desde: "nulosIguales(e.brutoCop, rehacerMontos(e, d).brutoCop)", hacia: "nulosIguales(e.brutoCop, e.brutoCop)" },
  { nombre: "sin brutoCop, el netoCop no se exige nulo", desde: "if (e.brutoCop === null) return e.netoCop === null;", hacia: "if (e.brutoCop === null) return true;" },
  { nombre: "el neto ignora la retención", desde: "e.retencionCop === null ? e.brutoCop : restar(e.brutoCop, e.retencionCop)", hacia: "e.brutoCop" },
  { nombre: "el neto no se cruza", desde: NETO, hacia: "true" },
  // TRM
  { nombre: "COP: no se exige trmValor nulo", desde: "e.trmValor === null && e.trmDesde === null && e.provisional === false", hacia: "e.trmDesde === null && e.provisional === false" },
  { nombre: "COP: no se exige trmDesde nulo", desde: "e.trmValor === null && e.trmDesde === null && e.provisional === false", hacia: "e.trmValor === null && e.provisional === false" },
  { nombre: "COP: no se exige provisional=false", desde: "e.trmValor === null && e.trmDesde === null && e.provisional === false", hacia: "e.trmValor === null && e.trmDesde === null" },
  { nombre: "USD sin TRM: no se exige trmDesde nulo", desde: "return e.trmDesde === null && e.provisional === true;", hacia: "return e.provisional === true;" },
  { nombre: "USD sin TRM: no se exige provisional=true", desde: "return e.trmDesde === null && e.provisional === true;", hacia: "return e.trmDesde === null;" },
  { nombre: "USD con TRM: sin la vigencia oficial se acepta", desde: "if (vigencia === undefined ||", hacia: "if (vigencia !== undefined &&" },
  { nombre: "provisional=true se rechaza", desde: "if (e.provisional) return provisionalAcotado(e.trmDesde, vigencia.hasta, pago);", hacia: "if (e.provisional) return false;" },
  { nombre: "provisional=true exige además la cobertura", desde: "if (e.provisional) return provisionalAcotado(e.trmDesde, vigencia.hasta, pago);", hacia: "" },
  { nombre: "provisional=true: quitar desde ≤ pago", desde: "diaIso(desde) <= pago && ", hacia: "" },
  { nombre: "provisional=true: quitar hasta < pago", desde: "hasta !== null && diaIso(hasta) < pago", hacia: "hasta !== null" },
  { nombre: "provisional=true: hasta nulo acepta", desde: "hasta !== null && diaIso(hasta) < pago", hacia: "(hasta === null || diaIso(hasta) < pago)" },
  { nombre: "provisional=true: sin cobertura (solo desde ≤ pago; el código de antes del BAJO-1)", desde: "hasta !== null && diaIso(hasta) < pago", hacia: "true" },
  { nombre: "provisional=true: hasta = pago pasa (< cambiado por ≤)", desde: "diaIso(hasta) < pago", hacia: "diaIso(hasta) <= pago" },
  { nombre: "provisional=true: se exige el mismo día (desde = pago)", desde: "diaIso(desde) <= pago && hasta !== null && diaIso(hasta) < pago", hacia: "diaIso(desde) === pago" },
  { nombre: "provisional=false no exige desde ≤ pago", desde: "diaIso(e.trmDesde) <= pago && ", hacia: "" },
  { nombre: "provisional=false no exige pago ≤ hasta", desde: "(vigencia.hasta === null || pago <= diaIso(vigencia.hasta))", hacia: "true" },
  { nombre: "la vigencia abierta (hasta nulo) no cubre", desde: "(vigencia.hasta === null || pago <= diaIso(vigencia.hasta))", hacia: "(vigencia.hasta !== null && pago <= diaIso(vigencia.hasta))" },
  { nombre: "provisional=false exige el MISMO día", desde: "diaIso(e.trmDesde) <= pago && (vigencia.hasta === null || pago <= diaIso(vigencia.hasta))", hacia: "diaIso(e.trmDesde) === pago" },
  { nombre: "la vigencia se busca por el día de pago y no por el desde", desde: "oficial.get(diaIso(e.trmDesde))", hacia: "oficial.get(diaIso(e.fechaPago))" },
  // Retención
  { nombre: "SIN_DATO ⇔ tasa nula no se exige", desde: 'if ((e.retencionOrigen === "SIN_DATO") !== (e.retencionTasa === null)) return false;', hacia: "" },
  { nombre: "solo SIN_DATO con tasa pasa (se exige solo una dirección)", desde: '(e.retencionOrigen === "SIN_DATO") !== (e.retencionTasa === null)', hacia: '(e.retencionOrigen === "SIN_DATO") && (e.retencionTasa !== null)' },
  { nombre: "solo origen distinto de SIN_DATO con tasa nula pasa", desde: '(e.retencionOrigen === "SIN_DATO") !== (e.retencionTasa === null)', hacia: '(e.retencionOrigen !== "SIN_DATO") && (e.retencionTasa === null)' },
  { nombre: "retencionCop no se cruza", desde: "return nulosIguales(e.retencionCop, esperada);", hacia: "return true;" },
  { nombre: "la retención se rehace con tasa nula", desde: "tasa: e.retencionTasa, base: null", hacia: "tasa: null, base: null" },
  { nombre: "la TRM guardada se ignora al rehacer los pesos", desde: "montosEsperadosDe(d, e.cantidad, trmGuardada(e),", hacia: "montosEsperadosDe(d, e.cantidad, null," },
  { nombre: "la cantidad del cálculo no es la del esperado", desde: "montosEsperadosDe(d, e.cantidad,", hacia: "montosEsperadosDe(d, 100n," },
];

const cambiar = (texto: string, desde: string, hacia: string): string => {
  const partes = texto.split(desde);
  if (partes.length !== 2) throw new Error(`mutación inválida: «${desde}» aparece ${partes.length - 1} veces en union.ts (debe ser una)`);
  return partes.join(hacia);
};

let contador = 0;
async function cargarCopia(texto: string): Promise<ModuloUnion> {
  contador += 1;
  const ruta = join(CARPETA, `union-mutada-${contador}.ts`);
  writeFileSync(ruta, texto.replaceAll('from "./', 'from "@/esperados/'), "utf8");
  return (await import(/* @vite-ignore */ ruta)) as ModuloUnion;
}

beforeAll(() => {
  mkdirSync(CARPETA, { recursive: true });
});
afterAll(() => {
  rmSync(CARPETA, { recursive: true, force: true });
  if (existsSync(CARPETA)) throw new Error("la carpeta temporal de los mutantes no se pudo borrar");
});

describe("la batería de los montos con el union.ts REAL", () => {
  it("la copia sin mutar cumple toda la batería: cero fallas", async () => {
    expect(fallas(await cargarCopia(original()))).toEqual([]);
  });
  it("hay al menos 25 mutantes con nombres distintos", () => {
    expect(MUTANTES.length).toBeGreaterThanOrEqual(25);
    expect(new Set(MUTANTES.map((m) => m.nombre)).size).toBe(MUTANTES.length);
  });
});

describe("cada mutante de los montos muere: la batería lo detecta", () => {
  it.each(MUTANTES.map((m) => [m.nombre, m] as const))("%s", async (_nombre, mutante) => {
    const texto = original();
    const mutado = cambiar(texto, mutante.desde, mutante.hacia);
    expect(mutado, "la mutación debe cambiar el código").not.toBe(texto);
    const muertas = fallas(await cargarCopia(mutado));
    expect(muertas.length, "el mutante sobrevivió: ninguna comprobación lo detecta").toBeGreaterThan(0);
  });
});
