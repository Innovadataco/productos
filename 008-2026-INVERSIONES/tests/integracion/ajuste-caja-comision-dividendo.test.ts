// Reglas de la base para el ajuste de caja de la comisión de dividendo de Trii (INV-SPEC-28, F1) contra la base de
// PRUEBAS. NO se corrió al escribirla (necesita la base de pruebas con las migraciones 20261227230000 y 20261227230100).
// - ajuste_caja_comision_dividendo_chk: COMISION_DIVIDENDO_TRII exige referenciaEvidencia = dividendo:<minúsculas y dígitos>
//   y un monto sin NaN; el signo no se fija (el estimado es negativo, una corrección puede ser positiva);
// - las demás categorías no se ven afectadas (sin referencia siguen pasando);
// - ajuste_caja sigue siendo de solo inserción.
// Cada caso corre en una transacción que se deshace: no deja filas. Datos inventados.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PrismaClient();
const corrida = Date.now().toString(36);
let n = 0;
const unico = () => `${corrida}-${(n += 1)}`;
const dec = (v: string) => new Prisma.Decimal(v);

type Tx = Prisma.TransactionClient;
class Deshacer extends Error {}

/** Corre `cuerpo` en una transacción que siempre se deshace; devuelve el error que lanzó o null. */
async function enTransaccionDeshecha(cuerpo: (tx: Tx) => Promise<void>): Promise<string | null> {
  let error: string | null = null;
  try {
    await db.$transaction(
      async (tx) => {
        try {
          await cuerpo(tx);
        } catch (e) {
          error = e instanceof Error ? e.message : String(e);
        }
        throw new Deshacer();
      },
      { timeout: 20_000 },
    );
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  return error;
}

const FECHA = new Date("2027-06-10T00:00:00Z");
const usuario = (tx: Tx) => tx.usuario.create({ data: { email: `reglas-comision-div-${unico()}@ejemplo.invalid`, rol: "DUENO" } });

async function comision(tx: Tx, datos: Partial<Prisma.AjusteCajaUncheckedCreateInput> = {}) {
  const u = await usuario(tx);
  return tx.ajusteCaja.create({
    data: { fecha: FECHA, monto: dec("-238"), categoria: "COMISION_DIVIDENDO_TRII", fuente: "INFERIDO", motivo: "comisión ficticia", referenciaEvidencia: "dividendo:abc123", creadoPorId: u.id, ...datos },
  });
}

beforeAll(async () => {
  const nombreBase = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombreBase.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombreBase}»: solo bases *_test`);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("ajuste_caja · COMISION_DIVIDENDO_TRII · control positivo", () => {
  it("acepta dividendo:abc123 con un monto negativo (el estimado)", async () => {
    expect(await enTransaccionDeshecha(async (tx) => void (await comision(tx)))).toBeNull();
  });

  it("acepta un monto positivo: una corrección sobre un estimado puede serlo (el signo no se fija)", async () => {
    expect(await enTransaccionDeshecha(async (tx) => void (await comision(tx, { monto: dec("45.5"), fuente: "EXTRACTO" })))).toBeNull();
  });
});

describe("ajuste_caja · COMISION_DIVIDENDO_TRII · el CHECK ajuste_caja_comision_dividendo_chk", () => {
  it("rechaza la categoría sin referenciaEvidencia", async () => {
    const error = await enTransaccionDeshecha(async (tx) => void (await comision(tx, { referenciaEvidencia: null })));
    expect(error).toMatch(/ajuste_caja_comision_dividendo_chk/);
  });

  it.each([
    ["sin el prefijo", "abc123"],
    ["con otro prefijo", "decreto:abc123"],
    ["sin id", "dividendo:"],
    ["con mayúsculas", "dividendo:ABC123"],
    ["con un carácter fuera de [a-z0-9]", "dividendo:abc-123"],
    ["con texto detrás", "dividendo:abc123 extra"],
    ["con texto delante", "x dividendo:abc123"],
    ["con un salto de línea detrás", "dividendo:abc123\nx"],
  ])("rechaza una referencia %s", async (_caso, referencia) => {
    const error = await enTransaccionDeshecha(async (tx) => void (await comision(tx, { referenciaEvidencia: referencia })));
    expect(error).toMatch(/ajuste_caja_comision_dividendo_chk/);
  });

  it("rechaza un monto NaN (NaN <> 0 es verdadero en PostgreSQL y el CHECK monto <> 0 lo dejaría pasar)", async () => {
    const error = await enTransaccionDeshecha(async (tx) => {
      const u = await usuario(tx);
      await tx.$executeRaw`INSERT INTO "ajuste_caja" ("id", "fecha", "monto", "categoria", "fuente", "motivo", "referenciaEvidencia", "creadoPorId") VALUES (${unico()}, ${FECHA}, 'NaN'::numeric, 'COMISION_DIVIDENDO_TRII', 'INFERIDO', 'comisión ficticia', 'dividendo:abc123', ${u.id})`;
    });
    expect(error).toMatch(/ajuste_caja_comision_dividendo_chk/);
  });

  it("no afecta a las otras categorías: un OTRO sin referencia sigue pasando", async () => {
    const error = await enTransaccionDeshecha(async (tx) => void (await comision(tx, { categoria: "OTRO", referenciaEvidencia: null })));
    expect(error).toBeNull();
  });
});

describe("ajuste_caja · solo inserción (sigue vigente con la categoría nueva)", () => {
  it("un ajuste de comisión no se cambia ni se borra", async () => {
    expect(
      await enTransaccionDeshecha(async (tx) => {
        const a = await comision(tx);
        await tx.ajusteCaja.update({ where: { id: a.id }, data: { monto: dec("-300") } });
      }),
    ).toMatch(/solo inserción/);
    expect(
      await enTransaccionDeshecha(async (tx) => {
        const a = await comision(tx);
        await tx.ajusteCaja.delete({ where: { id: a.id } });
      }),
    ).toMatch(/solo inserción/);
  });
});
