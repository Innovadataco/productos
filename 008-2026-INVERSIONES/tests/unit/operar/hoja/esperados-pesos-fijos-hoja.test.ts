// @vitest-environment jsdom
// INV-SPEC-18 · F4 (ROJO) · la hoja de vida de /operar usa LA MISMA regla de dos decimales fijos que /dividendos, y la usa POR `aFila` (la hoja no formatea nada: `esperadosDeLaHoja` arma cada
// fila con `aFila`, la misma de la sección de /dividendos). Se comprueba de punta a punta, sin leer el código: `cargarHoja` con una base falsa de solo lectura → `DividendosHoja` → el <dd>
// «Esperado» y lo que se pinta del esperado. Con un esperado de 450,5 la hoja muestra «$ 450,50», y es la MISMA cadena que `aFila(...)` da en /dividendos. NO cambian: «—» y el US$.
// Controles verdes con nombre: la hoja pinta lo que `aFila` entrega (sea cual sea el formato), el US$ y el «—», y el «Estimado» bruto de siempre. Solo datos ficticios.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { D, dia, decretoHoja, proximo } from "./ficticio";
import { analisisDe, datosCompletos, HOY, ID } from "./apoyo-vista.ficticio";
import { decreto as decretoDeEsperado } from "../../esperados/apoyo";
import { dolares, NOTA_USD_SIN_CONVERTIR } from "@/datos-oficiales/decretos/moneda";
import { ETIQUETA_ESPERADO_HOJA, SIN_CIFRA } from "@/esperados/textos";
import { aFila, type EsperadoVista } from "@/app/dividendos/serializar-esperados";
import { DividendosHoja } from "@/app/operar/hoja/PlegablesHoja";
import { armarVistaDividendos } from "@/app/operar/hoja/vista-plegables";
import type { EstadoHoja } from "@/app/operar/hoja/vista";
import { aprendidaEnPesos, baseFalsa, filaDeBase, guardado, usdSinTrm, type EsperadoGuardadoF4, type UnidoF4 } from "../../dividendos/apoyo/esperados.ficticio";

// ───────────── Dobles de la carga (como esperados-hoja.test.ts; NO se dobla esperados.ts ni serializar-esperados.ts) ─────────────
const m = vi.hoisted(() => ({ datosDeHoja: vi.fn(), conTurno: vi.fn(), leerVigentesDelDia: vi.fn(), leerAnalisis: vi.fn() }));
vi.mock("@/app/operar/hoja/datos", () => ({ datosDeHoja: m.datosDeHoja }));
vi.mock("@/app/proyecciones/turno", () => ({ conTurno: m.conTurno }));
vi.mock("@/precios/intradia/vigente", () => ({ leerVigentesDelDia: m.leerVigentesDelDia }));
vi.mock("@/app/operar/hoja/analisis", () => ({ leerAnalisisDelPortafolio: m.leerAnalisis }));

import { cargarHoja } from "@/app/operar/hoja/cargar";

const AHORA = new Date("2027-06-15T20:30:00Z");
const ANUNCIO = dia("2027-05-01");
const NEMOS = new Map([[ID, "FICTICIA-A"]]);

/** El decreto vigente tal como lo lee la base: id `dec-1`, versión 1, con el valor por acción que se pida. */
const decretoFila = (valorPorAccion: Parameters<typeof D>[0]) =>
  decretoDeEsperado({ id: "dec-1", instrumentoId: ID, fechaAnuncio: ANUNCIO, valorPorAccion: D(valorPorAccion), fechaEx: dia("2027-07-08"), fechaPago: dia("2027-07-20"), version: 1 } as never);

/** Un esperado coherente con ese decreto: `cantidad` acciones × `valor` = `bruto`; sin retención conocida salvo que se pida. */
const esperadoDe = (cantidad: bigint, valor: string, bruto: string, c: Partial<EsperadoGuardadoF4> = {}): EsperadoGuardadoF4 =>
  guardado({
    instrumentoId: ID, fechaAnuncio: ANUNCIO, cuota: 1, decretoId: "dec-1", decretoVersion: 1, valorPorAccion: D(valor), fechaDerecho: dia("2027-07-08"), fechaPago: dia("2027-07-20"),
    cantidad, bruto: D(bruto), brutoCop: D(bruto), netoCop: D(bruto), ...c,
  });

