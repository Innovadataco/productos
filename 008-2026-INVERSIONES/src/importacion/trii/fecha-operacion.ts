/**
 * Fecha de operación de una orden de Trii. La columna «Fecha y hora» del CSV es la hora en que se PUSO la orden, no la de
 * su ejecución: una orden de noche, de fin de semana o de un festivo opera en la primera rueda siguiente. Módulo puro.
 * Reutiliza `estadoBolsa` (rueda de `horario-bvc`, con el horario de verano de EE. UU., y días hábiles de `precios/horario`).
 */
import { estadoBolsa } from "../../bolsa/estado-bolsa";
import { fechaEnBogota } from "../../precios/horario";
import type { CalendarioBvc } from "../../precios/negociacion";

export type FechaOperacion =
  | { readonly estado: "OK"; readonly fecha: Date }
  /** El calendario de la BVC no cubre ese año: no se supone ningún día hábil. */
  | { readonly estado: "POR_VERIFICAR"; readonly anio: number };

/** `fecha` a medianoche UTC; si la orden se puso dentro de la rueda o antes de abrir, es su mismo día de Colombia. */
export function fechaDeOperacion(puestaEn: Date, calendario: CalendarioBvc): FechaOperacion {
  const diaPuesta = fechaEnBogota(puestaEn);
  const anioPuesta = diaPuesta.getUTCFullYear();
  if (!calendario.aniosCubiertos.has(anioPuesta)) return { estado: "POR_VERIFICAR", anio: anioPuesta };
  const estado = estadoBolsa(puestaEn, calendario);
  if (estado.tipo !== "CERRADA") return { estado: "OK", fecha: diaPuesta };
  if (estado.abre === null) return { estado: "POR_VERIFICAR", anio: anioPuesta };
  const anio = estado.abre.dia.getUTCFullYear();
  if (!calendario.aniosCubiertos.has(anio)) return { estado: "POR_VERIFICAR", anio };
  return { estado: "OK", fecha: estado.abre.dia };
}
