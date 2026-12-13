// `obtenerHistoria` / `parsearHistoria` (E2b-Y): como `obtenerCierres` más tres exigencias: el pedido trae
// `events=split`, la granularidad tiene que ser `1d` (YAHOO_GRANULARIDAD) y un split en el rango deja la especie fuera
// (YAHOO_CON_SPLIT). Moneda COP. Sin red: `buscar` es un doble. Datos ficticios.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TEXTO_RED_PROHIBIDA, bloquearRed } from "../../../ayudas/sin-red.mjs";
import { obtenerHistoria, parsearHistoria } from "@/precios/historia/yahoo-historia";
import { BARRAS_MAXIMAS, BYTES_MAXIMOS_YAHOO, type Buscar } from "@/precios/yahoo";

// Red cero en este archivo: fetch, net, tls y dns fallan con RED_PROHIBIDA_EN_PRUEBAS.
let deshacerBloqueo: () => void = () => undefined;
beforeAll(() => {
  deshacerBloqueo = bloquearRed();
});
afterAll(() => deshacerBloqueo());

const ts = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 14, 30) / 1000;
interface Opciones { simbolo?: string | null; moneda?: string; granularidad?: string | null; splits?: Record<string, unknown> | null; eventos?: unknown }

function cuerpo(o: Opciones = {}) {
  const meta: Record<string, unknown> = { currency: o.moneda ?? "COP" };
  if (o.simbolo !== null) meta.symbol = o.simbolo ?? "FICTA.CL";
  if (o.granularidad !== null) meta.dataGranularity = o.granularidad ?? "1d";
  const r: Record<string, unknown> = {
    meta, timestamp: [ts("2024-03-11"), ts("2024-03-12")], indicators: { quote: [{ close: [1000.5, 1001], volume: [10, 0] }] },
  };
  if (o.eventos !== undefined) r.events = o.eventos;
  else if (o.splits !== undefined && o.splits !== null) r.events = { splits: o.splits };
  return { chart: { result: [r] } };
}
const SIMBOLO = "FICTA.CL";
const DESDE_P = new Date("2022-01-01T00:00:00Z");
const P1_2000 = Date.UTC(2000, 0, 1) / 1000;
const respuesta = (o?: Opciones) => new Response(JSON.stringify(cuerpo(o)));

