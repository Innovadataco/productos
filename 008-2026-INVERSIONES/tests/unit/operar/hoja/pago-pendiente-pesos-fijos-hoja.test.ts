// @vitest-environment jsdom
// INV-SPEC-18 · F4 (ROJO, ciclo extra) · en la hoja de /operar, el renglón «Pago pendiente» (vista.ts, rama de pesos del estado PAGO_PENDIENTE) pinta el bruto estimado con `pesosFijos`
// (serializar-esperados.ts: dos decimales fijos, mitad hacia arriba, menos U+2212) en vez de `textoPesos`: «$ 1.500 estimado · pago 20-jun-2027» pasa a «$ 1.500,00 estimado · pago 20-jun-2027» y 450,5 a «$ 450,50».
// El cambio es UNA línea de `renglonDividendo` (src/app/operar/hoja/vista.ts). NO cambia: la rama USD, el «por acción» del «Próximo dividendo» (textoPesos), el precio, el costo promedio, «Regla $ X», ni vista-plegables.ts.
// Cuatro bloques: (1) tabla contra `vistaHoja(d).renglones.dividendo`, (2) controles verdes con nombre, (3) misma cadena que el plegable «Estimado», (4) mutantes sobre el TEXTO REAL de vista.ts
// (la copia real sin mutar es ROJA hoy; la copia con la línea ya cambiada, en memoria, pasa la batería: VERDE hoy; cada mutante de la copia cambiada muere). Solo datos ficticios.
//
// Dos casos NO llegan por el dominio: `armarRenglonDividendo` (src/operar/hoja/renglones.ts) filtra el PAGO_PENDIENTE con `bruto.gt(0)`, de modo que un bruto 0 o negativo cae en «sin decretos» antes de pintarse
// (en producción el CHECK de la base tampoco deja guardarlos). Como el formateador es el mismo, esos dos casos arman el renglón del dominio a mano: se dobla SOLO `armarRenglonDividendo` (el resto de renglones.ts es el real).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { D, dia, decretoHoja, proximo, proximoUsd, regla } from "./ficticio";
import { calculoDe, datosCompletos, YAHOO } from "./apoyo-vista.ficticio";
import { armarVistaHoja, type VistaHoja } from "@/app/operar/hoja/vista";
import type { DatosEspecie, RenglonDividendo, Seccion } from "@/operar/hoja/tipos";
import type { PrecioActualEntrada } from "@/operar/hoja/encabezado";

// ───────────── El doble: solo `armarRenglonDividendo`, y solo cuando la prueba fuerza un renglón ─────────────
const m = vi.hoisted(() => ({ forzado: null as unknown }));
vi.mock("@/operar/hoja/renglones", async (original) => {
  const real = await original<typeof import("@/operar/hoja/renglones")>();
  return { ...real, armarRenglonDividendo: (d: DatosEspecie) => (m.forzado !== null ? m.forzado : real.armarRenglonDividendo(d)) };
});
afterEach(() => {
  m.forzado = null;
});

const MENOS = "\u2212";
const PAGO = "pago 20-jun-2027";

type ModuloVista = { armarVistaHoja: typeof armarVistaHoja };
const REAL: ModuloVista = { armarVistaHoja };

const vistaDe = (mod: ModuloVista, datos: DatosEspecie, yahoo: PrecioActualEntrada | null = YAHOO): VistaHoja => mod.armarVistaHoja({ datos, yahoo, calculo: calculoDe(datos, yahoo) });

/** Una especie con UN pago pendiente en pesos (ex 1-jun, pago 20-jun-2027) con ese bruto estimado. */
const datosPendiente = (bruto: Parameters<typeof D>[0]): DatosEspecie =>
  datosCompletos({ proximos: [], pagosPendientes: [proximo({ id: "dec-2", fechaEx: dia("2027-06-01"), fechaPago: dia("2027-06-20"), brutoEstimado: D(bruto) })] });

