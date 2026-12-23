// Apoyo de las pruebas de la vigencia OFICIAL de la TRM con `hasta` nulo (abierta). No es una prueba. SOLO datos ficticios.
// El contrato del rojo (apoyo-montos-referencia.ts, que no se toca) tipa `hasta: Date`; src/esperados/union.ts admite `Date | null`. Esta es la única costura de tipos.
import type { Prisma } from "@prisma/client";
import type { TrmOficial } from "./apoyo-union";

/** Un mapa de TRM oficial con UNA vigencia abierta: su `desde` (AAAA-MM-DD) y su valor, sin `hasta`. */
export const trmAbierta = (desde: string, valor: Prisma.Decimal): TrmOficial => new Map([[desde, { valor, hasta: null }]]) as unknown as TrmOficial;
