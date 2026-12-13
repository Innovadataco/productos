// HOJA-SEC B2 · la lectura de UNA especie para la hoja de vida (leerEntradasDeEspecie) pide los cierres «desde el primero»: una base con
// cierres de más (duplicados, una carga mala) no puede traerlos todos al proceso. Tope de filas (TOPE_CIERRES_HOJA, unas 15.000, muy por
// encima de los 10 años de historia que cuentan) y, si hay que cortar, se queda lo MÁS RECIENTE; lo que sale queda en orden ascendente.
// La base es un doble que registra lo que se le pide. Datos inventados.
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { leerEntradasDeEspecie, TOPE_CIERRES_HOJA } from "@/proyecciones/leer";

const HOY = new Date("2027-06-15T00:00:00.000Z");
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const fila = (instrumentoId: string, iso: string, precio: number) => ({ instrumentoId, fecha: dia(iso), precio: new Prisma.Decimal(precio) });

function txDoble(cierres: ReturnType<typeof fila>[], escisiones: unknown[] = []) {
  const vacio = vi.fn().mockResolvedValue([]);
  const cierresFn = vi.fn().mockResolvedValue(cierres);
  const eventos = vi.fn().mockResolvedValue(escisiones);
  const tx = {
    eventoCorporativo: { findMany: eventos }, calendarioBvc: { findMany: vacio }, precioCierre: { findMany: cierresFn }, valorUnidadFondo: { findMany: vacio },
    dividendo: { findMany: vacio }, dividendoDecretado: { findMany: vacio }, orden: { findMany: vacio }, lote: { findMany: vacio },
  };
  return { tx: tx as unknown as Parameters<typeof leerEntradasDeEspecie>[0], cierresFn };
}
const ESPECIE = { instrumentoId: "id-fict-a", nemotecnico: "FICT-A", cantidad: 60n };

describe("leerEntradasDeEspecie · tope de filas de cierres", () => {
  it("el tope es de unas 15.000 filas", () => {
    expect(TOPE_CIERRES_HOJA).toBe(15_000);
  });

  it("pide los cierres con ese tope y del más reciente al más viejo (así lo que se corta es lo más viejo)", async () => {
    const { tx, cierresFn } = txDoble([]);
    await leerEntradasDeEspecie(tx, HOY, ESPECIE, false);
    const pedido = cierresFn.mock.calls[0]![0] as { take?: number; orderBy: readonly Record<string, string>[] };
    expect(pedido.take).toBe(TOPE_CIERRES_HOJA);
    expect(pedido.orderBy[0]).toEqual({ fecha: "desc" });
  });

  it("lo que llega del más reciente al más viejo queda en orden ascendente por día en la acción", async () => {
    const { tx } = txDoble([fila("id-fict-a", "2027-06-14", 12), fila("id-fict-a", "2027-06-11", 11), fila("id-fict-a", "2027-06-10", 10)]);
    const e = await leerEntradasDeEspecie(tx, HOY, ESPECIE, false);
    const accion = e.posiciones[0]!;
    if (accion.tipo !== "ACCION") throw new Error("se esperaba una acción");
    expect(accion.cierres.map((c) => [c.dia.toISOString().slice(0, 10), c.precio])).toEqual([["2027-06-10", 10], ["2027-06-11", 11], ["2027-06-14", 12]]);
  });

  it("con un destino de escisión, cada especie queda en su orden ascendente (el tope es de las dos juntas)", async () => {
    const escision = { origenId: "id-fict-a", destinoId: "id-fict-d", fecha: dia("2027-02-01"), razon: null };
    const { tx } = txDoble([fila("id-fict-d", "2027-06-14", 5), fila("id-fict-a", "2027-06-14", 12), fila("id-fict-d", "2027-06-10", 4), fila("id-fict-a", "2027-06-10", 10)], [escision]);
    const e = await leerEntradasDeEspecie(tx, HOY, ESPECIE, false);
    expect(e.cierresDestino["id-fict-d"]!.map((c) => c.precio)).toEqual([4, 5]);
    const accion = e.posiciones[0]!;
    if (accion.tipo !== "ACCION") throw new Error("se esperaba una acción");
    expect(accion.cierres.map((c) => c.precio)).toEqual([10, 12]);
  });
});
