// E3b (b) · B1 · el LECTOR AMPLIADO de la señal 8 (`leerEntradasDeEscenarios`), SIN base: un tx falso captura lo que le pide a la base y aplica los filtros como la base.
// Fija (rojo primero): (1) el `where` de los cierres es el del lector de las señales 6 y 8 (`leerCierresDeSenales`, contrato de E2') en todo salvo la especie y la fecha; (2) la ventana es la del motor
// (`inicioDeLaHistoria`: 10 años, bordes de 9 y de 11 años); (3) el lector SOLO toca precio_cierre, evento_corporativo y calendario_bvc: dividendos, decretos, órdenes, lotes y fondos van vacíos y ni se consultan;
// (4) lo que devuelve: USD, otra fuente, reemplazada y posterior a hoy quedan fuera. Datos FICTICIOS.
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { FUENTE } from "@/precios/guardar";
import { inicioDeLaHistoria, ANIOS_HISTORIA_MAX } from "@/proyecciones/metodo";
import { leerCierresDeSenales } from "@/operar/senales-servidor/leer-historia";
import { leerEntradasDeEscenarios } from "@/operar/senales-servidor/leer-escenarios";

const ID = "inst-ficticio-1";
const DESTINO = "inst-ficticio-destino";
const OTRO = "inst-ficticio-otro";
const HOY = new Date("2027-06-15T00:00:00.000Z");
const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date): string => d.toISOString().slice(0, 10);

interface FilaCierre { readonly instrumentoId: string; readonly fecha: Date; readonly precio: Prisma.Decimal; readonly moneda: "COP" | "USD"; readonly fuente: string; readonly reemplazadoEn: Date | null }
interface FilaEscision { readonly origenId: string; readonly destinoId: string; readonly fecha: Date; readonly razon: Prisma.Decimal | null }
type Generico = Record<string, unknown>;
interface Args { readonly where?: Generico; readonly select?: unknown; readonly orderBy?: unknown; readonly take?: number }

const cierre = (instrumentoId: string, f: string, precio: number, extra: Partial<FilaCierre> = {}): FilaCierre =>
  ({ instrumentoId, fecha: dia(f), precio: new Prisma.Decimal(precio), moneda: "COP", fuente: FUENTE, reemplazadoEn: null, ...extra });
const comoLista = (o: unknown): readonly Generico[] => (Array.isArray(o) ? o : [o]) as readonly Generico[];

function filtrarPorFecha<T extends { readonly fecha: Date }>(filas: readonly T[], f: { readonly gte?: Date; readonly gt?: Date; readonly lte?: Date } | undefined): T[] {
  return filas.filter((x) => (f?.gte === undefined || x.fecha >= f.gte) && (f?.gt === undefined || x.fecha > f.gt) && (f?.lte === undefined || x.fecha <= f.lte));
}

interface Datos { readonly cierres?: readonly FilaCierre[]; readonly escisiones?: readonly FilaEscision[]; readonly noHabiles?: readonly Date[] }

/** Un tx falso: SOLO precioCierre, eventoCorporativo y calendarioBvc (`findMany`); cualquier otra tabla lanza. Aplica los filtros que conoce, como la base. */
function txFalso(datos: Datos = {}) {
  const cierres: Args[] = [];
  const eventos: Args[] = [];
  const calendario: Args[] = [];
  const precioCierre = {
    findMany: vi.fn(async (args: Args) => {
      cierres.push(args);
      const w = args.where ?? {};
      const ids = typeof w["instrumentoId"] === "string" ? [w["instrumentoId"]] : ((w["instrumentoId"] as { in?: string[] } | undefined)?.in ?? []);
      const dentro = (datos.cierres ?? []).filter((x) =>
        ids.includes(x.instrumentoId) && (w["fuente"] === undefined || x.fuente === w["fuente"]) && (w["moneda"] === undefined || x.moneda === w["moneda"]) &&
        (w["reemplazadoEn"] === undefined || (w["reemplazadoEn"] === null && x.reemplazadoEn === null)));
      const enFecha = filtrarPorFecha(dentro, w["fecha"] as { gte?: Date; gt?: Date; lte?: Date } | undefined);
      return [...enFecha].sort((a, b) => (a.instrumentoId < b.instrumentoId ? -1 : a.instrumentoId > b.instrumentoId ? 1 : a.fecha.getTime() - b.fecha.getTime()));
    }),
  };
  const eventoCorporativo = {
    findMany: vi.fn(async (args: Args) => {
      eventos.push(args);
      const w = args.where ?? {};
      const enFecha = filtrarPorFecha(datos.escisiones ?? [], w["fecha"] as { lte?: Date } | undefined);
      if (Array.isArray(w["OR"])) return enFecha.filter((e) => e.origenId === ID || e.destinoId === ID);
      const origenes = (w["origenId"] as { in: string[] }).in;
      return enFecha.filter((e) => origenes.includes(e.origenId));
    }),
  };
  const calendarioBvc = { findMany: vi.fn(async (args: Args) => { calendario.push(args); return (datos.noHabiles ?? []).map((d) => ({ dia: d })); }) };
  const tablas: Generico = { precioCierre, eventoCorporativo, calendarioBvc };
  const tx = new Proxy(tablas, {
    get: (objetivo, clave) => {
      if (clave in objetivo) return objetivo[clave as string];
      throw new Error(`el lector tocó tx.${String(clave)}: solo puede leer precioCierre, eventoCorporativo y calendarioBvc`);
    },
  });
  return { tx: tx as never, cierres, eventos, calendario, precioCierre, eventoCorporativo, calendarioBvc };
}