/** El renglón del dominio armado A MANO (PAGO_PENDIENTE en pesos con un bruto que el dominio no deja pasar): 0 o negativo. */
const renglonForzado = (bruto: Parameters<typeof D>[0]): Seccion<RenglonDividendo> => ({
  tipo: "OK",
  valor: { estado: "PAGO_PENDIENTE", moneda: "COP", valorPorAccion: D(25), fechaEx: dia("2027-06-01"), fechaPago: dia("2027-06-20"), tipo: "ORDINARIO", brutoEstimado: D(bruto), brutoEstimadoUsd: null },
});
const renglonDe = (mod: ModuloVista, bruto: Parameters<typeof D>[0], forzar = false) => {
  if (forzar) m.forzado = renglonForzado(bruto);
  try {
    return vistaDe(mod, forzar ? datosCompletos() : datosPendiente(bruto)).renglones.dividendo;
  } finally {
    m.forzado = null;
  }
};

// ───────────── (1) La tabla ─────────────
describe("1 · el renglón «Pago pendiente» en pesos con dos decimales fijos (pesosFijos)", () => {
  it.each([
    ["450,5 sale «$ 450,50» (hoy «$ 450,5»)", "450.5", "$ 450,50"],
    ["500 sale «$ 500,00» (hoy «$ 500»)", 500, "$ 500,00"],
    ["1.500 sale «$ 1.500,00» (hoy «$ 1.500»)", 1500, "$ 1.500,00"],
    ["1.234.567 sale «$ 1.234.567,00» (hoy sin decimales)", 1234567, "$ 1.234.567,00"],
    ["0,004 sale «$ 0,00» (redondea hacia abajo; hoy textoPesos da «$ 0»): ESTE distingue rojo de verde", "0.004", "$ 0,00"],
  ])("%s", (_n, bruto, cifra) => {
    expect(renglonDe(REAL, bruto)).toEqual({ rotulo: "Pago pendiente", texto: `${cifra} estimado · ${PAGO}` });
  });

  it("0,005 sale «$ 0,01» (mitad hacia arriba): VERDE hoy, no distingue (textoPesos también redondea a «$ 0,01»); queda como fijación del redondeo", () => {
    expect(renglonDe(REAL, "0.005")).toEqual({ rotulo: "Pago pendiente", texto: `$ 0,01 estimado · ${PAGO}` });
  });

  it("un bruto de 0 (armado a mano: el dominio lo filtra con `gt(0)`) sale «$ 0,00 estimado · …» y no «$ 0»", () => {
    expect(renglonDe(REAL, 0, true)).toEqual({ rotulo: "Pago pendiente", texto: `$ 0,00 estimado · ${PAGO}` });
  });

  it("un bruto NEGATIVO (armado a mano: el dominio y el CHECK no lo dejan llegar; el formateador es el mismo) sale «−$ 450,50 estimado · …» con el menos U+2212", () => {
    expect(renglonDe(REAL, "-450.5", true)).toEqual({ rotulo: "Pago pendiente", texto: `${MENOS}$ 450,50 estimado · ${PAGO}` });
  });

  it("el dominio de verdad no arma un bruto 0 ni negativo como pago pendiente (por eso se arman a mano): cae en «sin decretos», sin cifra", () => {
    for (const bruto of [0, "-450.5"]) expect(vistaDe(REAL, datosPendiente(bruto)).renglones.dividendo.rotulo).toBe("Próximo dividendo");
    expect(vistaDe(REAL, datosPendiente(0)).renglones.dividendo.texto).not.toContain("estimado");
  });

  it("la precisión de Decimal se conserva: 12345678901234567,85 sale «$ 12.345.678.901.234.567,85» (sin pasar por Number)", () => {
    expect(renglonDe(REAL, "12345678901234567.85").texto).toBe(`$ 12.345.678.901.234.567,85 estimado · ${PAGO}`);
  });
});

// ───────────── (2) Controles verdes con nombre ─────────────
const USD_PENDIENTE = "US$ 12,00 estimado (en USD, no se convierte) · pago 20-jun-2027";
const datosUsdPendiente = (): DatosEspecie => datosCompletos({ proximos: [], decretos: [], pagosPendientesUsd: [proximoUsd({ id: "pend", fechaEx: dia("2027-06-01"), fechaPago: dia("2027-06-20") })] });
/** Una posición de 60 acciones cuyo costo promedio es 10,5 sin comisiones y 11 (entero) con comisiones: el «con» sin decimales solo se distingue de «$ 11,00» aquí. */
const datosCostoEntero = (): DatosEspecie => datosCompletos({ posicion: { cantidad: 60n, costoVivo: D(630), costoVivoConComision: D(660), lotesVivos: 1 } });
const COSTO_ENTERO = "$ 10,5 sin comisiones · $ 11 con comisiones";
const datosConValor = (valor: Parameters<typeof D>[0]): DatosEspecie =>
  datosCompletos({ proximos: [proximo({ id: "dec-1", referenciaOficial: "sfc:FICT-1", valorPorAccion: D(valor) })], decretos: [decretoHoja({ id: "dec-1", referenciaOficial: "sfc:FICT-1", valorPorAccion: D(valor) })] });