/** Carga la hoja con ese esperado y su decreto; devuelve el DOM del plegable «Dividendos» y la fila que la hoja trae. */
async function cargarYPintar(esperado: EsperadoGuardadoF4, valorDecreto: string) {
  const proximos = [proximo({ id: "dec-1", version: 1, referenciaOficial: "sfc:FICT-1" })];
  const decretos = proximos.map((p) => decretoHoja({ id: p.id, version: p.version, fechaAnuncio: p.fechaAnuncio, cuota: p.cuota, fechaEx: p.fechaEx, fechaPago: p.fechaPago, referenciaOficial: "sfc:FICT-1" }));
  m.datosDeHoja.mockResolvedValue({ tipo: "OK", valor: datosCompletos({ proximos, decretos }) });
  const base = baseFalsa({ esperados: [filaDeBase(esperado)], decretos: [decretoFila(valorDecreto)] });
  const estado: EstadoHoja = await cargarHoja(base.db, { usuarioId: "u-dueno", especie: ID, hoy: HOY, ahora: AHORA });
  if (estado.tipo !== "OK") throw new Error(`la hoja debía cargar: ${JSON.stringify(estado)}`);
  if (estado.vista.dividendos.tipo !== "OK") throw new Error("la hoja debía traer dividendos");
  const fila = estado.vista.dividendos.proximos[0]!.esperado;
  if (fila === null) throw new Error("la hoja debía traer el esperado de su decreto");
  const el = document.createElement("div");
  el.innerHTML = renderToStaticMarkup(createElement(DividendosHoja, { d: estado.vista.dividendos as never }));
  return { fila: fila as EsperadoVista, el };
}

/** Lo que /dividendos arma para ese mismo esperado: `aFila` desde su unido (el decreto no entra en la fila). */
const filaDeDividendos = (esperado: EsperadoGuardadoF4, valorDecreto: string): EsperadoVista =>
  aFila({ esperado, decreto: decretoFila(valorDecreto), vencido: false } as unknown as UnidoF4 as never, NEMOS);

const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const ddEsperado = (el: HTMLElement): HTMLElement => {
  const dt = [...el.querySelectorAll("dt")].find((x) => texto(x) === ETIQUETA_ESPERADO_HOJA);
  if (dt === undefined) throw new Error("falta el rótulo «Esperado»");
  return dt.parentElement!.querySelector("dd")!;
};