const ESPECIE = { instrumentoId: ID, nemotecnico: "FICA", cantidad: 0n } as const;
const accionDe = (e: Awaited<ReturnType<typeof leerEntradasDeEscenarios>>) => {
  const p = e.posiciones[0];
  if (p === undefined || p.tipo !== "ACCION") throw new Error("se esperaba una acción");
  return p;
};

describe("lector ampliado de la señal 8 · lo que le pide a la base", () => {
  it("la ventana es la del motor: 10 años (ANIOS_HISTORIA_MAX) hacia atrás, el mismo día; `inicioDeLaHistoria` es la única fuente", () => {
    expect(ANIOS_HISTORIA_MAX).toBe(10);
    expect(iso(inicioDeLaHistoria(HOY))).toBe("2017-06-15");
  });

  it("cierres: una sola consulta con exactamente fuente de guardar.ts, vigente, COP y fecha en [hoy−10 años, hoy]; fecha y precio; especie y fecha ASC", async () => {
    const f = txFalso();
    await leerEntradasDeEscenarios(f.tx, HOY, ESPECIE);
    expect(f.precioCierre.findMany).toHaveBeenCalledTimes(1);
    const a = f.cierres[0]!;
    expect(a.where).toEqual({ instrumentoId: { in: [ID] }, fuente: FUENTE, reemplazadoEn: null, moneda: "COP", fecha: { gte: inicioDeLaHistoria(HOY), lte: HOY } });
    expect(a.select).toEqual({ instrumentoId: true, fecha: true, precio: true });
    expect(comoLista(a.orderBy)).toEqual([{ instrumentoId: "asc" }, { fecha: "asc" }]);
    expect(a).not.toHaveProperty("take");
  });

  it("la fuente es la constante de guardar.ts (no un literal) y el `where` no filtra por estado", async () => {
    const f = txFalso();
    await leerEntradasDeEscenarios(f.tx, HOY, ESPECIE);
    const where = f.cierres[0]!.where!;
    expect(where["fuente"]).toBe(FUENTE);
    expect(Object.keys(where).sort()).toEqual(["fecha", "fuente", "instrumentoId", "moneda", "reemplazadoEn"]);
  });

  it("CONTRATO COMPARTIDO · el `where` es el del lector de las señales 6 y 8 (E2') en todo salvo la especie (aquí también los destinos) y la fecha: Yahoo, vigente, COP", async () => {
    const ampliado = txFalso();
    await leerEntradasDeEscenarios(ampliado.tx, HOY, ESPECIE);
    const de250 = vi.fn(async (_a: Args) => [] as never[]);
    await leerCierresDeSenales({ precioCierre: { findMany: de250 } } as never, ID, HOY);
    const { instrumentoId: _i1, fecha: _f1, ...delAmpliado } = ampliado.cierres[0]!.where!;
    const { instrumentoId: _i2, fecha: _f2, ...delDe250 } = de250.mock.calls[0]![0].where!;
    expect(delAmpliado).toEqual(delDe250);
  });

  it("CONTROL POSITIVO · el mismo comparador contra un `where` sin moneda, sin vigencia, sin fuente, o con el borde de fecha abierto (gt), da distinto", () => {
    const esperado = { fuente: FUENTE, reemplazadoEn: null, moneda: "COP", fecha: { gte: inicioDeLaHistoria(HOY), lte: HOY } };
    for (const clave of ["fuente", "reemplazadoEn", "moneda"] as const) {
      const { [clave]: _quitada, ...sin } = esperado;
      expect(() => expect(sin).toEqual(esperado)).toThrow();
    }
    expect(() => expect({ ...esperado, fecha: { gt: inicioDeLaHistoria(HOY), lte: HOY } }).toEqual(esperado)).toThrow();
  });

  it("escisiones: las propias (como origen o como destino, hasta hoy) y, con destinos, una segunda consulta por las de esos destinos; los cierres piden especie y destinos", async () => {
    const f = txFalso({ escisiones: [{ origenId: ID, destinoId: DESTINO, fecha: dia("2026-03-02"), razon: new Prisma.Decimal("0.37") }] });
    await leerEntradasDeEscenarios(f.tx, HOY, ESPECIE);
    expect(f.eventoCorporativo.findMany).toHaveBeenCalledTimes(2);
    expect(f.eventos[0]!.where).toEqual({ tipo: "ESCISION", fecha: { lte: HOY }, OR: [{ origenId: ID }, { destinoId: ID }] });
    expect(f.eventos[1]!.where).toEqual({ tipo: "ESCISION", fecha: { lte: HOY }, origenId: { in: [DESTINO] } });
    expect((f.cierres[0]!.where!["instrumentoId"] as { in: string[] }).in).toEqual([ID, DESTINO]);
  });

  it("sin destinos: una sola consulta de escisiones y los cierres piden solo la especie", async () => {
    const f = txFalso();
    await leerEntradasDeEscenarios(f.tx, HOY, ESPECIE);
    expect(f.eventoCorporativo.findMany).toHaveBeenCalledTimes(1);
    expect((f.cierres[0]!.where!["instrumentoId"] as { in: string[] }).in).toEqual([ID]);
  });

  it("CONTRATO DE TABLAS · solo precio_cierre, evento_corporativo y calendario_bvc: dividendos, decretos, órdenes, lotes, fondos e instrumentos NO se consultan (el tx falso lanza si se tocan)", async () => {
    const f = txFalso({ cierres: [cierre(ID, "2027-06-14", 100)] });
    await expect(leerEntradasDeEscenarios(f.tx, HOY, ESPECIE)).resolves.toBeDefined();
    expect(f.calendarioBvc.findMany).toHaveBeenCalledTimes(1);
    expect(f.calendario[0]!.where).toEqual({ esHabil: false });
    // CONTROL · el propio tx falso lanza al tocar otra tabla (si no lanzara, la prueba no probaría nada).
    const g = txFalso() as unknown as { tx: Record<string, unknown> };
    expect(() => g.tx["dividendo"]).toThrow(/tx\.dividendo/);
    expect(() => g.tx["dividendoDecretado"]).toThrow(/tx\.dividendoDecretado/);
    expect(() => g.tx["orden"]).toThrow(/tx\.orden/);
  });
});

