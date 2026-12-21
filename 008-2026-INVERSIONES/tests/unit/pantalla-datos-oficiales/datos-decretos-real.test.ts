// Candado del acople con el lector de C5b (frente datos-oficiales-decretos-pantalla, C6b; revisión code-reviewer, MEDIO):
// datos.ts le pasa a leerDecretos (sin simular) la transacción ya abierta (enEstaTransaccion). Aquí corre el lector REAL
// con una base falsa que solo tiene `$transaction` (cualquier otra cosa revienta) y comprueba:
// - una sola transacción; todas las consultas de los decretos van al mismo tx que las series;
// - enSoloLectura vuelve a pedir SET TRANSACTION READ ONLY dentro de ella (PostgreSQL lo acepta: lo prueba la
//   integración, tests/integracion/datos-oficiales-decretos.test.ts).
// Si el lector de C5b llegara a usar otra cosa de la base que no sea `$transaction`, esto se pone rojo antes que la
// integración: entonces hay que pedirle un lector que reciba el tx. Cifras inventadas; «hoy» es el 17-mar-2021.
import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { datosOficiales } from "@/app/datos-oficiales/datos";
import { baseFalsaLectura } from "../datos-oficiales/base-falsa-lectura";

const HOY = new Date("2021-03-17T00:00:00Z");
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** D-042: las dos especies de la lectura, cada una con SU dominio guardado (la A con uno, la B sin). */
const ESPECIES = [
  { id: "ins-a", nemotecnico: "FICTA", nombre: "Ficticia A", dominioEmisor: "emisor-ficticio.test" },
  { id: "ins-b", nemotecnico: "FICTB", nombre: "Ficticia B", dominioEmisor: null },
];

function base(proximos: readonly Record<string, unknown>[] = []) {
  const { db: lector } = baseFalsaLectura([]);
  const consultas: string[] = [];
  const sentencias: string[] = [];
  const anotar = <T>(nombre: string, valor: T) => async () => { consultas.push(nombre); return valor; };
  const proximo = {
    id: "dec-p1", instrumentoId: "ins-a", tipo: "ORDINARIO", cuota: 1, valorPorAccion: new Prisma.Decimal("41.37"), moneda: "COP", fechaAnuncio: dia("2021-03-03"),
    fechaEx: dia("2021-03-24"), fechaPago: dia("2021-03-31"), referenciaOficial: "https://www.bvc.com.co/ficticio/c6b-real", version: 1, anulada: false,
    reemplazadoEn: null, instrumento: { nemotecnico: "FICTA" },
  };
  const pedidosDeEspecies: unknown[] = [];
  let decretos = 0;
  const tx = {
    ...lector,
    $executeRaw: async (partes: TemplateStringsArray) => { sentencias.push(partes.join("")); return 0; },
    // La primera lectura de decretos es la del cruce (sin filas); la segunda, la de los próximos.
    dividendoDecretado: { findMany: async () => { consultas.push("dividendoDecretado.findMany"); decretos += 1; return decretos === 2 ? [proximo, ...proximos] : []; } },
    dividendo: { findMany: anotar("dividendo.findMany", []), aggregate: anotar("dividendo.aggregate", { _max: { fechaPago: null } }) },
    cargaArchivo: { groupBy: anotar("cargaArchivo.groupBy", []) },
    orden: { findMany: anotar("orden.findMany", []) },
    lote: { findMany: anotar("lote.findMany", []) },
    instrumento: { findMany: async (args: unknown) => { consultas.push("instrumento.findMany"); pedidosDeEspecies.push(args); return ESPECIES; } },
  };
  let transacciones = 0;
  const conTransaccion = { $transaction: async (leer: (t: typeof tx) => Promise<unknown>) => { transacciones += 1; return leer(tx); } };
  const db = new Proxy(conTransaccion, {
    get: (o, k) => {
      if (k === "$transaction") return o.$transaction;
      throw new Error(`la pantalla tocó la base fuera de la transacción: ${String(k)}`);
    },
  }) as unknown as PrismaClient;
  return { db, consultas, sentencias, pedidosDeEspecies, transacciones: () => transacciones };
}

describe("datosOficiales con el lector real de C5b", () => {
  it("una sola transacción; los decretos se leen en el mismo tx que las series", async () => {
    const b = base();
    const vista = await datosOficiales(b.db, HOY);
    expect(b.transacciones()).toBe(1);
    expect(b.sentencias).toEqual(["SET TRANSACTION READ ONLY", "SET TRANSACTION READ ONLY"]);
    expect(b.consultas).toEqual([
      "dividendoDecretado.findMany", "dividendo.findMany", "cargaArchivo.groupBy", "dividendo.aggregate",
      "dividendoDecretado.findMany", "orden.findMany", "lote.findMany", "instrumento.findMany",
    ]);
    expect(vista.decretos).toEqual({
      desde: "2020-03-17", cruce: [], sinTenencia: 0, proximosUsd: [],
      proximos: [{
        clave: "dec-p1", especie: "FICTA", tipo: "ORDINARIO", cuota: 1, valorPorAccion: "41.37", fechaEx: "2021-03-24", fechaPago: "2021-03-31",
        referencia: "https://www.bvc.com.co/ficticio/c6b-real", dominioEmisor: "emisor-ficticio.test", version: 1, tenencia: "0", brutoEstimado: "0",
      }],
    });
  });

  it("D-042 · la lectura de las especies pide también su dominio (y solo lo que pinta la pantalla), en el mismo tx", async () => {
    const b = base();
    await datosOficiales(b.db, HOY);
    expect(b.pedidosDeEspecies).toEqual([{ where: { id: { in: ["ins-a"] } }, select: { id: true, nemotecnico: true, nombre: true, dominioEmisor: true } }]);
  });

  it("D-042 · cada próximo lleva el dominio de SU especie: la A el suyo y la B (sin dominio) null; ninguno toma el de otra", async () => {
    const otra = { id: "dec-p2", instrumentoId: "ins-b", tipo: "ORDINARIO", cuota: 1, valorPorAccion: new Prisma.Decimal("10"), moneda: "COP", fechaAnuncio: dia("2021-03-03"), fechaEx: dia("2021-03-25"), fechaPago: dia("2021-04-01"), referenciaOficial: "https://emisor-ficticio.test/x", version: 1, anulada: false, reemplazadoEn: null, instrumento: { nemotecnico: "FICTB" } };
    const vista = await datosOficiales(base([otra]).db, HOY);
    expect(vista.decretos.proximos.map((p) => [p.especie, p.dominioEmisor])).toEqual([["FICTA", "emisor-ficticio.test"], ["FICTB", null]]);
  });
});
