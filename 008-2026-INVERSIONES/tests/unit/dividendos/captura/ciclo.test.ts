// La captura diaria de dividendos (src/dividendos/captura/ciclo.ts), sin base ni red: Yahoo falso de respuestas fijas e inventadas, las especies y
// el guardado inyectados, el estado del día en memoria. Especies `FICTICIA`, valores inventados, fechas de 2027.
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { CODIGO_TOPE_FILAS, CODIGO_TOPE_VALORES_EVENTO, correrCapturaDividendos, type OpcionesCaptura } from "@/dividendos/captura/ciclo";
import type { EstadoDia, EstadoDividendos } from "@/dividendos/captura/estado";
import { causaDelRechazo, MENSAJE_TOPE_FILAS_ESPECIE, MENSAJE_TOPE_VALORES_EVENTO } from "@/dividendos/captura/rechazo";
import type { ResultadoGuardado } from "@/dividendos/captura/guardar";
import { reporteCaptura } from "@/dividendos/captura/reporte";
import type { DividendoYahoo } from "@/dividendos/captura/yahoo-div";
import type { Buscar } from "@/precios/yahoo";

const cot = (texto: string): number => new Date(`${texto.replace(" ", "T")}:00-05:00`).getTime();
// Un viernes ficticio de 2027, 18:00 en Colombia: la hora de la corrida del servicio.
const AHORA = new Date(cot("2027-02-12 18:00"));
const DIA = "2027-02-12";
const DB = {} as PrismaClient;

const evento = (texto: string, valor: unknown) => [String(cot(texto) / 1000), { amount: valor, date: cot(texto) / 1000 }] as const;
const respuesta = (...eventos: ReadonlyArray<readonly [string, unknown]>) => ({
  chart: { result: [{ meta: { currency: "COP" }, events: { dividends: Object.fromEntries(eventos) } }], error: null },
});
const BUENA = respuesta(evento("2027-01-11 09:30", 100), evento("2026-12-10 09:30", 90));

const especies = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `esp-${String(i).padStart(2, "0")}`, nemotecnico: `FICT${String(i).padStart(2, "0")}` }));

function estadoEnMemoria(inicial: Partial<EstadoDia> = {}): EstadoDividendos & { guardados: Array<[string, EstadoDia]> } {
  // Como el archivo real: el estado es de UN día; para otro día, no hay dato.
  let guardado: { dia: string; estado: EstadoDia } = { dia: DIA, estado: { peticiones: inicial.peticiones ?? 0, hecho: inicial.hecho ?? false } };
  const guardados: Array<[string, EstadoDia]> = [];
  return {
    guardados,
    leer: async (dia) => (dia === guardado.dia ? guardado.estado : { peticiones: 0, hecho: false }),
    guardar: async (dia, e) => {
      guardados.push([dia, e]);
      guardado = { dia, estado: e };
    },
  };
}

function armar(extra: Partial<OpcionesCaptura> & { respuestas?: (url: string) => Response | Promise<Response>; n?: number } = {}) {
  const urls: string[] = [];
  const esperas: number[] = [];
  const guardadas: Array<{ id: string; dividendos: readonly DividendoYahoo[] }> = [];
  const buscar: Buscar = async (url) => {
    urls.push(url);
    return extra.respuestas ? extra.respuestas(url) : new Response(JSON.stringify(BUENA));
  };
  const opciones: OpcionesCaptura = {
    buscar,
    ahora: AHORA,
    urlYahoo: "https://query1.finance.yahoo.com",
    pausaMs: 500,
    dormir: async (ms) => void esperas.push(ms),
    especies: async () => especies(extra.n ?? 2),
    simbolo: async (e) => `${e.nemotecnico}.CL`,
    guardar: async (id, dividendos): Promise<ResultadoGuardado> => {
      guardadas.push({ id, dividendos });
      return { nuevos: dividendos.length, corregidos: 0, yaNoPublicados: 0, fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false };
    },
    ...extra,
  };
  delete (opciones as { respuestas?: unknown }).respuestas;
  delete (opciones as { n?: unknown }).n;
  return { opciones, urls, esperas, guardadas };
}

