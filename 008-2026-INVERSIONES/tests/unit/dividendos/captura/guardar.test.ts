// El camino único de escritura con una base falsa (sin base real): filtra antes lo que la base rechazaría (futuro o de más de 6 años), no pierde los
// demás eventos de una especie si la base rechaza uno (los reintenta de a uno) y cuenta los valores vigentes que difieren de lo que Yahoo publica hoy.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { TOPE_FILAS_POR_ESPECIE, guardarDividendos } from "@/dividendos/captura/guardar";
import type { DividendoYahoo } from "@/dividendos/captura/yahoo-div";

const AHORA = new Date("2027-06-30T17:00:00Z");
const d = (iso: string, valor: string): DividendoYahoo => ({ instante: new Date(iso), valor });
type Fila = { instante: Date; valor: Prisma.Decimal; traidoEn: Date };

function baseFalsa(existentes: Fila[] = [], rechaza: (valor: string) => boolean = () => false) {
  const llamadas: string[][] = [];
  const busquedas: Array<Record<string, unknown>> = [];
  const db = {
    dividendoYahoo: {
      findMany: async (args: Record<string, unknown>) => {
        busquedas.push(args);
        return existentes;
      },
      createMany: async ({ data }: { data: Array<{ valor: Prisma.Decimal }> }) => {
        llamadas.push(data.map((x) => x.valor.toString()));
        if (data.some((x) => rechaza(x.valor.toString()))) throw Object.assign(new Error("dividendo_yahoo: no hay dividendos del futuro"), { code: "P2004" });
        return { count: data.length };
      },
    },
  };
  return { db: db as never, llamadas, busquedas };
}

describe("guardarDividendos · filtra antes lo que la base rechazaría", () => {
  it("un evento del futuro (más de un minuto) o de más de 6 años ni se intenta: se cuenta como fuera de ventana y el resto entra", async () => {
    const { db, llamadas } = baseFalsa();
    const r = await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "10"), d("2027-06-30T17:02:00Z", "11"), d("2020-06-29T14:30:00Z", "12"), d("2027-06-30T17:00:30Z", "13")], AHORA);
    expect(llamadas).toEqual([["10", "13"]]);
    expect(r).toMatchObject({ nuevos: 2, fueraDeVentana: 2, rechazados: 0 });
  });

  it("si todo está fuera de ventana no toca la base", async () => {
    const { db, llamadas } = baseFalsa();
    const r = await guardarDividendos(db, "esp", [d("2030-01-01T00:00:00Z", "10")], AHORA);
    expect(llamadas).toEqual([]);
    expect(r).toMatchObject({ nuevos: 0, fueraDeVentana: 1 });
  });
});

describe("guardarDividendos · el rechazo de la base no pierde los demás eventos de la especie", () => {
  it("si el lote falla por un evento, se reintenta de a uno: entran los buenos y el rechazado se cuenta", async () => {
    const { db, llamadas } = baseFalsa([], (v) => v === "11");
    const r = await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "10"), d("2027-03-11T14:30:00Z", "11"), d("2027-03-12T14:30:00Z", "12")], AHORA);
    expect(llamadas).toEqual([["10", "11", "12"], ["10"], ["11"], ["12"]]);
    expect(r).toMatchObject({ nuevos: 2, rechazados: 1 });
  });

  it("un error que no es un rechazo de dato (permisos, conexión) se propaga", async () => {
    const db = { dividendoYahoo: { findMany: async () => [], createMany: async () => { throw Object.assign(new Error("permission denied for table dividendo_yahoo"), { code: "P2010", meta: { code: "42501" } }); } } };
    await expect(guardarDividendos(db as never, "esp", [d("2027-03-10T14:30:00Z", "10")], AHORA)).rejects.toThrow("permission denied");
  });
});

