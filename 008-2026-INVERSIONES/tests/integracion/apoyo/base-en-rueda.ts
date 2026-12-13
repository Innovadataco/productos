// Base de fechas relativas para las pruebas de integración que importan órdenes de Trii. La fecha de operación de una orden
// es la primera rueda siguiente a la hora en que se puso (src/importacion/trii/fecha-operacion.ts): si el día de una orden
// cae en fin de semana o en festivo, la orden opera otro día y una búsqueda por `fechaOperacion` no la encuentra. Estas
// pruebas ponen sus órdenes a las 10:00 a. m. (dentro de la rueda), así que solo el DÍA decide: `baseEnRueda` elige la
// primera base, desde la candidata, cuyos días de órdenes son todos de rueda según calendario_bvc.
import { calendarioBvc } from "@/plan/lectura";
import { sumarDias } from "@/plan/fechas";
import { esDiaHabil } from "@/precios/horario";
import type { CalendarioBvc } from "@/precios/negociacion";
import type { PrismaClient } from "@prisma/client";

/** Cuántos días se avanza, como máximo, buscando una base: hay rueda casi todos los días, así que sobra. */
const TOPE_DIAS_BUSQUEDA = 120;

const esDeRueda = (dia: Date, calendario: CalendarioBvc): boolean =>
  calendario.aniosCubiertos.has(dia.getUTCFullYear()) && esDiaHabil(dia, calendario.noHabiles);

/** Primera base, desde `candidata` (inclusive), tal que `base + n` es día de rueda para cada `n` de `desfases`. */
export function baseEnRueda(candidata: Date, desfases: readonly number[], calendario: CalendarioBvc): Date {
  for (let avance = 0; avance < TOPE_DIAS_BUSQUEDA; avance++) {
    const base = sumarDias(candidata, avance);
    if (desfases.every((n) => esDeRueda(sumarDias(base, n), calendario))) return base;
  }
  throw new Error("No hay una base con todos los días de las órdenes en rueda: revise que calendario_bvc cubra los años de la prueba");
}

/**
 * La base de una corrida: la candidata, o la fijada con INV_PRUEBA_BASE=AAAA-MM-DD si es posterior (para reproducir una
 * falla en un día concreto), corrida hasta una rueda con el calendario sembrado en la base de pruebas.
 */
export async function baseDeLaCorrida(db: PrismaClient, candidata: Date, desfases: readonly number[]): Promise<Date> {
  const fijada = process.env.INV_PRUEBA_BASE ? new Date(`${process.env.INV_PRUEBA_BASE}T00:00:00.000Z`) : null;
  const desde = fijada && fijada.getTime() > candidata.getTime() ? fijada : candidata;
  return baseEnRueda(desde, desfases, await calendarioBvc(db));
}
