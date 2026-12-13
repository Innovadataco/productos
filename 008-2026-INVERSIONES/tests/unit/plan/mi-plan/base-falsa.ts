// «Mi plan» · arnés de las pruebas del guardado: `guardarMiPlan` REAL contra una base falsa en memoria (sin Postgres) y el
// veredicto REAL del motor (`estadoDelPlan`). Datos inventados (FICT*), 2027. No es una prueba.
import { Prisma, type PrismaClient } from "@prisma/client";
import { estadoDelPlan } from "@/operar/decision/plan";
import { claveRegla } from "@/plan/importar/mapear";
import { guardarMiPlan } from "@/plan/mi-plan/guardar";
import type { PedidoMiPlan } from "@/plan/mi-plan/leer-pedido";
import type { FilaEspecie } from "@/plan/mi-plan/tipos";
import type { DatosRegla } from "@/plan/validar";

export const HOY = new Date("2027-06-09T00:00:00Z");
export const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
export const regla = (c: Partial<DatosRegla> & Pick<DatosRegla, "accion" | "detalle">, especie: string | null = "FICT-A"): DatosRegla => ({ instrumentoId: especie, condicion: "NINGUNA", nivel: null, cantidad: null, plazoHasta: null, ...c });
export const fila = (c: Partial<FilaEspecie> = {}, especieId = "FICT-A"): FilaEspecie => ({ especieId, comprar: "SI", vender: "SI", soloSi: null, hasta: null, hastaPorDefinir: false, nota: "", ...c });
export const porEspecie = (f: FilaEspecie, versionBase = 1): PedidoMiPlan => ({ versionBase, especie: f.especieId, filas: [f], generales: null });
export const porTodo = (filas: FilaEspecie[], versionBase = 1): PedidoMiPlan => ({ versionBase, especie: null, filas, generales: { minimo: null, excepciones: [], sinTopeDePeso: false } });
export const claves = (rs: readonly DatosRegla[]): string[] => rs.map(claveRegla).sort();

export function baseFalsa(reglas: readonly DatosRegla[], especies: readonly string[] = ["FICT-A", "FICT-B"]) {
  const escritas: DatosRegla[][] = [];
  const filas = reglas.map((x) => ({ ...x, nivel: x.nivel === null ? null : new Prisma.Decimal(x.nivel) }));
  const ultima = { id: "v1", version: 1, vigenteDesde: dia("2027-01-04") };
  const falsa = {
    usuario: { findUnique: async () => ({ rol: "DUENO", activo: true }) },
    planVersion: { findFirst: async () => ultima, create: async ({ data }: { data: { version: number } }) => ({ id: "v2", version: data.version }) },
    instrumento: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.filter((i) => especies.includes(i)).map((id) => ({ id, nemotecnico: id })),
      count: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.filter((i) => especies.includes(i)).length,
    },
    reglaPlan: { findMany: async () => filas.map((x) => ({ ...x })) },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const nuevas: DatosRegla[] = [];
      const tx = { ...falsa, $executeRaw: async () => 0, reglaPlan: { create: async ({ data }: { data: DatosRegla }) => { nuevas.push({ ...data }); return { id: `n${nuevas.length}` }; } } };
      const salida = await fn(tx);
      escritas.push(nuevas);
      return salida;
    },
  };
  return { db: falsa as unknown as PrismaClient, escritas };
}

/** Guarda con la base falsa: las reglas que quedan en la versión nueva, o el código con que se rechazó. */
export async function guardar(reglas: readonly DatosRegla[], pedido: PedidoMiPlan) {
  const b = baseFalsa(reglas);
  try {
    await guardarMiPlan(b.db, "dueno", pedido, { hoy: HOY });
    return { ok: true as const, reglas: b.escritas[0]!, transacciones: b.escritas.length };
  } catch (e) {
    const ep = e as { codigo?: string; errores?: { campo: string; codigo: string }[] };
    return { ok: false as const, codigo: ep.codigo ?? String(e), campos: ep.errores?.map((x) => `${x.campo}:${x.codigo}`) ?? [], transacciones: b.escritas.length };
  }
}

export function veredicto(reglas: readonly DatosRegla[], especie: string, lado: "COMPRAR" | "VENDER", precio: string): string {
  const sim = reglas.map((x, i) => ({ ...x, id: `s${i}`, nivel: x.nivel === null ? null : new Prisma.Decimal(x.nivel) }));
  const orden = { instrumentoId: especie, lado, cantidad: 10n, precioLimite: new Prisma.Decimal(precio) };
  return estadoDelPlan({ reglasAfectadas: [] } as never, sim as never, orden as never, HOY).estado;
}

/** El veredicto de las 2 órdenes por lado en 3 precios: lo que el motor diría de la especie. */
export const veredictos = (reglas: readonly DatosRegla[], especie = "FICT-A"): string[] =>
  (["COMPRAR", "VENDER"] as const).flatMap((lado) => ["100", "500", "1300"].map((p) => `${lado}@${p}:${veredicto(reglas, especie, lado, p)}`));
