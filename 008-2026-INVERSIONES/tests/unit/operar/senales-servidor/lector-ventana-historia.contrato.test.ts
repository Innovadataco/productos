// E3b (a) · A4 · el lector PROPIO de la señal 5 (spec §1c:130-138: «un lector propio de la especie, se tenga o no»; R4 del plan), SIN base: un tx falso captura los argumentos de `precioCierre.findMany`.
// A diferencia del lector de las señales 6 y 8 (los 250 más nuevos: orderBy DESC + take 250), este pide la VENTANA de la 5: fecha en (hoy−365, hoy], sin `take`: la serie vigente de Yahoo tiene un cierre por día
// (índice único parcial), así que la ventana trae a lo más 365 filas, y un `take` de 250 recortaría los días más viejos de la ventana (el máximo y el mínimo de 52 semanas, y el conteo) cuando hay más de 250. Rojo primero. Datos FICTICIOS.
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { FUENTE } from "@/precios/guardar";
import { MINIMO_CIERRES_HISTORIA, VENTANA_DIAS_HISTORIA } from "@/operar/senales/minimo-cierres";
import { leerCierresDeSenales } from "@/operar/senales-servidor/leer-historia";
import { leerCierresDeLaVentana } from "@/operar/senales-servidor/leer-ventana-historia";

const ID = "inst-ficticio-1";
const HOY = new Date("2027-06-15T00:00:00.000Z");
const DIA_MS = 86_400_000;
const DESDE = new Date(HOY.getTime() - VENTANA_DIAS_HISTORIA * DIA_MS); // 2026-06-15: el cierre de ese día YA NO entra

interface Fila { readonly fecha: Date; readonly precio: Prisma.Decimal; readonly estado: "VERIFICADO" | "NO_VERIFICADO" }
interface Args { readonly where?: { readonly fecha?: { readonly gt?: Date; readonly lte?: Date } } & Record<string, unknown>; readonly select?: unknown; readonly orderBy?: unknown; readonly take?: number }

/** `n` cierres en días CONSECUTIVOS (calendario), el más nuevo en HOY; el precio sube con la fecha. */
const filas = (n: number): Fila[] => Array.from({ length: n }, (_, i) => ({ fecha: new Date(HOY.getTime() - i * DIA_MS), precio: new Prisma.Decimal(1000 + (n - i)), estado: "NO_VERIFICADO" as const }));
const comoLista = (o: unknown): unknown => (Array.isArray(o) ? o : [o]);

/** Un tx falso: SOLO `precioCierre.findMany`; aplica el filtro de fecha (gt y lte), el orden y el `take` sobre `datos`, como la base. */
function txFalso(datos: readonly Fila[]) {
  const capturados: Args[] = [];
  const findMany = vi.fn(async (args: Args): Promise<Fila[]> => {
    capturados.push(args);
    const { gt, lte } = args.where?.fecha ?? {};
    const orden = comoLista(args.orderBy) as ReadonlyArray<{ fecha?: "asc" | "desc" }>;
    const dir = orden[0]?.fecha ?? "asc";
    const dentro = datos.filter((f) => (gt === undefined || f.fecha > gt) && (lte === undefined || f.fecha <= lte));
    const ordenadas = [...dentro].sort((a, b) => (dir === "desc" ? b.fecha.getTime() - a.fecha.getTime() : a.fecha.getTime() - b.fecha.getTime()));
    return typeof args.take === "number" ? ordenadas.slice(0, args.take) : ordenadas;
  });
  const tx = new Proxy({ precioCierre: { findMany } }, {
    get: (objetivo, clave) => {
      if (clave in objetivo) return objetivo[clave as keyof typeof objetivo];
      throw new Error(`el lector tocó tx.${String(clave)}: solo puede leer precioCierre`);
    },
  });
  return { tx: tx as never, capturados, findMany };
}