describe("parsearHistoria", () => {
  it("una serie diaria en COP sin splits: los mismos cierres que parsearYahoo", () => {
    const r = parsearHistoria(cuerpo(), SIMBOLO, DESDE_P);
    expect(r).toEqual({
      ok: true,
      cierres: [{ fecha: new Date("2024-03-11T00:00:00Z"), precio: "1000.5", volumen: 10 }, { fecha: new Date("2024-03-12T00:00:00Z"), precio: "1001", volumen: 0 }],
    });
  });

  for (const g of ["1wk", "1mo", "1h", "5m", ""]) {
    it(`granularidad «${g}» → YAHOO_GRANULARIDAD`, () => {
      expect(parsearHistoria(cuerpo({ granularidad: g }), SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_GRANULARIDAD" });
    });
  }

  it("sin dataGranularity en la respuesta → YAHOO_GRANULARIDAD (no se adivina)", () => {
    expect(parsearHistoria(cuerpo({ granularidad: null }), SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_GRANULARIDAD" });
  });

  it("un split en el rango → YAHOO_CON_SPLIT (la especie queda fuera)", () => {
    const r = parsearHistoria(cuerpo({ splits: { "1700000000": { date: 1700000000, numerator: 1, denominator: 10, splitRatio: "1:10" } } }), SIMBOLO, DESDE_P);
    expect(r).toEqual({ ok: false, codigo: "YAHOO_CON_SPLIT" });
  });

  const split = (dia: string, conFecha = true) => ({ [String(ts(dia))]: conFecha ? { date: ts(dia), numerator: 1, denominator: 10, splitRatio: "1:10" } : { numerator: 1, denominator: 10 } });

  it("un split ANTERIOR a --desde no saca la especie: solo se mira el rango que se carga", () => {
    expect(parsearHistoria(cuerpo({ splits: split("2021-12-31") }), SIMBOLO, DESDE_P).ok).toBe(true);
    expect(parsearHistoria(cuerpo({ splits: split("2005-06-15") }), SIMBOLO, DESDE_P).ok).toBe(true);
  });

  it("un split en el día de --desde o después sí la saca; también uno sin fecha legible (no se adivina)", () => {
    expect(parsearHistoria(cuerpo({ splits: split("2022-01-01") }), SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_CON_SPLIT" });
    expect(parsearHistoria(cuerpo({ splits: { ...split("2021-01-01"), ...split("2023-05-05") } }), SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_CON_SPLIT" });
    expect(parsearHistoria(cuerpo({ splits: { "abc": { numerator: 1, denominator: 2 } } }), SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_CON_SPLIT" });
  });

  it("events sin splits, o con splits vacío, no es un split", () => {
    expect(parsearHistoria(cuerpo({ eventos: {} }), SIMBOLO, DESDE_P).ok).toBe(true);
    expect(parsearHistoria(cuerpo({ splits: {} }), SIMBOLO, DESDE_P).ok).toBe(true);
  });

  it("meta.symbol distinto del símbolo pedido → YAHOO_SIMBOLO_DISTINTO", () => {
    expect(parsearHistoria(cuerpo({ simbolo: "FICTB.CL" }), SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_SIMBOLO_DISTINTO" });
    expect(parsearHistoria(cuerpo({ simbolo: "ficta.cl" }), SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_SIMBOLO_DISTINTO" });
  });

  it("sin meta.symbol en la respuesta → YAHOO_SIMBOLO_DISTINTO (no se adivina)", () => {
    expect(parsearHistoria(cuerpo({ simbolo: null }), SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_SIMBOLO_DISTINTO" });
  });

  it("moneda distinta de COP → YAHOO_MONEDA_NO_COP", () => {
    expect(parsearHistoria(cuerpo({ moneda: "USD" }), SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_MONEDA_NO_COP" });
  });

  it("sin resultado → YAHOO_SIN_DATOS; cuerpo que no es un objeto → YAHOO_SIN_DATOS", () => {
    expect(parsearHistoria({ chart: { result: null } }, SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_SIN_DATOS" });
    expect(parsearHistoria(null, SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_SIN_DATOS" });
  });

  it("series de largos distintos → YAHOO_FORMATO (lo que ya valida parsearYahoo sigue valiendo)", () => {
    const c = cuerpo();
    (c.chart.result[0] as { timestamp: number[] }).timestamp = [ts("2024-03-11")];
    expect(parsearHistoria(c, SIMBOLO, DESDE_P)).toEqual({ ok: false, codigo: "YAHOO_FORMATO" });
  });
});

describe("obtenerHistoria", () => {
  const DESDE = new Date("2022-01-01T00:00:00Z");
  const HASTA = new Date("2024-03-12T00:00:00Z");

  it("pide con period1 en 2000-01-01 (no en --desde), period2 un día después de --hasta, interval=1d y events=split, sin seguir redirecciones", async () => {
    const pedidos: { url: URL; redirect: string }[] = [];
    const buscar: Buscar = async (url, init) => {
      pedidos.push({ url: new URL(url), redirect: init.redirect });
      return respuesta();
    };
    const r = await obtenerHistoria("FICTA.CL", DESDE, HASTA, buscar);
    expect(r.ok).toBe(true);
    expect(pedidos).toHaveLength(1);
    const { url, redirect } = pedidos[0]!;
    expect(url.origin + url.pathname).toBe("https://query1.finance.yahoo.com/v8/finance/chart/FICTA.CL");
    expect(url.searchParams.get("interval")).toBe("1d");
    expect(url.searchParams.get("events")).toBe("split");
    expect(url.searchParams.get("period1")).toBe(String(P1_2000));
    expect(url.searchParams.get("period2")).toBe(String(HASTA.getTime() / 1000 + 86_400));
    expect(url.searchParams.get("range")).toBeNull();
    expect(redirect).toBe("error");
  });

  it("un mismo pedido por llamada: period1 no cambia con --desde (2022 o 2024) y nunca queda después de 2000-01-01", async () => {
    const p1s: (string | null)[] = [];
    const buscar: Buscar = async (url) => { p1s.push(new URL(url).searchParams.get("period1")); return respuesta(); };
    await obtenerHistoria("FICTA.CL", DESDE, HASTA, buscar);
    await obtenerHistoria("FICTA.CL", new Date("2024-03-11T00:00:00Z"), HASTA, buscar);
    expect(p1s).toEqual([String(P1_2000), String(P1_2000)]);
  });

  it("un split anterior a --desde no deja fuera la especie (obtenerHistoria pasa --desde a la revisión)", async () => {
    const r = await obtenerHistoria("FICTA.CL", DESDE, HASTA, async () => respuesta({ splits: { [String(ts("2010-01-04"))]: { date: ts("2010-01-04"), numerator: 1, denominator: 2 } } }));
    expect(r.ok).toBe(true);
  });

  it("granularidad distinta de 1d, split y moneda: los códigos salen de la respuesta", async () => {
    expect(await obtenerHistoria("FICTA.CL", DESDE, HASTA, async () => respuesta({ granularidad: "1wk" }))).toEqual({ ok: false, codigo: "YAHOO_GRANULARIDAD" });
    expect(await obtenerHistoria("FICTA.CL", DESDE, HASTA, async () => respuesta({ splits: { [String(ts("2024-03-12"))]: { date: ts("2024-03-12"), numerator: 1, denominator: 2 } } }))).toEqual({ ok: false, codigo: "YAHOO_CON_SPLIT" });
    expect(await obtenerHistoria("FICTA.CL", DESDE, HASTA, async () => respuesta({ moneda: "USD" }))).toEqual({ ok: false, codigo: "YAHOO_MONEDA_NO_COP" });
  });

  it("un HTTP de error y un fallo de red vuelven como código, sin lanzar", async () => {
    expect(await obtenerHistoria("FICTA.CL", DESDE, HASTA, async () => new Response("no", { status: 429 }))).toEqual({ ok: false, codigo: "YAHOO_HTTP_429" });
    expect(await obtenerHistoria("FICTA.CL", DESDE, HASTA, async () => { throw new TypeError("sin red ficticia"); })).toEqual({ ok: false, codigo: "YAHOO_RED" });
  });

  it("la respuesta de otro símbolo se rechaza con YAHOO_SIMBOLO_DISTINTO", async () => {
    expect(await obtenerHistoria("FICTA.CL", DESDE, HASTA, async () => respuesta({ simbolo: "FICTB.CL" }))).toEqual({ ok: false, codigo: "YAHOO_SIMBOLO_DISTINTO" });
  });

  it("un símbolo inválido no llega a pedir nada (SIMBOLO_INVALIDO)", async () => {
    let pedidos = 0;
    const r = await obtenerHistoria("../x", DESDE, HASTA, async () => { pedidos += 1; return respuesta(); });
    expect(r).toEqual({ ok: false, codigo: "SIMBOLO_INVALIDO" });
    expect(pedidos).toBe(0);
  });
});

describe("obtenerHistoria · red cero en este archivo", () => {
  it("con el fetch real, el pedido no sale: RED_PROHIBIDA_EN_PRUEBAS en stderr con el host y el pedido vuelve como YAHOO_RED", async () => {
    const trozos: string[] = [];
    const espia = vi.spyOn(process.stderr, "write").mockImplementation(((t: string | Uint8Array) => (trozos.push(String(t)), true)) as typeof process.stderr.write);
    let r;
    try {
      r = await obtenerHistoria("FICTA.CL", new Date("2022-01-01T00:00:00Z"), new Date("2024-03-12T00:00:00Z"), (u, i) => fetch(u, i));
    } finally {
      espia.mockRestore();
    }
    expect(r).toEqual({ ok: false, codigo: "YAHOO_RED" });
    const err = trozos.join("");
    expect(err).toContain(TEXTO_RED_PROHIBIDA);
    expect(err).toContain("query1.finance.yahoo.com");
    expect(err).not.toContain("FICTA");
  });
});

describe("obtenerHistoria · una respuesta de ~26 años cabe en los topes compartidos", () => {
  /** ~6.900 ruedas desde 2000-01-03: timestamps de 10 dígitos y cierres float de 15 cifras, como los de Yahoo (inventados). */
  function respuestaDe26Anios() {
    let x = 12345;
    const azar = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
    const f = (n: number) => Number(n.toPrecision(15));
    const t: number[] = [], o: number[] = [], h: number[] = [], l: number[] = [], c: number[] = [], v: number[] = [], aj: number[] = [];
    let precio = 2000.123456789;
    for (let d = Date.UTC(2000, 0, 3, 14, 30) / 1000; t.length < 6900; d += 86_400) {
      const dia = new Date(d * 1000).getUTCDay();
      if (dia === 0 || dia === 6) continue;
      precio *= 1 + (azar() - 0.5) * 0.04;
      t.push(d); o.push(f(precio * (1 + azar() * 0.01))); h.push(f(precio * 1.02)); l.push(f(precio * 0.98)); c.push(f(precio)); v.push(Math.floor(azar() * 1e6)); aj.push(f(precio * 0.97));
    }
    const meta = {
      currency: "COP", symbol: "FICTA.CL", dataGranularity: "1d", exchangeName: "BVC", instrumentType: "EQUITY", firstTradeDate: 946_900_800, gmtoffset: -18_000,
      timezone: "COT", exchangeTimezoneName: "America/Bogota", regularMarketPrice: c[c.length - 1], validRanges: ["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y", "ytd", "max"],
    };
    return JSON.stringify({ chart: { result: [{ meta, timestamp: t, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }], adjclose: [{ adjclose: aj }] } }], error: null } });
  }

  it("~6.900 barras: menos de BARRAS_MAXIMAS y de BYTES_MAXIMOS_YAHOO, y el pedido las lee todas", async () => {
    const texto = respuestaDe26Anios();
    const bytes = Buffer.byteLength(texto);
    expect(bytes).toBeGreaterThan(500_000);
    expect(bytes).toBeLessThan(BYTES_MAXIMOS_YAHOO / 2);
    const r = await obtenerHistoria("FICTA.CL", new Date("2022-01-01T00:00:00Z"), new Date("2026-12-07T00:00:00Z"), async () => new Response(texto, { headers: { "content-length": String(bytes) } }));
    expect(r.ok && r.cierres.length).toBe(6900);
    expect(6900).toBeLessThan(BARRAS_MAXIMAS);
  });
});
