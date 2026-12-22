/**
 * INV-SPEC-18 · F4 · La señal en el registro cuando la unión descarta esperados (no coinciden con su decreto): es la única pista de que alguien tocó la tabla.
 * UN console.warn de UN argumento, `[esperados] DESCARTADOS CODIGO=n CODIGO=n`, con SOLO los códigos de MOTIVOS_DESCARTE y cuántas veces cayó cada uno,
 * en el orden de MOTIVOS_DESCARTE. Nunca ids, claves, valores, cantidades ni nombres. Sin descartes no dice nada.
 */
import { MOTIVOS_DESCARTE, type MotivoDescarte } from "@/esperados/union";

export function textoDeDescartes(descartados: readonly MotivoDescarte[]): string | null {
  const partes = MOTIVOS_DESCARTE.flatMap((motivo) => {
    const n = descartados.filter((d) => d === motivo).length;
    return n === 0 ? [] : [`${motivo}=${n}`];
  });
  return partes.length === 0 ? null : `[esperados] DESCARTADOS ${partes.join(" ")}`;
}

export function registrarDescartes(descartados: readonly MotivoDescarte[]): void {
  const linea = textoDeDescartes(descartados);
  if (linea !== null) console.warn(linea);
}