beforeEach(() => {
  vi.restoreAllMocks();
  for (const f of Object.values(m)) f.mockReset();
  m.leerVigentesDelDia.mockResolvedValue([{ id: "b1", instante: AHORA, precio: D(12.5), secuencia: 0 }]);
  m.leerAnalisis.mockResolvedValue({ tipo: "OK", valor: analisisDe() });
  m.conTurno.mockImplementation(async (_k: string, _t: number, tarea: () => Promise<unknown>) => ({ ok: true, valor: await tarea() }));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

// ───────────── Controles verdes con nombre ─────────────

describe("controles verdes · lo que NO cambia en la hoja", () => {
  it("la hoja pinta en el <dd> «Esperado» exactamente lo que `aFila` da en /dividendos (la misma cadena), sea cual sea el formato", async () => {
    const e = esperadoDe(100n, "4.505", "450.50");
    const { fila, el } = await cargarYPintar(e, "4.505");
    expect(texto(ddEsperado(el))).toBe(filaDeDividendos(e, "4.505").neto);
    expect(fila.neto).toBe(filaDeDividendos(e, "4.505").neto);
  });

  it("el «Estimado» bruto de siempre sigue donde estaba y con su formato (no es del esperado)", async () => {
    const { el } = await cargarYPintar(esperadoDe(100n, "4.505", "450.50"), "4.505");
    const estimado = [...el.querySelectorAll("dt")].find((x) => texto(x) === "Estimado")!.parentElement!.querySelector("dd")!;
    expect(texto(estimado)).toMatch(/bruto \(estimado, con 60 acciones\)/);
  });

  it("USD sin TRM: el <dd> es `<US$ 15,00> · <nota de USD>`, sin importe en pesos y nunca «$ 0» (el dólar no cambia)", () => {
    const usd = aFila({ esperado: guardado(usdSinTrm({ bruto: D("15") })), decreto: decretoFila("0.25"), vencido: false } as never, NEMOS);
    expect(usd.bruto).toBe(dolares("15"));
    expect(usd.neto).toBe(SIN_CIFRA);
    const d = armarVistaDividendos(datosCompletos());
    if (d.tipo !== "OK") throw new Error("la fábrica debía traer dividendos");
    const conEsperado = { ...d, proximos: d.proximos.map((p, i) => (i === 0 ? { ...p, esperado: usd } : p)) };
    const el = document.createElement("div");
    el.innerHTML = renderToStaticMarkup(createElement(DividendosHoja, { d: conEsperado as never }));
    expect(texto(ddEsperado(el))).toBe(`US$ 15,00 · ${NOTA_USD_SIN_CONVERTIR}`);
    expect(texto(ddEsperado(el))).not.toMatch(/(?<!US)\$ 0(?![\d.,])/);
  });
});

// ───────────── La regla en la hoja ─────────────

describe("la hoja con dos decimales fijos, por `aFila`", () => {
  it("un esperado de 450,5: el <dd> «Esperado» dice «$ 450,50», y es la MISMA cadena que `aFila` da en /dividendos", async () => {
    const e = esperadoDe(100n, "4.505", "450.50");
    const { fila, el } = await cargarYPintar(e, "4.505");
    expect(texto(ddEsperado(el))).toBe("$ 450,50");
    expect(filaDeDividendos(e, "4.505").neto).toBe("$ 450,50");
    expect(texto(ddEsperado(el))).toBe(filaDeDividendos(e, "4.505").neto);
    expect(fila.bruto).toBe("$ 450,50");
  });

  it("el valor de la carga de siempre (60 acciones × 25 = 1.500): «$ 1.500,00» en el <dd> y en la fila", async () => {
    const e = esperadoDe(60n, "25", "1500.00");
    const { fila, el } = await cargarYPintar(e, "25");
    expect(texto(ddEsperado(el))).toBe("$ 1.500,00");
    expect(fila).toMatchObject({ bruto: "$ 1.500,00", retencion: null, neto: "$ 1.500,00" });
  });

  it("con retención aprendida (bruto 450,50 − 36,04): la fila trae los tres importes con dos decimales y el <dd> el neto «$ 414,46»", async () => {
    const e = esperadoDe(100n, "4.505", "450.50", aprendidaEnPesos({ brutoCop: D("450.50"), retencionCop: D("36.04"), netoCop: D("414.46") }));
    const { fila, el } = await cargarYPintar(e, "4.505");
    expect(fila).toMatchObject({ bruto: "$ 450,50", retencion: "$ 36,04", neto: "$ 414,46" });
    expect(texto(ddEsperado(el))).toBe("$ 414,46");
    expect(filaDeDividendos(e, "4.505")).toMatchObject({ bruto: "$ 450,50", retencion: "$ 36,04", neto: "$ 414,46" });
  });

  it("un valor redondo con retención por confirmar (cantidad 20 × 25 = 500): «$ 500,00»", async () => {
    const e = esperadoDe(20n, "25", "500.00");
    const { fila, el } = await cargarYPintar(e, "25");
    expect(texto(ddEsperado(el))).toBe("$ 500,00");
    expect(fila.neto).toBe("$ 500,00");
  });

  it.each([
    ["sin retención (450,50)", () => esperadoDe(100n, "4.505", "450.50")],
    ["con retención aprendida (neto 414,46)", () => esperadoDe(100n, "4.505", "450.50", aprendidaEnPesos({ brutoCop: D("450.50"), retencionCop: D("36.04"), netoCop: D("414.46") }))],
    ["valor redondo (500)", () => esperadoDe(20n, "25", "500.00")],
  ])("BARRIDO %s: todo importe en pesos que la hoja pinta del esperado (el <dd> y su bloque) trae miles con «.» y dos decimales tras la «,»", async (_n, armar) => {
    const { el } = await cargarYPintar(armar(), armar().valorPorAccion.toString());
    const bloque = texto(el.querySelector("[data-esperado]")) + " " + texto(ddEsperado(el));
    const importes = bloque.match(/(?<!US)\$ [\d.,]+/g) ?? [];
    expect(importes.length, "la hoja debía pintar al menos el neto del esperado").toBeGreaterThanOrEqual(1);
    for (const t of importes) expect(t, t).toMatch(/^\$ \d{1,3}(\.\d{3})*,\d{2}$/);
  });
});
