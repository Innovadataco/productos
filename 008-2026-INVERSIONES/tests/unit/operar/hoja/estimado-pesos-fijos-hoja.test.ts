// @vitest-environment jsdom
// INV-SPEC-18 · F4 (ROJO, alcance nuevo) · en la hoja de /operar, plegable «Dividendos», la línea «Estimado» del decreto próximo en PESOS («$ X bruto (estimado, con N acciones)») se pinta con DOS DECIMALES
// FIJOS con el MISMO formateador `pesosFijos` (serializar-esperados.ts) que el «Esperado» vecino: la mezcla «$ 450,5» (Estimado) contra «$ 450,50» (Esperado) desaparece. El cambio es UNA línea de
// `estimadoDelDecreto` (src/app/operar/hoja/vista-plegables.ts). El renglón «Pago pendiente» (vista.ts) también usa `pesosFijos` desde este ciclo. NO cambia: el decreto en USD, el «valor por acción» (textoPesos), los costos, los precios del historial,
// «Pagado por año» ni la hoja de esperados. Cuatro bloques: (1) la vista de datos, (2) el componente `DividendosHoja` con el «Esperado» vecino, (3) controles verdes con nombre, (4) mutantes sobre el TEXTO REAL
// de vista-plegables.ts: una copia con la línea ya cambiada (en memoria) pasa la batería (VERDE hoy: la batería es alcanzable), la copia REAL sin mutar no (ROJA hoy), y cada mutante de la copia cambiada muere.
// El caso del bruto estimado NEGATIVO («−$ …») depende del signo de `pesosFijos` (otro ciclo): rojo hoy, verde después; va marcado «(depende del signo)» y FUERA de la batería de los mutantes. Solo datos ficticios.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { D, dia, decretoHoja, orden, proximo, proximoUsd } from "./ficticio";
import { analisisDe, datosCompletos, HOY, ID } from "./apoyo-vista.ficticio";
import { decreto as decretoDeEsperado } from "../../esperados/apoyo";
import { aFila, type EsperadoVista } from "@/app/dividendos/serializar-esperados";
import { DividendosHoja } from "@/app/operar/hoja/PlegablesHoja";
import { armarVistaDividendos, armarVistaHistorial } from "@/app/operar/hoja/vista-plegables";
import type { EstadoHoja, VistaHoja } from "@/app/operar/hoja/vista";
import { armarVistaHoja } from "@/app/operar/hoja/vista";
import type { VistaDividendos } from "@/app/operar/hoja/tipos-vista";
import type { DatosEspecie } from "@/operar/hoja/tipos";
import { calculoDe, YAHOO } from "./apoyo-vista.ficticio";
import { baseFalsa, filaDeBase, guardado, type EsperadoGuardadoF4, type UnidoF4 } from "../../dividendos/apoyo/esperados.ficticio";

// ───────────── Dobles de la carga (como esperados-pesos-fijos-hoja.test.ts; NO se dobla esperados.ts ni serializar-esperados.ts) ─────────────
const m = vi.hoisted(() => ({ datosDeHoja: vi.fn(), conTurno: vi.fn(), leerVigentesDelDia: vi.fn(), leerAnalisis: vi.fn() }));
vi.mock("@/app/operar/hoja/datos", () => ({ datosDeHoja: m.datosDeHoja }));
vi.mock("@/app/proyecciones/turno", () => ({ conTurno: m.conTurno }));
vi.mock("@/precios/intradia/vigente", () => ({ leerVigentesDelDia: m.leerVigentesDelDia }));
vi.mock("@/app/operar/hoja/analisis", () => ({ leerAnalisisDelPortafolio: m.leerAnalisis }));

import { cargarHoja } from "@/app/operar/hoja/cargar";

const AHORA = new Date("2027-06-15T20:30:00Z");
const ANUNCIO = dia("2027-05-01");
const NEMOS = new Map([[ID, "FICTICIA-A"]]);
const MENOS = "\u2212";
const SUFIJO = "bruto (estimado, con 60 acciones)";

const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

// ───────────── La vista de datos ─────────────
type Moduloplegables = { armarVistaDividendos: typeof armarVistaDividendos; armarVistaHistorial: typeof armarVistaHistorial };

