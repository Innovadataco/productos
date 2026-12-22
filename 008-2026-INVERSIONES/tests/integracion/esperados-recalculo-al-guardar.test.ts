// INV-SPEC-18 · F3a (ROJO) · el recálculo de los esperados al GUARDAR un decreto por el camino único (src/datos-oficiales/decretos/guardar.ts), contra la base de PRUEBAS.
// Decisión aprobada (Fábrica Inv y Líder), punto 6: el recálculo corre DESPUÉS del COMMIT, solo para las especies que tocó el guardado; un fallo o defecto del recálculo NO revierte
// ni frena la carga del decreto (el decreto queda guardado, el guardado devuelve éxito y el fallo se registra con la huella `[esperados] origen=decreto … codigo=<CODIGO>`, sin
// valores, nemotécnicos ni ids); es idempotente. Contrato (F3d): `EntradaGuardar.recalcular: RecalcularTrasGuardar = (db, instrumentoIds) => Promise<unknown>` es OBLIGATORIO (guardar.ts ya no
// carga nada de forma dinámica): la ruta web inyecta `recalcularTrasDecreto` y el CLI `recalcularCargandoModulo` (src/cli); aquí se inyecta para observar CUÁNDO corre (el decreto ya es visible
// desde OTRA conexión), con QUÉ especies y qué pasa si falla. Un error `ErrorEsperados` aporta su `codigo`; cualquier otro error sale como ERROR_INTERNO, sin su mensaje.
// Estado: verde desde la F3b (el enganche y la tabla existen). F3c (M3): al final, dos recálculos concurrentes de la misma especie deben acabar bien (un reintento).
// Datos inventados; las órdenes se cargan por la importación real de Trii y los decretos por guardarDecretos.
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ErrorEsperados, recalcularEsperados } from "@/esperados/recalcular";
import { comprarAcciones, crearDueno, decretoVigente, exigirBasePruebas, fechasPasadas, guardarCuotas, masDias, type CuotaCsv, type Dueno } from "./apoyo/esperados-siembra";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-6);
let n = 0;
let dueno: Dueno;
const FECHAS = fechasPasadas();
const sinRecalculo = async (): Promise<void> => undefined;

beforeAll(async () => {
  await exigirBasePruebas(db);
  dueno = await crearDueno(db, `recalculo-${corrida.toLowerCase()}`);
});
afterAll(async () => {
  await db.$disconnect();
});

// Todo lo que el guardado escriba en la consola se junta aquí (log, info, warn y error): la huella puede ir por cualquiera.
const espias = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
const consola = (): string => espias.flatMap((e) => e.mock.calls.map((c) => c.map(String).join(" "))).join("\n");
afterEach(() => espias.forEach((e) => e.mockClear()));
afterAll(() => espias.forEach((e) => e.mockRestore()));

interface Caso {
  readonly nemotecnico: string;
  readonly id: string;
}
/** Una especie ficticia con 100 acciones compradas 100 días antes de hoy (antes de la ex de los decretos de FECHAS). */
async function casoNuevo(): Promise<Caso> {
  const nemotecnico = `FRG${corrida}${(n += 1)}`;
  await comprarAcciones(db, dueno, [{ nemotecnico, cantidad: 100, fecha: masDias(new Date(), -100) }], `${corrida}-${n}`);
  return { nemotecnico, id: (await db.instrumento.findFirstOrThrow({ where: { nemotecnico } })).id };
}
const idsDe = (...c: Caso[]): ReadonlyMap<string, string> => new Map(c.map((x) => [x.nemotecnico, x.id]));
const cuota = (c: Caso, valor: string, extra: Partial<CuotaCsv> = {}): CuotaCsv => ({ especie: c.nemotecnico, valor, fechas: FECHAS, ...extra });
const guardar = (cuotas: readonly CuotaCsv[], ids: ReadonlyMap<string, string>, recalcular?: Parameters<typeof guardarCuotas>[4]) => guardarCuotas(db, dueno, ids, cuotas, recalcular);

interface FilaEsperado {
  readonly version: number;
  readonly estado: string;
  readonly retirada: boolean;
  readonly decretoVersion: number;
  readonly cantidad: string;
  readonly bruto: string | null;
  readonly origen: string;
}
const filas = (instrumentoId: string): Promise<FilaEsperado[]> =>
  db.$queryRawUnsafe<FilaEsperado[]>(
    `SELECT version::int AS version, estado::text AS estado, ("reemplazadoEn" IS NOT NULL) AS retirada, "decretoVersion"::int AS "decretoVersion", cantidad::text AS cantidad, bruto::text AS bruto, "retencionOrigen"::text AS origen
       FROM movimiento_esperado WHERE "instrumentoId" = '${instrumentoId}' ORDER BY version`,
  );
const decretos = (instrumentoId: string): Promise<number> => db.dividendoDecretado.count({ where: { instrumentoId } });

