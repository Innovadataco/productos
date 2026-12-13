import "server-only";
/**
 * Configuración de la puerta nube (la API de Claude): la llave, de UNA variable propia y de nada más del entorno. Nunca
 * se toma `ANTHROPIC_API_KEY` ni otra credencial del entorno de Anthropic. Sin control de gasto (D-032): no hay tope.
 *
 * Cierra en apagado: sin llave la puerta queda apagada. Un valor mal formado tampoco se corrige ni se recorta: apaga la
 * puerta con su código, que queda en el registro.
 *
 * La llave va envuelta en `LlaveNube`: un campo privado que no sale en JSON, en texto, en `inspect` ni en las claves del
 * objeto. Solo el transporte la revela, para la cabecera del pedido (lo cuida el candado de la frontera).
 */
import { inspect } from "node:util";
import { revisarAjustesNube, type EsfuerzoNube, type ModeloNube } from "./peticion";

/** La llave de la API de Claude (secreto: va en el archivo de secretos de producción, nunca en el repo). */
export const VARIABLE_LLAVE_NUBE = "INV_IA_NUBE_LLAVE";

export const MAX_LARGO_LLAVE_NUBE = 256;
/** ASCII visible, sin espacios: lo que no cumpla apaga la puerta (no se recorta un salto de línea). */
const PATRON_LLAVE = /^[\x21-\x7e]+$/;
export const CODIGOS_APAGADO_NUBE = Object.freeze([
  "SIN_LLAVE", "LLAVE_INVALIDA", "CLIENTE_NO_CONSTRUIDO", "AJUSTES_INVALIDOS",
] as const);
export type CodigoApagadoNube = (typeof CODIGOS_APAGADO_NUBE)[number];

const OCULTA = "[LLAVE_OCULTA]";

/** La llave de la API, envuelta: solo `revelar()` la devuelve. */
export class LlaveNube {
  readonly #valor: string;

  /** Solo `desdeTexto` construye, después de validar. */
  private constructor(valor: string) {
    this.#valor = valor;
    Object.freeze(this);
  }

  /** La llave si el texto es válido (ASCII visible, de 1 a 256 caracteres); si no, null. */
  static desdeTexto(texto: string): LlaveNube | null {
    if (typeof texto !== "string" || texto.length > MAX_LARGO_LLAVE_NUBE || !PATRON_LLAVE.test(texto)) return null;
    return new LlaveNube(texto);
  }

  /** ¿Es una LlaveNube de verdad? La marca es el campo privado: una imitación no lo tiene. */
  static es(valor: unknown): valor is LlaveNube {
    return typeof valor === "object" && valor !== null && #valor in valor;
  }

  /** Solo para la cabecera del pedido (transporte). */
  revelar(): string {
    return this.#valor;
  }

  toJSON(): string {
    return OCULTA;
  }

  toString(): string {
    return OCULTA;
  }

  [inspect.custom](): string {
    return OCULTA;
  }
}

/**
 * Lista: la llave y, opcionales, el modelo y el esfuerzo de la configuración de la IA (sin ellos, opus y esfuerzo bajo).
 */
export type ConfigNube =
  | { readonly lista: true; readonly llave: LlaveNube; readonly modelo?: ModeloNube; readonly esfuerzo?: EsfuerzoNube }
  | { readonly lista: false; readonly detalle: CodigoApagadoNube };

const apagada = (detalle: CodigoApagadoNube): ConfigNube => Object.freeze({ lista: false, detalle });

/** Lo que pone la configuración vigente de la IA (`config_ia`): el modelo y el esfuerzo. */
export interface AjustesConfigNube {
  readonly modelo: ModeloNube;
  readonly esfuerzo: EsfuerzoNube;
}

/**
 * La configuración de la nube con la llave del entorno (SOLO `INV_IA_NUBE_LLAVE`) y el modelo y el esfuerzo de la
 * configuración de la IA. Pura: no lanza. Sin llave, apagada.
 */
export function configNubeDesde(entorno: Readonly<Record<string, string | undefined>>, ajustes: AjustesConfigNube): ConfigNube {
  const textoLlave = entorno[VARIABLE_LLAVE_NUBE];
  if (textoLlave === undefined || textoLlave === "") return apagada("SIN_LLAVE");
  const llave = LlaveNube.desdeTexto(textoLlave);
  if (llave === null) return apagada("LLAVE_INVALIDA");
  const elegidos = revisarAjustesNube({ modelo: ajustes.modelo, esfuerzo: ajustes.esfuerzo });
  if (elegidos === null) return apagada("AJUSTES_INVALIDOS");
  return Object.freeze({ lista: true, llave, modelo: elegidos.modelo, esfuerzo: elegidos.esfuerzo });
}