describe("2 · CONTROLES VERDES con nombre: lo que no cambia", () => {
  it("CONTROL · el pago pendiente en USD sigue «US$ 12,00 estimado (en USD, no se convierte) · pago 20-jun-2027»", () => {
    expect(vistaDe(REAL, datosUsdPendiente()).renglones.dividendo).toEqual({ rotulo: "Pago pendiente", texto: USD_PENDIENTE });
  });

  it("CONTROL · «Próximo dividendo» sigue «$ 25 por acción · ex 8-jul-2027» (textoPesos, sin «,00»)", () => {
    expect(vistaDe(REAL, datosConValor(25)).renglones.dividendo).toEqual({ rotulo: "Próximo dividendo", texto: "$ 25 por acción · ex 8-jul-2027" });
  });

  it("CONTROL · «Próximo dividendo» con decimal sigue «$ 25,5 por acción · ex 8-jul-2027» y no «$ 25,50 …»", () => {
    expect(vistaDe(REAL, datosConValor("25.5")).renglones.dividendo).toEqual({ rotulo: "Próximo dividendo", texto: "$ 25,5 por acción · ex 8-jul-2027" });
  });

  it("CONTROL · el precio de la línea sigue con decimales variables: «$ 12,5» y «$ 12»", () => {
    expect(vistaDe(REAL, datosCompletos()).linea.precio).toBe("$ 12,5");
    expect(vistaDe(REAL, datosCompletos(), { precio: D(12), hora: "15:30", viejo: false }).linea.precio).toBe("$ 12");
  });

  it("CONTROL · el costo promedio sigue «$ 10 sin comisiones · $ 10,07 con comisiones» (un entero sin «,00» junto a un decimal)", () => {
    expect(vistaDe(REAL, datosCompletos()).cifras.costo.valor).toBe("$ 10 sin comisiones · $ 10,07 con comisiones");
  });

  it("CONTROL · el costo promedio con comisiones entero sigue «$ 10,5 sin comisiones · $ 11 con comisiones» (no «$ 11,00»)", () => {
    expect(vistaDe(REAL, datosCostoEntero()).cifras.costo.valor).toBe(COSTO_ENTERO);
  });

  it("CONTROL · «Regla $ X» de la gráfica sigue con decimales variables: «Regla $ 9» y «Regla $ 9,5»", () => {
    expect(vistaDe(REAL, datosCompletos()).grafica!.regla).toEqual({ texto: "Regla $ 9", nivel: 9 });
    expect(vistaDe(REAL, datosCompletos({ reglas: [regla({ id: "r1", nivel: D("9.5") })] })).grafica!.regla).toEqual({ texto: "Regla $ 9,5", nivel: 9.5 });
  });
});

// ───────────── (3) La misma cadena que el plegable «Estimado» ─────────────
describe("3 · el número del renglón «Pago pendiente» y el del plegable «Estimado» son la misma cadena", () => {
  const cifraDelRenglon = (t: string): string => t.split(" estimado")[0]!;
  const cifraDelPlegable = (t: string | null): string => (t ?? "").split(" bruto")[0]!;
  const datosDelDecreto = (bruto: Parameters<typeof D>[0]): DatosEspecie =>
    datosCompletos({
      proximos: [],
      pagosPendientes: [proximo({ id: "dec-2", fechaEx: dia("2027-06-01"), fechaPago: dia("2027-06-20"), brutoEstimado: D(bruto) })],
      decretos: [decretoHoja({ id: "dec-2", fechaEx: dia("2027-06-01"), fechaPago: dia("2027-06-20") })],
    });

  it.each([
    ["450,5", "450.5", "$ 450,50"],
    ["1.500", 1500, "$ 1.500,00"],
    ["1.234.567", 1234567, "$ 1.234.567,00"],
  ])("el mismo decreto con bruto %s: renglón y plegable abren con «%s»", (_n, bruto, cifra) => {
    const v = vistaDe(REAL, datosDelDecreto(bruto));
    if (v.dividendos.tipo !== "OK") throw new Error("la hoja debía traer dividendos");
    const fila = v.dividendos.proximos.find((p) => p.clave === "dec-2")!;
    expect(fila.clase).toBe("Pago pendiente");
    expect(cifraDelPlegable(fila.estimado)).toBe(cifra);
    expect(cifraDelRenglon(v.renglones.dividendo.texto!)).toBe(cifra);
  });
});

