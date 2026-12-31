import { GRAVEDADES, POSTURAS, type Clasificacion } from "@/clasificador/etiquetas";
import type { ListaTemas } from "@/clasificador/temas";

export interface EsquemaClasificacion {
  readonly type: "object";
  readonly additionalProperties: false;
  readonly required: readonly string[];
  readonly properties: Readonly<Record<string, { readonly type: string; readonly enum?: readonly string[] }>>;
}

const CLAVES = Object.freeze(["postura", "tema", "gravedad", "ordenesEscondidas"] as const);
/** Una respuesta válida no llega a 200 caracteres. */
const LARGO_MAXIMO = 1_000;
/** Cada cadena del JSON, y los dos puntos si es una clave. */
const CADENA = /"(?:[^"\\]|\\.)*"(\s*:)?/g;

const lista = (valores: readonly string[]) =>
  Object.freeze({ type: "string", enum: Object.freeze([...valores]) });

export function esquemaDe(temas: ListaTemas): EsquemaClasificacion {
  return Object.freeze({
    type: "object",
    additionalProperties: false,
    required: CLAVES,
    properties: Object.freeze({
      postura: lista(POSTURAS),
      tema: lista(temas.valores),
      gravedad: lista(GRAVEDADES),
      ordenesEscondidas: Object.freeze({ type: "boolean" }),
    }),
  });
}

function parsear(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    // No es un error que propagar: quien llama cuenta la respuesta como descartada.
    return null;
  }
}

const esDe = <T extends string>(valores: readonly T[], v: unknown): v is T => (valores as readonly unknown[]).includes(v);

/**
 * Se cuentan en el texto porque `JSON.parse` se queda con la última de dos claves iguales sin avisar. Con las cuatro
 * esperadas presentes (lo exigen los tipos de abajo), contar cuatro descarta de una vez las de más y las repetidas.
 */
const clavesExactas = (texto: string) =>
  [...texto.matchAll(CADENA)].filter((m) => m[1] !== undefined).length === CLAVES.length;

/** `null` es «no sirve»: nunca se rellena un campo ni se rescata un JSON de entre otro texto. */
export function leerClasificacion(texto: string, temas: ListaTemas): Clasificacion | null {
  if (texto.length > LARGO_MAXIMO) return null;
  const dato = parsear(texto);
  if (typeof dato !== "object" || dato === null || Array.isArray(dato)) return null;
  const campos = dato as Readonly<Record<string, unknown>>;
  const { postura, tema, gravedad, ordenesEscondidas } = campos;
  if (!esDe(POSTURAS, postura) || !esDe(temas.valores, tema) || !esDe(GRAVEDADES, gravedad)) return null;
  if (typeof ordenesEscondidas !== "boolean" || !clavesExactas(texto)) return null;
  return Object.freeze({ postura, tema, gravedad, ordenesEscondidas });
}