describe("lector ampliado de la señal 8 · lo que devuelve", () => {
  it("la acción, con su cantidad: 0 acciones entra con cantidad 0 (se tenga o no la especie); dividendos, decretos y movimientos van VACÍOS", async () => {
    const f = txFalso({ cierres: [cierre(ID, "2027-06-14", 100), cierre(ID, "2027-06-15", 101)] });
    const e = await leerEntradasDeEscenarios(f.tx, HOY, ESPECIE);
    const a = accionDe(e);
    expect(e.posiciones).toHaveLength(1);
    expect(a).toMatchObject({ tipo: "ACCION", instrumentoId: ID, nombre: "FICA", cantidad: 0, dividendos: [], decretos: [], movimientos: [] });
    expect(a.cierres.map((c) => [iso(c.dia), c.precio])).toEqual([["2027-06-14", 100], ["2027-06-15", 101]]);
    expect(e.hoy).toBe(HOY);
    expect(e.incompletas).toEqual([]);
  });

  it("con acciones: la cantidad es la de quien llama (bigint exacto → number)", async () => {
    const e = await leerEntradasDeEscenarios(txFalso().tx, HOY, { ...ESPECIE, cantidad: 1234n });
    expect(accionDe(e).cantidad).toBe(1234);
  });

  it("sin nemotécnico, el nombre es el id", async () => {
    const e = await leerEntradasDeEscenarios(txFalso().tx, HOY, { ...ESPECIE, nemotecnico: null });
    expect(accionDe(e).nombre).toBe(ID);
  });

  it("una fila USD, otra fuente, una reemplazada y una posterior a hoy quedan FUERA; la vigente de Yahoo en COP entra", async () => {
    const f = txFalso({
      cierres: [
        cierre(ID, "2027-06-10", 100),
        cierre(ID, "2027-06-11", 999, { moneda: "USD" }),
        cierre(ID, "2027-06-12", 998, { fuente: "otra" }),
        cierre(ID, "2027-06-13", 997, { reemplazadoEn: new Date("2027-06-14T00:00:00Z") }),
        cierre(ID, "2027-06-16", 996), // posterior a hoy
        cierre(OTRO, "2027-06-10", 995), // otra especie
      ],
    });
    const a = accionDe(await leerEntradasDeEscenarios(f.tx, HOY, ESPECIE));
    expect(a.cierres.map((c) => [iso(c.dia), c.precio])).toEqual([["2027-06-10", 100]]);
  });

  it("MÁS de 250 cierres en la ventana: devuelve TODOS (260), los más viejos incluidos: los 250 son el mínimo de historia, no la ventana (el lector de las señales 6 y 8 sí recorta a 250)", async () => {
    const DIA_MS = 86_400_000;
    const datos = Array.from({ length: 260 }, (_, i) => cierre(ID, iso(new Date(HOY.getTime() - i * DIA_MS)), 1000 + i));
    const a = accionDe(await leerEntradasDeEscenarios(txFalso({ cierres: datos }).tx, HOY, ESPECIE));
    expect(a.cierres).toHaveLength(260);
    expect(iso(a.cierres[0]!.dia)).toBe(iso(new Date(HOY.getTime() - 259 * DIA_MS)));
  });

  it("CONTROL · el hoy mismo entra (lte): la frontera de hoy es cerrada", async () => {
    const a = accionDe(await leerEntradasDeEscenarios(txFalso({ cierres: [cierre(ID, "2027-06-15", 100), cierre(ID, "2027-06-16", 101)] }).tx, HOY, ESPECIE));
    expect(a.cierres.map((c) => iso(c.dia))).toEqual(["2027-06-15"]);
  });

  it("el borde de los 10 años: el cierre de hoy−10 años (2017-06-15) entra y el del día anterior no; el de 9 años y un día entra (no es ventana de 9) y el de 10 años y un día no (no es de 11)", async () => {
    const f = txFalso({
      cierres: [
        cierre(ID, "2016-06-15", 90), // 11 años: fuera
        cierre(ID, "2017-06-14", 91), // un día antes del borde: fuera
        cierre(ID, "2017-06-15", 92), // el borde: dentro
        cierre(ID, "2018-06-14", 93), // 9 años y un día: dentro (una ventana de 9 años lo perdería)
        cierre(ID, "2018-06-15", 94),
      ],
    });
    const a = accionDe(await leerEntradasDeEscenarios(f.tx, HOY, ESPECIE));
    expect(a.cierres.map((c) => iso(c.dia))).toEqual(["2017-06-15", "2018-06-14", "2018-06-15"]);
  });

  it("escisión con destino: la escisión propia y la del destino (cadena), con su razón; los cierres del destino (COP, vigentes, hasta hoy) en `cierresDestino`; los de la especie, solo en su acción", async () => {
    const f = txFalso({
      escisiones: [
        { origenId: ID, destinoId: DESTINO, fecha: dia("2026-03-02"), razon: new Prisma.Decimal("0.37") },
        { origenId: DESTINO, destinoId: OTRO, fecha: dia("2026-09-01"), razon: null },
        { origenId: ID, destinoId: OTRO, fecha: dia("2027-12-01"), razon: new Prisma.Decimal("1") }, // posterior a hoy
      ],
      cierres: [
        cierre(ID, "2027-06-14", 100),
        cierre(DESTINO, "2027-06-13", 50),
        cierre(DESTINO, "2027-06-14", 51, { moneda: "USD" }),
        cierre(DESTINO, "2027-06-15", 52),
        cierre(OTRO, "2027-06-14", 77), // el destino de la cadena no se lee
      ],
    });
    const e = await leerEntradasDeEscenarios(f.tx, HOY, ESPECIE);
    expect(e.escisiones.map((x) => [x.origenId, x.destinoId, iso(x.fecha), x.razon])).toEqual([
      [ID, DESTINO, "2026-03-02", 0.37],
      [DESTINO, OTRO, "2026-09-01", null],
    ]);
    expect(Object.keys(e.cierresDestino)).toEqual([DESTINO]);
    expect(e.cierresDestino[DESTINO]!.map((c) => [iso(c.dia), c.precio])).toEqual([["2027-06-13", 50], ["2027-06-15", 52]]);
    expect(accionDe(e).cierres.map((c) => iso(c.dia))).toEqual(["2027-06-14"]);
  });

  it("la especie como DESTINO de una escisión: la escisión entra, sin cierres de destino que leer", async () => {
    const f = txFalso({ escisiones: [{ origenId: OTRO, destinoId: ID, fecha: dia("2026-03-02"), razon: null }], cierres: [cierre(ID, "2027-06-14", 100), cierre(OTRO, "2027-06-14", 5)] });
    const e = await leerEntradasDeEscenarios(f.tx, HOY, ESPECIE);
    expect(e.escisiones).toHaveLength(1);
    expect(e.cierresDestino).toEqual({});
    expect(f.eventoCorporativo.findMany).toHaveBeenCalledTimes(1);
  });

  it("la escisión de un destino que ya es una propia no se repite", async () => {
    const dup = { origenId: ID, destinoId: DESTINO, fecha: dia("2026-03-02"), razon: null };
    const e = await leerEntradasDeEscenarios(txFalso({ escisiones: [dup] }).tx, HOY, ESPECIE);
    expect(e.escisiones).toHaveLength(1);
  });

  it("los días no hábiles del calendario van tal cual", async () => {
    const dias = [dia("2027-05-17"), dia("2027-06-07")];
    const e = await leerEntradasDeEscenarios(txFalso({ noHabiles: dias }).tx, HOY, ESPECIE);
    expect(e.noHabiles.map(iso)).toEqual(["2027-05-17", "2027-06-07"]);
  });

  it("sin filas: acción sin cierres (no lanza) y sin destinos", async () => {
    const e = await leerEntradasDeEscenarios(txFalso().tx, HOY, ESPECIE);
    expect(accionDe(e).cierres).toEqual([]);
    expect(e.cierresDestino).toEqual({});
    expect(e.escisiones).toEqual([]);
  });
});

