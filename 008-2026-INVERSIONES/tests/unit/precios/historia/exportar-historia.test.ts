// `exportarHistoria` (E2b-Y, en el Mac, con red): un pedido por especie con todo el rango (period1/period2, interval=1d,
// events=split), pausa fija de 10 s, la política de reintentos y cortes, el tope diario y el CSV de siempre. Sin red ni
// reloj: `buscar` y `esperar` son dobles. Especies FICT, archivos `.ficticio`, precios y fechas inventados.
import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, fchmodSync, mkdtempSync, openSync, readFileSync, statSync, writeFileSync } from "node:fs";
import dns from "node:dns";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import tls from "node:tls";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { RAIZ, correr, entornoMinimo } from "../../../ayudas/cli";
import { TEXTO_RED_PROHIBIDA, bloquearRed } from "../../../ayudas/sin-red.mjs";
import { leerCsvCierres } from "@/precios/csv-cierres";
import {
  DESDE_MINIMO_HISTORIA, ErrorArgumentosCarga, MENSAJE_SALIDA_TERMINAL, exportarHistoria, leerArgumentosHistoria, reporteHistoria, validarArchivoPrivado, validarSalida,
  type OpcionesHistoria, type ResultadoHistoria,
} from "@/precios/historia/exportar-historia";
import { type ContadorDia } from "@/precios/historia/politica";
import { diaIso, fechaEnBogota } from "@/precios/horario";
import type { Buscar } from "@/precios/yahoo";

// Red cero en este archivo: fetch, net, tls y dns fallan con RED_PROHIBIDA_EN_PRUEBAS (y el hijo, con la misma precarga).
let deshacerBloqueo: () => void = () => undefined;
beforeAll(() => {
  deshacerBloqueo = bloquearRed();
});
afterAll(() => deshacerBloqueo());
const PRECARGA = path.join(RAIZ, "tests", "ayudas", "sin-red-precarga.mjs");
const ENTORNO_HIJO = entornoMinimo({ NODE_OPTIONS: `--import ${PRECARGA}` });

/** Lo que el código escribe en stderr mientras corre `f`. */
async function stderrDe(f: () => Promise<unknown> | unknown): Promise<string> {
  const trozos: string[] = [];
  const espia = vi.spyOn(process.stderr, "write").mockImplementation(((t: string | Uint8Array) => (trozos.push(String(t)), true)) as typeof process.stderr.write);
  try {
    await f();
  } catch {
    // el fallo es lo esperado; interesa lo que quedó en stderr
  } finally {
    espia.mockRestore();
  }
  return trozos.join("");
}

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const ts = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 14, 30) / 1000;
interface Barra { readonly dia: string; readonly close: number; readonly volume: number | null }
interface Variante { readonly simbolo?: string; readonly moneda?: string; readonly granularidad?: string; readonly splits?: boolean; readonly splitDia?: string }
const cuerpo = (simbolo: string, barras: readonly Barra[], v: Variante = {}) => ({
  chart: {
    result: [{
      meta: { symbol: v.simbolo ?? simbolo, currency: v.moneda ?? "COP", dataGranularity: v.granularidad ?? "1d" },
      ...(v.splits || v.splitDia ? { events: { splits: { [ts(v.splitDia ?? "2024-03-12")]: { date: ts(v.splitDia ?? "2024-03-12"), numerator: 1, denominator: 10 } } } } : {}),
      timestamp: barras.map((b) => ts(b.dia)), indicators: { quote: [{ close: barras.map((b) => b.close), volume: barras.map((b) => b.volume) }] },
    }],
  },
});

/** Un HTTP de error. `new Response` no admite estados fuera de 200-599 (Yahoo responde 999): se le pone el estado a mano. */
function conEstado(estado: number): Response {
  const r = new Response("no", { status: estado >= 600 ? 500 : estado });
  return estado >= 600 ? Object.defineProperty(r, "status", { value: estado }) : r;
}

type Guion = readonly (readonly Barra[] | { readonly barras: readonly Barra[]; readonly variante: Variante } | number | "lanza")[];

/** Yahoo falso por símbolo; cada símbolo responde en orden lo que dice su guion (un número es un HTTP de error). */
function yahoo(porSimbolo: Readonly<Record<string, Guion>>) {
  const pedidos: { simbolo: string; url: URL }[] = [];
  const turno = new Map<string, number>();
  const buscar: Buscar = async (url) => {
    const u = new URL(String(url));
    const simbolo = decodeURIComponent(u.pathname.split("/chart/")[1]!);
    pedidos.push({ simbolo, url: u });
    const i = turno.get(simbolo) ?? 0;
    turno.set(simbolo, i + 1);
    const guion = porSimbolo[simbolo] ?? [];
    const r = guion[Math.min(i, guion.length - 1)];
    if (r === undefined) return new Response("no", { status: 404 });
    if (r === "lanza") throw new TypeError("sin red ficticia 5544");
    if (typeof r === "number") return conEstado(r);
    if ("barras" in r) return new Response(JSON.stringify(cuerpo(simbolo, r.barras, r.variante)));
    return new Response(JSON.stringify(cuerpo(simbolo, r)));
  };
  return { buscar, pedidos, simbolos: () => pedidos.map((p) => p.simbolo) };
}

/** Un contador en memoria: cuenta pedidos, recuerda cuántas veces se le pidió dejar la marca de corte. */
function contadorFalso(inicial: number, tope: number, cortado = false) {
  let n = inicial;
  let marcas = cortado ? 1 : 0;
  let hubo = cortado;
  const c: ContadorDia = {
    get pedidosHoy() { return n; }, get corteHoy() { return hubo; },
    puedePedir: () => !hubo && n < tope, registrar: () => void (n += 1), cortar: () => { marcas += 1; hubo = true; },
  };
  return { c, cuenta: () => n, marcas: () => marcas };
}