describe("correrCapturaDividendos · la corrida", () => {
  it("pide 5 años de eventos por especie, una tras otra con pausa entre pedidos, guarda cada respuesta y sale con 0", async () => {
    const t = armar({ estado: estadoEnMemoria() });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(t.urls).toEqual([
      "https://query1.finance.yahoo.com/v8/finance/chart/FICT00.CL?interval=1d&range=5y&events=div",
      "https://query1.finance.yahoo.com/v8/finance/chart/FICT01.CL?interval=1d&range=5y&events=div",
    ]);
    expect(t.esperas).toEqual([500]); // entre la primera y la segunda, no antes de la primera
    expect(t.guardadas.map((g) => [g.id, g.dividendos.length])).toEqual([["esp-00", 2], ["esp-01", 2]]);
    expect(r).toMatchObject({ codigo: 0, yaHecho: false, especies: 2, peticiones: 2, nuevos: 4, corregidos: 0, yaNoPublicados: 0, descartados: 0, sinDividendos: 0, fallidas: [], avisos: [] });
  });

  it("suma los corregidos y los ya no publicados que devuelve el guardado, y cuenta los eventos descartados por el parser (sin valores)", async () => {
    const malo = respuesta(evento("2027-01-11 09:30", 100), evento("2027-01-12 09:30", -5), evento("2027-01-13 09:30", "x"));
    const t = armar({ respuestas: () => new Response(JSON.stringify(malo)), guardar: async () => ({ nuevos: 1, corregidos: 1, yaNoPublicados: 2, fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false }) });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(r).toMatchObject({ nuevos: 2, corregidos: 2, yaNoPublicados: 4, descartados: 4, codigo: 0 });
  });

  it("una especie sin dividendos en el período ({}) cuenta como sin dividendos, no como falla; el guardado recibe la lista vacía para contar lo que Yahoo ya no publica", async () => {
    const t = armar({ respuestas: () => new Response(JSON.stringify(respuesta())), n: 1, guardar: async () => ({ nuevos: 0, corregidos: 0, yaNoPublicados: 3, fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false }) });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(r).toMatchObject({ codigo: 0, sinDividendos: 1, nuevos: 0, yaNoPublicados: 3, fallidas: [] });
  });

  it("sin especies no pide nada y sale con 0", async () => {
    const t = armar({ n: 0, estado: estadoEnMemoria() });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(r).toMatchObject({ codigo: 0, especies: 0, peticiones: 0 });
    expect(t.urls).toEqual([]);
  });

  it("el símbolo y la URL salen de la configuración: una URL fuera de la lista blanca no llega a la red (todas fallan con DIVIDENDOS_URL_INVALIDA)", async () => {
    const t = armar({ urlYahoo: "https://yahoo.ficticio.invalid" });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(t.urls).toEqual([]);
    expect(r.fallidas.map((f) => f.codigo)).toEqual(["DIVIDENDOS_URL_INVALIDA", "DIVIDENDOS_URL_INVALIDA"]);
    expect(r.codigo).toBe(3);
  });
});