/** Los datos de una especie con UN decreto en pesos (id dec-1) con ese bruto estimado, esa tenencia y ese valor por acción. */
const datosCop = (c: { bruto: Parameters<typeof D>[0] | null; tenencia?: bigint; valor?: Parameters<typeof D>[0] }): DatosEspecie =>
  datosCompletos({
    proximos: [proximo({ id: "dec-1", referenciaOficial: "sfc:FICT-1", brutoEstimado: c.bruto === null ? null : D(c.bruto), tenencia: c.tenencia ?? 60n, valorPorAccion: D(c.valor ?? 25) })],
    decretos: [decretoHoja({ id: "dec-1", referenciaOficial: "sfc:FICT-1", valorPorAccion: D(c.valor ?? 25) })],
  });

const vistaDe = (mod: Moduloplegables, d: DatosEspecie): Extract<VistaDividendos, { tipo: "OK" }> => {
  const v = mod.armarVistaDividendos(d);
  if (v.tipo !== "OK") throw new Error("la vista debía traer dividendos");
  return v;
};
const estimadoCop = (mod: Moduloplegables, c: Parameters<typeof datosCop>[0]): string | null => vistaDe(mod, datosCop(c)).proximos.find((p) => p.clave === "dec-1")!.estimado;
const REAL: Moduloplegables = { armarVistaDividendos, armarVistaHistorial };

describe("1 · vista de datos: el «Estimado» en pesos con dos decimales fijos (pesosFijos)", () => {
  it.each([
    ["450,5 sale «$ 450,50» (hoy «$ 450,5»)", "450.5", "$ 450,50"],
    ["500 sale «$ 500,00» (hoy «$ 500»)", 500, "$ 500,00"],
    ["1.234.567 sale «$ 1.234.567,00» (hoy sin decimales)", 1234567, "$ 1.234.567,00"],
    ["1.500 sale «$ 1.500,00» (hoy «$ 1.500»)", 1500, "$ 1.500,00"],
    ["0,005 sale «$ 0,01» (mitad hacia arriba)", "0.005", "$ 0,01"],
  ])("%s", (_n, bruto, esperado) => {
    expect(estimadoCop(REAL, { bruto })).toBe(`${esperado} ${SUFIJO}`);
  });

  it("con otra tenencia: «$ 25,00 bruto (estimado, con 1.234 acciones)» (el sufijo trae la tenencia, con miles)", () => {
    expect(estimadoCop(REAL, { bruto: 25, tenencia: 1234n })).toBe("$ 25,00 bruto (estimado, con 1.234 acciones)");
  });

  it("un bruto estimado de 0 sale «$ 0,00 …» y NO se confunde con la falta de estimado", () => {
    expect(estimadoCop(REAL, { bruto: 0 })).toBe(`$ 0,00 ${SUFIJO}`);
  });

  it("(depende del signo) un bruto estimado NEGATIVO sale «−$ 450,50 …» con el menos U+2212 (la regla de signo la da `pesosFijos`)", () => {
    expect(estimadoCop(REAL, { bruto: "-450.5" })).toBe(`${MENOS}$ 450,50 ${SUFIJO}`);
  });
});

// ───────────── El componente, con el «Esperado» vecino ─────────────
const decretoFila = (valorPorAccion: Parameters<typeof D>[0]) =>
  decretoDeEsperado({ id: "dec-1", instrumentoId: ID, fechaAnuncio: ANUNCIO, valorPorAccion: D(valorPorAccion), fechaEx: dia("2027-07-08"), fechaPago: dia("2027-07-20"), version: 1 } as never);

const esperadoDe = (cantidad: bigint, valor: string, bruto: string): EsperadoGuardadoF4 =>
  guardado({
    instrumentoId: ID, fechaAnuncio: ANUNCIO, cuota: 1, decretoId: "dec-1", decretoVersion: 1, valorPorAccion: D(valor), fechaDerecho: dia("2027-07-08"), fechaPago: dia("2027-07-20"),
    cantidad, bruto: D(bruto), brutoCop: D(bruto), netoCop: D(bruto),
  });