const DESDE = utc("2024-03-11");
const HASTA = utc("2024-03-15");
const AHORA = new Date("2024-06-01T15:00:00Z");
const B1: Barra = { dia: "2024-03-11", close: 1000.5, volume: 10 };
const B2: Barra = { dia: "2024-03-12", close: 1001, volume: null };
const lista = (...nemos: string[]) => nemos.map((nemotecnico, i) => ({ nemotecnico, linea: i + 1 }));

function correrHistoria(especies: readonly string[], guion: Readonly<Record<string, Guion>>, extra: Partial<OpcionesHistoria> = {}) {
  const k = contadorFalso(0, 160);
  const y = yahoo(guion);
  const pausas: number[] = [];
  const esperar = async (ms: number) => void pausas.push(ms);
  const promesa = exportarHistoria({ lista: lista(...especies), desde: DESDE, hasta: HASTA, ahora: AHORA, buscar: y.buscar, esperar, contador: k.c, ...extra });
  return { y, pausas, resultado: promesa, k };
}

describe("exportarHistoria · el pedido", () => {
  it("un pedido por especie con period1 en 2000-01-01, period2 del rango, interval=1d y events=split, al símbolo <NEMO>.CL", async () => {
    const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": [[B1]], "FICTB.CL": [[B1]] });
    const r = await t.resultado;
    expect(t.y.simbolos()).toEqual(["FICTA.CL", "FICTB.CL"]);
    for (const { url } of t.y.pedidos) {
      expect(url.searchParams.get("interval")).toBe("1d");
      expect(url.searchParams.get("events")).toBe("split");
      expect(url.searchParams.get("period1")).toBe(String(Date.UTC(2000, 0, 1) / 1000));
      expect(url.searchParams.get("period2")).toBe(String(HASTA.getTime() / 1000 + 86_400));
    }
    expect(r).toMatchObject({ especies: 2, conCierres: 2, filas: 2, pedidos: 2, corte: null, sinPedir: 0, rechazo: null, fallidas: [], codigoCsv: null });
  });

  it("el CSV es el de siempre (encabezado, una fila por barra) y el importador lo acepta", async () => {
    const r = await correrHistoria(["FICTA"], { "FICTA.CL": [[B1, B2]] }).resultado;
    expect(r.csv).toBe("nemotecnico,fecha,cierre,volumen\nFICTA,2024-03-11,1000.5,10\nFICTA,2024-03-12,1001,\n");
    const leido = leerCsvCierres(new TextEncoder().encode(r.csv!));
    expect(leido.ok && leido.filas).toBe(2);
  });

  it("descarta las barras fuera de [desde, hasta] y la de hoy antes de la hora", async () => {
    const fuera: Barra = { dia: "2024-03-08", close: 9, volume: 1 };
    const t = correrHistoria(["FICTA"], { "FICTA.CL": [[fuera, B1, { dia: "2024-03-18", close: 5, volume: 1 }]] });
    expect(await t.resultado).toMatchObject({ filas: 1, descartadas: 1, anteriores: [{ linea: 1, cantidad: 1, primerAnio: 2024 }] });
    const hoyAntes = await exportarHistoria({
      lista: lista("FICTA"), desde: DESDE, hasta: utc("2024-03-12"), ahora: new Date("2024-03-12T19:00:00Z"),
      buscar: yahoo({ "FICTA.CL": [[B1, { dia: "2024-03-12", close: 7, volume: 3 }]] }).buscar, esperar: async () => undefined, contador: contadorFalso(0, 160).c,
    });
    expect(hoyAntes).toMatchObject({ filas: 1, descartadas: 1 });
  });

  it("lo anterior a --desde no entra al CSV y solo se cuenta: por línea de la lista, con el año del primer cierre", async () => {
    const antes = (dia: string): Barra => ({ dia, close: 777.25, volume: 5 });
    const t = correrHistoria(["FICTA", "FICTB", "FICTC"], {
      "FICTA.CL": [[antes("2005-02-01"), antes("2005-02-02"), antes("2024-03-08"), B1]],
      "FICTB.CL": [[B1]],
      "FICTC.CL": [[antes("2023-12-29"), B1]],
    });
    const r = await t.resultado;
    expect(r.anteriores).toEqual([{ linea: 1, cantidad: 3, primerAnio: 2005 }, { linea: 2, cantidad: 0, primerAnio: null }, { linea: 3, cantidad: 1, primerAnio: 2023 }]);
    expect(r).toMatchObject({ filas: 3, descartadas: 0, fallidas: [], pedidos: 3 });
    expect(r.csv).toBe("nemotecnico,fecha,cierre,volumen\nFICTA,2024-03-11,1000.5,10\nFICTB,2024-03-11,1000.5,10\nFICTC,2024-03-11,1000.5,10\n");
    expect(r.csv).not.toContain("777");
  });

  it("un split anterior a --desde no saca la especie; uno dentro del rango sí (YAHOO_CON_SPLIT)", async () => {
    const t = correrHistoria(["FICTA", "FICTB"], {
      "FICTA.CL": [{ barras: [B1], variante: { splitDia: "2010-05-05" } }],
      "FICTB.CL": [{ barras: [B1], variante: { splitDia: "2024-03-12" } }],
    });
    const r = await t.resultado;
    expect(r).toMatchObject({ conCierres: 1, fallidas: [{ linea: 2, codigo: "YAHOO_CON_SPLIT" }] });
    expect(r.anteriores.map((a) => a.linea)).toEqual([1]);
  });

  it("un volumen fraccionario en una barra ANTERIOR a --desde no saca la especie (solo se revisa lo que se carga)", async () => {
    const r = await correrHistoria(["FICTA"], { "FICTA.CL": [[{ dia: "2005-02-01", close: 10, volume: 1.5 }, B1]] }).resultado;
    expect(r).toMatchObject({ conCierres: 1, fallidas: [], filas: 1 });
  });

  it("más de 40 especies: se rechaza antes de pedir nada (DEMASIADAS_ESPECIES)", async () => {
    const nemos = Array.from({ length: 41 }, (_, i) => `FICT${String(i).padStart(2, "0")}`);
    const t = correrHistoria(nemos, {});
    expect(await t.resultado).toMatchObject({ csv: null, rechazo: "DEMASIADAS_ESPECIES", pedidos: 0, especies: 41 });
    expect(t.y.pedidos).toEqual([]);
  });

  it("exactamente 40 especies sí corren", async () => {
    const nemos = Array.from({ length: 40 }, (_, i) => `FICT${String(i).padStart(2, "0")}`);
    const guion = Object.fromEntries(nemos.map((n) => [`${n}.CL`, [[B1]] as Guion]));
    const t = correrHistoria(nemos, guion);
    expect(await t.resultado).toMatchObject({ especies: 40, conCierres: 40, pedidos: 40, rechazo: null });
  });
});

