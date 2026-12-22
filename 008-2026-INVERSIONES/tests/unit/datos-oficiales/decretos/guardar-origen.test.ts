// guardarDecretos con origen y versiones esperadas (D1, R3), contra una base de mentira que anota lo que se le pide:
// la carga del formulario lleva su nombre y cada versión el autor (por omisión, quien carga, como el CLI); una versión
// de partida que no es la vigente es CONFLICTO_CONCURRENTE antes de escribir nada; sin esperadas, el CLI no cambia.
// Datos inventados.
import { randomBytes } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import type { Llavero } from "@/cifrado/llavero";
import type { DecretoLeido } from "@/datos-oficiales/decretos/filas";
import { claveDecreto, guardarDecretos, type DecretoResuelto, type EntradaGuardar } from "@/datos-oficiales/decretos/guardar";

const LLAVERO: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const DECRETO: DecretoLeido = {
  linea: 2, especie: "FICTA", tipo: "ORDINARIO", fechaAnuncio: dia("2027-01-12"), cuota: 1, valorPorAccion: "44", moneda: "COP",
  fechaEx: dia("2027-03-15"), fechaPago: dia("2027-03-29"), referencia: "sfc:ficticio-origen", anulada: false, nota: null,
};
const RESUELTO: DecretoResuelto = { instrumentoId: "ins-a", fila: { decreto: DECRETO, crudo: { especie: "FICTA" } } };
const CLAVE = claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 1);
const entrada = (extra: Partial<EntradaGuardar> = {}): EntradaGuardar => ({ usuarioId: "u-carga", sha256: "e".repeat(64), resueltos: [RESUELTO], llavero: LLAVERO, recalcular: async () => undefined, ...extra });

const guardada = (version: number, vigente: boolean) => ({
  id: `dec-${version}`, instrumentoId: "ins-a", tipo: "ORDINARIO", fechaAnuncio: DECRETO.fechaAnuncio, cuota: 1, version, reemplazadoEn: vigente ? null : new Date(),
  valorPorAccion: new Prisma.Decimal("40"), fechaEx: DECRETO.fechaEx, fechaPago: DECRETO.fechaPago, referenciaOficial: DECRETO.referencia, nota: null, anulada: false, filaFuenteId: `ff-${version}`,
});

function baseFalsa(guardadas: readonly Record<string, unknown>[] = []) {
  const creadas: { carga?: Record<string, unknown>; decreto?: Record<string, unknown> } = {};
  let escrituras = 0;
  const tx = {
    $executeRaw: async () => 0,
    dividendoDecretado: {
      findMany: async () => guardadas,
      updateMany: async () => ({ count: 1 }),
      create: async (a: { data: Record<string, unknown> }) => {
        escrituras += 1;
        creadas.decreto = a.data;
        return { id: "nuevo" };
      },
    },
    // D-042: el camino único lee el dominio de la especie dentro de la transacción (aquí, sin dominio: las referencias de estas pruebas son radicados).
    instrumento: { findMany: async () => [{ id: "ins-a", dominioEmisor: null }] },
    cargaArchivo: { create: async (a: { data: Record<string, unknown> }) => ((escrituras += 1), (creadas.carga = a.data), { id: "carga-1" }) },
    filaFuente: { create: async () => ({ id: "ff-nueva" }) },
    filaDeCarga: { create: async () => ({}) },
  };
  const db = { $transaction: async (cuerpo: (t: typeof tx) => Promise<unknown>) => cuerpo(tx) } as unknown as PrismaClient;
  return { db, creadas, escrituras: () => escrituras };
}

describe("guardarDecretos · origen y autor", () => {
  it("sin origen (el CLI): la carga se llama decretos.csv y cada versión la registra quien carga", async () => {
    const { db, creadas } = baseFalsa();
    expect(await guardarDecretos(db, entrada())).toMatchObject({ estado: "APLICADO" });
    expect(creadas.carga).toMatchObject({ nombreArchivo: "decretos.csv", cargadoPorId: "u-carga" });
    expect(creadas.decreto).toMatchObject({ registradoPorId: "u-carga" });
  });

  it("con origen (el formulario): el nombre de la carga y el autor de cada versión salen de él", async () => {
    const { db, creadas } = baseFalsa();
    await guardarDecretos(db, entrada({ origen: { nombreArchivo: "formulario-decretos", registradoPorId: "u-autor" } }));
    expect(creadas.carga).toMatchObject({ nombreArchivo: "formulario-decretos", cargadoPorId: "u-carga" });
    expect(creadas.decreto).toMatchObject({ registradoPorId: "u-autor" });
  });
});

describe("guardarDecretos · versiones esperadas", () => {
  it("una cuota nueva espera 0: si ya hay versiones, CONFLICTO_CONCURRENTE en su línea y nada se escribe", async () => {
    const { db, escrituras } = baseFalsa([guardada(1, true)]);
    const r = await guardarDecretos(db, entrada({ esperadas: new Map([[CLAVE, 0]]) }));
    expect(r).toEqual({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: null, codigo: "CONFLICTO_CONCURRENTE" }] });
    expect(escrituras()).toBe(0);
  });

  it("la versión vigente distinta de la esperada es CONFLICTO_CONCURRENTE; la igual, sigue", async () => {
    const guardadas = [guardada(1, false), guardada(2, true)];
    const mala = baseFalsa(guardadas);
    expect(await guardarDecretos(mala.db, entrada({ esperadas: new Map([[CLAVE, 1]]) }))).toMatchObject({ estado: "RECHAZADO" });
    expect(mala.escrituras()).toBe(0);
    const buena = baseFalsa(guardadas);
    expect(await guardarDecretos(buena.db, entrada({ esperadas: new Map([[CLAVE, 2]]) }))).toMatchObject({ estado: "APLICADO", conteos: { versiones: 1 } });
    expect(buena.creadas.decreto).toMatchObject({ version: 3 });
  });

  it("una clave sin esperada no se mira (el CLI no pasa esperadas)", async () => {
    const { db } = baseFalsa([guardada(1, true)]);
    expect(await guardarDecretos(db, entrada({ esperadas: new Map() }))).toMatchObject({ estado: "APLICADO" });
  });
});