// ───────────── (4) Mutantes sobre el TEXTO REAL de vista.ts ─────────────
const RUTA_REAL = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../src/app/operar/hoja/vista.ts");
const textoReal = (): string => readFileSync(RUTA_REAL, "utf8");

const LINEA_HOY = "`${textoPesos(r.brutoEstimado!)} ${ESTIMADO} · pago";
const LINEA_VERDE = "`${pesosFijos(r.brutoEstimado!)} ${ESTIMADO} · pago";
const IMPORTA_PESOS_FIJOS = 'import { pesosFijos } from "../../dividendos/serializar-esperados";';

type Comprobacion = readonly [nombre: string, cumple: (mod: ModuloVista) => boolean];
const BATERIA: readonly Comprobacion[] = [
  ["450,5 → «$ 450,50 estimado · …»", (mod) => renglonDe(mod, "450.5").texto === `$ 450,50 estimado · ${PAGO}`],
  ["500 → «$ 500,00 …»", (mod) => renglonDe(mod, 500).texto === `$ 500,00 estimado · ${PAGO}`],
  ["1.500 → «$ 1.500,00 …»", (mod) => renglonDe(mod, 1500).texto === `$ 1.500,00 estimado · ${PAGO}`],
  ["1.234.567 → «$ 1.234.567,00 …»", (mod) => renglonDe(mod, 1234567).texto === `$ 1.234.567,00 estimado · ${PAGO}`],
  ["0,004 → «$ 0,00 …»", (mod) => renglonDe(mod, "0.004").texto === `$ 0,00 estimado · ${PAGO}`],
  ["0,005 → «$ 0,01 …»", (mod) => renglonDe(mod, "0.005").texto === `$ 0,01 estimado · ${PAGO}`],
  ["0 (a mano) → «$ 0,00 …»", (mod) => renglonDe(mod, 0, true).texto === `$ 0,00 estimado · ${PAGO}`],
  ["negativo (a mano) → «−$ 450,50 …»", (mod) => renglonDe(mod, "-450.5", true).texto === `${MENOS}$ 450,50 estimado · ${PAGO}`],
  ["precisión de Decimal: 12345678901234567,85 → «$ 12.345.678.901.234.567,85 …»", (mod) => renglonDe(mod, "12345678901234567.85").texto === `$ 12.345.678.901.234.567,85 estimado · ${PAGO}`],
  ["rótulo «Pago pendiente»", (mod) => renglonDe(mod, 1500).rotulo === "Pago pendiente"],
  ["USD → la cadena exacta de siempre", (mod) => vistaDe(mod, datosUsdPendiente()).renglones.dividendo.texto === USD_PENDIENTE],
  ["«Próximo dividendo» «$ 25 por acción · ex 8-jul-2027»", (mod) => vistaDe(mod, datosConValor(25)).renglones.dividendo.texto === "$ 25 por acción · ex 8-jul-2027"],
  ["«Próximo dividendo» «$ 25,5 por acción · ex 8-jul-2027»", (mod) => vistaDe(mod, datosConValor("25.5")).renglones.dividendo.texto === "$ 25,5 por acción · ex 8-jul-2027"],
  ["precio «$ 12,5» y «$ 12»", (mod) => vistaDe(mod, datosCompletos()).linea.precio === "$ 12,5" && vistaDe(mod, datosCompletos(), { precio: D(12), hora: "15:30", viejo: false }).linea.precio === "$ 12"],
  ["costo promedio «$ 10 sin comisiones · $ 10,07 con comisiones»", (mod) => vistaDe(mod, datosCompletos()).cifras.costo.valor === "$ 10 sin comisiones · $ 10,07 con comisiones"],
  ["costo promedio con comisiones entero «$ 10,5 sin comisiones · $ 11 con comisiones»", (mod) => vistaDe(mod, datosCostoEntero()).cifras.costo.valor === COSTO_ENTERO],
  ["«Regla $ 9» y «Regla $ 9,5»", (mod) => vistaDe(mod, datosCompletos()).grafica!.regla?.texto === "Regla $ 9" && vistaDe(mod, datosCompletos({ reglas: [regla({ id: "r1", nivel: D("9.5") })] })).grafica!.regla?.texto === "Regla $ 9,5"],
];