describe("guardarDividendos · valor vigente distinto del que publica Yahoo hoy", () => {
  const fila = (iso: string, valor: string, traido: string): Fila => ({ instante: new Date(iso), valor: new Prisma.Decimal(valor), traidoEn: new Date(traido) });

  it("Yahoo volvió al valor anterior (A → B → A): la fila A ya existe y no entra, pero la vigente sigue siendo B: se cuenta", async () => {
    const { db } = baseFalsa([fila("2027-03-10T14:30:00Z", "100", "2027-03-11T00:00:00Z"), fila("2027-03-10T14:30:00Z", "120", "2027-04-01T00:00:00Z")]);
    const r = await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "100")], AHORA);
    expect(r.vigentesDistintos).toBe(1);
  });

  it("si Yahoo publica la vigente, o un valor nuevo (que pasa a ser la vigente), no se cuenta", async () => {
    const { db } = baseFalsa([fila("2027-03-10T14:30:00Z", "100", "2027-03-11T00:00:00Z"), fila("2027-03-10T14:30:00Z", "120", "2027-04-01T00:00:00Z")]);
    expect((await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "120")], AHORA)).vigentesDistintos).toBe(0);
    expect((await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "130")], AHORA)).vigentesDistintos).toBe(0);
  });
});

describe("guardarDividendos · la lectura de lo guardado tiene tope (por especie)", () => {
  const fila = (i: number): Fila => ({ instante: new Date(Date.UTC(2023, 0, 1) + i * 86_400_000), valor: new Prisma.Decimal(i + 1), traidoEn: new Date("2027-03-01T00:00:00Z") });

  it("pide a lo sumo TOPE + 1 filas, las más recientes primero", async () => {
    const { db, busquedas } = baseFalsa();
    await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "10")], AHORA);
    expect(TOPE_FILAS_POR_ESPECIE).toBe(2000);
    expect(busquedas[0]).toMatchObject({ take: TOPE_FILAS_POR_ESPECIE + 1, orderBy: { instante: "desc" } });
  });

  it("con el tope justo no hay aviso; con una fila de más, `truncada` y se trabaja con las primeras TOPE", async () => {
    const justo = baseFalsa(Array.from({ length: TOPE_FILAS_POR_ESPECIE }, (_, i) => fila(i)));
    expect((await guardarDividendos(justo.db, "esp", [], AHORA)).truncada).toBe(false);
    const pasado = baseFalsa(Array.from({ length: TOPE_FILAS_POR_ESPECIE + 1 }, (_, i) => fila(i)));
    const r = await guardarDividendos(pasado.db, "esp", [], AHORA);
    expect(r.truncada).toBe(true);
    expect(r.yaNoPublicados).toBe(TOPE_FILAS_POR_ESPECIE);
  });
});

describe("guardarDividendos · corregidos cuenta lo realmente insertado", () => {
  it("si la base rechaza una de dos correcciones, solo la que entró es corregida", async () => {
    const f = (iso: string, valor: string): Fila => ({ instante: new Date(iso), valor: new Prisma.Decimal(valor), traidoEn: new Date("2027-03-11T00:00:00Z") });
    const { db } = baseFalsa([f("2027-03-10T14:30:00Z", "100"), f("2027-03-11T14:30:00Z", "100")], (v) => v === "121");
    const r = await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "120"), d("2027-03-11T14:30:00Z", "121")], AHORA);
    expect(r).toMatchObject({ nuevos: 1, rechazados: 1, corregidos: 1 });
  });
});

// ───────────── El tope de 5 valores distintos por evento (defecto: «DATO_RECHAZADO_BASE» todos los días) ─────────────
// La base (disparador inv_dividendo_yahoo_insercion) rechaza el 6.º valor distinto de un (especie, instante). Yahoo republica cada día toda la serie con otra
// conversión: llega un valor nuevo por evento. `guardarDividendos` usa lo ya leído para NO enviar a la base lo que ésta rechazaría; lo omitido se cuenta
// aparte (`omitidosPorTope`, informativo) y no es un rechazo. Un valor que YA está guardado no es «nuevo»: no se cuenta como omitido y sigue como hoy
// (se envía y el ON CONFLICT lo ignora). El tope de 2.000 filas de la especie se clasifica con su propio contador (`rechazadosPorTopeFilas`).
const MENSAJE_TOPE_EVENTO = "dividendo_yahoo: demasiados valores para el mismo evento (tope 5)";
const MENSAJE_TOPE_FILAS = "dividendo_yahoo: demasiadas filas para la especie (tope 2000)";
const MENSAJE_FUTURO = "dividendo_yahoo: no hay dividendos del futuro";