describe("exportarHistoria · el ritmo", () => {
  it("pausa fija de 10 s entre especies, ninguna antes de la primera ni después de la última", async () => {
    const t = correrHistoria(["FICTA", "FICTB", "FICTC"], { "FICTA.CL": [[B1]], "FICTB.CL": [[B1]], "FICTC.CL": [[B1]] });
    await t.resultado;
    expect(t.pausas).toEqual([10_000, 10_000]);
  });

  it("un fallo de red o un 5xx: 2 reintentos, a los 30 y a los 60 s, y la especie sigue bien si el tercero responde", async () => {
    const t = correrHistoria(["FICTA"], { "FICTA.CL": [503, "lanza", [B1]] });
    const r = await t.resultado;
    expect(t.pausas).toEqual([30_000, 60_000]);
    expect(r).toMatchObject({ conCierres: 1, filas: 1, pedidos: 3, fallidas: [], corte: null });
  });

  it("tres fallos seguidos: la especie queda fuera con su código y las demás siguen (código 3)", async () => {
    const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": [500], "FICTB.CL": [[B1]] });
    const r = await t.resultado;
    expect(r.fallidas).toEqual([{ linea: 1, codigo: "YAHOO_HTTP_500" }]);
    expect(r).toMatchObject({ conCierres: 1, pedidos: 4, corte: null });
    expect(t.pausas).toEqual([30_000, 60_000, 10_000]);
    expect(reporteHistoria(r).codigoSalida).toBe(3);
    expect(JSON.stringify(r.fallidas)).not.toContain("5544");
  });

  it("un 429: espera 5 min, reintenta una vez y sigue si responde bien", async () => {
    const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": [429, [B1]], "FICTB.CL": [[B1]] });
    const r = await t.resultado;
    expect(t.pausas).toEqual([300_000, 10_000]);
    expect(r).toMatchObject({ conCierres: 2, corte: null, pedidos: 3 });
  });

  it("el segundo 429 seguido corta: no se pide nada más, el CSV trae las especies completas y la salida es 7", async () => {
    const t = correrHistoria(["FICTA", "FICTB", "FICTC"], { "FICTA.CL": [[B1]], "FICTB.CL": [429, 429], "FICTC.CL": [[B1]] });
    const r = await t.resultado;
    expect(t.y.simbolos()).toEqual(["FICTA.CL", "FICTB.CL", "FICTB.CL"]);
    expect(r).toMatchObject({ corte: "YAHOO_HTTP_429", conCierres: 1, filas: 1, sinPedir: 2, pedidos: 3, fallidas: [] });
    expect(r.csv).toBe("nemotecnico,fecha,cierre,volumen\nFICTA,2024-03-11,1000.5,10\n");
    expect(t.pausas).toEqual([10_000, 300_000]);
    expect(reporteHistoria(r).codigoSalida).toBe(7);
  });

  for (const estado of [401, 403, 999]) {
    it(`${estado} corta al primero: un solo pedido de esa especie y ninguna espera ni pedido después`, async () => {
      const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": [estado], "FICTB.CL": [[B1]] });
      const r = await t.resultado;
      expect(t.y.simbolos()).toEqual(["FICTA.CL"]);
      expect(t.pausas).toEqual([]);
      expect(r).toMatchObject({ corte: `YAHOO_HTTP_${estado}`, csv: null, sinPedir: 2, pedidos: 1 });
      expect(reporteHistoria(r).codigoSalida).toBe(7);
    });
  }
});

describe("exportarHistoria · lo que deja una especie fuera", () => {
  it("granularidad distinta de 1d → YAHOO_GRANULARIDAD; split → YAHOO_CON_SPLIT; moneda → YAHOO_MONEDA_NO_COP; 404 → YAHOO_HTTP_404", async () => {
    const t = correrHistoria(["FICTA", "FICTB", "FICTC", "FICTD", "FICTE"], {
      "FICTA.CL": [{ barras: [B1], variante: { granularidad: "1wk" } }],
      "FICTB.CL": [{ barras: [B1], variante: { splits: true } }],
      "FICTC.CL": [{ barras: [B1], variante: { moneda: "USD" } }],
      "FICTD.CL": [404],
      "FICTE.CL": [[B1]],
    });
    const r = await t.resultado;
    expect(r.fallidas).toEqual([
      { linea: 1, codigo: "YAHOO_GRANULARIDAD" }, { linea: 2, codigo: "YAHOO_CON_SPLIT" }, { linea: 3, codigo: "YAHOO_MONEDA_NO_COP" }, { linea: 4, codigo: "YAHOO_HTTP_404" },
    ]);
    expect(r).toMatchObject({ especies: 5, conCierres: 1, filas: 1, corte: null });
    expect(r.csv).toBe("nemotecnico,fecha,cierre,volumen\nFICTE,2024-03-11,1000.5,10\n");
    expect(reporteHistoria(r).codigoSalida).toBe(3);
  });

  it("un volumen fraccionario deja la especie fuera (VOLUMEN_NO_ENTERO), como el exportador de siempre", async () => {
    const r = await correrHistoria(["FICTA"], { "FICTA.CL": [[{ dia: "2024-03-11", close: 10, volume: 1.5 }]] }).resultado;
    expect(r.fallidas).toEqual([{ linea: 1, codigo: "VOLUMEN_NO_ENTERO" }]);
  });

  it("sin ninguna fila no hay CSV (SIN_FILAS) y la salida es 1", async () => {
    const r = await correrHistoria(["FICTA"], {}).resultado;
    expect(r.csv).toBeNull();
    const rr = await correrHistoria(["FICTA"], { "FICTA.CL": [[]] }).resultado;
    expect(rr).toMatchObject({ csv: null, codigoCsv: "SIN_FILAS" });
    expect(reporteHistoria(rr).codigoSalida).toBe(1);
  });
});