describe("lector ampliado de la señal 8 · entradas inválidas y fallos", () => {
  it("un id vacío o que no es texto lanza TypeError (sin id, el filtro por especie no filtraría y leería todas) y no toca la base", async () => {
    for (const malo of ["", undefined, null, 7]) {
      const f = txFalso();
      await expect(leerEntradasDeEscenarios(f.tx, HOY, { ...ESPECIE, instrumentoId: malo as never })).rejects.toThrow(TypeError);
      expect(f.precioCierre.findMany).not.toHaveBeenCalled();
    }
    await expect(leerEntradasDeEscenarios(txFalso().tx, HOY, null as never)).rejects.toThrow(TypeError);
  });

  it("un `hoy` que no es medianoche UTC (o no es una fecha) lanza RangeError y no toca la base", async () => {
    for (const malo of [new Date("2027-06-15T05:00:00Z"), new Date("x"), "2027-06-15" as never, null as never]) {
      const f = txFalso();
      await expect(leerEntradasDeEscenarios(f.tx, malo, ESPECIE)).rejects.toThrow(RangeError);
      expect(f.precioCierre.findMany).not.toHaveBeenCalled();
    }
  });

  it("una cantidad fuera del rango exacto de un número lanza RangeError (no se redondea en silencio)", async () => {
    await expect(leerEntradasDeEscenarios(txFalso().tx, HOY, { ...ESPECIE, cantidad: 2n ** 60n })).rejects.toThrow(RangeError);
  });

  it("un fallo de la base sube tal cual (no se traga)", async () => {
    const tx = { precioCierre: { findMany: async () => { throw new Error("base caída ficticia"); } }, eventoCorporativo: { findMany: async () => [] }, calendarioBvc: { findMany: async () => [] } } as never;
    await expect(leerEntradasDeEscenarios(tx, HOY, ESPECIE)).rejects.toThrow("base caída ficticia");
  });
});