/** Carga la hoja con un decreto próximo (con su `brutoEstimado` y su tenencia) y un esperado guardado, y pinta el plegable «Dividendos». */
async function cargarYPintar(esperado: EsperadoGuardadoF4, valorDecreto: string, brutoEstimado: Parameters<typeof D>[0], tenencia: bigint) {
  const proximos = [proximo({ id: "dec-1", version: 1, referenciaOficial: "sfc:FICT-1", valorPorAccion: D(valorDecreto), brutoEstimado: D(brutoEstimado), tenencia })];
  const decretos = proximos.map((p) => decretoHoja({ id: p.id, version: p.version, fechaAnuncio: p.fechaAnuncio, cuota: p.cuota, fechaEx: p.fechaEx, fechaPago: p.fechaPago, referenciaOficial: "sfc:FICT-1", valorPorAccion: D(valorDecreto) }));
  m.datosDeHoja.mockResolvedValue({ tipo: "OK", valor: datosCompletos({ proximos, decretos }) });
  const base = baseFalsa({ esperados: [filaDeBase(esperado)], decretos: [decretoFila(valorDecreto)] });
  const estado: EstadoHoja = await cargarHoja(base.db, { usuarioId: "u-dueno", especie: ID, hoy: HOY, ahora: AHORA });
  if (estado.tipo !== "OK") throw new Error(`la hoja debía cargar: ${JSON.stringify(estado)}`);
  if (estado.vista.dividendos.tipo !== "OK") throw new Error("la hoja debía traer dividendos");
  const el = document.createElement("div");
  el.innerHTML = renderToStaticMarkup(createElement(DividendosHoja, { d: estado.vista.dividendos as never }));
  return { el, fila: estado.vista.dividendos.proximos[0]!.esperado as EsperadoVista };
}
const ddDe = (el: HTMLElement, rotulo: string): HTMLElement => {
  const dt = [...el.querySelectorAll("dt")].find((x) => texto(x) === rotulo);
  if (dt === undefined) throw new Error(`falta el rótulo «${rotulo}»`);
  return dt.parentElement!.querySelector("dd")!;
};
const filaDeDividendos = (esperado: EsperadoGuardadoF4, valorDecreto: string): EsperadoVista =>
  aFila({ esperado, decreto: decretoFila(valorDecreto), vencido: false } as unknown as UnidoF4 as never, NEMOS);