describe("correrCapturaDividendos · ronda de arreglos", () => {
  it("una respuesta sin `events` (especie sin dividendos en 5 años) no es falla: cuenta como sin dividendos y sale con 0", async () => {
    const sinEvents = { chart: { result: [{ meta: { currency: "COP" } }], error: null } };
    const r = await correrCapturaDividendos(DB, armar({ n: 2, respuestas: () => new Response(JSON.stringify(sinEvents)) }).opciones);
    expect(r).toMatchObject({ codigo: 0, sinDividendos: 2, fallidas: [] });
  });

  it("una falta de GRANT que nombra la tabla NO es un dato rechazado: se propaga", async () => {
    const permisos = Object.assign(new Error("permission denied for table dividendo_yahoo"), { code: "P2010", meta: { code: "42501" } });
    const t = armar({ guardar: async () => { throw permisos; } });
    await expect(correrCapturaDividendos(DB, t.opciones)).rejects.toThrow("permission denied");
  });

  it("el rechazo identificado por su prefijo o por el SQLSTATE sí va a fallidas", async () => {
    for (const error of [new Error("dividendo_yahoo: no hay dividendos del futuro"), Object.assign(new Error("fallo"), { code: "P2010", meta: { code: "23514" } })]) {
      const r = await correrCapturaDividendos(DB, armar({ n: 1, guardar: async () => { throw error; } }).opciones);
      expect(r.fallidas).toEqual([{ instrumentoId: "esp-00", codigo: "DATO_RECHAZADO_BASE" }]);
    }
  });

  it("si el guardado rechazó eventos uno por uno, la especie queda en fallidas pero lo guardado cuenta; lo fuera de ventana suma a los descartados", async () => {
    const r = await correrCapturaDividendos(DB, armar({ n: 1, guardar: async () => ({ nuevos: 2, corregidos: 0, yaNoPublicados: 0, fueraDeVentana: 3, rechazados: 1, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false }) }).opciones);
    expect(r).toMatchObject({ codigo: 3, nuevos: 2, descartados: 3 + 0, fallidas: [{ instrumentoId: "esp-00", codigo: "DATO_RECHAZADO_BASE" }] });
  });

  it("avisa, sin nombres, cuántas especies pasaron el tope de filas guardadas (2.000)", async () => {
    const g = (trunca: (id: string) => boolean) => async (id: string) => ({ nuevos: 0, corregidos: 0, yaNoPublicados: 0, fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: trunca(id) });
    const r = await correrCapturaDividendos(DB, armar({ n: 3, guardar: g((id) => id !== "esp-00") }).opciones);
    expect(r.avisos).toEqual(["2 especies pasaron el tope de filas guardadas (2000): lo de «ya no publicados» y «vigentes distintos» puede estar incompleto"]);
    const una = await correrCapturaDividendos(DB, armar({ n: 2, guardar: g((id) => id === "esp-01") }).opciones);
    expect(una.avisos[0]).toMatch(/^1 especie pasó el tope/);
  });

  it("cuenta las especies cuyo valor vigente difiere del de Yahoo", async () => {
    const r = await correrCapturaDividendos(DB, armar({ n: 3, guardar: async (id) => ({ nuevos: 0, corregidos: 0, yaNoPublicados: 0, fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: id === "esp-01" ? 2 : 0, truncada: false }) }).opciones);
    expect(r.vigentesDistintos).toBe(1);
  });
});

describe("correrCapturaDividendos · un fallo inesperado no pierde la cuenta del día", () => {
  it("si el símbolo lanza en la segunda especie, la corrida se propaga pero el estado guarda la petición ya hecha (cuenta para el tope de 60)", async () => {
    const estado = estadoEnMemoria();
    let llamadas = 0;
    const t = armar({ n: 3, estado, simbolo: async (e) => { llamadas += 1; if (llamadas === 2) throw new Error("boom del símbolo"); return `${e.nemotecnico}.CL`; } });
    await expect(correrCapturaDividendos(DB, t.opciones)).rejects.toThrow("boom del símbolo");
    expect(estado.guardados).toEqual([[DIA, { peticiones: 1, hecho: false }]]);
  });

  it("si lanza en la primera, no hubo peticiones y no se guarda estado", async () => {
    const estado = estadoEnMemoria();
    await expect(correrCapturaDividendos(DB, armar({ estado, simbolo: async () => { throw new Error("boom"); } }).opciones)).rejects.toThrow("boom");
    expect(estado.guardados).toEqual([]);
  });
});