describe("exportarHistoria · el tope diario", () => {
  it("cada pedido real (también los reintentos) se cuenta antes de enviarlo", async () => {
    const k = contadorFalso(0, 160);
    const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": [503, [B1]], "FICTB.CL": [[B1]] }, { contador: k.c });
    await t.resultado;
    expect(k.cuenta()).toBe(3);
  });

  it("al llegar al tope no se pide más: corta con TOPE_DIARIO (salida 7) y entrega el CSV de las completas", async () => {
    const k = contadorFalso(0, 2);
    const t = correrHistoria(["FICTA", "FICTB", "FICTC"], { "FICTA.CL": [[B1]], "FICTB.CL": [[B1]], "FICTC.CL": [[B1]] }, { contador: k.c });
    const r = await t.resultado;
    expect(t.y.simbolos()).toEqual(["FICTA.CL", "FICTB.CL"]);
    expect(r).toMatchObject({ corte: "TOPE_DIARIO", conCierres: 2, sinPedir: 1, pedidos: 2 });
    expect(reporteHistoria(r).codigoSalida).toBe(7);
  });

  it("el tope ya gastado desde antes: no se pide nada", async () => {
    const k = contadorFalso(160, 160);
    const t = correrHistoria(["FICTA"], { "FICTA.CL": [[B1]] }, { contador: k.c });
    expect(await t.resultado).toMatchObject({ corte: "TOPE_DIARIO", pedidos: 0, csv: null, sinPedir: 1 });
    expect(t.y.pedidos).toEqual([]);
  });

  it("si el contador no puede escribir, falla cerrado: CONTADOR_ERROR y no se pide", async () => {
    const roto: ContadorDia = { pedidosHoy: 0, corteHoy: false, puedePedir: () => true, registrar: () => { throw new Error("disco lleno ficticio"); }, cortar: () => undefined };
    const t = correrHistoria(["FICTA"], { "FICTA.CL": [[B1]] }, { contador: roto });
    const r = await t.resultado;
    expect(t.y.pedidos).toEqual([]);
    expect(r).toMatchObject({ corte: "CONTADOR_ERROR", pedidos: 0, sinPedir: 1 });
    expect(reporteHistoria(r).codigoSalida).toBe(7);
  });
});

describe("exportarHistoria · la marca de corte en el contador", () => {
  const CASOS: readonly [string, Guion][] = [
    ["el segundo 429 seguido", [429, 429]], ["401", [401]], ["403", [403]], ["999", [999]],
  ];
  for (const [nombre, guion] of CASOS) {
    it(`${nombre}: un corte deja la marca (cortar) en el contador, una sola vez`, async () => {
      const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": guion, "FICTB.CL": [[B1]] });
      const r = await t.resultado;
      expect(r.corte, nombre).not.toBeNull();
      expect(t.k.marcas(), nombre).toBe(1);
      expect(t.y.simbolos().includes("FICTB.CL"), nombre).toBe(false);
    });
  }

  it("TOPE_DIARIO también deja la marca", async () => {
    const k = contadorFalso(0, 1);
    const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": [[B1]], "FICTB.CL": [[B1]] }, { contador: k.c });
    expect(await t.resultado).toMatchObject({ corte: "TOPE_DIARIO" });
    expect(k.marcas()).toBe(1);
  });

  it("sin corte no se deja ninguna marca", async () => {
    const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": [[B1]], "FICTB.CL": [404] });
    await t.resultado;
    expect(t.k.marcas()).toBe(0);
  });

  it("si el contador ya trae la marca del día: no se pide nada, el corte es CORTE_DEL_DIA y la salida es 7", async () => {
    const k = contadorFalso(0, 160, true);
    const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": [[B1]], "FICTB.CL": [[B1]] }, { contador: k.c });
    const r = await t.resultado;
    expect(t.y.pedidos).toEqual([]);
    expect(t.pausas).toEqual([]);
    expect(r).toMatchObject({ corte: "CORTE_DEL_DIA", pedidos: 0, csv: null, sinPedir: 2 });
    expect(reporteHistoria(r).codigoSalida).toBe(7);
  });

  it("si la marca no se puede escribir, el corte sigue siendo corte (salida 7) y no se pide más", async () => {
    const k = contadorFalso(0, 160);
    const roto: ContadorDia = { ...k.c, cortar: () => { throw new Error("disco lleno ficticio"); } };
    const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": [401], "FICTB.CL": [[B1]] }, { contador: roto });
    const r = await t.resultado;
    expect(r).toMatchObject({ corte: "YAHOO_HTTP_401", pedidos: 1 });
    expect(t.y.simbolos()).toEqual(["FICTA.CL"]);
  });
});

