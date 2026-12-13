// D-039 fase 2 · la fila de la base (Prisma) como la ve el detector de claves-del-portafolio: las columnas de la fila del dueño, con el bigint y los Decimal en texto; con `id`, `numero` (texto) y `creadaEn` (ISO)
// Datos de la prueba.
import type { Prisma } from "@prisma/client";

type FilaPrisma = Prisma.SimulacionGuardadaGetPayload<object>;

export function filaDeLaBase(f: FilaPrisma): Record<string, unknown> {
  return {
    id: f.id,
    numero: f.numero.toString(),
    creadaEn: f.creadaEn.toISOString(),
    usuarioId: f.usuarioId,
    instrumentoId: f.instrumentoId,
    nemotecnico: f.nemotecnico,
    lado: f.lado,
    cantidad: f.cantidad.toString(),
    precioLimite: f.precioLimite.toString(),
    comisionista: f.comisionista,
    saldo: f.saldo === null ? null : f.saldo.toString(),
    fuentePrecio: f.fuentePrecio,
    precioUsado: f.precioUsado === null ? null : f.precioUsado.toString(),
    semilla: f.semilla,
    trayectorias: f.trayectorias,
    huella: f.huella,
    formato: f.formato,
    entradas: f.entradas,
    precio: f.precio,
    versiones: f.versiones,
    resultado: f.resultado,
  };
}

/** Cuánto pesa el árbol de un valor para el detector: el arreglo más largo, los nodos y la profundidad (el detector lanza RangeError a 500 elementos, 20.000 nodos y 12 niveles). */
export function medidaDelArbol(valor: unknown): { readonly maxArreglo: number; readonly nodos: number; readonly profundidad: number } {
  let maxArreglo = 0;
  let nodos = 0;
  let profundidad = 0;
  const ir = (v: unknown, nivel: number): void => {
    nodos += 1;
    profundidad = Math.max(profundidad, nivel);
    if (Array.isArray(v)) {
      maxArreglo = Math.max(maxArreglo, v.length);
      for (const x of v) ir(x, nivel + 1);
    } else if (typeof v === "object" && v !== null) for (const x of Object.values(v)) ir(x, nivel + 1);
  };
  ir(valor, 0);
  return { maxArreglo, nodos, profundidad };
}
