// Historial de dividendos de Yahoo (`<NEMO>.CL`, events=div): el parser puro y el pedido, con un fetch falso de respuestas FIJAS e
// inventadas (sin red). Especies, valores y fechas ficticios (2027). Una respuesta rara se rechaza entera; un evento malo se descarta
// con su código, sin imprimir valores, y los demás pasan.
import { describe, expect, it } from "vitest";
import { BYTES_MAXIMOS_DIVIDENDOS, EVENTOS_MAXIMOS_DIVIDENDOS, obtenerDividendosYahoo, parsearDividendosYahoo } from "@/dividendos/captura/yahoo-div";
import { PRECIO_MAXIMO_COP, type Buscar } from "@/precios/yahoo";

const cot = (texto: string): number => new Date(`${texto.replace(" ", "T")}:00-05:00`).getTime();
const seg = (texto: string): number => cot(texto) / 1000;
const AHORA = new Date(cot("2027-06-30 12:00"));

type Evento = { amount?: unknown; date?: unknown };
const respuesta = (dividends: unknown, o: { moneda?: string; events?: unknown } = {}) => ({
  chart: { result: [{ meta: { currency: o.moneda ?? "COP" }, events: o.events !== undefined ? o.events : { dividends } }], error: null },
});
const eventos = (...pares: [string, unknown][]): Record<string, Evento> =>
  Object.fromEntries(pares.map(([t, valor]) => [String(seg(t)), { amount: valor, date: seg(t) }]));

describe("parsearDividendosYahoo · caso feliz", () => {
  it("convierte cada evento en su instante EXACTO (el epoch, con la hora) y su valor canónico, ordenados por instante", () => {
    const r = parsearDividendosYahoo(respuesta(eventos(["2027-05-10 09:30", 123.5], ["2027-02-09 09:30", 50])), AHORA);
    expect(r).toEqual({
      ok: true,
      descartados: [],
      dividendos: [
        { instante: new Date(cot("2027-02-09 09:30")), valor: "50" },
        { instante: new Date(cot("2027-05-10 09:30")), valor: "123.5" },
      ],
    });
  });

  it("un valor con 6 decimales pasa tal cual; el tope exacto (10.000.000) pasa", () => {
    const r = parsearDividendosYahoo(respuesta(eventos(["2027-02-09 09:30", 0.000001], ["2027-02-10 09:30", PRECIO_MAXIMO_COP])), AHORA);
    expect(r.ok && r.dividendos.map((d) => d.valor)).toEqual(["0.000001", String(PRECIO_MAXIMO_COP)]);
  });

  it("sin dividendos en el período ({}) es una respuesta buena y vacía", () => {
    expect(parsearDividendosYahoo(respuesta({}), AHORA)).toEqual({ ok: true, dividendos: [], descartados: [] });
  });

  it("sin `date` en el evento usa la clave (el epoch); si `date` y la clave no coinciden, el evento se descarta", () => {
    const sinDate = parsearDividendosYahoo(respuesta({ [String(seg("2027-02-09 09:30"))]: { amount: 10 } }), AHORA);
    expect(sinDate.ok && sinDate.dividendos).toEqual([{ instante: new Date(cot("2027-02-09 09:30")), valor: "10" }]);
    const distinto = parsearDividendosYahoo(respuesta({ [String(seg("2027-02-09 09:30"))]: { amount: 10, date: seg("2027-02-10 09:30") } }), AHORA);
    expect(distinto).toEqual({ ok: true, dividendos: [], descartados: ["EVENTO_FECHA"] });
  });
});