function fallas(mod: ModuloVista): string[] {
  return BATERIA.filter(([, cumple]) => {
    try {
      return !cumple(mod);
    } catch {
      return true;
    }
  }).map(([nombre]) => nombre);
}

const CARPETA = join(dirname(fileURLToPath(import.meta.url)), `mutados-pago-pendiente-tmp-${process.pid}`);
let contador = 0;
/** Las relativas de vista.ts (../../, ../, ./) pasan a rutas con alias, para que la copia cargue desde la carpeta temporal. */
const reescribirImports = (t: string): string =>
  t.replaceAll('from "../../', 'from "@/app/').replaceAll('from "../', 'from "@/app/operar/').replaceAll('from "./', 'from "@/app/operar/hoja/');
async function cargarCopia(textoFuente: string): Promise<ModuloVista> {
  contador += 1;
  const ruta = join(CARPETA, `vista-mutada-${contador}.ts`);
  writeFileSync(ruta, reescribirImports(textoFuente), "utf8");
  return (await import(/* @vite-ignore */ ruta)) as ModuloVista;
}
const cambiar = (t: string, desde: string, hacia: string): string => {
  const partes = t.split(desde);
  if (partes.length !== 2) throw new Error(`mutación inválida: «${desde}» aparece ${partes.length - 1} veces (debe ser una)`);
  return partes.join(hacia);
};
/** La forma del verde, EN MEMORIA: la línea con `pesosFijos` y su import. Si el texto real ya la trae, no cambia nada (idempotente). */
function cambiada(t: string): string {
  const conLinea = t.includes(LINEA_HOY) ? cambiar(t, LINEA_HOY, LINEA_VERDE) : t;
  return conLinea.includes(IMPORTA_PESOS_FIJOS) ? conLinea : `${IMPORTA_PESOS_FIJOS}\n${conLinea}`;
}

beforeAll(() => {
  mkdirSync(CARPETA, { recursive: true });
});
afterAll(() => {
  rmSync(CARPETA, { recursive: true, force: true });
  if (existsSync(CARPETA)) throw new Error("la carpeta temporal de los mutantes no se pudo borrar");
});