const E1 = "2027-03-10T14:30:00.000Z"; // eventos de 2027, dentro de la ventana de 5 años de AHORA
const E2 = "2027-03-11T14:30:00.000Z";
const E3 = "2027-03-12T14:30:00.000Z";
type Enviado = readonly [instante: string, valor: string];
const guardada = (instante: string, valor: string): Fila => ({ instante: new Date(instante), valor: new Prisma.Decimal(valor), traidoEn: new Date("2027-03-15T00:00:00Z") });
/** Un evento ya guardado con estos valores (el mismo instante). */
const evento = (instante: string, ...valores: string[]): Fila[] => valores.map((v) => guardada(instante, v));
const nuevo = (instante: string, valor: string): DividendoYahoo => ({ instante: new Date(instante), valor });

/**
 * Cómo llega de verdad el rechazo de un disparador por `createMany` (medido en la base de pruebas): un PrismaClientUnknownRequestError SIN `code` ni `meta`, con el
 * SQLSTATE y el mensaje del disparador DENTRO del texto. Lo que no es de un disparador (una CHECK) trae el SQLSTATE en `meta.code`.
 */
const rechazoDeLaBase = (mensaje: string): Error =>
  mensaje.startsWith("dividendo_yahoo: ")
    ? new Error(`\nInvalid \`prisma.dividendoYahoo.createMany()\` invocation:\n\nError occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "23514", message: "${mensaje}", severity: "ERROR" }) })`)
    : Object.assign(new Error(mensaje), { code: "P2010", meta: { code: "23514" } });

/** Base falsa fiel en lo que importa: `createMany` devuelve solo lo que NO estaba (ON CONFLICT DO NOTHING) y puede rechazar con un mensaje de disparador. */
function baseDeTope(existentes: Fila[] = [], rechaza: (e: Enviado) => string | null = () => null) {
  const enviadas: Enviado[][] = [];
  let lecturas = 0;
  const db = {
    dividendoYahoo: {
      findMany: async () => {
        lecturas += 1;
        return existentes;
      },
      createMany: async ({ data }: { data: Array<{ instante: Date; valor: Prisma.Decimal }> }) => {
        const lote = data.map((x): Enviado => [x.instante.toISOString(), x.valor.toString()]);
        enviadas.push(lote);
        const mensaje = lote.map(rechaza).find((m) => m !== null);
        if (mensaje) throw rechazoDeLaBase(mensaje);
        return { count: data.filter((x) => !existentes.some((f) => f.instante.getTime() === x.instante.getTime() && f.valor.equals(x.valor))).length };
      },
    },
  };
  return { db: db as never, enviadas, lecturas: () => lecturas };
}

