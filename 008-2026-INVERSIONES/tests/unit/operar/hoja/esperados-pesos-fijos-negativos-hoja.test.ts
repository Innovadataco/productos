// @vitest-environment jsdom
// INV-SPEC-18 · F4 (MINI-ROJO) · NEGATIVOS CON SIGNO en la HOJA de /operar. La hoja no formatea nada: pinta EXACTAMENTE `aFila(...).neto` en el <dd> «Esperado», y por lo tanto un neto
// negativo (la retención mayor que el bruto) se ve «−$ …» con el menos matemático U+2212, igual que en /dividendos; lo que redondea a cero («-0.004») sale «$ 0,00» sin signo.
// De punta a punta, sin leer el código: `cargarHoja` con base falsa de solo lectura → `DividendosHoja`. Complementa esperados-pesos-fijos-hoja.test.ts (que no se toca). Solo datos ficticios.
// Los controles verdes con nombre llevan «CONTROL» (hoy pasan: el negativo se pinta sin signo, pero la hoja y `aFila` siguen diciendo lo mismo).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { D, dia, decretoHoja, proximo } from "./ficticio";
import { analisisDe, datosCompletos, HOY, ID } from "./apoyo-vista.ficticio";
import { decreto as decretoDeEsperado } from "../../esperados/apoyo";
import { ETIQUETA_ESPERADO_HOJA } from "@/esperados/textos";
import { aFila, type EsperadoVista } from "@/app/dividendos/serializar-esperados";
import { DividendosHoja } from "@/app/operar/hoja/PlegablesHoja";
import { armarVistaDividendos } from "@/app/operar/hoja/vista-plegables";
import type { EstadoHoja } from "@/app/operar/hoja/vista";
import { aprendidaEnPesos, baseFalsa, filaDeBase, guardado, type EsperadoGuardadoF4, type UnidoF4 } from "../../dividendos/apoyo/esperados.ficticio";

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

// ───────────── La regla ─────────────
/** El menos matemático U+2212 del contrato (el mismo de `textoPesos` del simulador). */
const MENOS = "\u2212";
/** El importe en pesos con signo opcional. */
const FORMA = /^\u2212?\$ \d{1,3}(\.\d{3})*,\d{2}$/;
/** Todo importe en pesos de un texto (con su signo si lo trae), sin contar el US$. */
const importesDe = (t: string): string[] => t.match(/(?:\u2212)?(?<!US)\$ [\d.,]+/g) ?? [];

/** Bruto 450,50 con una retención del 200 % (ficticia: la unión rehace la retención como bruto × tasa, así que solo una tasa > 1 deja pasar un neto negativo): retención 901,00 y neto −450,50. */
const retencionMayorQueElBruto = (): EsperadoGuardadoF4 =>
  esperadoDe(100n, "4.505", "450.50", aprendidaEnPesos({ brutoCop: D("450.50"), retencionTasa: D("2"), retencionCop: D("901.00"), netoCop: D("-450.50") }));

/** Lo que la hoja pinta de una fila ya armada por `aFila` (sin pasar por la base): el DOM del plegable «Dividendos» con esa fila de esperado. */
function pintarFila(fila: EsperadoVista): HTMLElement {
  const d = armarVistaDividendos(datosCompletos());
  if (d.tipo !== "OK") throw new Error("la fábrica debía traer dividendos");
  const conEsperado = { ...d, proximos: d.proximos.map((p, i) => (i === 0 ? { ...p, esperado: fila } : p)) };
  const el = document.createElement("div");
  el.innerHTML = renderToStaticMarkup(createElement(DividendosHoja, { d: conEsperado as never }));
  return el;
}

