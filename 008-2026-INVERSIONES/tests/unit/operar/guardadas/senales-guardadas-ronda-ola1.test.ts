// D-039 fase 2 · E2' · ronda de arreglos de la ola 1 (security H1 y H2; code-reviewer #8 y #9). ROJO primero. Datos inventados (.ficticio.).
// - H1: al leer una v5, el `valor` de cada señal trae EXACTAMENTE las claves de SU valor (ni sobrantes ni faltantes) y hojas de texto, número o null.
// - H2: una fila v5 exige `fuenteCaja` NO_APLICA; las v2, v3 y v4 se leen como hasta hoy. La huella no cambia: {formato, entradas, precio, versiones}.
import { beforeEach, describe, expect, it, vi } from "vitest";

const color = vi.hoisted(() => ({ colorDe: vi.fn((_estado: string) => "NEUTRO") }));
vi.mock("@/operar/senales/construir", async (importarOriginal) => ({ ...(await importarOriginal<object>()), colorDe: color.colorDe }));

import { ErrorFilaSimulacion, type CodigoErrorFila } from "@/operar/guardadas/fila";
import { huellaSimulacion } from "@/operar/guardadas/huella";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { VERSION_SENALES_V1 } from "@/operar/senales/version"; // E3' T5a: la fila v5 lleva «senales-v1»
import { simulacionV4Ficticia } from "../../../e2e/apoyo/simulacion-v4.ficticio";

const copia = <T>(x: T): T => JSON.parse(JSON.stringify(x, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v))) as T;
/** FORMA con el campo dentro de `resultado` (el DTO cerrado puede rechazar una clave de más antes, en «resultado»; el validador de la lectura, en «resultado.senales»). */
const formaEnResultado = (f: () => unknown): boolean => {
  const r = resultadoDe(f);
  return r.codigo === "FORMA" && r.campo.startsWith("resultado");
};
const resultadoDe = (f: () => unknown): { codigo: CodigoErrorFila | "NO_LANZO"; campo: string } => {
  try {
    f();
    return { codigo: "NO_LANZO", campo: "" };
  } catch (e) {
    if (!(e instanceof ErrorFilaSimulacion)) throw e;
    return { codigo: e.code, campo: e.campo };
  }
};