describe("guardarDividendos · tope de 5 valores por evento: no se envía lo que la base rechazaría", () => {
  it("un evento lleno (5 guardados) y uno con 4: del lleno no se envía el 6.º; del de 4 sí el nuevo; se cuenta como omitido, no como rechazado", async () => {
    const { db, enviadas } = baseDeTope([...evento(E1, "1", "2", "3", "4", "5"), ...evento(E2, "1", "2", "3", "4")]);
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "6"), nuevo(E2, "5")], AHORA);
    expect(enviadas).toEqual([[[E2, "5"]]]);
    expect(r).toMatchObject({ nuevos: 1, omitidosPorTope: 1, rechazados: 0, rechazadosPorTopeFilas: 0 });
  });

  it("si TODO el lote es de eventos llenos, no toca la base (ni intenta ni reintenta) y todo es omitido", async () => {
    const { db, enviadas } = baseDeTope([...evento(E1, "1", "2", "3", "4", "5"), ...evento(E2, "1", "2", "3", "4", "5")]);
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "6"), nuevo(E2, "7")], AHORA);
    expect(enviadas).toEqual([]);
    expect(r).toMatchObject({ nuevos: 0, omitidosPorTope: 2, rechazados: 0 });
  });

  it("el orden no importa: el evento lleno va PRIMERO (o en medio) y los eventos nuevos o con espacio que van después SÍ entran, en un solo envío", async () => {
    const { db, enviadas } = baseDeTope([...evento(E1, "1", "2", "3", "4", "5"), ...evento(E3, "1")]);
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "6"), nuevo(E2, "10"), nuevo(E1, "7"), nuevo(E3, "11")], AHORA);
    expect(enviadas).toEqual([[[E2, "10"], [E3, "11"]]]);
    expect(r).toMatchObject({ nuevos: 2, omitidosPorTope: 2, rechazados: 0 });
  });

  it("un valor que YA está guardado de un evento lleno no es nuevo: no se cuenta como omitido y sigue como hoy (se envía y la base lo ignora, 0 nuevos)", async () => {
    const { db, enviadas } = baseDeTope(evento(E1, "1", "2", "3", "4", "5"));
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "3")], AHORA);
    expect(enviadas).toEqual([[[E1, "3"]]]);
    expect(r).toMatchObject({ nuevos: 0, omitidosPorTope: 0, rechazados: 0 });
  });

  it("un valor ya guardado cuenta igual aunque venga escrito distinto (100.5 y 100.50 son el mismo Decimal) y junto a un 6.º distinto: solo el 6.º se omite", async () => {
    const { db, enviadas } = baseDeTope(evento(E1, "100.50", "2", "3", "4", "5"));
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "100.5"), nuevo(E1, "6")], AHORA);
    expect(enviadas).toEqual([[[E1, "100.5"]]]);
    expect(r).toMatchObject({ nuevos: 0, omitidosPorTope: 1, rechazados: 0 });
  });

  it("un evento con 3 guardados admite 2 valores nuevos distintos (queda en 5) y no omite nada", async () => {
    const { db, enviadas } = baseDeTope(evento(E1, "1", "2", "3"));
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "4"), nuevo(E1, "5")], AHORA);
    expect(enviadas).toEqual([[[E1, "4"], [E1, "5"]]]);
    expect(r).toMatchObject({ nuevos: 2, omitidosPorTope: 0 });
  });

  it("un evento con 3 guardados y 4 valores nuevos admite los 2 primeros que llegaron y omite los otros 2", async () => {
    const { db, enviadas } = baseDeTope(evento(E1, "1", "2", "3"));
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "4"), nuevo(E1, "5"), nuevo(E1, "6"), nuevo(E1, "7")], AHORA);
    expect(enviadas).toEqual([[[E1, "4"], [E1, "5"]]]);
    expect(r).toMatchObject({ nuevos: 2, omitidosPorTope: 2, rechazados: 0 });
  });

  it("un evento con 4 guardados y 2 valores nuevos admite 1 (el primero en llegar) y omite 1", async () => {
    const { db, enviadas } = baseDeTope(evento(E1, "1", "2", "3", "4"));
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "8"), nuevo(E1, "9")], AHORA);
    expect(enviadas).toEqual([[[E1, "8"]]]);
    expect(r).toMatchObject({ nuevos: 1, omitidosPorTope: 1, rechazados: 0 });
  });

  it("un evento sin nada guardado con 6 valores distintos (un solo INSERT de seis lo rechazaría): entran 5 y se omite 1", async () => {
    const { db, enviadas } = baseDeTope();
    const r = await guardarDividendos(db, "esp", ["1", "2", "3", "4", "5", "6"].map((v) => nuevo(E1, v)), AHORA);
    expect(enviadas).toEqual([[[E1, "1"], [E1, "2"], [E1, "3"], [E1, "4"], [E1, "5"]]]);
    expect(r).toMatchObject({ nuevos: 5, omitidosPorTope: 1, rechazados: 0 });
  });

  it("un evento con 4 valores en la base cuenta aparte de otro instante: el tope es POR evento, no por especie", async () => {
    const { db, enviadas } = baseDeTope([...evento(E1, "1", "2", "3", "4", "5"), ...evento(E2, "1")]);
    const r = await guardarDividendos(db, "esp", [nuevo(E2, "2"), nuevo(E2, "3"), nuevo(E2, "4"), nuevo(E2, "5")], AHORA);
    expect(enviadas).toEqual([[[E2, "2"], [E2, "3"], [E2, "4"], [E2, "5"]]]);
    expect(r).toMatchObject({ nuevos: 4, omitidosPorTope: 0 });
  });
});

