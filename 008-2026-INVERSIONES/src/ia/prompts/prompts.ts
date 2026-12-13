/**
 * Los prompts versionados por tipo de resumen, con su hash (sha256 del texto, como lo calcula `armarPedido`). La
 * versión y el hash van al registro (`resumen_ia.prompt_version` y `prompt_hash`). Una versión nueva se agrega a la
 * historia de `tests/unit/ia/validador/prompts.test.ts`; una versión vieja nunca cambia de texto.
 */
import { TIPOS_CIEGOS, type TipoCiego } from "../contrato";
import { esDe } from "../formas";
import type { PromptConHash } from "../generador";
import { sha256Hex } from "../hash";
import { TEXTO_PROMPT_DIARIO, TEXTO_PROMPT_ESCENARIOS, TEXTO_PROMPT_REGLAS, TEXTO_PROMPT_SIMULACION } from "./textos";
import { TEXTO_PROMPT_REGLAS_V4 } from "./textos-reglas-v4";
import { TEXTO_PROMPT_REGLAS_V5 } from "./textos-reglas-v5";
import { TEXTO_PROMPT_REGLAS_V6 } from "./textos-reglas-v6";
import { TEXTO_PROMPT_SIMULACION_V2 } from "./textos-simulacion-v2";
import { TEXTO_PROMPT_SIMULACION_V3 } from "./textos-simulacion-v3";

export const VERSIONES_PROMPT = Object.freeze({
  DIARIO: "resumen-diario-v7",
  REGLAS: "resumen-reglas-v6",
  ESCENARIOS: "resumen-escenarios-v3",
  SIMULACION: "resumen-simulacion-v3",
} as const satisfies Record<TipoCiego, string>);

const conHash = (texto: string, version: string): PromptConHash => Object.freeze({ texto, version, hash: sha256Hex(texto) });

export const PROMPTS: Readonly<Record<TipoCiego, PromptConHash>> = Object.freeze({
  DIARIO: conHash(TEXTO_PROMPT_DIARIO, VERSIONES_PROMPT.DIARIO),
  REGLAS: conHash(TEXTO_PROMPT_REGLAS_V6, VERSIONES_PROMPT.REGLAS),
  ESCENARIOS: conHash(TEXTO_PROMPT_ESCENARIOS, VERSIONES_PROMPT.ESCENARIOS),
  SIMULACION: conHash(TEXTO_PROMPT_SIMULACION_V3, VERSIONES_PROMPT.SIMULACION),
});

/**
 * Las versiones de SIMULACION que ya no son la vigente, con su texto: el v1 (`textos.ts`) y el v2 (`textos-simulacion-v2.ts`, con sus etiquetas viejas fijas), que no cambian, siguen recalculables, de modo
 * que el `prompt_hash` de un registro viejo se puede volver a comprobar. Una versión nueva se agrega; ninguna cambia de texto.
 */
export const PROMPTS_HISTORICOS_SIMULACION: Readonly<Record<string, PromptConHash>> = Object.freeze({
  "resumen-simulacion-v1": conHash(TEXTO_PROMPT_SIMULACION, "resumen-simulacion-v1"),
  "resumen-simulacion-v2": conHash(TEXTO_PROMPT_SIMULACION_V2, "resumen-simulacion-v2"),
});

/**
 * REGLAS v3 (`textos.ts`, con el ejemplo de H01 repetido y sin moldes), v4 (`textos-reglas-v4.ts`, con «de la especie [nombre]» en el molde, que
 * el modelo escribía y equivocaba) y v5 (`textos-reglas-v5.ts`, que decía que el sistema escribe «el número de la regla»): no cambian de texto y siguen recalculables, de modo que el `prompt_hash` de un registro viejo se puede volver a
 * comprobar. Una versión nueva se agrega; ninguna cambia de texto.
 */
export const PROMPTS_HISTORICOS_REGLAS: Readonly<Record<string, PromptConHash>> = Object.freeze({
  "resumen-reglas-v3": conHash(TEXTO_PROMPT_REGLAS, "resumen-reglas-v3"),
  "resumen-reglas-v4": conHash(TEXTO_PROMPT_REGLAS_V4, "resumen-reglas-v4"),
  "resumen-reglas-v5": conHash(TEXTO_PROMPT_REGLAS_V5, "resumen-reglas-v5"),
});

/** La historia de REGLAS: versión → sha256 del texto, la del v3, la del v4 y la del v5 (históricas) y la del v6 (la vigente). */
export const HISTORIAL_REGLAS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries([...Object.values(PROMPTS_HISTORICOS_REGLAS), PROMPTS.REGLAS].map((p) => [p.version, p.hash])),
);

/** La historia de SIMULACION: versión → sha256 del texto, la del v1 y la del v2 (históricas) y la del v3 (la vigente). */
export const HISTORIAL_SIMULACION: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries([...Object.values(PROMPTS_HISTORICOS_SIMULACION), PROMPTS.SIMULACION].map((p) => [p.version, p.hash])),
);

/** El prompt del tipo; un tipo que no existe lanza RangeError (cierra en fallo, sin repetir lo recibido). */
export function promptDe(tipo: TipoCiego): PromptConHash {
  if (!esDe(TIPOS_CIEGOS, tipo)) throw new RangeError("Tipo de resumen sin prompt.");
  return PROMPTS[tipo];
}
