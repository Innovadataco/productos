// Barras de 1 minuto de Yahoo (`<NEMO>.CL`): el parser puro y el pedido, con un fetch falso de respuestas FIJAS e
// inventadas (sin red). Los precios y especies son ficticios.
import { describe, expect, it } from "vitest";
import { urlBaseYahoo } from "@/precios/intradia/url";
import { MARGEN_BARRA_ABIERTA_MS, obtenerBarrasIntradia, parsearBarrasIntradia } from "@/precios/intradia/yahoo";
import { PRECIO_MAXIMO_COP, type Buscar } from "@/precios/yahoo";

const cot = (texto: string): number => new Date(`${texto.replace(" ", "T")}:00-05:00`).getTime();
const seg = (texto: string): number => cot(texto) / 1000;
// Un martes hábil ficticio de 2027, 11:50 en Colombia: las barras de las 09:30 a las 11:29 ya cerraron.
const AHORA = new Date(cot("2027-02-09 11:50"));

interface Opciones { moneda?: string; retraso?: number | null; volumen?: (number | null)[] | null; meta?: Record<string, unknown> }
const respuesta = (ts: number[], close: (number | null)[], o: Opciones = {}) => ({
  chart: {
    result: [
      {
        meta: { currency: o.moneda ?? "COP", ...(o.retraso === null ? {} : { exchangeDataDelayedBy: o.retraso ?? 20 }), ...(o.meta ?? {}) },
        timestamp: ts,
        indicators: { quote: [{ close, ...(o.volumen === null ? {} : { volume: o.volumen ?? ts.map(() => 100) }) }] },
      },
    ],
    error: null,
  },
});

