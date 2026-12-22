/**
 * INV-SPEC-18 · F3a (STUB, ROJO) · el recálculo completo: lee los decretos vigentes (en pesos y en USD) y los anulados, la tenencia, la retención aprendida
 * y la TRM; calcula cada esperado, lo planifica contra lo guardado y, con `aplicar`, lo escribe (guardarPlan). Lo usan el guardado del decreto (origen
 * «decreto», DESPUÉS del COMMIT), el ciclo diario (origen «diario») y scripts/recalcular-esperados.ts (origen «cli»). Lanza «no implementado» hasta la F3b.
 * Contrato que fijan las pruebas (esperados-recalculo-al-guardar.test.ts y cli-recalcular-esperados.test.ts):
 *  - `instrumentoIds` acota el recálculo a esas especies (las que tocó el decreto); sin él, todas las que tienen decreto.
 *  - Sin `aplicar` no escribe nada y dice qué haría (los conteos del plan). Idempotente: contenido igual no escribe.
 *  - La huella es la de huella.ts: solo conteos y código; sin valores, nemotécnicos ni ids.
 *  - Un fallo sube como `ErrorEsperados` con su código (A-Z, 0-9, _); cualquier otro error, como ERROR_INTERNO en la huella, sin su mensaje.
 */
import type { PrismaClient } from "@prisma/client";
import type { OrigenRecalculo } from "./huella";
import type { ConteosPlan } from "./planificar";

export class ErrorEsperados extends Error {
  constructor(readonly codigo: string) {
    super(codigo);
    this.name = "ErrorEsperados";
  }
}

export interface OpcionesRecalculo {
  readonly origen: OrigenRecalculo;
  /** Sin él, ensayo: no escribe. */
  readonly aplicar: boolean;
  readonly instrumentoIds?: readonly string[];
  /** Fecha de negocio en Colombia (pruebas); por omisión, hoy. */
  readonly hoy?: Date;
}

export interface ResultadoRecalculo {
  readonly conteos: ConteosPlan;
  /** Versiones escritas: 0 en el ensayo y en una corrida sin cambios. */
  readonly escritas: number;
  /** `[esperados] origen=… codigo=OK`. */
  readonly huella: string;
}

export async function recalcularEsperados(_db: PrismaClient, _opciones: OpcionesRecalculo): Promise<ResultadoRecalculo> {
  throw new Error("no implementado: INV-SPEC-18 F3");
}