describe("al guardar un decreto se recalculan los esperados de ESA especie y de ninguna otra", () => {
  it("con el enganche por omisión: la especie del decreto queda con su esperado (100 acciones, retención por confirmar) y otra con decreto también lo queda SIN esperado", async () => {
    const a = await casoNuevo();
    const b = await casoNuevo();
    expect((await guardar([cuota(b, "3.719413")], idsDe(b), sinRecalculo)).estado).toBe("APLICADO");
    expect((await guardar([cuota(a, "4.291731")], idsDe(a))).estado).toBe("APLICADO");
    expect(await filas(a.id)).toEqual([{ version: 1, estado: "ESPERADO", retirada: false, decretoVersion: 1, cantidad: "100", bruto: "429.173100", origen: "SIN_DATO" }]);
    expect(await filas(b.id)).toEqual([]);
  });

  it("deja la huella de éxito con sus conteos y nada más: sin nemotécnicos, ids ni valores", async () => {
    const a = await casoNuevo();
    await guardar([cuota(a, "4.291731")], idsDe(a));
    const salida = consola();
    expect(salida).toMatch(/\[esperados\] origen=decreto nuevos=1 versiones=0 anulados=0 sin_cambios=0 provisionales=0 revisar=0 codigo=OK/);
    for (const dato of [a.nemotecnico, a.id, "4.291731", "429.17"]) expect(salida, dato).not.toContain(dato);
  });

  it("con el recálculo inyectado: corre UNA vez por guardado, con las especies que tocó y con el cliente de la base (no con la transacción)", async () => {
    const a = await casoNuevo();
    const b = await casoNuevo();
    const llamadas: { db: unknown; ids: readonly string[] }[] = [];
    const espia = async (cliente: unknown, ids: readonly string[]): Promise<void> => void llamadas.push({ db: cliente, ids: [...ids] });
    await guardar([cuota(a, "4.291731", { cuota: 1 }), cuota(a, "3.5", { cuota: 2 })], idsDe(a), espia as never);
    expect(llamadas.map((l) => l.ids)).toEqual([[a.id]]);
    expect(llamadas[0]!.db).toBe(db);
    await guardar([cuota(a, "5", { cuota: 3 }), cuota(b, "6")], idsDe(a, b), espia as never);
    expect(llamadas).toHaveLength(2);
    expect([...llamadas[1]!.ids].sort()).toEqual([a.id, b.id].sort());
  });
});

describe("el recálculo corre DESPUÉS del COMMIT", () => {
  it("cuando corre, el decreto ya es visible desde OTRA conexión (si corriera dentro de la transacción, no lo sería)", async () => {
    const a = await casoNuevo();
    const otra = new PrismaClient();
    const vistos: number[] = [];
    try {
      const recalcular = async (_cliente: unknown, ids: readonly string[]): Promise<void> => void vistos.push(await otra.dividendoDecretado.count({ where: { instrumentoId: { in: [...ids] } } }));
      await guardar([cuota(a, "4.291731")], idsDe(a), recalcular as never);
    } finally {
      await otra.$disconnect();
    }
    expect(vistos).toEqual([1]);
  });
});

describe("un fallo del recálculo NO revierte ni frena el guardado del decreto", () => {
  it("con un fallo con código: el guardado devuelve APLICADO, el decreto queda y la huella lleva codigo=<CODIGO> con conteos en 0", async () => {
    const a = await casoNuevo();
    const falla = async (): Promise<void> => {
      throw new ErrorEsperados("FALLO_INYECTADO");
    };
    const r = await guardar([cuota(a, "4.291731")], idsDe(a), falla);
    expect(r.estado).toBe("APLICADO");
    expect(await decretos(a.id)).toBe(1);
    expect(consola()).toMatch(/\[esperados\] origen=decreto nuevos=0 versiones=0 anulados=0 sin_cambios=0 provisionales=0 revisar=0 codigo=FALLO_INYECTADO/);
  });

  it("con cualquier otro error: el mismo éxito, la huella dice codigo=ERROR_INTERNO y NO repite el mensaje (que puede traer nemotécnicos, ids o valores)", async () => {
    const a = await casoNuevo();
    const secreto = `${a.nemotecnico} ${a.id} 4.291731`;
    const falla = async (): Promise<void> => {
      throw new Error(`falló con ${secreto}`);
    };
    const r = await guardar([cuota(a, "4.291731")], idsDe(a), falla);
    expect(r.estado).toBe("APLICADO");
    expect(await decretos(a.id)).toBe(1);
    const salida = consola();
    expect(salida).toMatch(/\[esperados\] origen=decreto .* codigo=ERROR_INTERNO/);
    for (const dato of [a.nemotecnico, a.id, "4.291731", "falló con"]) expect(salida, dato).not.toContain(dato);
  });

  it("el decreto guardado con el recálculo caído se recupera en el siguiente recálculo: la próxima vez que se guarda otro cambio del mismo decreto, el esperado sale", async () => {
    const a = await casoNuevo();
    const falla = async (): Promise<void> => {
      throw new ErrorEsperados("FALLO_INYECTADO");
    };
    await guardar([cuota(a, "4.291731")], idsDe(a), falla);
    expect(await filas(a.id)).toEqual([]);
    expect((await guardar([cuota(a, "5.5")], idsDe(a))).estado).toBe("APLICADO");
    expect(await filas(a.id)).toEqual([expect.objectContaining({ version: 1, estado: "ESPERADO", decretoVersion: 2, retirada: false })]);
  });
});

