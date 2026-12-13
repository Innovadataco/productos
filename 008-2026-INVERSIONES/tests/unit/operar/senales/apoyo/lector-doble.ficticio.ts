/**
 * E3' T3 · el doble de `findFirst` de la tabla de umbrales, SIN imports de ejecución (solo tipos): así lo puede traer un `vi.mock` del propio módulo de umbrales sin ciclo.
 * Los cinco decimales se simulan con `{ toNumber }` para poder pasar también valores mal formados (NaN, negativos) que un Decimal no admite. Datos INVENTADOS.
 */
import type { LectorUmbralesSenales } from "@/operar/senales/umbrales";

export const VALORES_V1_FICTICIOS = {
  id: "umbral-ficticio-1",
  version: 1,
  dividendoDiasAviso: 15,
  comisionPctAviso: 1,
  historiaDistanciaPctAviso: 10,
  puntasDiferenciaPctAviso: 2,
  puntasBandaPct: 1,
  puntasBandaToleranciaPct: 0.5,
} as const;

export type CambiosFila = { readonly [C in keyof typeof VALORES_V1_FICTICIOS]?: unknown };

const decimalDe = (v: unknown): { toNumber: () => unknown } => ({ toNumber: () => v });

/** Un lector cuya tabla tiene esa única fila; `null` = tabla vacía. */
export const lectorDoble = (fila: Record<string, unknown> | null): LectorUmbralesSenales =>
  ({ umbralSenalVersion: { findFirst: async () => fila } }) as unknown as LectorUmbralesSenales;

/** Un lector con la v1 ficticia (con los cambios que pida la prueba). */
export function lectorDeFilaFicticia(cambios: CambiosFila = {}): LectorUmbralesSenales {
  const v: Record<string, unknown> = { ...VALORES_V1_FICTICIOS, ...cambios };
  return lectorDoble({
    id: v.id,
    version: v.version,
    dividendoDiasAviso: v.dividendoDiasAviso,
    comisionPctAviso: decimalDe(v.comisionPctAviso),
    historiaDistanciaPctAviso: decimalDe(v.historiaDistanciaPctAviso),
    puntasDiferenciaPctAviso: decimalDe(v.puntasDiferenciaPctAviso),
    puntasBandaPct: decimalDe(v.puntasBandaPct),
    puntasBandaToleranciaPct: decimalDe(v.puntasBandaToleranciaPct),
  });
}