describe("parsearBarrasIntradia", () => {
  it("convierte cada barra en su instante y su precio, sin ajustar y con el retraso que marca Yahoo", () => {
    const r = parsearBarrasIntradia(respuesta([seg("2027-02-09 09:30"), seg("2027-02-09 09:31")], [1234.5, 1240]), AHORA);
    expect(r).toEqual({
      ok: true,
      conRetraso: true,
      negocio: null,
      barras: [
        { instante: new Date(cot("2027-02-09 09:30")), precio: "1234.5" },
        { instante: new Date(cot("2027-02-09 09:31")), precio: "1240" },
      ],
    });
  });

  it("sin exchangeDataDelayedBy (o en 0) la barra de Yahoo igual va con retraso (el campo no decide; ver tests/unit/retraso-yahoo)", () => {
    const sin = parsearBarrasIntradia(respuesta([seg("2027-02-09 09:30")], [10], { retraso: null }), AHORA);
    const cero = parsearBarrasIntradia(respuesta([seg("2027-02-09 09:30")], [10], { retraso: 0 }), AHORA);
    expect(sin.ok && sin.conRetraso).toBe(true);
    expect(cero.ok && cero.conRetraso).toBe(true);
  });

  it("descarta huecos (null), precios no positivos y barras sin negociación (volumen 0), no inventa precios", () => {
    const ts = [seg("2027-02-09 09:30"), seg("2027-02-09 09:31"), seg("2027-02-09 09:32"), seg("2027-02-09 09:33")];
    const r = parsearBarrasIntradia(respuesta(ts, [10, null, 0, 12], { volumen: [5, 5, 5, 0] }), AHORA);
    expect(r.ok && r.barras.map((b) => b.precio)).toEqual(["10"]);
  });

  it("con volumen ausente o null guarda la barra (Yahoo no siempre lo trae)", () => {
    const a = parsearBarrasIntradia(respuesta([seg("2027-02-09 09:30")], [10], { volumen: null }), AHORA);
    const b = parsearBarrasIntradia(respuesta([seg("2027-02-09 09:30")], [10], { volumen: [null] }), AHORA);
    expect(a.ok && a.barras).toHaveLength(1);
    expect(b.ok && b.barras).toHaveLength(1);
  });

  it("no guarda la barra que aún se está formando (menos de MARGEN_BARRA_ABIERTA_MS) ni una del futuro", () => {
    const limite = AHORA.getTime() - MARGEN_BARRA_ABIERTA_MS;
    const ts = [limite / 1000, limite / 1000 + 1, AHORA.getTime() / 1000 + 600];
    const r = parsearBarrasIntradia(respuesta(ts, [10, 11, 12]), AHORA);
    expect(r.ok && r.barras.map((b) => b.precio)).toEqual(["10"]);
  });

  it("solo las barras del día de hoy en Colombia: una de ayer (Yahoo devuelve la última rueda antes de abrir) no entra", () => {
    const ts = [seg("2027-02-08 15:59"), seg("2027-02-09 09:30")];
    const r = parsearBarrasIntradia(respuesta(ts, [10, 11]), AHORA);
    expect(r.ok && r.barras.map((b) => b.precio)).toEqual(["11"]);
  });

  it("una barra de las 23:30 de ayer en Colombia (04:30 UTC de hoy) es de ayer, no de hoy", () => {
    const ts = [Date.UTC(2027, 1, 9, 4, 30) / 1000];
    const r = parsearBarrasIntradia(respuesta(ts, [10]), AHORA);
    expect(r.ok && r.barras).toEqual([]);
  });

  it("descarta timestamps no finitos o fuera del rango de fechas", () => {
    const r = parsearBarrasIntradia(respuesta([Number.NaN, 1e13, seg("2027-02-09 09:30")], [1, 2, 3]), AHORA);
    expect(r.ok && r.barras.map((b) => b.precio)).toEqual(["3"]);
  });

  it("una hora con segundos (la última negociación, no una barra de minuto) no entra", () => {
    const t = seg("2027-02-09 09:30");
    const r = parsearBarrasIntradia(respuesta([t + 31, t + 0.5, t + 60], [1, 2, 3]), AHORA);
    expect(r.ok && r.barras.map((b) => b.precio)).toEqual(["3"]);
  });

  it("la misma barra repetida dentro de la respuesta queda una vez (gana la última con precio)", () => {
    const t = seg("2027-02-09 09:30");
    const r = parsearBarrasIntradia(respuesta([t, t], [10, 11]), AHORA);
    expect(r.ok && r.barras).toEqual([{ instante: new Date(cot("2027-02-09 09:30")), precio: "11" }]);
  });

  it("devuelve las barras en orden de instante", () => {
    const r = parsearBarrasIntradia(respuesta([seg("2027-02-09 09:32"), seg("2027-02-09 09:30")], [3, 1]), AHORA);
    expect(r.ok && r.barras.map((b) => b.precio)).toEqual(["1", "3"]);
  });

  it("un precio sobre el tope invalida la respuesta entera (YAHOO_FORMATO); el tope exacto pasa", () => {
    expect(parsearBarrasIntradia(respuesta([seg("2027-02-09 09:30")], [PRECIO_MAXIMO_COP + 1]), AHORA)).toEqual({ ok: false, codigo: "YAHOO_FORMATO" });
    const r = parsearBarrasIntradia(respuesta([seg("2027-02-09 09:30")], [PRECIO_MAXIMO_COP]), AHORA);
    expect(r.ok && r.barras).toHaveLength(1);
  });

  it("exige COP", () => {
    expect(parsearBarrasIntradia(respuesta([seg("2027-02-09 09:30")], [10], { moneda: "USD" }), AHORA)).toEqual({ ok: false, codigo: "YAHOO_MONEDA_NO_COP" });
  });

  it.each([
    ["sin resultado", { chart: { result: null, error: { code: "Not Found" } } }],
    ["sin cuerpo", null],
    ["resultado vacío", { chart: { result: [] } }],
  ])("%s es YAHOO_SIN_DATOS", (_caso, cuerpo) => {
    expect(parsearBarrasIntradia(cuerpo, AHORA)).toEqual({ ok: false, codigo: "YAHOO_SIN_DATOS" });
  });

  it.each([
    ["series de largos distintos", respuesta([seg("2027-02-09 09:30")], [1, 2])],
    ["timestamp que no es un arreglo", { chart: { result: [{ meta: { currency: "COP" }, timestamp: "x", indicators: { quote: [{ close: [1] }] } }] } }],
    ["volumen de otro largo", respuesta([seg("2027-02-09 09:30")], [1], { volumen: [1, 2] })],
    ["volumen negativo", respuesta([seg("2027-02-09 09:30")], [1], { volumen: [-1] })],
    ["más barras que el tope", respuesta(Array.from({ length: 2_001 }, (_, i) => seg("2027-02-09 09:30") + i), Array.from({ length: 2_001 }, () => 1))],
  ])("%s es YAHOO_FORMATO, sin lanzar", (_caso, cuerpo) => {
    expect(parsearBarrasIntradia(cuerpo, AHORA)).toEqual({ ok: false, codigo: "YAHOO_FORMATO" });
  });
});

