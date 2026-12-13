/**
 * D-038 ALTO-1 · solo el TIPO de la transacción que entrega `enFotoYGuardar` a `guardar` (ya de lectura-escritura). Es la ÚNICA que acepta `insertarSimulacion`:
 * un `db` o el tx crudo de otro `$transaction` no compilan donde se pide `TxGuardado`. El ÚNICO cast a este tipo está en transaccion.ts.
 * Vive aparte para que guardar.ts no importe transaccion.ts (camino-unico.candado.test.ts: solo simular-y-guardar.ts importa guardar.ts y transaccion.ts).
 */
import type { Prisma } from "@prisma/client";

declare const marcaTx: unique symbol;

export type TxGuardado = Prisma.TransactionClient & { readonly [marcaTx]: true };
