/**
 * INV-SPEC-18 · F3a (STUB, ROJO) · lectura de los movimientos esperados guardados. Lanza «no implementado» hasta la F3b (verde).
 * Contrato que fijan las pruebas (tests/integracion/esperados-ida-vuelta.test.ts):
 *  - `leerEsperados` entrega los VIGENTES (reemplazadoEn nulo) de esas especies, tal como los entiende `planificar` (EsperadoGuardado: con su `clave` y su `version`);
 *    montos y tasa como Decimal exacto, `cantidad` como bigint y `etiquetas` reconstruidas desde `provisional`, `trmDesde` y `retencionOrigen` (no se guardan).
 *  - La lectura de los DECRETOS de la F3b va por dos consultas, una por moneda (DECRETOS_EN_PESOS y DECRETOS_EN_USD), más la de los anulados:
 *    lo exige tests/unit/datos-oficiales/decretos/lecturas-esperados.candado.test.ts.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import type { EsperadoGuardado } from "./planificar";

export type LectorEsperados = PrismaClient | Prisma.TransactionClient;

export async function leerEsperados(_db: LectorEsperados, _instrumentoIds: readonly string[]): Promise<readonly EsperadoGuardado[]> {
  throw new Error("no implementado: INV-SPEC-18 F3");
}