interface Mutante {
  readonly nombre: string;
  readonly cambios: readonly (readonly [desde: string, hacia: string])[];
}
const MUTANTES: readonly Mutante[] = [
  { nombre: "M1 · «Pago pendiente» vuelve a `textoPesos` (el comportamiento de hoy)", cambios: [[LINEA_VERDE, LINEA_HOY]] },
  { nombre: "M2 · `pesosFijos` también en el «por acción» de «Próximo dividendo» (alcance de más)", cambios: [["`${textoPesos(r.valorPorAccion)} por acción · ex", "`${pesosFijos(r.valorPorAccion)} por acción · ex"]] },
  { nombre: "M3 · la rama USD pasa por `pesosFijos` (pesos donde van dólares)", cambios: [["`${dolares(r.brutoEstimadoUsd!.toFixed())} ${ESTIMADO} (", "`${pesosFijos(r.brutoEstimadoUsd!)} ${ESTIMADO} ("]] },
  { nombre: "M4a · `pesosFijos` también en el costo promedio sin comisiones", cambios: [["sin: textoPesos(p.valor.costoPromedio),", "sin: pesosFijos(p.valor.costoPromedio),"]] },
  { nombre: "M4b · `pesosFijos` también en el costo promedio con comisiones", cambios: [["textoPesos(p.valor.costoPromedioConComision)", "pesosFijos(p.valor.costoPromedioConComision)"]] },
  { nombre: "M5 · `pesosFijos` también en el precio de la línea", cambios: [["precio: textoPesos(p.precio),", "precio: pesosFijos(p.precio),"]] },
  { nombre: "M6 · quita « estimado» del renglón", cambios: [[LINEA_VERDE, "`${pesosFijos(r.brutoEstimado!)} · pago"]] },
  { nombre: "M7 · el bruto pasa por Number (pierde la precisión de Decimal)", cambios: [[LINEA_VERDE, "`${pesosFijos(r.brutoEstimado!.mul(0).plus(Number(r.brutoEstimado!.toFixed())))} ${ESTIMADO} · pago"]] },
  { nombre: "M8 · `pesosFijos` también en «Regla $ X»", cambios: [["`Regla ${textoPesos(regla.nivel!)}`", "`Regla ${pesosFijos(regla.nivel!)}`"]] },
  { nombre: "M9 · el signo sale con guion «-» en vez de «−» U+2212", cambios: [[LINEA_VERDE, "`${pesosFijos(r.brutoEstimado!).replace(\"\\u2212\", \"-\")} ${ESTIMADO} · pago"]] },
  { nombre: "M10 · el renglón pierde el rótulo «Pago pendiente» (pasa a «Próximo dividendo»)", cambios: [["if (r.estado === \"PAGO_PENDIENTE\") return { rotulo: ROTULOS.dividendoPendiente, texto: `${pesosFijos", "if (r.estado === \"PAGO_PENDIENTE\") return { rotulo: ROTULOS.dividendoProximo, texto: `${pesosFijos"]] },
];

describe("4 · mutantes sobre el TEXTO REAL de vista.ts (copia cambiada en memoria; el cambio real es UNA línea)", () => {
  it("el texto real de `renglonDividendo` usa `pesosFijos` en el «Pago pendiente» de pesos (una sola vez) — ROJO hoy: usa textoPesos", () => {
    expect(textoReal().split(LINEA_VERDE).length - 1, "falta `${pesosFijos(r.brutoEstimado!)} ${ESTIMADO} · pago` (lo crea la fase verde)").toBe(1);
    expect(textoReal().split(LINEA_HOY).length - 1, "la línea vieja con textoPesos debe desaparecer").toBe(0);
  });

  it("el texto real importa `pesosFijos` de «../../dividendos/serializar-esperados» — ROJO hoy", () => {
    expect(textoReal()).toContain(IMPORTA_PESOS_FIJOS);
  });

  it("la copia REAL sin mutar cumple toda la batería: cero fallas — ROJO hoy (la línea real aún usa textoPesos)", async () => {
    expect(fallas(await cargarCopia(textoReal()))).toEqual([]);
  });

  it("la copia CAMBIADA (la forma del verde, en memoria) cumple toda la batería: cero fallas — VERDE hoy: la batería es alcanzable", async () => {
    const copia = cambiada(textoReal());
    expect(reescribirImports(copia), "el import de pesosFijos debe resolver al alias del repo").toContain('from "@/app/dividendos/serializar-esperados"');
    expect(fallas(await cargarCopia(copia))).toEqual([]);
  });

  it("la batería tiene mutantes con nombres distintos y cada ancla de mutación existe UNA sola vez en la copia cambiada", () => {
    expect(new Set(MUTANTES.map((x) => x.nombre)).size).toBe(MUTANTES.length);
    expect(MUTANTES.length).toBeGreaterThanOrEqual(10);
    const base = cambiada(textoReal());
    for (const mu of MUTANTES) {
      let t = base;
      for (const [desde, hacia] of mu.cambios) t = cambiar(t, desde, hacia);
      expect(t, mu.nombre).not.toBe(base);
    }
  });

  it.each(MUTANTES.map((x) => [x.nombre, x] as const))("el mutante muere: %s", async (_nombre, mutante) => {
    const base = cambiada(textoReal());
    let mutado = base;
    for (const [desde, hacia] of mutante.cambios) mutado = cambiar(mutado, desde, hacia);
    expect(mutado, "la mutación debe cambiar el código").not.toBe(base);
    expect(fallas(await cargarCopia(mutado)).length, "el mutante sobrevivió: ninguna comprobación lo detecta").toBeGreaterThan(0);
  });
});