describe("guardarDividendos · tope de 5: el reintento de a uno clasifica la causa del rechazo de la base", () => {
  it("la carrera: la base rechaza con el mensaje del tope de 5 aunque la lectura veía espacio → el reintento de a uno lo cuenta como OMITIDO, no como rechazado", async () => {
    const { db, enviadas } = baseDeTope(evento(E1, "1", "2", "3"), ([, v]) => (v === "11" ? MENSAJE_TOPE_EVENTO : null));
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "10"), nuevo(E1, "11")], AHORA);
    expect(enviadas).toEqual([[[E1, "10"], [E1, "11"]], [[E1, "10"]], [[E1, "11"]]]);
    expect(r).toMatchObject({ nuevos: 1, omitidosPorTope: 1, rechazados: 0, rechazadosPorTopeFilas: 0 });
  });

  it("el tope de 2.000 filas de la especie se clasifica con su PROPIO contador (→ TOPE_FILAS_ESPECIE), no como rechazado sin clasificar ni como omitido", async () => {
    const { db } = baseDeTope([], () => MENSAJE_TOPE_FILAS);
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "10"), nuevo(E2, "11")], AHORA);
    expect(r).toMatchObject({ nuevos: 0, rechazadosPorTopeFilas: 2, rechazados: 0, omitidosPorTope: 0 });
  });

  it("otro mensaje de disparador (del futuro) sigue contando como rechazado sin clasificar (→ DATO_RECHAZADO_BASE) y no toca los otros contadores", async () => {
    const { db } = baseDeTope([], ([, v]) => (v === "11" ? MENSAJE_FUTURO : null));
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "10"), nuevo(E2, "11")], AHORA);
    expect(r).toMatchObject({ nuevos: 1, rechazados: 1, omitidosPorTope: 0, rechazadosPorTopeFilas: 0 });
  });

  it("un rechazo por SQLSTATE sin mensaje de disparador (CHECK del valor) tampoco se confunde con un tope: sin clasificar", async () => {
    const { db } = baseDeTope([], ([, v]) => (v === "11" ? 'new row for relation "dividendo_yahoo" violates check constraint "dividendo_yahoo_valor_chk"' : null));
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "10"), nuevo(E2, "11")], AHORA);
    expect(r).toMatchObject({ nuevos: 1, rechazados: 1, omitidosPorTope: 0, rechazadosPorTopeFilas: 0 });
  });

  it("mezcla en un mismo lote: un tope de 5 (carrera), uno de 2.000 filas y uno del futuro se cuentan cada uno en su contador", async () => {
    const mensajes: Record<string, string> = { "20": MENSAJE_TOPE_EVENTO, "21": MENSAJE_TOPE_FILAS, "22": MENSAJE_FUTURO };
    const { db } = baseDeTope([], ([, v]) => mensajes[v] ?? null);
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "19"), nuevo(E1, "20"), nuevo(E2, "21"), nuevo(E3, "22")], AHORA);
    expect(r).toMatchObject({ nuevos: 1, omitidosPorTope: 1, rechazadosPorTopeFilas: 1, rechazados: 1 });
  });

  it("un error que no es un rechazo de dato (permisos) sigue propagándose aunque haya omitidos por tope", async () => {
    const db = { dividendoYahoo: { findMany: async () => evento(E1, "1", "2", "3", "4", "5"), createMany: async () => { throw Object.assign(new Error("permission denied for table dividendo_yahoo"), { code: "P2010", meta: { code: "42501" } }); } } };
    await expect(guardarDividendos(db as never, "esp", [nuevo(E1, "6"), nuevo(E2, "7")], AHORA)).rejects.toThrow("permission denied");
  });
});