describe("lector de la ventana de la señal 5 · lo que le pide a la base", () => {
  it("pide exactamente: fuente de guardar.ts, vigente, COP, fecha en (hoy−365, hoy], fecha y precio, fecha ASC y SIN take", async () => {
    const { tx, capturados, findMany } = txFalso(filas(10));
    await leerCierresDeLaVentana(tx, ID, HOY);
    expect(findMany).toHaveBeenCalledTimes(1);
    const a = capturados[0]!;
    expect(a.where).toEqual({ instrumentoId: ID, fuente: FUENTE, reemplazadoEn: null, moneda: "COP", fecha: { gt: DESDE, lte: HOY } });
    expect(a.select).toEqual({ fecha: true, precio: true });
    expect(comoLista(a.orderBy)).toEqual([{ fecha: "asc" }]);
    expect(a).not.toHaveProperty("take");
  });

  it("la fuente es la constante de guardar.ts (no un literal) y el `where` no filtra por estado", async () => {
    const { tx, capturados } = txFalso(filas(3));
    await leerCierresDeLaVentana(tx, ID, HOY);
    const where = capturados[0]!.where!;
    expect(where.fuente).toBe(FUENTE);
    expect(Object.keys(where).sort()).toEqual(["fecha", "fuente", "instrumentoId", "moneda", "reemplazadoEn"]);
  });

  it("CONTRATO COMPARTIDO · el `where` es el del lector de las señales 6 y 8 en todo salvo la fecha (la misma serie: Yahoo, vigente, COP)", async () => {
    const a = txFalso(filas(3));
    const b = txFalso(filas(3));
    await leerCierresDeSenales(a.tx, ID, HOY);
    await leerCierresDeLaVentana(b.tx, ID, HOY);
    const { fecha: _f1, ...de250 } = a.capturados[0]!.where!;
    const { fecha: _f2, ...deVentana } = b.capturados[0]!.where!;
    expect(deVentana).toEqual(de250);
  });

  it("CONTROL POSITIVO · el mismo comparador contra un `where` sin fuente, o con el borde de fecha cerrado (gte), da distinto", () => {
    const esperado = { instrumentoId: ID, fuente: FUENTE, reemplazadoEn: null, moneda: "COP", fecha: { gt: DESDE, lte: HOY } };
    const { fuente: _f, ...sinFuente } = esperado;
    expect(() => expect(sinFuente).toEqual(esperado)).toThrow();
    expect(() => expect({ ...esperado, fecha: { gte: DESDE, lte: HOY } }).toEqual(esperado)).toThrow();
  });
});

describe("lector de la ventana de la señal 5 · lo que devuelve", () => {
  it("el cierre de hace 364 días entra y el de hace 365 no: (hoy−365, hoy]", async () => {
    const datos: Fila[] = [0, 1, 363, 364, 365, 366, 400].map((atras) => ({ fecha: new Date(HOY.getTime() - atras * DIA_MS), precio: new Prisma.Decimal(100 + atras), estado: "NO_VERIFICADO" as const }));
    const { tx } = txFalso(datos);
    const r = await leerCierresDeLaVentana(tx, ID, HOY);
    expect(r.map((c) => c.dia)).toEqual(["2026-06-16", "2026-06-17", "2027-06-14", "2027-06-15"]);
  });

  it("ascendentes, uno por día, con `dia` AAAA-MM-DD y el precio como Decimal", async () => {
    const { tx } = txFalso(filas(5));
    const r = await leerCierresDeLaVentana(tx, ID, HOY);
    expect(r.map((c) => c.dia)).toEqual(["2027-06-11", "2027-06-12", "2027-06-13", "2027-06-14", "2027-06-15"]);
    expect(r[0]!.precio).toBeInstanceOf(Prisma.Decimal);
    expect(r[0]!.precio.toFixed()).toBe("1001");
  });

  it("R4 · con MÁS de 250 cierres dentro de la ventana devuelve TODOS los de la ventana (260): ningún `take` recorta los días más viejos", async () => {
    const datos = filas(260);
    const { tx } = txFalso(datos);
    const r = await leerCierresDeLaVentana(tx, ID, HOY);
    expect(r).toHaveLength(260);
    expect(r[0]!.dia).toBe(new Date(HOY.getTime() - 259 * DIA_MS).toISOString().slice(0, 10));
    // CONTROL · el lector de las señales 6 y 8 sobre los mismos datos SÍ recorta a 250: por eso la 5 no lo usa.
    const { tx: tx250 } = txFalso(datos);
    expect((await leerCierresDeSenales(tx250, ID, HOY)).cierres).toHaveLength(250);
  });

  it("nunca pasa de la ventana: de 400 cierres seguidos devuelve solo los 365 de la ventana (no hay `take` pero la fecha acota)", async () => {
    const { tx } = txFalso(filas(400));
    expect(await leerCierresDeLaVentana(tx, ID, HOY)).toHaveLength(VENTANA_DIAS_HISTORIA);
  });

  it("sin filas: vacío (no lanza)", async () => {
    const { tx } = txFalso([]);
    expect(await leerCierresDeLaVentana(tx, ID, HOY)).toEqual([]);
  });

  it("un fallo de la base sube tal cual (no se traga)", async () => {
    const tx = { precioCierre: { findMany: async () => { throw new Error("base caída ficticia"); } } } as never;
    await expect(leerCierresDeLaVentana(tx, ID, HOY)).rejects.toThrow("base caída ficticia");
  });

  it("los mínimos de la 5 no son los de la 6: 200 en la ventana", () => {
    expect(MINIMO_CIERRES_HISTORIA).toBe(200);
  });
});