describe("correrCapturaDividendos · fallas", () => {
  it("una especie que falla (404, formato, sin eventos) va a fallidas con su código y el id interno, y las demás siguen; sale con 3", async () => {
    let i = 0;
    const t = armar({ n: 3, respuestas: () => (++i === 2 ? new Response("{}", { status: 404 }) : new Response(JSON.stringify(BUENA))) });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(r.codigo).toBe(3);
    expect(r.fallidas).toEqual([{ instrumentoId: "esp-01", codigo: "YAHOO_HTTP_404" }]);
    expect(t.guardadas.map((g) => g.id)).toEqual(["esp-00", "esp-02"]);
  });

  it.each([["YAHOO_HTTP_429", 429], ["YAHOO_HTTP_403", 403], ["YAHOO_HTTP_401", 401]])("un %s corta la corrida en esa petición, sin reintentos ni pedir las demás: sale con 7", async (codigo, estado) => {
    const t = armar({ n: 5, respuestas: () => new Response("{}", { status: estado }), estado: estadoEnMemoria() });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(t.urls).toHaveLength(1);
    expect(r).toMatchObject({ codigo: 7, peticiones: 1, fallidas: [] });
    expect(codigo).toMatch(/^YAHOO_HTTP_/);
  });

  it("tras un bloqueo la cuenta del día se guarda (la petición cuenta) pero la corrida NO queda hecha", async () => {
    const estado = estadoEnMemoria({ peticiones: 4 });
    const t = armar({ respuestas: () => new Response("{}", { status: 429 }), estado });
    await correrCapturaDividendos(DB, t.opciones);
    expect(estado.guardados).toEqual([[DIA, { peticiones: 5, hecho: false }]]);
  });

  it("un error de la base que no es un rechazo se propaga (el CLI sale con 1), pero la cuenta del día se guarda", async () => {
    const estado = estadoEnMemoria();
    const t = armar({ estado, guardar: async () => { throw new Error("conexión caída"); } });
    await expect(correrCapturaDividendos(DB, t.opciones)).rejects.toThrow("conexión caída");
    expect(estado.guardados).toEqual([[DIA, { peticiones: 1, hecho: false }]]);
  });

  it("un rechazo de la base (CHECK o disparador de dividendo_yahoo) a UNA especie va a fallidas sin valores, y las demás siguen", async () => {
    let i = 0;
    const t = armar({
      n: 2,
      guardar: async (id, dividendos) => {
        if (++i === 1) throw Object.assign(new Error("new row for relation \"dividendo_yahoo\" violates check constraint \"dividendo_yahoo_valor_chk\" 12345"), { code: "P2004" });
        return { nuevos: dividendos.length, corregidos: 0, yaNoPublicados: 0, fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false };
      },
    });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(r.fallidas).toEqual([{ instrumentoId: "esp-00", codigo: "DATO_RECHAZADO_BASE" }]);
    expect(r).toMatchObject({ codigo: 3, nuevos: 2 });
    expect(JSON.stringify(r)).not.toContain("12345");
  });

  it("si no se puede guardar el estado del día, el resultado no se tapa: queda un aviso", async () => {
    const estado: EstadoDividendos = { leer: async () => ({ peticiones: 0, hecho: false }), guardar: async () => { throw new Error("disco lleno"); } };
    const r = await correrCapturaDividendos(DB, armar({ estado }).opciones);
    expect(r.codigo).toBe(0);
    expect(r.avisos.join(" ")).toMatch(/no se pudo guardar el estado del día/);
  });
});

describe("correrCapturaDividendos · una vez por día (dividendos-dia)", () => {
  it("una corrida buena deja el día hecho con sus peticiones; la segunda del mismo día sale con 0 «ya hecho» sin pedir nada", async () => {
    const estado = estadoEnMemoria();
    const primera = armar({ estado });
    expect((await correrCapturaDividendos(DB, primera.opciones)).codigo).toBe(0);
    expect(estado.guardados).toEqual([[DIA, { peticiones: 2, hecho: true }]]);
    const segunda = armar({ estado });
    const r = await correrCapturaDividendos(DB, segunda.opciones);
    expect(r).toMatchObject({ codigo: 0, yaHecho: true, peticiones: 0, especies: 0 });
    expect(segunda.urls).toEqual([]);
  });

  it("una corrida con una especie fallida (3) también deja el día hecho: se pidió; la del día siguiente la intenta otra vez", async () => {
    const estado = estadoEnMemoria();
    await correrCapturaDividendos(DB, armar({ estado, respuestas: () => new Response("{}", { status: 404 }) }).opciones);
    expect(estado.guardados.at(-1)).toEqual([DIA, { peticiones: 2, hecho: true }]);
  });

  it("el día es el de Colombia: a las 23:30 COT sigue siendo el mismo día; a las 00:30 del siguiente, otro", async () => {
    const estado = estadoEnMemoria();
    await correrCapturaDividendos(DB, armar({ estado, ahora: new Date(cot("2027-02-12 23:30")) }).opciones);
    expect(estado.guardados.at(-1)![0]).toBe("2027-02-12");
    const otro = armar({ estado, ahora: new Date(cot("2027-02-13 00:30")) });
    const r = await correrCapturaDividendos(DB, otro.opciones);
    expect(estado.guardados.at(-1)![0]).toBe("2027-02-13");
    expect(r.yaHecho).toBe(false);
  });

  it("sin estado (sin carpeta de huella, como en el Mac) no hay guarda ni tope diario: corre siempre", async () => {
    const a = await correrCapturaDividendos(DB, armar().opciones);
    const b = await correrCapturaDividendos(DB, armar().opciones);
    expect([a.codigo, b.codigo, a.yaHecho, b.yaHecho]).toEqual([0, 0, false, false]);
  });
});