beforeEach(() => {
  vi.restoreAllMocks();
  for (const f of Object.values(m)) f.mockReset();
  m.leerVigentesDelDia.mockResolvedValue([{ id: "b1", instante: AHORA, precio: D(12.5), secuencia: 0 }]);
  m.leerAnalisis.mockResolvedValue({ tipo: "OK", valor: analisisDe() });
  m.conTurno.mockImplementation(async (_k: string, _t: number, tarea: () => Promise<unknown>) => ({ ok: true, valor: await tarea() }));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

/** Pinta el plegable «Dividendos» de una vista armada sin esperados. */
const pintarVista = (d: DatosEspecie): HTMLElement => {
  const el = document.createElement("div");
  el.innerHTML = renderToStaticMarkup(createElement(DividendosHoja, { d: vistaDe(REAL, d) as never }));
  return el;
};

describe("2 · el componente `DividendosHoja`: el <dd> «Estimado» y su vecino «Esperado» con el mismo formato", () => {
  it("el <dd> «Estimado» pinta «$ 450,50 bruto (estimado, con 60 acciones)»", () => {
    expect(texto(ddDe(pintarVista(datosCop({ bruto: "450.5" })), "Estimado"))).toBe(`$ 450,50 ${SUFIJO}`);
  });

  it("el <dd> «Estimado» de un bruto redondo (500) pinta «$ 500,00 …»", () => {
    expect(texto(ddDe(pintarVista(datosCop({ bruto: 500 })), "Estimado"))).toBe(`$ 500,00 ${SUFIJO}`);
  });

  it("MISMO NÚMERO, MISMAS CIFRAS: 100 acciones × 4,505 = 450,5: el «Estimado» y el «Esperado» abren con la misma cadena «$ 450,50» (la mezcla «$ 450,5» contra «$ 450,50» desaparece)", async () => {
    const e = esperadoDe(100n, "4.505", "450.50");
    const { el, fila } = await cargarYPintar(e, "4.505", "450.5", 100n);
    const estimado = texto(ddDe(el, "Estimado"));
    const esperado = texto(ddDe(el, "Esperado"));
    expect(esperado).toBe("$ 450,50");
    expect(estimado).toBe("$ 450,50 bruto (estimado, con 100 acciones)");
    expect(estimado.startsWith(esperado), "el bruto estimado y el esperado deben escribir igual el mismo número").toBe(true);
  });

  it("igual que `aFila(...).neto` pero para el bruto: el «Estimado» abre con `aFila(...).bruto` (la misma cadena de /dividendos)", async () => {
    const e = esperadoDe(100n, "4.505", "450.50");
    const { el, fila } = await cargarYPintar(e, "4.505", "450.5", 100n);
    const deDividendos = filaDeDividendos(e, "4.505");
    expect(deDividendos.bruto).toBe("$ 450,50");
    expect(texto(ddDe(el, "Estimado")).startsWith(deDividendos.bruto!)).toBe(true);
    expect(texto(ddDe(el, "Estimado")).startsWith(fila.bruto!)).toBe(true);
  });

  it.each([
    ["valor redondo (20 × 25 = 500)", 20n, "25", "500.00", "500", "$ 500,00"],
    ["millones (1.000 × 1.234,567 = 1.234.567)", 1000n, "1234.567", "1234567.00", "1234567", "$ 1.234.567,00"],
  ])("BARRIDO %s: «Estimado» y «Esperado» del mismo número abren con la misma cadena y es la de dos decimales", async (_n, cantidad, valor, brutoEsperado, brutoEstimado, cadena) => {
    const e = esperadoDe(cantidad, valor, brutoEsperado);
    const { el } = await cargarYPintar(e, valor, brutoEstimado, cantidad);
    expect(texto(ddDe(el, "Esperado"))).toBe(cadena);
    expect(texto(ddDe(el, "Estimado")).startsWith(`${cadena} `)).toBe(true);
  });

  it("(depende del signo) un bruto estimado negativo se pinta «−$ 450,50 …» en el <dd> «Estimado»", () => {
    expect(texto(ddDe(pintarVista(datosCop({ bruto: "-450.5" })), "Estimado"))).toBe(`${MENOS}$ 450,50 ${SUFIJO}`);
  });
});

// ───────────── Controles verdes con nombre (pasan hoy y después: lo que NO cambia) ─────────────
const USD_EXACTO = "US$ 12,00 bruto (estimado, con 60 acciones; en USD, no se convierte)";
const vistaHoja = (datos: DatosEspecie): VistaHoja => armarVistaHoja({ datos, yahoo: YAHOO, calculo: calculoDe(datos, YAHOO) });

describe("3 · CONTROLES VERDES con nombre: lo que no cambia", () => {
  it("CONTROL · el decreto en USD sigue «US$ 12,00 bruto (estimado, con 60 acciones; en USD, no se convierte)» (cadena exacta)", () => {
    const v = vistaDe(REAL, datosCompletos({ proximosUsd: [proximoUsd({ fechaEx: dia("2027-09-01"), fechaPago: dia("2027-09-15") })] }));
    expect(v.proximos.find((p) => p.clave === "dec-usd")!.estimado).toBe(USD_EXACTO);
  });

  it("CONTROL · el «valor por acción» sigue con decimales variables: «$ 25 por acción»", () => {
    expect(vistaDe(REAL, datosCop({ bruto: 1500, valor: 25 })).proximos[0]!.valor).toBe("$ 25 por acción");
  });

  it("CONTROL · el «valor por acción» con decimal sigue «$ 25,5 por acción» (textoPesos, no dos decimales fijos)", () => {
    expect(vistaDe(REAL, datosCop({ bruto: 1530, valor: "25.5" })).proximos[0]!.valor).toBe("$ 25,5 por acción");
  });

  it("CONTROL · el <dd> «Decreto» de la hoja pinta «$ 25,5 por acción» y no «$ 25,50 por acción»", () => {
    expect(texto(ddDe(pintarVista(datosCop({ bruto: 1530, valor: "25.5" })), "Decreto"))).toBe("$ 25,5 por acción");
  });

  it("el renglón «Pago pendiente» también pasa a «$ 1.500,00 estimado · pago 20-jun-2027» (pesosFijos, mismo criterio que el «Estimado» del plegable)", () => {
    const d = datosCompletos({ proximos: [], pagosPendientes: [proximo({ id: "dec-2", fechaEx: dia("2027-06-01"), fechaPago: dia("2027-06-20"), brutoEstimado: D(1500) })] });
    expect(vistaHoja(d).renglones.dividendo).toEqual({ rotulo: "Pago pendiente", texto: "$ 1.500,00 estimado · pago 20-jun-2027" });
  });

  it("el renglón «Pago pendiente» con 450,5 también pasa a «$ 450,50 estimado · pago 20-jun-2027» (pesosFijos, como el «Estimado» del plegable)", () => {
    const d = datosCompletos({ proximos: [], pagosPendientes: [proximo({ id: "dec-2", fechaEx: dia("2027-06-01"), fechaPago: dia("2027-06-20"), brutoEstimado: D("450.5") })] });
    expect(vistaHoja(d).renglones.dividendo).toEqual({ rotulo: "Pago pendiente", texto: "$ 450,50 estimado · pago 20-jun-2027" });
  });

  it("CONTROL · el costo promedio sigue con decimales variables: «$ 10 sin comisiones · $ 10,07 con comisiones»", () => {
    expect(vistaHoja(datosCompletos()).cifras.costo.valor).toBe("$ 10 sin comisiones · $ 10,07 con comisiones");
  });

  it("CONTROL · «Pagado por año» sigue «$ 33» (cop del tablero) y el plegable lo pinta así", () => {
    const d = datosCompletos();
    expect(vistaDe(REAL, d).pagados.map((p) => [p.anio, p.neto])).toEqual([["2027", "$ 33"]]);
    expect(texto(pintarVista(d).querySelector("table"))).toContain("$ 33");
  });

  it("CONTROL · los precios y comisiones del historial siguen con decimales variables («$ 12,5», «$ 7,5»)", () => {
    const d = datosCompletos({ ordenes: [orden({ id: "C1", lado: "COMPRA", cantidad: 100n, precio: D("12.5"), totalInvertido: D(1250), comision: D("7.5") })] });
    const h = REAL.armarVistaHistorial(d, []);
    if (h.tipo !== "OK") throw new Error("debía haber historial");
    const compra = h.filas.find((f) => f.tipo === "Compra")!;
    expect([compra.precio, compra.comision]).toEqual(["$ 12,5", "$ 7,5"]);
  });

  it("CONTROL · un `brutoEstimado` nulo sigue siendo null (sin estimado, no un 0): no hay <div> «Estimado»", () => {
    expect(estimadoCop(REAL, { bruto: null })).toBeNull();
    expect([...pintarVista(datosCop({ bruto: null })).querySelectorAll("dt")].map((x) => texto(x))).not.toContain("Estimado");
  });
});

// ───────────── Los mutantes sobre el TEXTO REAL de vista-plegables.ts ─────────────
const RUTA_REAL = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../src/app/operar/hoja/vista-plegables.ts");
const textoReal = (): string => readFileSync(RUTA_REAL, "utf8");

const LINEA_HOY = "`${textoPesos(p.brutoEstimado)} bruto (estimado, con ${acciones} acciones)`";
const LINEA_VERDE = "`${pesosFijos(p.brutoEstimado)} bruto (estimado, con ${acciones} acciones)`";
const IMPORTA_PESOS_FIJOS = 'import { pesosFijos } from "../../dividendos/serializar-esperados";';

/** La batería: lo que debe cumplir `vista-plegables` con el cambio (todo verde con la línea cambiada). */
type Comprobacion = readonly [nombre: string, cumple: (mod: Moduloplegables) => boolean];
const BATERIA: readonly Comprobacion[] = [
  ["450,5 → «$ 450,50 …»", (mod) => estimadoCop(mod, { bruto: "450.5" }) === `$ 450,50 ${SUFIJO}`],
  ["500 → «$ 500,00 …»", (mod) => estimadoCop(mod, { bruto: 500 }) === `$ 500,00 ${SUFIJO}`],
  ["1.234.567 → «$ 1.234.567,00 …»", (mod) => estimadoCop(mod, { bruto: 1234567 }) === `$ 1.234.567,00 ${SUFIJO}`],
  ["1.500 → «$ 1.500,00 …»", (mod) => estimadoCop(mod, { bruto: 1500 }) === `$ 1.500,00 ${SUFIJO}`],
  ["0,005 → «$ 0,01 …»", (mod) => estimadoCop(mod, { bruto: "0.005" }) === `$ 0,01 ${SUFIJO}`],
  ["tenencia 1.234 → «$ 25,00 bruto (estimado, con 1.234 acciones)»", (mod) => estimadoCop(mod, { bruto: 25, tenencia: 1234n }) === "$ 25,00 bruto (estimado, con 1.234 acciones)"],
  ["bruto 0 → «$ 0,00 …»", (mod) => estimadoCop(mod, { bruto: 0 }) === `$ 0,00 ${SUFIJO}`],
  ["bruto nulo → null (no un 0)", (mod) => estimadoCop(mod, { bruto: null }) === null],
  ["USD → la cadena exacta de siempre", (mod) => vistaDe(mod, datosCompletos({ proximosUsd: [proximoUsd({ fechaEx: dia("2027-09-01"), fechaPago: dia("2027-09-15") })] })).proximos.find((p) => p.clave === "dec-usd")!.estimado === USD_EXACTO],
  ["valor por acción «$ 25 por acción»", (mod) => vistaDe(mod, datosCop({ bruto: 1500, valor: 25 })).proximos[0]!.valor === "$ 25 por acción"],
  ["valor por acción «$ 25,5 por acción»", (mod) => vistaDe(mod, datosCop({ bruto: 1530, valor: "25.5" })).proximos[0]!.valor === "$ 25,5 por acción"],
  ["«Pagado por año» «$ 33» y los últimos 12 meses idénticos a los del módulo real", (mod) => {
    const d = datosCompletos();
    const a = vistaDe(mod, d);
    const b = vistaDe(REAL, d);
    return a.pagados.map((p) => p.neto).join() === "$ 33" && JSON.stringify([a.pagados, a.ultimos12]) === JSON.stringify([b.pagados, b.ultimos12]);
  }],
  ["precio y comisión del historial con decimales variables, idénticos al módulo real", (mod) => {
    const d = datosCompletos({ ordenes: [orden({ id: "C1", lado: "COMPRA", cantidad: 100n, precio: D("12.5"), totalInvertido: D(1250), comision: D("7.5") })] });
    const h = mod.armarVistaHistorial(d, []);
    return h.tipo === "OK" && h.filas.some((f) => f.precio === "$ 12,5" && f.comision === "$ 7,5") && JSON.stringify(h) === JSON.stringify(REAL.armarVistaHistorial(d, []));
  }],
];

function fallas(mod: Moduloplegables): string[] {
  return BATERIA.filter(([, cumple]) => {
    try {
      return !cumple(mod);
    } catch {
      return true;
    }
  }).map(([nombre]) => nombre);
}

const CARPETA = join(dirname(fileURLToPath(import.meta.url)), `mutados-estimado-tmp-${process.pid}`);
let contador = 0;
/** Las relativas de vista-plegables.ts (../../, ../, ./) pasan a rutas con alias, para que la copia cargue desde la carpeta temporal. */
const reescribirImports = (t: string): string =>
  t.replaceAll('from "../../', 'from "@/app/').replaceAll('from "../', 'from "@/app/operar/').replaceAll('from "./', 'from "@/app/operar/hoja/');
async function cargarCopia(textoFuente: string): Promise<Moduloplegables> {
  contador += 1;
  const ruta = join(CARPETA, `plegables-mutada-${contador}.ts`);
  writeFileSync(ruta, reescribirImports(textoFuente), "utf8");
  return (await import(/* @vite-ignore */ ruta)) as Moduloplegables;
}
const cambiar = (t: string, desde: string, hacia: string): string => {
  const partes = t.split(desde);
  if (partes.length !== 2) throw new Error(`mutación inválida: «${desde}» aparece ${partes.length - 1} veces (debe ser una)`);
  return partes.join(hacia);
};
/** La forma del verde, EN MEMORIA: la línea con `pesosFijos` y su import. Si el texto real ya la trae, no cambia nada (idempotente: la copia cambiada y la real serán la misma). */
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
  { nombre: "M1 · vuelve a `textoPesos` en el «Estimado» (el comportamiento de hoy)", cambios: [[LINEA_VERDE, LINEA_HOY]] },
  { nombre: "M2 · `pesosFijos` también en el «valor por acción» (alcance de más)", cambios: [["`${textoPesos(p.valorPorAccion)} por acción`", "`${pesosFijos(p.valorPorAccion)} por acción`"]] },
  { nombre: "M3 · `pesosFijos` también en la rama USD (pesos donde van dólares)", cambios: [["`${dolares(p.brutoEstimadoUsd.toFixed())} bruto (estimado, con", "`${pesosFijos(p.brutoEstimadoUsd)} bruto (estimado, con"]] },
  { nombre: "M4a · cambia `acciones` (un cero de más)", cambios: [[LINEA_VERDE, "`${pesosFijos(p.brutoEstimado)} bruto (estimado, con ${acciones}0 acciones)`"]] },
  { nombre: "M4b · quita el sufijo «bruto (estimado, con N acciones)»", cambios: [[LINEA_VERDE, "`${pesosFijos(p.brutoEstimado)}`"]] },
  { nombre: "M4c · quita la palabra «bruto»", cambios: [[LINEA_VERDE, "`${pesosFijos(p.brutoEstimado)} (estimado, con ${acciones} acciones)`"]] },
  { nombre: "M4d · las acciones salen sin separador de miles", cambios: [[LINEA_VERDE, "`${pesosFijos(p.brutoEstimado)} bruto (estimado, con ${Number(p.tenencia)} acciones)`"]] },
  { nombre: "M5 · un `brutoEstimado` nulo pasa a «$ 0,00» (null → 0)", cambios: [["return p.brutoEstimado === null ? null : ", "return "], [LINEA_VERDE, "`${pesosFijos(p.brutoEstimado ?? DEC(0))} bruto (estimado, con ${acciones} acciones)`"]] },
  { nombre: "M6 · `pesosFijos` también en el precio del historial (costos)", cambios: [["f.precio === null ? NADA : textoPesos(f.precio)", "f.precio === null ? NADA : pesosFijos(f.precio)"]] },
  { nombre: "M7 · `pesosFijos` también en la comisión del historial (costos)", cambios: [["f.comision === null ? NADA : textoPesos(f.comision)", "f.comision === null ? NADA : pesosFijos(f.comision)"]] },
  { nombre: "M8 · `pesosFijos` también en «Pagado por año»", cambios: [["neto: cop(a.neto.toNumber()), detalle", "neto: pesosFijos(a.neto), detalle"]] },
  { nombre: "M9 · el «Estimado» pasa por Number (pierde la precisión de Decimal)", cambios: [[LINEA_VERDE, "`${pesosFijos(DEC(Number(p.brutoEstimado.toFixed()) + 0.4))} bruto (estimado, con ${acciones} acciones)`"]] },
];

describe("4 · mutantes sobre el TEXTO REAL de vista-plegables.ts (copia cambiada en memoria; el cambio real es UNA línea)", () => {
  it("el texto real de `estimadoDelDecreto` usa `pesosFijos` en la línea del «Estimado» (una sola vez) — ROJO hoy: usa textoPesos", () => {
    expect(textoReal().split(LINEA_VERDE).length - 1, "falta `${pesosFijos(p.brutoEstimado)} bruto (estimado, con ${acciones} acciones)` (lo crea la fase verde)").toBe(1);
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

  it("(depende del signo) la copia cambiada con un bruto estimado negativo dice «−$ 450,50 …» (la regla de signo es de `pesosFijos`; fuera de la batería)", async () => {
    const copia = await cargarCopia(cambiada(textoReal()));
    expect(estimadoCop(copia, { bruto: "-450.5" })).toBe(`${MENOS}$ 450,50 ${SUFIJO}`);
  });
});