describe("exportarHistoria · los 429 se cuentan por corrida", () => {
  it("un 429 que se recupera en tres especies distintas: al tercero de la corrida corta, sin esperar los 5 min", async () => {
    const t = correrHistoria(["FICTA", "FICTB", "FICTC", "FICTD"], {
      "FICTA.CL": [429, [B1]], "FICTB.CL": [429, [B1]], "FICTC.CL": [429, [B1]], "FICTD.CL": [[B1]],
    });
    const r = await t.resultado;
    expect(t.y.simbolos()).toEqual(["FICTA.CL", "FICTA.CL", "FICTB.CL", "FICTB.CL", "FICTC.CL"]);
    expect(t.pausas).toEqual([300_000, 10_000, 300_000, 10_000]);
    expect(r).toMatchObject({ corte: "YAHOO_HTTP_429", conCierres: 2, pedidos: 5, sinPedir: 2 });
    expect(reporteHistoria(r).codigoSalida).toBe(7);
    expect(t.k.marcas()).toBe(1);
  });

  it("dos 429 en la corrida que se recuperan no cortan", async () => {
    const t = correrHistoria(["FICTA", "FICTB", "FICTC"], { "FICTA.CL": [429, [B1]], "FICTB.CL": [429, [B1]], "FICTC.CL": [[B1]] });
    expect(await t.resultado).toMatchObject({ corte: null, conCierres: 3, pedidos: 5 });
  });
});

describe("exportarHistoria · la respuesta tiene que ser del símbolo pedido", () => {
  it("meta.symbol distinto: esa especie queda fuera con YAHOO_SIMBOLO_DISTINTO (salida 3) y la corrida sigue", async () => {
    const t = correrHistoria(["FICTA", "FICTB"], { "FICTA.CL": [{ barras: [B1], variante: { simbolo: "FICTZ.CL" } }], "FICTB.CL": [[B1]] });
    const r = await t.resultado;
    expect(r.fallidas).toEqual([{ linea: 1, codigo: "YAHOO_SIMBOLO_DISTINTO" }]);
    expect(r).toMatchObject({ conCierres: 1, corte: null, pedidos: 2 });
    expect(r.csv).toBe("nemotecnico,fecha,cierre,volumen\nFICTB,2024-03-11,1000.5,10\n");
    expect(reporteHistoria(r).codigoSalida).toBe(3);
    expect(t.k.marcas()).toBe(0);
  });
});