describe("correrCapturaDividendos · topes", () => {
  it("a lo sumo 20 especies por corrida, con un aviso que dice cuántas de cuántas (sin nemotécnicos)", async () => {
    const t = armar({ n: 25 });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(t.urls).toHaveLength(20);
    expect(r).toMatchObject({ especies: 20, peticiones: 20 });
    expect(r.avisos).toEqual(["tope de especies por corrida (20): esta corrida pide 20 de 25 especies"]);
  });

  it("con más especies que el tope, cada día empieza donde terminó el anterior (rotación por día): en dos días seguidos se cubren las 25", async () => {
    const dia = async (ahora: string) => {
      const t = armar({ n: 25, ahora: new Date(cot(ahora)), pausaMs: 0 });
      await correrCapturaDividendos(DB, t.opciones);
      return t.guardadas.map((g) => g.id);
    };
    const dia1 = await dia("2027-02-12 18:00");
    const dia2 = await dia("2027-02-13 18:00");
    expect(dia1).toHaveLength(20);
    expect(dia2).toHaveLength(20);
    expect(dia2[0]).not.toBe(dia1[0]);
    expect(new Set([...dia1, ...dia2]).size).toBe(25);
  });

  it("con las especies dentro del cupo no se rotan: siempre en el mismo orden (el de la lista)", async () => {
    for (const ahora of ["2027-02-12 18:00", "2027-02-13 18:00", "2027-02-14 18:00"]) {
      const t = armar({ n: 3, ahora: new Date(cot(ahora)), pausaMs: 0 });
      await correrCapturaDividendos(DB, t.opciones);
      expect(t.guardadas.map((g) => g.id)).toEqual(["esp-00", "esp-01", "esp-02"]);
    }
  });

  it("60 peticiones por día: con 45 usadas solo quedan 15, y lo dice el aviso", async () => {
    const t = armar({ n: 20, estado: estadoEnMemoria({ peticiones: 45 }) });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(t.urls).toHaveLength(15);
    expect(r.avisos).toEqual(["tope de peticiones por día (60): esta corrida pide 15 de 20 especies"]);
  });

  it("con el tope del día alcanzado no pide nada y sale con 5; un contador ilegible (infinito) también", async () => {
    for (const peticiones of [60, 61, Number.POSITIVE_INFINITY]) {
      const t = armar({ estado: estadoEnMemoria({ peticiones }) });
      const r = await correrCapturaDividendos(DB, t.opciones);
      expect(r).toMatchObject({ codigo: 5, peticiones: 0 });
      expect(r.avisos).toEqual(["tope de peticiones por día (60) alcanzado: hoy no se piden más dividendos"]);
      expect(t.urls).toEqual([]);
    }
  });

  it("una corrida que termina en 5 no queda hecha", async () => {
    const estado = estadoEnMemoria({ peticiones: 60 });
    await correrCapturaDividendos(DB, armar({ estado }).opciones);
    expect(estado.guardados).toEqual([]);
  });

  it("la pausa va solo ENTRE pedidos y con pausa 0 no se espera", async () => {
    const t = armar({ n: 3, pausaMs: 0 });
    await correrCapturaDividendos(DB, t.opciones);
    expect(t.esperas).toEqual([]);
  });
});

// ───────────── El tope de 5 valores por evento y la causa de un rechazo de dato (defecto: AVISO todos los días con DATO_RECHAZADO_BASE) ─────────────
// Omitir por tope NO es una falla: la corrida sale con 0, no deja especie en `fallidas`, no pone avisos (el vigía no se entera) y el día queda hecho. Se
// suma UNA vez por corrida (`omitidosPorTope`) y por especie con omitidos > 0 (`omitidosPorEspecie`: id interno y conteo, sin valores ni nemotécnico).
// La causa de un rechazo de dato ya no se pierde: TOPE_FILAS_ESPECIE (sigue en AVISO, es una anomalía) y DATO_RECHAZADO_BASE para lo no clasificado.
const guardado = (parcial: Partial<ResultadoGuardado> = {}): ResultadoGuardado => ({
  nuevos: 0, corregidos: 0, yaNoPublicados: 0, fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false, ...parcial,
});
const porEspecie = (resultados: Record<string, Partial<ResultadoGuardado>>) => async (id: string): Promise<ResultadoGuardado> => guardado(resultados[id]);

