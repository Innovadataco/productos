/**
 * INV-SPEC-18 · F2 · La huella del recálculo en el log: SOLO conteos y un código. Sin valores, sin nemotécnicos y sin ids.
 * El origen «diario» está reservado: hoy no hay ciclo diario que recalcule; un esperado puede quedar viejo hasta el siguiente guardado de un decreto o la corrida del CLI.
 * `[esperados] origen=decreto|diario|cli nuevos=N versiones=N anulados=N sin_cambios=N provisionales=N revisar=N codigo=OK|<CODIGO>`
 */
import type { ConteosPlan } from "./planificar";

export const ORIGENES_RECALCULO = ["decreto", "diario", "cli"] as const;
export type OrigenRecalculo = (typeof ORIGENES_RECALCULO)[number];

const CODIGO = /^[A-Z][A-Z0-9_]*$/;

/** Un conteo es un entero sin signo: nunca un valor que se cuele como texto. */
function conteo(nombre: string, valor: number): number {
  if (!Number.isSafeInteger(valor) || valor < 0) throw new RangeError(`Conteo inválido: ${nombre}.`);
  return valor;
}

/** `codigo` es OK o un código en mayúsculas (A-Z, 0-9, _): nunca un mensaje libre (RangeError). */
export function huellaDeRecalculo(origen: OrigenRecalculo, conteos: ConteosPlan, codigo: string): string {
  if (!(ORIGENES_RECALCULO as readonly string[]).includes(origen)) throw new RangeError("Origen de recálculo desconocido.");
  if (!CODIGO.test(codigo)) throw new RangeError("El código de la huella debe ser A-Z, 0-9 y _.");
  const campos = [
    ["nuevos", conteos.nuevos],
    ["versiones", conteos.versiones],
    ["anulados", conteos.anulados],
    ["sin_cambios", conteos.sinCambios],
    ["provisionales", conteos.provisionales],
    ["revisar", conteos.revisar],
  ] as const;
  return `[esperados] origen=${origen} ${campos.map(([nombre, valor]) => `${nombre}=${conteo(nombre, valor)}`).join(" ")} codigo=${codigo}`;
}