describe("parsearBarrasIntradia · último negocio de la meta (regularMarketTime y regularMarketPrice)", () => {
  const una = [seg("2027-02-09 09:30")];
  const conMeta = (meta: Record<string, unknown>) => parsearBarrasIntradia(respuesta(una, [10], { meta }), AHORA);
  const negocioDe = (meta: Record<string, unknown>) => {
    const r = conMeta(meta);
    return r.ok ? r.negocio : "error";
  };

  it("un negocio de hoy ya pasado sale con su instante exacto (segundos, sin redondear al minuto) y su precio canónico", () => {
    expect(negocioDe({ regularMarketTime: seg("2027-02-09 11:47") + 23, regularMarketPrice: 1234.5 })).toEqual({ instante: new Date(cot("2027-02-09 11:47") + 23_000), precio: "1234.5" });
  });

  it("el negocio no quita ni cambia las barras", () => {
    const r = conMeta({ regularMarketTime: seg("2027-02-09 11:47"), regularMarketPrice: 990 });
    expect(r.ok && r.barras).toEqual([{ instante: new Date(cot("2027-02-09 09:30")), precio: "10" }]);
  });

  it("el negocio vale aunque no haya ninguna barra de hoy", () => {
    const r = parsearBarrasIntradia(respuesta([], [], { meta: { regularMarketTime: seg("2027-02-09 10:05"), regularMarketPrice: 1000 } }), AHORA);
    expect(r.ok && r.barras).toEqual([]);
    expect(r.ok && r.negocio).toEqual({ instante: new Date(cot("2027-02-09 10:05")), precio: "1000" });
  });

  it("un negocio de ayer (Yahoo repite la última rueda antes de abrir) es null, sin error", () => {
    expect(negocioDe({ regularMarketTime: seg("2027-02-08 15:59"), regularMarketPrice: 1000 })).toBeNull();
  });

  it("las 23:30 de ayer en Colombia (04:30 UTC de hoy) son de ayer", () => {
    expect(negocioDe({ regularMarketTime: Date.UTC(2027, 1, 9, 4, 30) / 1000, regularMarketPrice: 1000 })).toBeNull();
  });

  it("un negocio del futuro (después de ahora) es null; el de este mismo segundo, no", () => {
    expect(negocioDe({ regularMarketTime: AHORA.getTime() / 1000 + 1, regularMarketPrice: 1000 })).toBeNull();
    expect(negocioDe({ regularMarketTime: AHORA.getTime() / 1000, regularMarketPrice: 1000 })).toEqual({ instante: AHORA, precio: "1000" });
  });

  it.each([
    ["sin la hora", { regularMarketPrice: 1000 }],
    ["sin el precio", { regularMarketTime: seg("2027-02-09 11:47") }],
    ["sin nada", {}],
    ["hora en texto", { regularMarketTime: String(seg("2027-02-09 11:47")), regularMarketPrice: 1000 }],
    ["precio en texto", { regularMarketTime: seg("2027-02-09 11:47"), regularMarketPrice: "1000" }],
    ["hora NaN", { regularMarketTime: Number.NaN, regularMarketPrice: 1000 }],
    ["hora con decimales", { regularMarketTime: seg("2027-02-09 11:47") + 0.5, regularMarketPrice: 1000 }],
    ["precio NaN", { regularMarketTime: seg("2027-02-09 11:47"), regularMarketPrice: Number.NaN }],
    ["precio infinito", { regularMarketTime: seg("2027-02-09 11:47"), regularMarketPrice: Number.POSITIVE_INFINITY }],
    ["precio cero", { regularMarketTime: seg("2027-02-09 11:47"), regularMarketPrice: 0 }],
    ["precio negativo", { regularMarketTime: seg("2027-02-09 11:47"), regularMarketPrice: -5 }],
    ["precio null", { regularMarketTime: seg("2027-02-09 11:47"), regularMarketPrice: null }],
  ])("%s: negocio null, sin error y con las barras intactas", (_caso, meta) => {
    const r = conMeta(meta);
    expect(r.ok && r.negocio).toBeNull();
    expect(r.ok && r.barras).toHaveLength(1);
  });

  it("un precio sobre el tope invalida la respuesta entera (YAHOO_FORMATO); el tope exacto pasa", () => {
    expect(conMeta({ regularMarketTime: seg("2027-02-09 11:47"), regularMarketPrice: PRECIO_MAXIMO_COP + 1 })).toEqual({ ok: false, codigo: "YAHOO_FORMATO" });
    expect(negocioDe({ regularMarketTime: seg("2027-02-09 11:47"), regularMarketPrice: PRECIO_MAXIMO_COP })).toEqual({ instante: new Date(cot("2027-02-09 11:47")), precio: String(PRECIO_MAXIMO_COP) });
  });

  it("sin meta de negocio, nada cambia: la respuesta de siempre trae negocio null", () => {
    const r = parsearBarrasIntradia(respuesta(una, [10]), AHORA);
    expect(r.ok && r.negocio).toBeNull();
  });
});

