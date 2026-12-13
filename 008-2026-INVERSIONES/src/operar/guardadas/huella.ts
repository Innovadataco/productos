/**
 * D-038 · la huella de una simulación guardada: sha256 del JSON canónico de {formato, entradas, precio, versiones}, con el
 * mismo canónico que la huella de los hechos de la IA (src/ia/hash.ts). Quien la recalcule desde la fila obtiene la misma.
 * El canónico solo admite texto, booleanos, null y enteros seguros: un Decimal, un Date, un bigint o un número con decimales
 * lanzan TypeError (cierra en fallo; los decimales van en texto). Puro.
 */
import { jsonCanonico, sha256Hex } from "@/ia/hash";
import type { EntradasGuardadas, PrecioUsado, VersionesGuardadas } from "./tipos";

/**
 * La versión del formato de la fila (`^simulacion-guardada-v[1-9][0-9]{0,2}$`). D-039 fase 2 (G4): sigue en v1. Los cambios de forma de lo que se guarda en la fase 1 y la 2 (el plan, la caja, el portafolio, `recortadas`)
 * se versionan con `versiones.veredicto` (la v4 es la fila del dueño); este formato solo cambia si cambia cómo se calcula la huella o la estructura de las columnas.
 */
export const FORMATO_SIMULACION = "simulacion-guardada-v1";

export interface PartesDeLaHuella {
  readonly formato: string;
  readonly entradas: EntradasGuardadas;
  readonly precio: PrecioUsado;
  readonly versiones: VersionesGuardadas;
}

export function huellaSimulacion({ formato, entradas, precio, versiones }: PartesDeLaHuella): string {
  return sha256Hex(jsonCanonico({ formato, entradas, precio, versiones }));
}

/** Lo que se guarda es exactamente lo que se hashea: JSON.parse del canónico (copia profunda, sin `undefined`). */
export function jsonGuardado<T>(valor: T): T {
  return JSON.parse(jsonCanonico(valor)) as T;
}
