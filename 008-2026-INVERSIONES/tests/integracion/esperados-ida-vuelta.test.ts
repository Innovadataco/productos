// INV-SPEC-18 · F3a (ROJO) · ida y vuelta de los movimientos esperados contra la base de PRUEBAS: lo que `planificar` decide y `guardarPlan` escribe es EXACTAMENTE lo
// que `leerEsperados` devuelve (montos de 6 decimales, tasa de 10, cantidad bigint, etiquetas), una segunda corrida no escribe nada, un decreto versionado da la versión
// v+1 con la anterior retirada (una sola vigente) y un decreto anulado da una fila ANULADO. Rojo hoy: `leerEsperados` y `guardarPlan` son STUBS («no implementado:
// INV-SPEC-18 F3») y la tabla `movimiento_esperado` no existe en la base de pruebas (la crea la migración de la F3b).
// Contrato nuevo que fijan estas pruebas (a confirmar en la F3b): `guardarPlan(db, plan)` devuelve `{ escritas }`, escribe TODO el plan en una sola transacción y un valor que no
// cabe en la columna (monto NUMERIC(24,6): 18 cifras enteras; cantidad BIGINT) es `ErrorEsperados` con código VALOR_FUERA_DE_RANGO, sin repetir el valor y sin dejar nada escrito.
// No se prueba aquí un estado «futuro» (CONFIRMADO, SPEC 20): el CHECK de estados de la tabla NO lo admite todavía (lo prueba esperados-esquema.test.ts) y que el
// planificador no lo toca lo prueba tests/unit/esperados (estado desconocido = intacto). Los decretos se siembran por guardarDecretos con el recálculo APAGADO.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calcularEsperado } from "@/esperados/calculo";
import { guardarPlan } from "@/esperados/guardar";
import { leerEsperados } from "@/esperados/leer";
import { claveDeEsperado, planificar, type EsperadoGuardado } from "@/esperados/planificar";
import { ErrorEsperados } from "@/esperados/recalcular";
import type { Esperado, RetencionEstimada } from "@/esperados/tipos";
import { D, aprendida, compra, dia, entrada, trmDelDia } from "../unit/esperados/apoyo";
import { FECHAS_2027, crearDueno, crearEspecie, decretoVigente, exigirBasePruebas, guardarCuotas, type Dueno } from "./apoyo/esperados-siembra";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-6);
let n = 0;
let dueno: Dueno;
const HOY_NEGOCIO = new Date("2027-06-01T12:00:00Z");
const HOY = dia("2027-06-01");
const COMPRA_VIEJA = dia("2027-01-05");
const sinRecalculo = async (): Promise<void> => undefined;

beforeAll(async () => {
  await exigirBasePruebas(db);
  dueno = await crearDueno(db, `ida-vuelta-${corrida.toLowerCase()}`);
});
afterAll(async () => {
  await db.$disconnect();
});

interface Especie {
  readonly nemotecnico: string;
  readonly id: string;
}
/** Una especie ficticia nueva en cada caso: los casos no comparten filas. */
async function especieNueva(): Promise<Especie> {
  const nemotecnico = `FIV${corrida}${(n += 1)}`;
  return { nemotecnico, id: await crearEspecie(db, nemotecnico) };
}
const idsDe = (...e: Especie[]): ReadonlyMap<string, string> => new Map(e.map((x) => [x.nemotecnico, x.id]));

const SIN_RETENCION_DEFECTO: RetencionEstimada = { origen: "POR_DEFECTO", tasa: D("0.07"), base: null };

/** El objetivo de una especie: el decreto vigente de la base, la tenencia que se pasa a mano y la retención/TRM dadas. */
async function objetivoDe(e: Especie, cantidad: bigint, extra: { retencion?: RetencionEstimada; usd?: boolean } = {}): Promise<Esperado> {
  const decreto = await decretoVigente(db, e.id);
  return calcularEsperado(entrada({
    decretos: [decreto], movimientos: [compra(COMPRA_VIEJA, cantidad)], hoy: HOY,
    retencionEstimada: extra.retencion ?? aprendida("0.3333333333"), trm: extra.usd === true ? trmDelDia("3950.25", dia(FECHAS_2027.pago)) : null,
  }));
}