describe("correrCapturaDividendos · omitidos por el tope de 5 valores por evento", () => {
  it("una corrida con omitidos sale con 0 (no 3), sin fallidas ni avisos, deja el día hecho, y suma los omitidos UNA vez (por especie solo las de omitidos > 0)", async () => {
    const estado = estadoEnMemoria();
    const t = armar({ n: 3, estado, guardar: porEspecie({ "esp-01": { nuevos: 1, omitidosPorTope: 2 }, "esp-02": { omitidosPorTope: 1 } }) });
    const r = await correrCapturaDividendos(DB, t.opciones);
    expect(r).toMatchObject({ codigo: 0, nuevos: 1, fallidas: [], avisos: [], omitidosPorTope: 3 });
    expect(r.omitidosPorEspecie).toEqual([{ instrumentoId: "esp-01", omitidos: 2 }, { instrumentoId: "esp-02", omitidos: 1 }]);
    expect(estado.guardados).toEqual([[DIA, { peticiones: 3, hecho: true }]]);
  });

  it("sin omitidos, el total es 0 y no hay filas por especie", async () => {
    const r = await correrCapturaDividendos(DB, armar({ n: 2, guardar: porEspecie({}) }).opciones);
    expect(r).toMatchObject({ codigo: 0, omitidosPorTope: 0, omitidosPorEspecie: [] });
  });

  it("un rechazo no clasificado sigue saliendo con 3 y DATO_RECHAZADO_BASE aunque la misma especie tenga omitidos; los omitidos se cuentan igual", async () => {
    const r = await correrCapturaDividendos(DB, armar({ n: 1, guardar: porEspecie({ "esp-00": { nuevos: 1, rechazados: 1, omitidosPorTope: 2 } }) }).opciones);
    expect(r).toMatchObject({ codigo: 3, nuevos: 1, omitidosPorTope: 2, fallidas: [{ instrumentoId: "esp-00", codigo: "DATO_RECHAZADO_BASE" }] });
  });

  it("el rechazo por el tope de 2.000 filas de la especie sale con 3 y su PROPIO código TOPE_FILAS_ESPECIE (no DATO_RECHAZADO_BASE)", async () => {
    const r = await correrCapturaDividendos(DB, armar({ n: 2, guardar: porEspecie({ "esp-01": { rechazadosPorTopeFilas: 2 } }) }).opciones);
    expect(r.codigo).toBe(3);
    expect(r.fallidas).toEqual([{ instrumentoId: "esp-01", codigo: "TOPE_FILAS_ESPECIE" }]);
  });

  it("si la especie tiene las dos causas (tope de filas y sin clasificar), quedan los dos códigos, cada uno una vez", async () => {
    const r = await correrCapturaDividendos(DB, armar({ n: 1, guardar: porEspecie({ "esp-00": { rechazados: 3, rechazadosPorTopeFilas: 2 } }) }).opciones);
    expect([...r.fallidas].sort((a, b) => a.codigo.localeCompare(b.codigo))).toEqual([
      { instrumentoId: "esp-00", codigo: "DATO_RECHAZADO_BASE" },
      { instrumentoId: "esp-00", codigo: "TOPE_FILAS_ESPECIE" },
    ]);
  });

  it("un rechazo que el guardado propaga con el mensaje del tope de 2.000 filas también se clasifica TOPE_FILAS_ESPECIE (la causa no se pierde); con otro mensaje de disparador, DATO_RECHAZADO_BASE", async () => {
    const lanza = (mensaje: string) => armar({ n: 1, guardar: async () => { throw new Error(`Invalid createMany invocation: ${mensaje}`); } });
    const filas = await correrCapturaDividendos(DB, lanza("dividendo_yahoo: demasiadas filas para la especie (tope 2000)").opciones);
    expect(filas.fallidas).toEqual([{ instrumentoId: "esp-00", codigo: "TOPE_FILAS_ESPECIE" }]);
    const futuro = await correrCapturaDividendos(DB, lanza("dividendo_yahoo: no hay dividendos del futuro").opciones);
    expect(futuro.fallidas).toEqual([{ instrumentoId: "esp-00", codigo: "DATO_RECHAZADO_BASE" }]);
  });
});