describe("guardarDividendos · el filtro previo usa SOLO la lectura que la captura ya hace (sin lecturas extra por evento)", () => {
  it("con varios eventos, llenos y no, la base se lee UNA sola vez (findMany = 1)", async () => {
    const { db, lecturas } = baseDeTope([...evento(E1, "1", "2", "3", "4", "5"), ...evento(E2, "1")]);
    await guardarDividendos(db, "esp", [nuevo(E1, "6"), nuevo(E2, "2"), nuevo(E3, "9")], AHORA);
    expect(lecturas()).toBe(1);
  });
});

// La lectura es ACOTADA (solo los últimos 5 años, a lo sumo TOPE + 1 filas) y la base acepta eventos de hasta 6 años: lo que la lectura no vio, el filtro no
// lo da por lleno ni por no lleno. Lo decide la base, y su rechazo del tope se clasifica por mensaje en el reintento de a uno.
describe("guardarDividendos · el filtro no decide sobre lo que la lectura no vio", () => {
  const relleno = (n: number): Fila[] => Array.from({ length: n }, (_, i) => guardada(new Date(Date.UTC(2023, 0, 1) + i * 86_400_000).toISOString(), String(i + 100)));
  const SEIS = ["1", "2", "3", "4", "5", "6"];

  it("con la lectura truncada (más de 2.000 filas) NO se filtra nada: se envían los 6 valores del evento aunque lo leído lo muestre lleno, y `truncada` sigue en el resultado", async () => {
    const lleno = evento(E1, "1", "2", "3", "4", "5");
    const { db, enviadas } = baseDeTope([...lleno, ...relleno(TOPE_FILAS_POR_ESPECIE + 1 - lleno.length)]);
    const r = await guardarDividendos(db, "esp", SEIS.map((v) => nuevo(E1, v)), AHORA);
    expect(enviadas).toEqual([SEIS.map((v): Enviado => [E1, v])]);
    expect(r).toMatchObject({ truncada: true, omitidosPorTope: 0, nuevos: 1, rechazados: 0 });
  });

  it("con la lectura truncada, si la base rechaza por el tope de 5, el reintento de a uno lo cuenta como omitido (la base decide)", async () => {
    const lleno = evento(E1, "1", "2", "3", "4", "5");
    const { db, enviadas } = baseDeTope([...lleno, ...relleno(TOPE_FILAS_POR_ESPECIE + 1 - lleno.length)], ([, v]) => (v === "6" ? MENSAJE_TOPE_EVENTO : null));
    const r = await guardarDividendos(db, "esp", SEIS.map((v) => nuevo(E1, v)), AHORA);
    expect(enviadas).toEqual([SEIS.map((v): Enviado => [E1, v]), ...SEIS.map((v): Enviado[] => [[E1, v]])]);
    expect(r).toMatchObject({ truncada: true, nuevos: 0, omitidosPorTope: 1, rechazados: 0 });
  });

  it("con la lectura justo en el tope (2.000, sin pasarse) el filtro sí actúa", async () => {
    const lleno = evento(E1, "1", "2", "3", "4", "5");
    const { db, enviadas } = baseDeTope([...lleno, ...relleno(TOPE_FILAS_POR_ESPECIE - lleno.length)]);
    const r = await guardarDividendos(db, "esp", [nuevo(E1, "6")], AHORA);
    expect(enviadas).toEqual([]);
    expect(r).toMatchObject({ truncada: false, omitidosPorTope: 1 });
  });

  it("un evento de 5,5 años (dentro de los 6 que acepta la base, fuera de lo que la lectura cubre) NO se filtra por lo leído: se envía y decide la base", async () => {
    const VIEJO = "2021-12-30T14:30:00.000Z"; // AHORA = 2027-06-30: la ventana leída empieza el 2022-07-07
    const { db, enviadas } = baseDeTope(evento(VIEJO, "1", "2", "3", "4", "5"));
    const r = await guardarDividendos(db, "esp", [nuevo(VIEJO, "6"), nuevo(E2, "7")], AHORA);
    expect(enviadas).toEqual([[[VIEJO, "6"], [E2, "7"]]]);
    expect(r).toMatchObject({ omitidosPorTope: 0, rechazados: 0 });
  });

  it("el evento de 5,5 años que la base rechaza por el tope de 5 se cuenta como omitido en el reintento de a uno, y el reciente entra", async () => {
    const VIEJO = "2021-12-30T14:30:00.000Z";
    const { db } = baseDeTope([], ([i]) => (i === VIEJO ? MENSAJE_TOPE_EVENTO : null));
    const r = await guardarDividendos(db, "esp", [nuevo(VIEJO, "6"), nuevo(E2, "7")], AHORA);
    expect(r).toMatchObject({ nuevos: 1, omitidosPorTope: 1, rechazados: 0 });
  });

  // El límite de lo que la lectura cubre es INCLUSIVO: el inicio de la ventana es hace 5 años + 7 días, calculado con la misma regla que el servicio.
  const inicioDeLaVentana = (ahora: Date): Date => {
    const desde = new Date(ahora.getTime());
    desde.setUTCFullYear(desde.getUTCFullYear() - 5);
    return new Date(desde.getTime() + 7 * 86_400_000);
  };

  it("un evento lleno cuyo instante es EXACTAMENTE el inicio de la ventana leída SÍ está cubierto: su 6.º valor se filtra (omitido, no enviado)", async () => {
    const LIMITE = inicioDeLaVentana(AHORA).toISOString();
    const { db, enviadas } = baseDeTope(evento(LIMITE, "1", "2", "3", "4", "5"));
    const r = await guardarDividendos(db, "esp", [nuevo(LIMITE, "6")], AHORA);
    expect(enviadas).toEqual([]);
    expect(r).toMatchObject({ nuevos: 0, omitidosPorTope: 1, rechazados: 0 });
  });

  it("un evento lleno 1 ms ANTES del inicio de la ventana leída NO está cubierto: el 6.º valor se envía (decide la base)", async () => {
    const ANTES = new Date(inicioDeLaVentana(AHORA).getTime() - 1).toISOString();
    const { db, enviadas } = baseDeTope(evento(ANTES, "1", "2", "3", "4", "5"));
    const r = await guardarDividendos(db, "esp", [nuevo(ANTES, "6")], AHORA);
    expect(enviadas).toEqual([[[ANTES, "6"]]]);
    expect(r).toMatchObject({ omitidosPorTope: 0, rechazados: 0 });
  });
});