/** El contenido comparable, con TODO exacto en texto: un Decimal es su valor (sin importar la escala de la columna), un bigint su texto, una fecha su instante. */
const txt = (d: { toFixed: () => string } | null): string | null => (d === null ? null : d.toFixed());
const instante = (d: Date | null): string | null => (d === null ? null : d.toISOString());
const forma = (e: Esperado | EsperadoGuardado) => ({
  estado: e.estado, motivo: e.motivo, instrumentoId: e.instrumentoId, tipoDividendo: e.tipoDividendo, fechaAnuncio: instante(e.fechaAnuncio), cuota: e.cuota,
  decretoId: e.decretoId, decretoVersion: e.decretoVersion, monedaDecreto: e.monedaDecreto, valorPorAccion: txt(e.valorPorAccion), fechaDerecho: instante(e.fechaDerecho),
  fechaPago: instante(e.fechaPago), cantidad: e.cantidad.toString(), cantidadFija: e.cantidadFija, bruto: txt(e.bruto), brutoCop: txt(e.brutoCop), retencionCop: txt(e.retencionCop),
  netoCop: txt(e.netoCop), retencionOrigen: e.retencionOrigen, retencionTasa: txt(e.retencionTasa), trmValor: txt(e.trmValor), trmDesde: instante(e.trmDesde),
  provisional: e.provisional, etiquetas: [...e.etiquetas],
});
const porEspecie = <T extends { readonly instrumentoId: string }>(filas: readonly T[]): T[] => [...filas].sort((a, b) => (a.instrumentoId < b.instrumentoId ? -1 : 1));

interface FilaVersion {
  readonly version: number;
  readonly estado: string;
  readonly retirada: boolean;
}
const versiones = (instrumentoId: string): Promise<FilaVersion[]> =>
  db.$queryRawUnsafe<FilaVersion[]>(`SELECT version::int AS version, estado::text AS estado, ("reemplazadoEn" IS NOT NULL) AS retirada FROM movimiento_esperado WHERE "instrumentoId" = '${instrumentoId}' ORDER BY version`);