describe("obtenerBarrasIntradia", () => {
  const BASE = "https://query1.finance.yahoo.com";
  const json = (cuerpo: unknown, estado = 200): Buscar => async () => new Response(JSON.stringify(cuerpo), { status: estado });

  it("pide barras de 1 minuto de hoy a la URL configurada, con el símbolo escapado y sin seguir redirecciones", async () => {
    const vistas: Array<{ url: string; redirect: string }> = [];
    const buscar: Buscar = async (url, init) => {
      vistas.push({ url, redirect: init.redirect });
      return new Response(JSON.stringify(respuesta([seg("2027-02-09 09:30")], [10])));
    };
    const r = await obtenerBarrasIntradia("FICTA.CL", { baseUrl: BASE, buscar, ahora: AHORA });
    expect(r.ok && r.barras).toHaveLength(1);
    expect(vistas).toEqual([{ url: `${BASE}/v8/finance/chart/FICTA.CL?interval=1m&range=1d`, redirect: "error" }]);
  });

  it("acepta la URL base con barra final", async () => {
    const vistas: string[] = [];
    const buscar: Buscar = async (url) => {
      vistas.push(url);
      return new Response(JSON.stringify(respuesta([], [])));
    };
    await obtenerBarrasIntradia("FICTA.CL", { baseUrl: `${BASE}/`, buscar, ahora: AHORA });
    expect(vistas[0]).toBe(`${BASE}/v8/finance/chart/FICTA.CL?interval=1m&range=1d`);
  });

  it("un símbolo inválido no llega a la red (SIMBOLO_INVALIDO)", async () => {
    let llamadas = 0;
    const buscar: Buscar = async () => {
      llamadas += 1;
      return new Response("{}");
    };
    for (const malo of ["../x", "", "A B", "a".repeat(30), "-X"]) {
      expect(await obtenerBarrasIntradia(malo, { baseUrl: BASE, buscar, ahora: AHORA })).toEqual({ ok: false, codigo: "SIMBOLO_INVALIDO" });
    }
    expect(llamadas).toBe(0);
  });

  it("una URL base que no es https sin credenciales ni puerto no llega a la red (INTRADIA_URL_INVALIDA)", async () => {
    let llamadas = 0;
    const buscar: Buscar = async () => {
      llamadas += 1;
      return new Response("{}");
    };
    for (const mala of ["http://yahoo.ficticio.invalid", "https://u:p@yahoo.ficticio.invalid", "https://yahoo.ficticio.invalid:8443", "no es url", "https://yahoo.ficticio.invalid/v8?x=1"]) {
      expect(await obtenerBarrasIntradia("FICTA.CL", { baseUrl: mala, buscar, ahora: AHORA })).toEqual({ ok: false, codigo: "INTRADIA_URL_INVALIDA" });
    }
    expect(llamadas).toBe(0);
  });

  it("un 429 vuelve como YAHOO_HTTP_429 (la señal de espera); otros HTTP y fallos de red, con su código", async () => {
    expect(await obtenerBarrasIntradia("FICTA.CL", { baseUrl: BASE, buscar: json({}, 429), ahora: AHORA })).toEqual({ ok: false, codigo: "YAHOO_HTTP_429" });
    expect(await obtenerBarrasIntradia("FICTA.CL", { baseUrl: BASE, buscar: json({}, 503), ahora: AHORA })).toEqual({ ok: false, codigo: "YAHOO_HTTP_503" });
    const cae: Buscar = async () => {
      throw new TypeError("PRECIOS_RED");
    };
    expect(await obtenerBarrasIntradia("FICTA.CL", { baseUrl: BASE, buscar: cae, ahora: AHORA })).toEqual({ ok: false, codigo: "YAHOO_RED" });
  });

  it("un cuerpo que no es JSON es YAHOO_FORMATO", async () => {
    const buscar: Buscar = async () => new Response("<html>", { status: 200 });
    expect(await obtenerBarrasIntradia("FICTA.CL", { baseUrl: BASE, buscar, ahora: AHORA })).toEqual({ ok: false, codigo: "YAHOO_FORMATO" });
  });
});

