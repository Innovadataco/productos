/**
 * Cotejo puro del pedido final: lo guardado de hoy (el precio VIGENTE de cada barra) contra lo que Yahoo trae ahora.
 * Compara por valor (Decimal), no por texto: 990.5 y 990.500000 son el mismo precio. Las tres listas salen de la más vieja a la más nueva.
 */
import { Prisma } from "@prisma/client";
import type { BarraIntradia } from "./yahoo";

/** Una barra guardada de hoy con su precio vigente (el de la última corrección, o el original si no tiene). */
export interface BarraVigente {
  readonly instante: Date;
  readonly precio: string | Prisma.Decimal;
}

/** Una barra cuyo precio Yahoo ya publica distinto del vigente. */
export interface BarraCorregida {
  readonly instante: Date;
  readonly precioAnterior: string;
  readonly precio: string;
}

export interface Cotejo {
  readonly nuevas: readonly BarraIntradia[];
  readonly corregidas: readonly BarraCorregida[];
  /** Los instantes guardados que Yahoo ya no publica (solo se cuentan: la barra guardada no se toca). */
  readonly ausentes: readonly Date[];
}

const porInstante = <T extends { readonly instante: Date }>(a: readonly T[]): T[] => [...a].sort((x, y) => x.instante.getTime() - y.instante.getTime());

export function cotejar(guardadas: readonly BarraVigente[], traidas: readonly BarraIntradia[]): Cotejo {
  const vigentes = new Map(guardadas.map((b) => [b.instante.getTime(), new Prisma.Decimal(b.precio)] as const));
  const traidasPorInstante = new Set(traidas.map((b) => b.instante.getTime()));
  const nuevas: BarraIntradia[] = [];
  const corregidas: BarraCorregida[] = [];
  for (const b of porInstante(traidas)) {
    const vigente = vigentes.get(b.instante.getTime());
    if (vigente === undefined) nuevas.push(b);
    else if (!vigente.equals(new Prisma.Decimal(b.precio))) corregidas.push({ instante: b.instante, precioAnterior: vigente.toFixed(), precio: b.precio });
  }
  const ausentes = porInstante(guardadas).filter((b) => !traidasPorInstante.has(b.instante.getTime())).map((b) => b.instante);
  return { nuevas, corregidas, ausentes };
}
