// INV-SPEC-18 · F3c (ROJO) · B-1 (code-review delta F3c): con DOS sesiones reales, una retiene el candado consultivo que usa guardarPlan (`pg_advisory_xact_lock(hashtext('inv008:esperados'))`)
// y la otra corre el recálculo real con `--aplicar`: su `SET LOCAL lock_timeout = '10s'` vence (SQLSTATE 55P03, que Prisma 5.22 entrega como PrismaClientKnownRequestError P2010 con el
// SQLSTATE en meta.code) y el fallo debe ser el código BASE_OCUPADA, SIN valores (hoy sale como ERROR_INTERNO, diagnóstico mudo). Nada se escribe y, soltado el candado, la misma corrida pasa.
// Costo: el `lock_timeout` está fijo en 10 s en guardar.ts (no se toca src ni se acorta desde la prueba: SET LOCAL lo pisa), así que la prueba espera ~10 s. Datos ficticios; base *_test.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ErrorEsperados, huellaDeFallo } from "@/esperados/errores";
import { recalcularEsperados } from "@/esperados/recalcular";
import { comprarAcciones, crearDueno, exigirBasePruebas, fechasPasadas, guardarCuotas, masDias } from "./apoyo/esperados-siembra";

const db = new PrismaClient();
/** La sesión que retiene el candado: su propio cliente, que se cierra al final aunque la prueba falle. */
const retenedor = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-6);
const NEMO = `FOCU${corrida}`;
const VALOR = "4.291731";
const CANDADO_ESPERADOS = "inv008:esperados";
const LOCK_TIMEOUT_MS = 10_000;
let instrumentoId = "";

interface Retencion {
  /** Suelta el candado (confirma la transacción que lo tiene) y espera a que termine. */
  readonly soltar: () => Promise<void>;
}

/** Toma el candado consultivo en una transacción de la sesión `retenedor` y no lo suelta hasta `soltar()`: vuelve cuando ya lo tiene. */
async function retenerCandado(): Promise<Retencion> {
  let liberar: () => void = () => undefined;
  const compuerta = new Promise<void>((resolver) => {
    liberar = resolver;
  });
  let listo: () => void = () => undefined;
  let fallo: (e: unknown) => void = () => undefined;
  const tomado = new Promise<void>((resolver, rechazar) => {
    listo = resolver;
    fallo = rechazar;
  });
  const transaccion = retenedor
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${CANDADO_ESPERADOS}))`;
        listo();
        await compuerta;
      },
      { timeout: 60_000, maxWait: 10_000 },
    )
    .catch((e: unknown) => fallo(e));
  await tomado;
  return {
    soltar: async () => {
      liberar();
      await transaccion;
    },
  };
}

beforeAll(async () => {
  await exigirBasePruebas(db);
  const dueno = await crearDueno(db, `base-ocupada-${corrida.toLowerCase()}`);
  await comprarAcciones(db, dueno, [{ nemotecnico: NEMO, cantidad: 100, fecha: masDias(new Date(), -100) }], `ocupada-${corrida}`);
  instrumentoId = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO } })).id;
  const r = await guardarCuotas(db, dueno, new Map([[NEMO, instrumentoId]]), [{ especie: NEMO, valor: VALOR, fechas: fechasPasadas() }], async () => undefined);
  if (r.estado !== "APLICADO") throw new Error("La siembra del decreto ficticio no se aplicó");
});
afterAll(async () => {
  await retenedor.$disconnect();
  await db.$disconnect();
});

const filasPropias = (): Promise<number> => db.movimientoEsperado.count({ where: { instrumentoId } });

describe("el recálculo con el candado consultivo retenido por otra sesión", { timeout: 4 * LOCK_TIMEOUT_MS }, () => {
  it("vence el lock_timeout (~10 s) y el fallo es ErrorEsperados BASE_OCUPADA, sin valores ni mensaje; nada se escribe; soltado el candado, la misma corrida escribe", async () => {
    const retencion = await retenerCandado();
    let error: unknown;
    const inicio = performance.now();
    try {
      await recalcularEsperados(db, { origen: "cli", aplicar: true, instrumentoIds: [instrumentoId] });
    } catch (e) {
      error = e;
    } finally {
      await retencion.soltar();
    }
    const espera = performance.now() - inicio;

    expect(error, "debía fallar mientras otra sesión tenía el candado").toBeInstanceOf(ErrorEsperados);
    expect((error as ErrorEsperados).codigo).toBe("BASE_OCUPADA");
    expect((error as ErrorEsperados).message).toBe("BASE_OCUPADA");
    // Esperó el tope del candado (no falló antes por otra causa) y no se quedó esperando para siempre.
    expect(espera).toBeGreaterThanOrEqual(LOCK_TIMEOUT_MS - 1_000);
    expect(espera).toBeLessThan(3 * LOCK_TIMEOUT_MS);

    const huella = huellaDeFallo("cli", error);
    expect(huella).toMatch(/ codigo=BASE_OCUPADA$/);
    const salida = `${(error as Error).message} ${(error as Error).name} ${huella} ${String((error as Error).cause ?? "")}`;
    for (const dato of [NEMO, VALOR, "4.2917", instrumentoId, "lock timeout", "canceling statement", "P2010", "55P03", "Raw query failed", "postgresql://", "inversiones_dev"]) {
      expect(salida, dato).not.toContain(dato);
    }
    expect(await filasPropias(), "el fallo por el candado no escribe nada").toBe(0);

    // CONTROL: con el candado libre la misma corrida pasa (el candado era la única causa).
    const r = await recalcularEsperados(db, { origen: "cli", aplicar: true, instrumentoIds: [instrumentoId] });
    expect(r.huella).toMatch(/ codigo=OK$/);
    expect(await filasPropias()).toBeGreaterThan(0);
  });
});