describe("urlBaseYahoo · solo los hosts de la lista fija, también fuera del despachador", () => {
  it("query1 y query2 valen (con o sin barra final); cualquier otro nombre, una IP o un host con sufijo engañoso, no", () => {
    expect(urlBaseYahoo("https://query1.finance.yahoo.com")).toBe("https://query1.finance.yahoo.com");
    expect(urlBaseYahoo("https://query2.finance.yahoo.com/")).toBe("https://query2.finance.yahoo.com");
    for (const malo of ["https://yahoo.ficticio.invalid", "https://query3.finance.yahoo.com", "https://query1.finance.yahoo.com.ficticio.invalid", "https://www.datos.gov.co", "https://[::1]", "http://query1.finance.yahoo.com", "https://u:p@query1.finance.yahoo.com", "https://query1.finance.yahoo.com:8443", "https://query1.finance.yahoo.com/v8", "https://query1.finance.yahoo.com/?a=1", "https://query1.finance.yahoo.com/#x", "no es url", ""]) {
      expect(urlBaseYahoo(malo), malo).toBeNull();
    }
  });

  it("obtenerBarrasIntradia con otro host da INTRADIA_URL_INVALIDA sin llamar a Yahoo", async () => {
    const vistas: string[] = [];
    const buscar = (async (url: string) => (vistas.push(url), new Response("{}"))) as never;
    expect(await obtenerBarrasIntradia("FICTA.CL", { baseUrl: "https://yahoo.ficticio.invalid", buscar, ahora: new Date("2027-02-09T17:00:00Z") })).toEqual({ ok: false, codigo: "INTRADIA_URL_INVALIDA" });
    expect(vistas).toEqual([]);
  });
});