describe("reporteHistoria · solo conteos, códigos y líneas", () => {
  const base: ResultadoHistoria = {
    csv: "x", especies: 3, conCierres: 3, filas: 12, descartadas: 1, fallidas: [], codigoCsv: null, pedidos: 3, corte: null, sinPedir: 0, rechazo: null,
    desdeDia: "2024-03-11", anteriores: [],
  };

  it("una línea por especie con «línea N · cierres anteriores a <desde>: X», el año si hay anteriores, y nada más (sin nemotécnicos ni precios)", () => {
    const r = reporteHistoria({ ...base, anteriores: [{ linea: 1, cantidad: 1204, primerAnio: 2005 }, { linea: 3, cantidad: 0, primerAnio: null }] });
    const texto = r.lineas.join("\n");
    expect(texto).toContain("línea 1 · cierres anteriores a 2024-03-11: 1204 · primer cierre: 2005");
    expect(texto).toContain("línea 3 · cierres anteriores a 2024-03-11: 0");
    expect(texto).not.toMatch(/línea 3 · cierres anteriores a 2024-03-11: 0 ·/);
    expect(texto).not.toMatch(/FICT|\//);
    expect(r.codigoSalida).toBe(0);
  });

  it("todo bien: salida 0 y ninguna línea con un nemotécnico", () => {
    const r = reporteHistoria(base);
    expect(r.codigoSalida).toBe(0);
    expect(r.lineas.length).toBeGreaterThan(0);
    expect(r.lineas.join("\n")).toMatch(/3/);
    expect(r.lineas.join("\n")).not.toMatch(/FICT/);
  });

  it("especies fuera: 3, con la línea de la lista y el código de cada una", () => {
    const r = reporteHistoria({ ...base, conCierres: 2, fallidas: [{ linea: 2, codigo: "YAHOO_CON_SPLIT" }] });
    expect(r.codigoSalida).toBe(3);
    expect(r.lineas.join("\n")).toContain("YAHOO_CON_SPLIT");
    expect(r.lineas.join("\n")).toMatch(/línea 2|linea 2|:\s*2\b/);
  });

  it("corte: 7 y el código del corte; sin CSV o rechazo: 1", () => {
    const corte = reporteHistoria({ ...base, corte: "YAHOO_HTTP_429", sinPedir: 2 });
    expect(corte.codigoSalida).toBe(7);
    expect(corte.lineas.join("\n")).toContain("YAHOO_HTTP_429");
    expect(reporteHistoria({ ...base, csv: null, codigoCsv: "SIN_FILAS" }).codigoSalida).toBe(1);
    const rechazo = reporteHistoria({ ...base, csv: null, rechazo: "DEMASIADAS_ESPECIES" });
    expect(rechazo.codigoSalida).toBe(1);
    expect(rechazo.lineas.join("\n")).toContain("DEMASIADAS_ESPECIES");
  });

  it("un corte pesa más que las especies fuera", () => {
    expect(reporteHistoria({ ...base, corte: "TOPE_DIARIO", fallidas: [{ linea: 1, codigo: "YAHOO_HTTP_404" }] }).codigoSalida).toBe(7);
  });
});

describe("validarSalida · se niega a escribir en una terminal", () => {
  it("terminal → SALIDA_TERMINAL; tubo o archivo → ok", () => {
    expect(validarSalida(true)).toEqual({ ok: false, codigo: "SALIDA_TERMINAL" });
    expect(validarSalida(false)).toEqual({ ok: true });
    expect(validarSalida(undefined)).toEqual({ ok: true });
  });
});

describe("validarArchivoPrivado · lo que se acepta como stdout y como lista", () => {
  const YO = 501;
  const dato = (tipo: "archivo" | "tubo" | "socket" | "terminal" | "carpeta", modo = 0o600, uid = YO) => ({
    isFile: () => tipo === "archivo", isFIFO: () => tipo === "tubo", isSocket: () => tipo === "socket", mode: (tipo === "archivo" ? 0o100000 : 0) | modo, uid,
  });

  it("un archivo regular, del mismo dueño y sin permisos para grupo ni otros (modo & 077 = 0): ok", () => {
    expect(validarArchivoPrivado(dato("archivo", 0o600), YO, false)).toEqual({ ok: true });
    expect(validarArchivoPrivado(dato("archivo", 0o400), YO, false)).toEqual({ ok: true });
  });

  for (const modo of [0o640, 0o604, 0o660, 0o644, 0o666, 0o610, 0o601]) {
    it(`un archivo con modo ${modo.toString(8)} (grupo u otros con algún permiso) no sirve`, () => {
      expect(validarArchivoPrivado(dato("archivo", modo), YO, false)).toEqual({ ok: false, codigo: "ARCHIVO_NO_PRIVADO" });
    });
  }

  it("un archivo de otro dueño no sirve", () => {
    expect(validarArchivoPrivado(dato("archivo", 0o600, YO + 1), YO, false)).toEqual({ ok: false, codigo: "ARCHIVO_NO_PRIVADO" });
  });

  it("sin saber el dueño propio (uid indefinido) falla cerrado", () => {
    expect(validarArchivoPrivado(dato("archivo", 0o600), undefined, false)).toEqual({ ok: false, codigo: "ARCHIVO_NO_PRIVADO" });
  });

  it("un tubo (o el socket que Node crea para el hijo) sirve como salida, sin mirar modo ni dueño", () => {
    expect(validarArchivoPrivado(dato("tubo", 0o666, YO + 1), YO, true)).toEqual({ ok: true });
    expect(validarArchivoPrivado(dato("socket", 0o777, YO + 1), YO, true)).toEqual({ ok: true });
  });

  it("pero la lista no puede ser un tubo ni un socket: tiene que ser un archivo regular", () => {
    expect(validarArchivoPrivado(dato("tubo"), YO, false)).toEqual({ ok: false, codigo: "ARCHIVO_NO_REGULAR" });
    expect(validarArchivoPrivado(dato("socket"), YO, false)).toEqual({ ok: false, codigo: "ARCHIVO_NO_REGULAR" });
  });

  it("una terminal o una carpeta no sirven de salida ni de lista", () => {
    for (const tipo of ["terminal", "carpeta"] as const) {
      expect(validarArchivoPrivado(dato(tipo), YO, true), tipo).toEqual({ ok: false, codigo: "ARCHIVO_NO_REGULAR" });
      expect(validarArchivoPrivado(dato(tipo), YO, false), tipo).toEqual({ ok: false, codigo: "ARCHIVO_NO_REGULAR" });
    }
  });
});

describe("MENSAJE_SALIDA_TERMINAL", () => {
  it("manda el CSV a la carpeta 700 de la corrida, nunca a la carpeta privada del dueño ni a la pantalla", () => {
    expect(MENSAJE_SALIDA_TERMINAL).toContain("SALIDA_TERMINAL");
    expect(MENSAJE_SALIDA_TERMINAL).toContain("carpeta 700 de la corrida");
    expect(MENSAJE_SALIDA_TERMINAL).not.toContain("a un archivo de su carpeta privada");
    expect(MENSAJE_SALIDA_TERMINAL).toMatch(/nunca a la carpeta privada del dueño/);
  });
});

describe("leerArgumentosHistoria", () => {
  const HOY = utc("2026-12-08");
  const entorno = {};

  it("--nemos, --desde 2022-01-01 y --contador: --hasta por omisión es hoy", () => {
    expect(leerArgumentosHistoria(["--nemos", "lista.ficticio.txt", "--desde", "2022-01-01", "--contador", "c.ficticio"], entorno, HOY)).toEqual({
      nemos: "lista.ficticio.txt", desde: DESDE_MINIMO_HISTORIA, hasta: HOY, contador: "c.ficticio",
    });
    expect(DESDE_MINIMO_HISTORIA).toEqual(utc("2022-01-01"));
  });

  it("--contador <archivo> es obligatorio (tope diario de 160 pedidos y marca de corte); sin él es un error de uso", () => {
    const base = ["--nemos", "l.ficticio.txt", "--desde", "2022-01-01"];
    expect(leerArgumentosHistoria([...base, "--contador", "contador.ficticio"], entorno, HOY).contador).toBe("contador.ficticio");
    expect(() => leerArgumentosHistoria(base, entorno, HOY)).toThrow(ErrorArgumentosCarga);
    expect(() => leerArgumentosHistoria([...base, "--contador"], entorno, HOY)).toThrow(ErrorArgumentosCarga);
    expect(() => leerArgumentosHistoria([...base, "--contador", "a", "--contador", "b"], entorno, HOY)).toThrow(ErrorArgumentosCarga);
  });

  it("--hasta explícito", () => {
    expect(leerArgumentosHistoria(["--nemos", "l.ficticio.txt", "--desde", "2022-01-01", "--hasta", "2023-06-30", "--contador", "c"], entorno, HOY).hasta).toEqual(utc("2023-06-30"));
  });

  for (const [nombre, argv] of [
    ["sin --nemos", ["--desde", "2022-01-01", "--contador", "c"]],
    ["sin --desde", ["--nemos", "l.ficticio.txt", "--contador", "c"]],
    ["--desde antes de 2022-01-01 (el calendario y el CSV no cubren antes)", ["--nemos", "l.ficticio.txt", "--desde", "2021-12-31", "--contador", "c"]],
    ["--hasta futura", ["--nemos", "l.ficticio.txt", "--desde", "2022-01-01", "--hasta", "2026-12-09", "--contador", "c"]],
    ["--desde después de --hasta", ["--nemos", "l.ficticio.txt", "--desde", "2024-01-01", "--hasta", "2023-01-01", "--contador", "c"]],
    ["una opción desconocida", ["--nemos", "l.ficticio.txt", "--desde", "2022-01-01", "--rango", "max", "--contador", "c"]],
    ["una fecha mal formada", ["--nemos", "l.ficticio.txt", "--desde", "01/01/2022", "--contador", "c"]],
    ["--desde repetida", ["--nemos", "l.ficticio.txt", "--desde", "2022-01-01", "--desde", "2022-02-01", "--contador", "c"]],
  ] as const) {
    it(`${nombre} → ErrorArgumentosCarga`, () => {
      expect(() => leerArgumentosHistoria(argv, entorno, HOY)).toThrow(ErrorArgumentosCarga);
    });
  }

  it("la opción que npm se quedó (npm_config_hasta) también es un error de uso", () => {
    expect(() => leerArgumentosHistoria(["--nemos", "l.ficticio.txt", "--desde", "2022-01-01", "--contador", "c"], { npm_config_hasta: "2023-01-01" }, HOY)).toThrow(ErrorArgumentosCarga);
  });
});

describe("bloqueo de red de las pruebas del exportador (en proceso)", () => {
  it("fetch falla y dice RED_PROHIBIDA_EN_PRUEBAS con el host, sin la ruta", async () => {
    let fallo: unknown = null;
    const err = await stderrDe(() => fetch("http://127.0.0.1:9/ruta-privada-ficticia").catch((e: unknown) => { fallo = e; }));
    expect(err).toContain(TEXTO_RED_PROHIBIDA);
    expect(err).toContain("127.0.0.1");
    expect(err).not.toContain("ruta-privada-ficticia");
    expect(fallo).toBeInstanceOf(Error);
  });

  it("net.connect a host:puerto falla con el texto, aunque el destino sea esta misma máquina", async () => {
    const err = await stderrDe(
      () => new Promise<void>((fin) => { const s = net.connect(9, "127.0.0.1"); s.on("error", () => fin()); s.on("connect", () => { s.destroy(); fin(); }); }),
    );
    expect(err).toContain(TEXTO_RED_PROHIBIDA);
  });

  it("net.connect con { host, port } también", async () => {
    const err = await stderrDe(
      () => new Promise<void>((fin) => { const s = net.connect({ host: "127.0.0.1", port: 9 }); s.on("error", () => fin()); s.on("connect", () => { s.destroy(); fin(); }); }),
    );
    expect(err).toContain(TEXTO_RED_PROHIBIDA);
  });

  it("tls.connect falla con el texto", async () => {
    const err = await stderrDe(
      () => new Promise<void>((fin) => { const s = tls.connect({ host: "127.0.0.1", port: 9 }); s.on("error", () => fin()); s.on("secureConnect", () => { s.destroy(); fin(); }); }),
    );
    expect(err).toContain(TEXTO_RED_PROHIBIDA);
  });

  it("dns.lookup, dns.resolve4 y dns.promises.lookup fallan con el texto", async () => {
    const lookup = await stderrDe(() => new Promise<void>((fin) => dns.lookup("localhost", () => fin())));
    const resolve = await stderrDe(() => new Promise<void>((fin) => dns.resolve4("localhost", () => fin())));
    const promesa = await stderrDe(() => dns.promises.lookup("localhost"));
    for (const e of [lookup, resolve, promesa]) expect(e).toContain(TEXTO_RED_PROHIBIDA);
  });

  it("un socket de ruta local (IPC, como el de tsx) sí pasa: no es una red", async () => {
    const ruta = path.join(mkdtempSync(path.join(tmpdir(), "inv-historia-ficticia-ipc-")), "s.sock");
    const servidor = net.createServer((c) => c.end("ok"));
    await new Promise<void>((listo) => servidor.listen(ruta, listo));
    const err = await stderrDe(async () => {
      const dato = await new Promise<string>((listo, falla) => {
        const c = net.connect(ruta);
        let t = "";
        c.on("data", (d) => (t += d));
        c.on("end", () => listo(t));
        c.on("error", falla);
      });
      expect(dato).toBe("ok");
    });
    servidor.close();
    expect(err).not.toContain(TEXTO_RED_PROHIBIDA);
  });

  it("el exportador se traga el fallo y lo vuelve un código, pero el texto queda en stderr en cada intento", async () => {
    const k = contadorFalso(0, 160);
    let r: ResultadoHistoria | null = null;
    const err = await stderrDe(async () => {
      r = await exportarHistoria({
        lista: lista("FICTA"), desde: DESDE, hasta: HASTA, ahora: AHORA, buscar: (u, i) => fetch(u, i), esperar: async () => undefined, contador: k.c,
      });
    });
    expect(err.split(TEXTO_RED_PROHIBIDA).length - 1).toBe(3);
    expect(r).toMatchObject({ csv: null, pedidos: 3, fallidas: [{ linea: 1, codigo: "YAHOO_RED" }] });
    expect(err).not.toContain("FICTA");
  });
});

describe("scripts/exportar-historia.ts como proceso (sin red)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "inv-historia-ficticia-"));
  const contador = path.join(dir, "contador.ficticio");
  const hoy = diaIso(fechaEnBogota(new Date()));
  const archivo = (nombre: string, texto: string, modo: number) => {
    const ruta = path.join(dir, nombre);
    writeFileSync(ruta, texto, { mode: 0o600 });
    chmodSync(ruta, modo);
    return ruta;
  };
  /** Corre el script con stdout en un archivo (como `> historia.csv.parcial`) y stderr por un tubo. */
  function correrAArchivo(args: readonly string[], modoSalida: number) {
    const salida = path.join(dir, `salida-${modoSalida.toString(8)}-${args.length}.ficticio`);
    const fd = openSync(salida, "w", 0o600);
    try {
      fchmodSync(fd, modoSalida);
      const r = spawnSync(path.join(RAIZ, "node_modules", ".bin", "tsx"), [path.join("scripts", "exportar-historia.ts"), ...args], {
        cwd: RAIZ, env: ENTORNO_HIJO, encoding: "utf8", stdio: ["ignore", fd, "pipe"], timeout: 20_000,
      });
      return { codigo: r.status, texto: r.stderr, salida };
    } finally {
      closeSync(fd);
    }
  }

  it("sin argumentos sale con 2 y el uso, sin escribir nada en stdout", () => {
    const s = correr("exportar-historia.ts", [], ENTORNO_HIJO);
    expect(s.codigo).toBe(2);
    expect(s.texto).toContain("Uso");
  });

  it("sin --contador sale con 2 y el uso, antes de leer la lista y de pedir nada", () => {
    const lista = archivo("sin-contador.ficticio.txt", "fict-malo\n", 0o600);
    const s = correr("exportar-historia.ts", ["--nemos", lista, "--desde", "2022-01-01"], ENTORNO_HIJO);
    expect(s.codigo).toBe(2);
    expect(s.texto).toContain("--contador");
    expect(s.texto).toContain("Uso");
  });

  it("una lista que no existe: 2 y LISTA_ILEGIBLE, sin pedir nada", () => {
    const s = correr("exportar-historia.ts", ["--nemos", path.join(dir, "no-existe.ficticio.txt"), "--desde", "2022-01-01", "--contador", contador], ENTORNO_HIJO);
    expect(s.codigo).toBe(2);
    expect(s.texto).toContain("LISTA_ILEGIBLE");
  });

  it("una lista con un nemotécnico inválido: 1 y LISTA_INVALIDA, sin repetir el nemotécnico", () => {
    const lista = archivo("mala.ficticio.txt", "fict-malo\n", 0o600);
    const s = correr("exportar-historia.ts", ["--nemos", lista, "--desde", "2022-01-01", "--contador", contador], ENTORNO_HIJO);
    expect(s.codigo).toBe(1);
    expect(s.texto).toContain("LISTA_INVALIDA");
    expect(s.texto).not.toContain("fict-malo");
  });

  it("stdout en un archivo legible por otros (644): 2 y SALIDA_NO_PRIVADA, sin leer la lista, sin repetir la ruta y sin escribir nada", () => {
    const lista = archivo("lista-644.ficticio.txt", "FICTA\n", 0o600);
    const r = correrAArchivo(["--nemos", lista, "--desde", "2022-01-01", "--contador", contador], 0o644);
    expect(r.codigo).toBe(2);
    expect(r.texto).toContain("SALIDA_NO_PRIVADA");
    expect(r.texto).not.toContain("lista-644");
    expect(r.texto).not.toContain(dir);
    expect(readFileSync(r.salida, "utf8")).toBe("");
  });

  it("stdout en un archivo 600 pasa la revisión: llega a la lista (aquí inválida: 1)", () => {
    const lista = archivo("lista-mala-2.ficticio.txt", "fict-malo\n", 0o600);
    const r = correrAArchivo(["--nemos", lista, "--desde", "2022-01-01", "--contador", contador], 0o600);
    expect(r.codigo).toBe(1);
    expect(r.texto).toContain("LISTA_INVALIDA");
  });

  it("una lista legible por otros (644): 2 y LISTA_NO_PRIVADA, sin repetir la ruta ni su contenido", () => {
    const lista = archivo("lista-abierta.ficticio.txt", "FICTSECRETA\n", 0o644);
    const s = correr("exportar-historia.ts", ["--nemos", lista, "--desde", "2022-01-01", "--contador", contador], ENTORNO_HIJO);
    expect(s.codigo).toBe(2);
    expect(s.texto).toContain("LISTA_NO_PRIVADA");
    expect(s.texto).not.toContain("lista-abierta");
    expect(s.texto).not.toContain("FICTSECRETA");
    expect(s.texto).not.toContain(dir);
  });

  it("una lista FICTA válida, --contador válido y stdout 600 sí llega a pedir: el bloqueo del hijo lo corta, sale con 1 y stderr trae RED_PROHIBIDA_EN_PRUEBAS", () => {
    const lista = archivo("lista-pide.ficticio.txt", "FICTA\n", 0o600);
    const propio = path.join(dir, "contador-pide.ficticio");
    const r = correrAArchivo(["--nemos", lista, "--desde", "2022-01-01", "--contador", propio], 0o600);
    expect(r.codigo, r.texto).toBe(1);
    expect(r.texto.split(TEXTO_RED_PROHIBIDA).length - 1, r.texto).toBe(3);
    expect(r.texto).toContain("pedidos a Yahoo: 3");
    expect(r.texto).not.toContain(dir);
    expect(r.texto).not.toContain("FICTA");
    expect(readFileSync(propio, "utf8")).toMatch(new RegExp(`^${hoy} 3`));
    expect(readFileSync(r.salida, "utf8")).toBe("");
  });

  it("un contador del día con la marca CORTE: sale con 7 sin pedir nada (y sin imprimir la lista)", () => {
    const lista = archivo("lista-corte.ficticio.txt", "FICTA\n", 0o600);
    const cortado = archivo("contador-corte.ficticio", `${hoy} CORTE\n`, 0o600);
    const s = correr("exportar-historia.ts", ["--nemos", lista, "--desde", "2022-01-01", "--contador", cortado], ENTORNO_HIJO);
    expect(s.codigo).toBe(7);
    expect(s.texto).toContain("CORTE");
    expect(s.texto).not.toContain("FICTA");
    expect(readFileSync(cortado, "utf8")).toBe(`${hoy} CORTE\n`);
    expect(statSync(cortado).mode & 0o777).toBe(0o600);
  });
});