describe("correrCapturaDividendos + reporteCaptura · lo que se imprime con omitidos (sin valores ni nemotécnicos)", () => {
  it("la corrida con omitidos imprime el total UNA vez y UNA línea por especie con omitidos > 0 (id interno y conteo), sale con 0, y no trae valores, nemotécnicos ni fechas", async () => {
    const t = armar({ n: 3, guardar: porEspecie({ "esp-01": { nuevos: 1, omitidosPorTope: 2 }, "esp-02": { omitidosPorTope: 1 } }) });
    const reporte = reporteCaptura(await correrCapturaDividendos(DB, t.opciones));
    expect(reporte.codigoSalida).toBe(0);
    expect(reporte.lineas.filter((l) => /omitidos por tope/.test(l))).toEqual(["3 valores omitidos por tope."]);
    expect(reporte.lineas.filter((l) => /^Especie /.test(l))).toEqual(["Especie esp-01: 2 omitidos (TOPE_VALORES_EVENTO).", "Especie esp-02: 1 omitido (TOPE_VALORES_EVENTO)."]);
    const texto = reporte.lineas.join("\n");
    expect(texto).not.toMatch(/FICT/); // el nemotécnico
    expect(texto).not.toMatch(/\b(100|90)\b/); // los valores de la respuesta de Yahoo (BUENA)
    expect(texto).not.toMatch(/2027|2026/); // las fechas de los eventos
    expect(texto).not.toMatch(/Aviso|Falló/);
  });

  it("el rechazo por tope de filas se imprime con su código y el id interno de la especie, y la salida es 3", async () => {
    const reporte = reporteCaptura(await correrCapturaDividendos(DB, armar({ n: 1, guardar: porEspecie({ "esp-00": { rechazadosPorTopeFilas: 1 } }) }).opciones));
    expect(reporte.codigoSalida).toBe(3);
    expect(reporte.lineas).toContain("Falló la especie esp-00: TOPE_FILAS_ESPECIE.");
    expect(reporte.lineas.join("\n")).not.toMatch(/FICT|DATO_RECHAZADO_BASE/);
  });
});

describe("correrCapturaDividendos · un 25P02 que propaga el guardado NO es un rechazo de dato", () => {
  // Hoy `ciclo.ts` no pone en `fallidas` ningún error de la base que no sea un rechazo de dato: lo propaga después de guardar el estado del día (el CLI sale con 1, no con 3).
  // Un 25P02 («current transaction is aborted…») cae ahí: no se disfraza de DATO_RECHAZADO_BASE ni de TOPE_FILAS_ESPECIE, y no se pierde.
  const error25P02 = new Error('Invalid `prisma.dividendoYahoo.createMany()` invocation: PostgresError { code: "25P02", message: "current transaction is aborted, commands ignored until end of transaction block" }');

  it("se propaga tal cual, la petición cuenta y el día NO queda hecho; las especies siguientes no se piden", async () => {
    const estado = estadoEnMemoria();
    const t = armar({ n: 3, estado, guardar: async (id) => { if (id === "esp-01") throw error25P02; return guardado({ nuevos: 1 }); } });
    await expect(correrCapturaDividendos(DB, t.opciones)).rejects.toBe(error25P02);
    expect(estado.guardados).toEqual([[DIA, { peticiones: 2, hecho: false }]]);
    expect(t.urls).toHaveLength(2);
  });
});

// Los códigos de causa viven en dos módulos (el tipo `CausaDelRechazo` de rechazo.ts y las constantes de ciclo.ts, que usa el reporte): esta prueba los ata.
describe("los códigos de causa del rechazo coinciden entre rechazo.ts y ciclo.ts", () => {
  it("la causa que clasifica rechazo.ts por el mensaje del disparador es el mismo literal que exporta ciclo.ts", () => {
    expect(causaDelRechazo(new Error(MENSAJE_TOPE_VALORES_EVENTO))).toBe(CODIGO_TOPE_VALORES_EVENTO);
    expect(causaDelRechazo(new Error(MENSAJE_TOPE_FILAS_ESPECIE))).toBe(CODIGO_TOPE_FILAS);
  });
});