describe("la hoja con un esperado de neto negativo (ROJO hoy: pinta el neto sin signo)", () => {
  it("el <dd> «Esperado» dice «−$ 450,50» con el menos U+2212, y la fila de la hoja trae el mismo neto, bruto y retención positivos", async () => {
    const { fila, el } = await cargarYPintar(retencionMayorQueElBruto(), "4.505");
    expect(texto(ddEsperado(el))).toBe(`${MENOS}$ 450,50`);
    expect(fila).toMatchObject({ bruto: "$ 450,50", retencion: "$ 901,00", neto: `${MENOS}$ 450,50` });
  });

  it("la hoja pinta EXACTAMENTE `aFila(...).neto` de /dividendos (la misma cadena, con signo)", async () => {
    const e = retencionMayorQueElBruto();
    const { fila, el } = await cargarYPintar(e, "4.505");
    expect(filaDeDividendos(e, "4.505").neto).toBe(`${MENOS}$ 450,50`);
    expect(texto(ddEsperado(el))).toBe(filaDeDividendos(e, "4.505").neto);
    expect(fila.neto).toBe(filaDeDividendos(e, "4.505").neto);
  });

  it("con miles: un neto de −1.351,50 (tasa del 400 %, retención 1.802,00) se pinta «−$ 1.351,50» en el <dd>", async () => {
    const e = esperadoDe(100n, "4.505", "450.50", aprendidaEnPesos({ brutoCop: D("450.50"), retencionTasa: D("4"), retencionCop: D("1802.00"), netoCop: D("-1351.50") }));
    const { el } = await cargarYPintar(e, "4.505");
    expect(texto(ddEsperado(el))).toBe(`${MENOS}$ 1.351,50`);
  });

  it("BARRIDO: todo importe en pesos del <dd> y del bloque del esperado cumple la forma con signo opcional; hay uno con «−» y ninguno con «-» ASCII", async () => {
    const { el } = await cargarYPintar(retencionMayorQueElBruto(), "4.505");
    const bloque = texto(el.querySelector("[data-esperado]")) + " " + texto(ddEsperado(el));
    const importes = importesDe(bloque);
    expect(importes.length, "la hoja debía pintar al menos el neto del esperado").toBeGreaterThanOrEqual(1);
    for (const t of importes) expect(t, t).toMatch(FORMA);
    expect(importes.some((t) => t.startsWith(MENOS)), "el neto negativo debía llevar el «−»").toBe(true);
    expect(texto(ddEsperado(el))).not.toContain("-");
  });

  it("la hoja pinta lo que `aFila` entrega para un neto negativo (fila armada por `aFila`, sin pasar por la base): «−$ 0,01» para -0.005 (ROJO hoy: «$ 0,01»)", () => {
    const fila = aFila({ esperado: guardado(aprendidaEnPesos({ brutoCop: D("450.50"), retencionCop: D("450.505"), netoCop: D("-0.005") })), decreto: decretoFila("4.505"), vencido: false } as never, NEMOS);
    expect(fila.neto).toBe(`${MENOS}$ 0,01`);
    expect(texto(ddEsperado(pintarFila(fila)))).toBe(`${MENOS}$ 0,01`);
  });
});

describe("CONTROLES verdes hoy · lo que el signo NO debe tocar en la hoja", () => {
  it("CONTROL: un neto que redondea a cero («-0.004», fila armada por `aFila`) se pinta «$ 0,00» sin signo en el <dd> (la unión no deja pasar ese neto desde la base: se pinta la fila directa)", () => {
    const fila = aFila({ esperado: guardado(aprendidaEnPesos({ brutoCop: D("450.50"), retencionCop: D("450.504"), netoCop: D("-0.004") })), decreto: decretoFila("4.505"), vencido: false } as never, NEMOS);
    expect(fila.neto).toBe("$ 0,00");
    expect(texto(ddEsperado(pintarFila(fila)))).toBe("$ 0,00");
  });

  it("CONTROL: con un neto negativo la hoja y `aFila` dicen lo mismo (la hoja no formatea por su cuenta), sea cual sea el signo", async () => {
    const e = retencionMayorQueElBruto();
    const { el } = await cargarYPintar(e, "4.505");
    expect(texto(ddEsperado(el))).toBe(filaDeDividendos(e, "4.505").neto);
  });

  it("CONTROL: un neto positivo no cambia: «$ 414,46» sin signo", async () => {
    const e = esperadoDe(100n, "4.505", "450.50", aprendidaEnPesos({ brutoCop: D("450.50"), retencionCop: D("36.04"), netoCop: D("414.46") }));
    const { fila, el } = await cargarYPintar(e, "4.505");
    expect(texto(ddEsperado(el))).toBe("$ 414,46");
    expect(fila.neto).toBe("$ 414,46");
  });

  it("CONTROL: el bruto y la retención de la fila del neto negativo salen positivos y con dos decimales", async () => {
    const { fila } = await cargarYPintar(retencionMayorQueElBruto(), "4.505");
    expect([fila.bruto, fila.retencion]).toEqual(["$ 450,50", "$ 901,00"]);
  });
});