describe("idempotente y por versión", () => {
  it("guardar de nuevo el mismo decreto (SIN_CAMBIOS) no escribe versiones de esperados", async () => {
    const a = await casoNuevo();
    await guardar([cuota(a, "4.291731")], idsDe(a));
    const antes = await filas(a.id);
    expect(antes).toHaveLength(1);
    expect((await guardar([cuota(a, "4.291731")], idsDe(a))).estado).toBe("SIN_CAMBIOS");
    expect(await filas(a.id)).toEqual(antes);
  });

  it("un decreto nuevo versionado da la versión 2 del esperado con el decreto v2, y la 1 queda retirada: una sola vigente", async () => {
    const a = await casoNuevo();
    await guardar([cuota(a, "4.291731")], idsDe(a));
    expect((await guardar([cuota(a, "5.5")], idsDe(a))).estado).toBe("APLICADO");
    const vigente = await decretoVigente(db, a.id);
    expect([vigente.version, vigente.valorPorAccion.toFixed()]).toEqual([2, "5.5"]);
    expect(await filas(a.id)).toEqual([
      expect.objectContaining({ version: 1, estado: "ESPERADO", retirada: true, decretoVersion: 1, bruto: "429.173100" }),
      expect.objectContaining({ version: 2, estado: "ESPERADO", retirada: false, decretoVersion: 2, bruto: "550.000000" }),
    ]);
  });

  it("un decreto anulado da una fila ANULADO, sin monto", async () => {
    const a = await casoNuevo();
    await guardar([cuota(a, "4.291731")], idsDe(a));
    expect((await guardar([cuota(a, "4.291731", { anulada: true })], idsDe(a))).estado).toBe("APLICADO");
    expect(await filas(a.id)).toEqual([
      expect.objectContaining({ version: 1, estado: "ESPERADO", retirada: true }),
      expect.objectContaining({ version: 2, estado: "ANULADO", retirada: false, bruto: null }),
    ]);
  });
});

describe("GUARDA (verde a propósito): lo que no se guarda no recalcula", () => {
  it("un guardado RECHAZADO (anulación sin decreto previo) no deja decreto y no corre el recálculo", async () => {
    const a = await casoNuevo();
    let corrio = 0;
    const recalcular = async (): Promise<void> => void (corrio += 1);
    const r = await guardar([cuota(a, "4.291731", { anulada: true })], idsDe(a), recalcular);
    expect(r.estado).toBe("RECHAZADO");
    expect([corrio, await decretos(a.id)]).toEqual([0, 0]);
  });
});

// M3 (code-review F3) / B3 (security-review F3): la lectura del recálculo y su escritura van en transacciones distintas; dos recálculos de la MISMA especie que se cruzan
// hacen fallar al segundo con CONFLICTO_CONCURRENTE. Decisión: reintenta UNA vez, releyendo todo, y acaba con el esperado correcto y sin error.
describe("dos recálculos concurrentes de la misma especie (M3)", () => {
  const lanzar = (a: Caso) => recalcularEsperados(db, { origen: "cli", aplicar: true, instrumentoIds: [a.id] });
  const detalle = (r: PromiseSettledResult<unknown>): string => (r.status === "fulfilled" ? "ok" : String((r.reason as { codigo?: string }).codigo ?? r.reason));

  it("cuatro recálculos a la vez de una especie sin esperado: ninguno falla y queda UNA versión vigente, la 1", async () => {
    const a = await casoNuevo();
    await guardar([cuota(a, "4.291731")], idsDe(a), sinRecalculo);
    const r = await Promise.allSettled([lanzar(a), lanzar(a), lanzar(a), lanzar(a)]);
    expect(r.map(detalle)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(await filas(a.id)).toEqual([{ version: 1, estado: "ESPERADO", retirada: false, decretoVersion: 1, cantidad: "100", bruto: "429.173100", origen: "SIN_DATO" }]);
  });

  it("cuatro recálculos a la vez tras versionar el decreto: ninguno falla y la vigente es la versión 2 del esperado (decreto v2); la 1, retirada", async () => {
    const a = await casoNuevo();
    await guardar([cuota(a, "4.291731")], idsDe(a));
    await guardar([cuota(a, "5.5")], idsDe(a), sinRecalculo);
    const r = await Promise.allSettled([lanzar(a), lanzar(a), lanzar(a), lanzar(a)]);
    expect(r.map(detalle)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(await filas(a.id)).toEqual([
      expect.objectContaining({ version: 1, retirada: true, decretoVersion: 1, bruto: "429.173100" }),
      expect.objectContaining({ version: 2, estado: "ESPERADO", retirada: false, decretoVersion: 2, bruto: "550.000000" }),
    ]);
  });
});