describe("parsearDividendosYahoo · respuesta rechazada entera", () => {
  it("moneda distinta de COP: YAHOO_MONEDA_NO_COP", () => {
    expect(parsearDividendosYahoo(respuesta(eventos(["2027-02-09 09:30", 10]), { moneda: "USD" }), AHORA)).toEqual({ ok: false, codigo: "YAHOO_MONEDA_NO_COP" });
  });

  it.each([[null], [undefined], [{}], [{ chart: {} }], [{ chart: { result: [] } }], [{ chart: { result: null } }]])("sin resultado (%j): YAHOO_SIN_DATOS", (cuerpo) => {
    expect(parsearDividendosYahoo(cuerpo, AHORA)).toEqual({ ok: false, codigo: "YAHOO_SIN_DATOS" });
  });

  it("sin `events` (o sin `events.dividends`) NO es una falla: es una especie sin dividendos en el período (Yahoo real omite la clave): 0 dividendos", () => {
    const vacio = { ok: true, dividendos: [], descartados: [] };
    expect(parsearDividendosYahoo(respuesta(undefined, { events: undefined }), AHORA)).toEqual(vacio);
    expect(parsearDividendosYahoo({ chart: { result: [{ meta: { currency: "COP" } }] } }, AHORA)).toEqual(vacio);
    expect(parsearDividendosYahoo(respuesta(undefined, { events: { splits: {} } }), AHORA)).toEqual(vacio);
    expect(parsearDividendosYahoo(respuesta(undefined, { events: null }), AHORA)).toEqual(vacio);
  });

  it.each([[[]], ["texto"], [7], [[{ amount: 1 }]]])("`events.dividends` que no es un objeto (%j): YAHOO_FORMATO", (dividends) => {
    expect(parsearDividendosYahoo(respuesta(dividends), AHORA)).toEqual({ ok: false, codigo: "YAHOO_FORMATO" });
  });

  it("más de 200 eventos: YAHOO_FORMATO; exactamente 200 pasan", () => {
    const base = seg("2027-01-04 09:30");
    const n = (cuantos: number) => Object.fromEntries(Array.from({ length: cuantos }, (_, i) => [String(base + i * 3600), { amount: 1 + i, date: base + i * 3600 }]));
    expect(EVENTOS_MAXIMOS_DIVIDENDOS).toBe(200);
    expect(parsearDividendosYahoo(respuesta(n(201)), AHORA)).toEqual({ ok: false, codigo: "YAHOO_FORMATO" });
    const doscientos = parsearDividendosYahoo(respuesta(n(200)), AHORA);
    expect(doscientos.ok && doscientos.dividendos).toHaveLength(200);
  });
});

describe("parsearDividendosYahoo · un evento malo se descarta y los demás pasan", () => {
  const BUENO: [string, number] = ["2027-03-01 09:30", 77];
  const conMalo = (malo: unknown, instanteMalo = String(seg("2027-04-01 09:30"))) => parsearDividendosYahoo(respuesta({ ...eventos(BUENO), [instanteMalo]: malo }), AHORA);

  it.each([
    ["valor sobre el tope", { amount: PRECIO_MAXIMO_COP + 1 }, "EVENTO_VALOR"],
    ["valor cero", { amount: 0 }, "EVENTO_VALOR"],
    ["valor negativo", { amount: -5 }, "EVENTO_VALOR"],
    ["valor de texto", { amount: "10" }, "EVENTO_VALOR"],
    ["valor ausente", {}, "EVENTO_VALOR"],
    ["valor infinito", { amount: Number.POSITIVE_INFINITY }, "EVENTO_VALOR"],
    ["más de 6 decimales", { amount: 10.1234567 }, "EVENTO_VALOR"],
    ["evento que no es un objeto", 42, "EVENTO_FORMATO"],
    ["evento nulo", null, "EVENTO_FORMATO"],
  ])("%s: EVENTO_*, sin tumbar al bueno", (_caso, malo, codigo) => {
    const r = conMalo(malo);
    expect(r.ok && r.dividendos).toEqual([{ instante: new Date(cot("2027-03-01 09:30")), valor: "77" }]);
    expect(r.ok && r.descartados).toEqual([codigo]);
  });

  it.each([
    ["epoch no entero en la clave", "1800000000.5"],
    ["epoch de texto en la clave", "ayer"],
    ["epoch cero", "0"],
    ["epoch negativo", "-60"],
  ])("%s: EVENTO_FECHA", (_caso, clave) => {
    const r = conMalo({ amount: 10 }, clave);
    expect(r.ok && r.dividendos).toHaveLength(1);
    expect(r.ok && r.descartados).toEqual(["EVENTO_FECHA"]);
  });

  it("un evento del futuro (más de un minuto) o de más de 6 años se descarta: la base rechazaría la fila y tumbaría el INSERT de toda la especie", () => {
    const r = parsearDividendosYahoo(
      respuesta({
        ...eventos(BUENO, ["2027-06-30 12:02", 5], ["2020-06-29 09:30", 5], ["2027-06-30 12:00", 6]),
      }),
      AHORA,
    );
    expect(r.ok && r.dividendos.map((d) => d.valor)).toEqual(["77", "6"]);
    expect(r.ok && r.descartados.sort()).toEqual(["EVENTO_FECHA", "EVENTO_FECHA"]);
  });

  it("el mismo instante dos veces (claves distintas con la misma `date`): se queda uno y el otro cuenta como repetido", () => {
    const t = seg("2027-02-09 09:30");
    const r = parsearDividendosYahoo(respuesta({ [String(t)]: { amount: 10, date: t }, [`${t}0`]: { amount: 11, date: t } }), AHORA);
    expect(r.ok && r.dividendos).toHaveLength(1);
    expect(r.ok && r.descartados).toEqual(["EVENTO_FECHA"]);
  });

  it("los códigos de descarte no llevan valores ni fechas (solo letras y guion bajo)", () => {
    const r = parsearDividendosYahoo(respuesta({ ...eventos(["2027-03-01 09:30", 12345.678]), "x": { amount: -999999 }, "9": { amount: 3 } }), AHORA);
    expect(r.ok).toBe(true);
    for (const c of r.ok ? r.descartados : []) expect(c).toMatch(/^[A-Z_]+$/);
  });
});

