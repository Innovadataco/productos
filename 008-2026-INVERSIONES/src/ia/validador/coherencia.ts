/**
 * Coherencia entre la etiqueta y su dato (validador-v5), sin código nuevo: reglas puras sobre las cláusulas de `clausulasDe`
 * (palabras y citas) y el tipo de cada hecho. Cada una mira solo lo pegado a la cita, para no rechazar un texto que se lee bien.
 * - R1 ETIQUETA.ESPECIE_NO_ES_NOMBRE: una cita que no es un nombre justo después de la palabra «especie» y seguida de otra palabra de la
 *   misma cláusula («de la especie {fecha} de…»). Respeta la plantilla «{S}: peso de la especie {H};», donde el dato cierra la cláusula.
 * - R2 ETIQUETA.NOMBRE_EN_VALOR: un nombre justo después de un verbo copulativo («es {S}», «queda en {S}»).
 * - R3 FORMATO.NOMBRE_REPETIDO: el mismo nombre dos veces en una cláusula (en SIMULACION ya existe por frase y no se repite aquí).
 * - R4 FORMATO.CITA_REPETIDA: el mismo dato (que no es un nombre) dos veces en una frase («{H06} es {H06}»).
 * - R5 FORMATO.FRASE_REPETIDA: dos frases idénticas ya renderizadas (`hayFrasesRepetidas`).
 * - R6 FORMATO.COPULA_MARCA: un verbo copulativo seguido de un verbo de movimiento («es sube»).
 * Devuelve (código, patrón) sin repetir y sin texto del modelo.
 */
import type { CodigoValidador } from "./codigos";
import { esNombre, type HechosPorId } from "./hechos";
import type { Token } from "./texto";

export interface HallazgoCoherencia {
  readonly codigo: Extract<CodigoValidador, "ETIQUETA_NO_COINCIDE" | "FORMATO">;
  readonly patron: string;
}

const COPULATIVOS: ReadonlySet<string> = new Set(["es", "son", "fue", "fueron", "esta", "están", "estan", "está", "queda", "quedó", "quedo", "quedan", "quedaría", "quedaria", "sería", "seria"]);
/** Verbos de movimiento con tilde o sin ambigüedad («baja» y «bajo» también son adjetivos: no cuentan). */
const MOVIMIENTO: ReadonlySet<string> = new Set(["sube", "suben", "subió", "subieron", "subiendo", "bajó", "bajaron", "bajando", "aumenta", "disminuye", "crece", "cae"]);

const palabra = (t: Token | undefined): string | undefined => (t?.tipo === "PALABRA" ? t.texto : undefined);

/** ¿Va un verbo copulativo (con o sin «en») justo antes del token `j`? */
function sigueCopula(clausula: readonly Token[], j: number): boolean {
  const antes = palabra(clausula[j - 1]);
  if (antes === undefined) return false;
  if (COPULATIVOS.has(antes)) return true;
  return antes === "en" && COPULATIVOS.has(palabra(clausula[j - 2]) ?? "");
}

export function revisarCoherencia(clausulas: readonly (readonly Token[])[], porId: HechosPorId, simulacion: boolean): readonly HallazgoCoherencia[] {
  const hallazgos = new Map<string, HallazgoCoherencia>();
  const anotar = (codigo: HallazgoCoherencia["codigo"], patron: string): void => void hallazgos.set(patron, { codigo, patron });
  const datosVistos = new Set<string>();
  for (const clausula of clausulas) {
    const nombresVistos = new Set<string>();
    for (let j = 0; j < clausula.length; j += 1) {
      const token = clausula[j] as Token;
      const actual = token.tipo === "PALABRA" ? palabra(token) : undefined;
      const siguiente = palabra(clausula[j + 1]);
      if (actual !== undefined && siguiente !== undefined && COPULATIVOS.has(actual) && MOVIMIENTO.has(siguiente)) anotar("FORMATO", "FORMATO.COPULA_MARCA");
      if (token.tipo !== "CITA") continue;
      const hecho = porId.get(token.id);
      if (hecho === undefined) continue;
      if (esNombre(hecho)) {
        if (sigueCopula(clausula, j)) anotar("ETIQUETA_NO_COINCIDE", "ETIQUETA.NOMBRE_EN_VALOR");
        if (!simulacion && nombresVistos.has(hecho.presentacion)) anotar("FORMATO", "FORMATO.NOMBRE_REPETIDO");
        nombresVistos.add(hecho.presentacion);
        continue;
      }
      if (palabra(clausula[j - 1]) === "especie" && palabra(clausula[j + 1]) !== undefined) anotar("ETIQUETA_NO_COINCIDE", "ETIQUETA.ESPECIE_NO_ES_NOMBRE");
      if (datosVistos.has(token.id)) anotar("FORMATO", "FORMATO.CITA_REPETIDA");
      datosVistos.add(token.id);
    }
  }
  return Object.freeze([...hallazgos.values()]);
}

/** R5: dos frases iguales, ya renderizadas (sin contar mayúsculas ni espacios de más). */
export function hayFrasesRepetidas(frases: readonly string[]): boolean {
  const normales = frases.map((f) => f.trim().replace(/\s+/gu, " ").toLowerCase());
  return new Set(normales).size < normales.length;
}
