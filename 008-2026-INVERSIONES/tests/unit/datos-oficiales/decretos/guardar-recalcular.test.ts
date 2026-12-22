// INV-SPEC-18 · F3b · guardarDecretos recibe el recálculo de los esperados POR INYECCIÓN y lo llama DESPUÉS del COMMIT, solo si algo se escribió, con las
// especies tocadas y el cliente (no la transacción). Su fallo nunca revierte ni frena el guardado y se registra solo con el código (nunca el mensaje).
// El tipo lo exige: sin `recalcular` no compila (la comprobación es de tipos: la corre `tsc`, no vitest). Base de mentira; datos inventados.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Llavero } from "@/cifrado/llavero";
import type { DecretoLeido } from "@/datos-oficiales/decretos/filas";
import { guardarDecretos, type DecretoResuelto, type EntradaGuardar, type RecalcularTrasGuardar } from "@/datos-oficiales/decretos/guardar";
import { ErrorEsperados } from "@/esperados/errores";

const LLAVERO: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const DECRETO: DecretoLeido = {
  linea: 2, especie: "FICTA", tipo: "ORDINARIO", fechaAnuncio: dia("2027-01-12"), cuota: 1, valorPorAccion: "44", moneda: "COP",
  fechaEx: dia("2027-03-15"), fechaPago: dia("2027-03-29"), referencia: "sfc:ficticio-recalculo", anulada: false, nota: null,
};
const RESUELTO: DecretoResuelto = { instrumentoId: "ins-a", fila: { decreto: DECRETO, crudo: { especie: "FICTA" } } };
const entrada = (recalcular: RecalcularTrasGuardar): EntradaGuardar => ({ usuarioId: "u-1", sha256: "e".repeat(64), resueltos: [RESUELTO], llavero: LLAVERO, recalcular });

/** La versión ya guardada, idéntica a la del CSV: guardar de nuevo no cambia nada (SIN_CAMBIOS). */
const IGUAL = {
  id: "dec-1", instrumentoId: "ins-a", tipo: "ORDINARIO", fechaAnuncio: DECRETO.fechaAnuncio, cuota: 1, version: 1, reemplazadoEn: null,
  valorPorAccion: new Prisma.Decimal("44"), fechaEx: DECRETO.fechaEx, fechaPago: DECRETO.fechaPago, referenciaOficial: DECRETO.referencia,
  moneda: "COP", nota: null, anulada: false, filaFuenteId: "ff-1",
};

/** Una base de mentira: anota el orden «commit» (la transacción terminó) frente a lo que se llame después. */
function baseFalsa(guardadas: readonly Record<string, unknown>[] = []) {
  const orden: string[] = [];
  const tx = {
    $executeRaw: async () => 0,
    dividendoDecretado: { findMany: async () => guardadas, updateMany: async () => ({ count: 1 }), create: async () => ({ id: "nuevo" }) },
    instrumento: { findMany: async () => [{ id: "ins-a", dominioEmisor: null }] },
    cargaArchivo: { create: async () => ({ id: "carga-1" }) },
    filaFuente: { create: async () => ({ id: "ff-nueva" }) },
    filaDeCarga: { create: async () => ({}) },
  };
  const db = {
    $transaction: async (cuerpo: (t: typeof tx) => Promise<unknown>) => {
      const r = await cuerpo(tx);
      orden.push("commit");
      return r;
    },
  } as unknown as PrismaClient;
  return { db, orden };
}

afterEach(() => vi.restoreAllMocks());

describe("guardarDecretos · el recálculo inyectado", () => {
  it("lo llama UNA vez, después del COMMIT, con el cliente de la base y las especies tocadas", async () => {
    const { db, orden } = baseFalsa();
    const recalcular = vi.fn(async (_db: PrismaClient, _ids: readonly string[]) => void orden.push("recalculo"));
    expect(await guardarDecretos(db, entrada(recalcular))).toMatchObject({ estado: "APLICADO" });
    expect(orden).toEqual(["commit", "recalculo"]);
    expect(recalcular).toHaveBeenCalledTimes(1);
    expect(recalcular.mock.calls[0]![0]).toBe(db);
    expect(recalcular.mock.calls[0]![1]).toEqual(["ins-a"]);
  });

  it("no lo llama si nada se escribió (SIN_CAMBIOS) ni si se rechazó", async () => {
    const recalcular = vi.fn(async () => undefined);
    expect(await guardarDecretos(baseFalsa([IGUAL]).db, entrada(recalcular))).toMatchObject({ estado: "SIN_CAMBIOS" });
    const otraVersion = { ...IGUAL, valorPorAccion: new Prisma.Decimal("40"), version: 1 };
    const rota = await guardarDecretos(baseFalsa([{ ...otraVersion, version: 2 }]).db, entrada(recalcular));
    expect(rota).toMatchObject({ estado: "RECHAZADO" });
    expect(recalcular).not.toHaveBeenCalled();
  });

  it("si el recálculo falla, el guardado sigue APLICADO y el log lleva solo el código, nunca el mensaje", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { db } = baseFalsa();
    const r = await guardarDecretos(db, entrada(async () => { throw new Error("FICTA ins-a 44 valor-secreto-ficticio"); }));
    expect(r).toMatchObject({ estado: "APLICADO" });
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toMatch(/^\[esperados\] origen=decreto .* codigo=ERROR_INTERNO$/);
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/secreto|FICTA|ins-a/);
  });

  it("si el módulo del recálculo no carga (MODULO_NO_CARGA), el decreto queda y la huella lo dice", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await guardarDecretos(baseFalsa().db, entrada(async () => { throw new ErrorEsperados("MODULO_NO_CARGA"); }));
    expect(r).toMatchObject({ estado: "APLICADO" });
    expect(String(error.mock.calls[0]![0])).toMatch(/codigo=MODULO_NO_CARGA$/);
  });

  it("el recálculo es obligatorio en el tipo y guardar.ts no carga nada de forma dinámica", () => {
    // @ts-expect-error · sin `recalcular` no compila (lo comprueba tsc)
    const sin: EntradaGuardar = { usuarioId: "u-1", sha256: "e".repeat(64), resueltos: [RESUELTO], llavero: LLAVERO };
    expect(sin.recalcular).toBeUndefined();
    const fuente = readFileSync(new URL("../../../../src/datos-oficiales/decretos/guardar.ts", import.meta.url), "utf8");
    expect(fuente).not.toMatch(/\bimport\s*\(/);
    expect(fuente).not.toMatch(/from\s+"[^"]*esperados\/recalcular"/);
  });
});