const informativa = (clave: string, valor: unknown) => ({ clave, estado: "INFORMATIVA", valor, umbral: null, motivoSinDato: null });
const DIVIDENDO_COP = { fechaEx: "2027-06-17", dias: 8, fechaPago: "2027-06-24", valorPorAccion: "420", total: "15540", acciones: "37", antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES", moneda: "COP", cobra: "CUMPLE" };
const DIVIDENDO_USD = { fechaEx: "2027-06-17", dias: 8, fechaPago: "2027-06-24", valorPorAccion: "0.2", total: "7.4", acciones: "37", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES", moneda: "USD" };
const GANANCIA_VENTA = { aplica: true, recibeNeto: "47950", costoPromedio: "1290.5", costoDeLoVendido: "39200", ganancia: "8750" };
const TENDENCIA = { tendencia: "SUBE", media50: "1300", media200: "1268.29", diferenciaPct: "2.5", volatilidadMensualPct: "6.1" };
const PUNTAS = { compra: "1295", venta: "1305", diferencia: "10", diferenciaPct: "0.76923076923076923077" };
const LISTA = (cambios: Record<string, unknown> = {}) =>
  [
    informativa("dividendo", DIVIDENDO_COP),
    informativa("comision", { total: "150.0000", pct: "0.31185031" }),
    informativa("no-perder", { precio: "1303", distanciaPct: "0.230769" }),
    informativa("ganancia-real", { aplica: false, nota: "NO_APLICA_EN_COMPRA" }),
    informativa("tendencia", TENDENCIA),
    informativa("puntas", PUNTAS),
  ].map((l) => (l.clave in cambios ? informativa(l.clave, cambios[l.clave]) : l));

function filaV5(lista: readonly unknown[] = LISTA(), cambiosVersiones: Record<string, unknown> = {}, cambiosEntradas: Record<string, unknown> = {}) {
  const f = copia(simulacionV4Ficticia("u-ficticio")) as unknown as Record<string, any>;
  f.entradas = { ...f.entradas, ...cambiosEntradas };
  f.versiones = { ...f.versiones, veredicto: "veredicto-v5", senales: VERSION_SENALES_V1, ...cambiosVersiones };
  f.resultado = { ...f.resultado, tecnica: { ...f.resultado.tecnica, tipo: "DUENO" }, senales: { version: VERSION_SENALES_V1, lista: copia(lista), historia: { usados: 3, noVerificados: 1 } } };
  f.huella = huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
  return f;
}

beforeEach(() => color.colorDe.mockImplementation(() => "NEUTRO"));

describe("H1 · el valor de cada señal trae exactamente las claves de SU valor", () => {
  it("CONTROL POSITIVO: una v5 válida (dividendo en pesos, comisión, no-perder, ganancia, tendencia y puntas) se acepta", () => {
    expect(resultadoDe(() => leerFilaGuardada(filaV5())).codigo).toBe("NO_LANZO");
  });
  it.each([
    ["dividendo en dólares (sin `cobra`)", { dividendo: DIVIDENDO_USD }],
    ["ganancia de una venta", { "ganancia-real": GANANCIA_VENTA }],
  ])("CONTROL POSITIVO: %s se acepta", (_n, cambios) => {
    expect(resultadoDe(() => leerFilaGuardada(filaV5(LISTA(cambios)))).codigo).toBe("NO_LANZO");
  });

  it("la línea «dividendo» con las claves de «puntas» se rechaza (FORMA en resultado.senales)", () => {
    expect(formaEnResultado(() => leerFilaGuardada(filaV5(LISTA({ dividendo: PUNTAS }))))).toBe(true);
  });
  it("«comision» con `valor: {}` (faltan claves) se rechaza", () => {
    expect(formaEnResultado(() => leerFilaGuardada(filaV5(LISTA({ comision: {} }))))).toBe(true);
  });
  it.each([
    ["comisión con una clave de otra señal (pct de más: `precio`)", { comision: { total: "1", pct: "2", precio: "3" } }],
    ["comisión con la `cantidadDesde` de la versión con umbral (E2' no la guarda)", { comision: { total: "1", pct: "2", cantidadDesde: { tipo: "NUNCA_BAJA" } } }],
    ["no-perder a la que le falta `distanciaPct`", { "no-perder": { precio: "1" } }],
    ["tendencia con las claves de la comisión", { tendencia: { total: "1", pct: "2" } }],
    ["puntas con `hora` (solo con umbral)", { puntas: { ...PUNTAS, hora: "10:00" } }],
    ["puntas a las que les falta `diferenciaPct`", { puntas: { compra: "1", venta: "2", diferencia: "1" } }],
    ["dividendo en pesos sin `cobra`", { dividendo: DIVIDENDO_USD, __moneda: "COP" }],
    ["dividendo en dólares con `cobra`", { dividendo: { ...DIVIDENDO_USD, cobra: "CUMPLE" } }],
    ["ganancia que aplica pero sin `ganancia`", { "ganancia-real": { aplica: true, recibeNeto: "1", costoPromedio: "1", costoDeLoVendido: "1" } }],
    ["ganancia que no aplica con las claves de la que aplica", { "ganancia-real": { ...GANANCIA_VENTA, aplica: false } }],
  ])("%s se rechaza", (_n, cambios) => {
    const c = { ...cambios } as Record<string, unknown>;
    if ("__moneda" in c) {
      delete c.__moneda;
      c.dividendo = { ...DIVIDENDO_COP, cobra: undefined };
    }
    expect(formaEnResultado(() => leerFilaGuardada(filaV5(LISTA(JSON.parse(JSON.stringify(c)) as Record<string, unknown>))))).toBe(true);
  });
  it.each([
    ["una hoja anidada (objeto)", { comision: { total: { x: "1" }, pct: "2" } }],
    ["una hoja que es un arreglo", { comision: { total: ["1"], pct: "2" } }],
    ["una hoja booleana donde va un texto", { "no-perder": { precio: true, distanciaPct: "1" } }],
  ])("CONTROL · %s se rechaza", (_n, cambios) => {
    expect(formaEnResultado(() => leerFilaGuardada(filaV5(LISTA(cambios))))).toBe(true);
  });
  it("una hoja nula se acepta solo donde el tipo admite null; un texto donde va un número (`dias`) se rechaza", () => {
    expect(formaEnResultado(() => leerFilaGuardada(filaV5(LISTA({ dividendo: { ...DIVIDENDO_COP, dias: "8" } }))))).toBe(true);
  });
});

describe("H2 · una fila v5 exige `fuenteCaja` NO_APLICA", () => {
  const CORTE = { certificacionId: "cert-ficticia-1", fechaCorte: "2027-01-05" };
  it("CONTROL POSITIVO: una v5 con NO_APLICA se acepta", () => {
    expect(filaV5().versiones.fuenteCaja).toBe("NO_APLICA");
    expect(resultadoDe(() => leerFilaGuardada(filaV5())).codigo).toBe("NO_LANZO");
  });
  it("una v5 con `fuenteCaja` «AV» (con su corte) se rechaza en versiones.fuenteCaja", () => {
    expect(resultadoDe(() => leerFilaGuardada(filaV5(LISTA(), { fuenteCaja: "AV", ...CORTE })))).toEqual({ codigo: "FORMA", campo: "versiones.fuenteCaja" });
  });
  it("una v5 con `fuenteCaja` «ESCRITA» (con saldo escrito) se rechaza en versiones.fuenteCaja", () => {
    expect(resultadoDe(() => leerFilaGuardada(filaV5(LISTA(), { fuenteCaja: "ESCRITA" }, { saldo: "9999999" })))).toEqual({ codigo: "FORMA", campo: "versiones.fuenteCaja" });
  });
  it("CONTROL: una v4 con «AV» se sigue leyendo como hoy (la regla es solo de la v5)", () => {
    const f = copia(simulacionV4Ficticia("u-ficticio")) as unknown as Record<string, any>;
    f.versiones = { ...f.versiones, fuenteCaja: "AV", ...CORTE };
    f.huella = huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
    expect(resultadoDe(() => leerFilaGuardada(f)).codigo).toBe("NO_LANZO");
  });
});