const contar = async (...ids: string[]): Promise<number> =>
  (await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM movimiento_esperado WHERE "instrumentoId" IN (${ids.map((i) => `'${i}'`).join(", ")})`))[0]!.n;

describe("ida y vuelta: lo que se calcula es lo que se guarda y lo que se lee", () => {
  it("una especie con decreto en COP y otra en USD: leerEsperados devuelve EXACTO lo calculado (6 decimales, tasa de 10, etiquetas, clave y versión 1)", async () => {
    const a = await especieNueva();
    const b = await especieNueva();
    // 0,123457 USD × 7 acciones = 0,864199 (seis decimales); 4,291731 × 100 = 429,1731.
    await guardarCuotas(db, dueno, idsDe(a, b), [{ especie: a.nemotecnico, valor: "4.291731" }, { especie: b.nemotecnico, valor: "0.123457", moneda: "USD" }], sinRecalculo, HOY_NEGOCIO);
    const objetivos = [await objetivoDe(a, 100n), await objetivoDe(b, 7n, { retencion: SIN_RETENCION_DEFECTO, usd: true })];
    expect(objetivos.map((o) => o.bruto?.toFixed())).toEqual(["429.1731", "0.864199"]);

    expect(await leerEsperados(db, [a.id, b.id])).toEqual([]);
    const plan = planificar(objetivos, []);
    expect(plan.conteos).toMatchObject({ nuevos: 2, versiones: 0, anulados: 0, sinCambios: 0 });
    expect(await guardarPlan(db, plan)).toEqual({ escritas: 2 });

    const leidos = await leerEsperados(db, [a.id, b.id]);
    expect(porEspecie(leidos).map(forma)).toEqual(porEspecie(objetivos).map(forma));
    expect(porEspecie(leidos).map((l) => [l.clave, l.version])).toEqual(porEspecie(objetivos).map((o) => [claveDeEsperado(o), 1]));
  });

  it("solo devuelve los vigentes y solo de las especies pedidas", async () => {
    const a = await especieNueva();
    const b = await especieNueva();
    await guardarCuotas(db, dueno, idsDe(a, b), [{ especie: a.nemotecnico, valor: "4.291731" }, { especie: b.nemotecnico, valor: "3.719413" }], sinRecalculo, HOY_NEGOCIO);
    await guardarPlan(db, planificar([await objetivoDe(a, 100n), await objetivoDe(b, 50n)], []));
    expect((await leerEsperados(db, [a.id])).map((l) => l.instrumentoId)).toEqual([a.id]);
    expect(await leerEsperados(db, [])).toEqual([]);
  });
});

describe("idempotencia: la segunda corrida no escribe nada", () => {
  it("releer lo guardado y planificar otra vez da sin_cambios, 0 escrituras, guardarPlan dice 0 y la tabla no crece", async () => {
    const a = await especieNueva();
    const b = await especieNueva();
    await guardarCuotas(db, dueno, idsDe(a, b), [{ especie: a.nemotecnico, valor: "4.291731" }, { especie: b.nemotecnico, valor: "0.123457", moneda: "USD" }], sinRecalculo, HOY_NEGOCIO);
    const objetivos = [await objetivoDe(a, 100n), await objetivoDe(b, 7n, { retencion: SIN_RETENCION_DEFECTO, usd: true })];
    await guardarPlan(db, planificar(objetivos, []));
    const filasAntes = await contar(a.id, b.id);

    const segundo = planificar(objetivos, await leerEsperados(db, [a.id, b.id]));
    expect(segundo.escrituras).toEqual([]);
    expect(segundo.conteos).toMatchObject({ nuevos: 0, versiones: 0, anulados: 0, sinCambios: 2 });
    expect(await guardarPlan(db, segundo)).toEqual({ escritas: 0 });
    expect(await contar(a.id, b.id)).toBe(filasAntes);
  });

  it("dos corridas a la vez del mismo plan: a lo sumo una gana, nunca quedan dos vigentes ni versiones repetidas", async () => {
    const a = await especieNueva();
    await guardarCuotas(db, dueno, idsDe(a), [{ especie: a.nemotecnico, valor: "4.291731" }], sinRecalculo, HOY_NEGOCIO);
    const plan = planificar([await objetivoDe(a, 100n)], []);
    const resultados = await Promise.allSettled([guardarPlan(db, plan), guardarPlan(db, plan)]);
    expect(resultados.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(await versiones(a.id)).toEqual([{ version: 1, estado: "ESPERADO", retirada: false }]);
  });
});

describe("un decreto nuevo versionado: versión v+1 y la anterior retirada, con una sola vigente", () => {
  it("el esperado pasa a la versión 2 con el decreto v2; la versión 1 queda retirada (reemplazadoEn) y leerEsperados solo devuelve la 2", async () => {
    const a = await especieNueva();
    const ids = idsDe(a);
    await guardarCuotas(db, dueno, ids, [{ especie: a.nemotecnico, valor: "4.291731" }], sinRecalculo, HOY_NEGOCIO);
    await guardarPlan(db, planificar([await objetivoDe(a, 100n)], []));

    expect((await guardarCuotas(db, dueno, ids, [{ especie: a.nemotecnico, valor: "5.5" }], sinRecalculo, HOY_NEGOCIO)).estado).toBe("APLICADO");
    const objetivo2 = await objetivoDe(a, 100n);
    expect([objetivo2.decretoVersion, objetivo2.valorPorAccion.toFixed()]).toEqual([2, "5.5"]);
    const plan = planificar([objetivo2], await leerEsperados(db, [a.id]));
    expect(plan.conteos).toMatchObject({ nuevos: 0, versiones: 1, anulados: 0, sinCambios: 0 });
    expect(plan.escrituras.map((e) => [e.tipo, e.version, e.retira])).toEqual([["VERSION", 2, 1]]);
    expect(await guardarPlan(db, plan)).toEqual({ escritas: 1 });

    expect(await versiones(a.id)).toEqual([{ version: 1, estado: "ESPERADO", retirada: true }, { version: 2, estado: "ESPERADO", retirada: false }]);
    const leidos = await leerEsperados(db, [a.id]);
    expect(leidos.map((l) => l.version)).toEqual([2]);
    expect(leidos.map(forma)).toEqual([forma(objetivo2)]);
  });
});

describe("un decreto anulado: una fila ANULADO sin montos", () => {
  it("anular el decreto da una versión ANULADO que reemplaza a la ESPERADO; leerEsperados la devuelve y no afirma ningún monto", async () => {
    const a = await especieNueva();
    const ids = idsDe(a);
    await guardarCuotas(db, dueno, ids, [{ especie: a.nemotecnico, valor: "4.291731" }], sinRecalculo, HOY_NEGOCIO);
    await guardarPlan(db, planificar([await objetivoDe(a, 100n)], []));

    expect((await guardarCuotas(db, dueno, ids, [{ especie: a.nemotecnico, valor: "4.291731", anulada: true }], sinRecalculo, HOY_NEGOCIO)).estado).toBe("APLICADO");
    const anulado = await objetivoDe(a, 100n);
    expect([anulado.estado, anulado.bruto, anulado.brutoCop, anulado.netoCop]).toEqual(["ANULADO", null, null, null]);
    const plan = planificar([anulado], await leerEsperados(db, [a.id]));
    expect(plan.conteos).toMatchObject({ nuevos: 0, versiones: 0, anulados: 1 });
    expect(await guardarPlan(db, plan)).toEqual({ escritas: 1 });

    expect(await versiones(a.id)).toEqual([{ version: 1, estado: "ESPERADO", retirada: true }, { version: 2, estado: "ANULADO", retirada: false }]);
    expect((await leerEsperados(db, [a.id])).map(forma)).toEqual([forma(anulado)]);
  });
});

describe("el tope de las columnas: dentro entra exacto; fuera falla claro, sin redondear y sin escribir nada", () => {
  const MIL_TRILLONES = 1_000_000_000_000_000_000n;

  it("un bruto de 18 cifras enteras (999.999.000.000.000.000) con 10^18 acciones entra y se lee exacto", async () => {
    const a = await especieNueva();
    await guardarCuotas(db, dueno, idsDe(a), [{ especie: a.nemotecnico, valor: "0.999999" }], sinRecalculo, HOY_NEGOCIO);
    const grande = await objetivoDe(a, MIL_TRILLONES);
    expect([grande.cantidad, grande.brutoCop?.toFixed()]).toEqual([MIL_TRILLONES, "999999000000000000"]);
    await guardarPlan(db, planificar([grande], []));
    expect((await leerEsperados(db, [a.id])).map(forma)).toEqual([forma(grande)]);
  });

  it("un bruto de 19 cifras enteras: VALOR_FUERA_DE_RANGO, sin el valor en el mensaje, y NADA queda escrito (ni siquiera lo válido del mismo plan)", async () => {
    const buena = await especieNueva();
    const mala = await especieNueva();
    await guardarCuotas(db, dueno, idsDe(buena, mala), [{ especie: buena.nemotecnico, valor: "4.291731" }, { especie: mala.nemotecnico, valor: "1.000001" }], sinRecalculo, HOY_NEGOCIO);
    const objetivoBueno = await objetivoDe(buena, 100n);
    const desbordado = await objetivoDe(mala, MIL_TRILLONES);
    expect(desbordado.brutoCop?.toFixed()).toBe("1000001000000000000");
    const error = await guardarPlan(db, planificar([objetivoBueno, desbordado], [])).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorEsperados);
    expect(error).toMatchObject({ codigo: "VALOR_FUERA_DE_RANGO" });
    expect(String((error as Error).message)).not.toMatch(/1000001|1\.000001/);
    expect(await contar(buena.id, mala.id)).toBe(0);
  });

  it("una cantidad mayor que el tope de BIGINT (9.223.372.036.854.775.808 acciones): VALOR_FUERA_DE_RANGO y nada escrito", async () => {
    const a = await especieNueva();
    await guardarCuotas(db, dueno, idsDe(a), [{ especie: a.nemotecnico, valor: "0.000001" }], sinRecalculo, HOY_NEGOCIO);
    const objetivo = await objetivoDe(a, 9_223_372_036_854_775_808n);
    expect(objetivo.cantidad).toBe(9_223_372_036_854_775_808n);
    await expect(guardarPlan(db, planificar([objetivo], []))).rejects.toMatchObject({ codigo: "VALOR_FUERA_DE_RANGO" });
    expect(await contar(a.id)).toBe(0);
  });
});