describe("obtenerDividendosYahoo", () => {
  const BASE = "https://query1.finance.yahoo.com";
  const json = (cuerpo: unknown, estado = 200): Buscar => async () => new Response(JSON.stringify(cuerpo), { status: estado });

  it("pide 5 años de eventos de dividendos a la URL configurada, con el símbolo escapado, sin seguir redirecciones", async () => {
    const vistas: Array<{ url: string; redirect: string }> = [];
    const buscar: Buscar = async (url, init) => {
      vistas.push({ url, redirect: init.redirect });
      return new Response(JSON.stringify(respuesta(eventos(["2027-02-09 09:30", 10]))));
    };
    const r = await obtenerDividendosYahoo("FICTA.CL", { baseUrl: `${BASE}/`, buscar, ahora: AHORA });
    expect(r.ok && r.dividendos).toHaveLength(1);
    expect(vistas).toEqual([{ url: `${BASE}/v8/finance/chart/FICTA.CL?interval=1d&range=5y&events=div`, redirect: "error" }]);
  });

  it("un símbolo inválido no llega a la red (SIMBOLO_INVALIDO)", async () => {
    let llamadas = 0;
    const buscar: Buscar = async () => {
      llamadas += 1;
      return new Response("{}");
    };
    for (const malo of ["../x", "", "A B", "a".repeat(30), "-X"]) {
      expect(await obtenerDividendosYahoo(malo, { baseUrl: BASE, buscar, ahora: AHORA })).toEqual({ ok: false, codigo: "SIMBOLO_INVALIDO" });
    }
    expect(llamadas).toBe(0);
  });

  it("solo los dos hosts de la lista blanca: otra URL base no llega a la red (DIVIDENDOS_URL_INVALIDA)", async () => {
    let llamadas = 0;
    const buscar: Buscar = async () => {
      llamadas += 1;
      return new Response("{}");
    };
    for (const mala of ["http://query1.finance.yahoo.com", "https://yahoo.ficticio.invalid", "https://u:p@query1.finance.yahoo.com", "https://query1.finance.yahoo.com:8443", "no es url", "https://169.254.169.254"]) {
      expect(await obtenerDividendosYahoo("FICTA.CL", { baseUrl: mala, buscar, ahora: AHORA })).toEqual({ ok: false, codigo: "DIVIDENDOS_URL_INVALIDA" });
    }
    expect(llamadas).toBe(0);
  });

  it("un 429 vuelve como YAHOO_HTTP_429; otros HTTP y fallos de red, con su código; un cuerpo que no es JSON, YAHOO_FORMATO", async () => {
    expect(await obtenerDividendosYahoo("FICTA.CL", { baseUrl: BASE, buscar: json({}, 429), ahora: AHORA })).toEqual({ ok: false, codigo: "YAHOO_HTTP_429" });
    expect(await obtenerDividendosYahoo("FICTA.CL", { baseUrl: BASE, buscar: json({}, 403), ahora: AHORA })).toEqual({ ok: false, codigo: "YAHOO_HTTP_403" });
    const cae: Buscar = async () => {
      throw new TypeError("RED");
    };
    expect(await obtenerDividendosYahoo("FICTA.CL", { baseUrl: BASE, buscar: cae, ahora: AHORA })).toEqual({ ok: false, codigo: "YAHOO_RED" });
    const html: Buscar = async () => new Response("<html>", { status: 200 });
    expect(await obtenerDividendosYahoo("FICTA.CL", { baseUrl: BASE, buscar: html, ahora: AHORA })).toEqual({ ok: false, codigo: "YAHOO_FORMATO" });
  });

  it("el tope de bytes es de 1 MiB: un cuerpo declarado más grande se rechaza (YAHOO_FORMATO)", async () => {
    expect(BYTES_MAXIMOS_DIVIDENDOS).toBe(1024 * 1024);
    const grande: Buscar = async () => new Response("{}", { status: 200, headers: { "content-length": String(BYTES_MAXIMOS_DIVIDENDOS + 1) } });
    expect(await obtenerDividendosYahoo("FICTA.CL", { baseUrl: BASE, buscar: grande, ahora: AHORA })).toEqual({ ok: false, codigo: "YAHOO_FORMATO" });
  });
});