// Un reintento de a uno dentro de una transacción ya abortada (el arnés de la prueba de integración envuelve todo en una; el servicio NO usa transacción) lanza
// 25P02. NO es un rechazo de dato: no se cuenta como omitido ni como rechazado ni se pierde en silencio; se propaga y la corrida lo registra como cualquier otro error de la base.
describe("guardarDividendos · un 25P02 en el reintento de a uno se propaga", () => {
  const ERROR_25P02 = new Error(
    '\nInvalid `prisma.dividendoYahoo.createMany()` invocation:\n\nError occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "25P02", message: "current transaction is aborted, commands ignored until end of transaction block", severity: "ERROR" }) })',
  );

  it("el lote falla por el tope de 5 → el primero de a uno es omitido; el siguiente lanza 25P02 → la promesa RECHAZA con ese mismo error", async () => {
    const llamadas: string[][] = [];
    const db = {
      dividendoYahoo: {
        findMany: async () => [],
        createMany: async ({ data }: { data: Array<{ valor: Prisma.Decimal }> }) => {
          llamadas.push(data.map((x) => x.valor.toString()));
          if (llamadas.length === 1) throw rechazoDeLaBase(MENSAJE_TOPE_EVENTO);
          if (llamadas.length === 2) throw rechazoDeLaBase(MENSAJE_TOPE_EVENTO);
          throw ERROR_25P02;
        },
      },
    };
    await expect(guardarDividendos(db as never, "esp", [nuevo(E1, "10"), nuevo(E2, "11")], AHORA)).rejects.toBe(ERROR_25P02);
    expect(llamadas).toEqual([["10", "11"], ["10"], ["11"]]);
  });
});
