/**
 * El filtro de día de los precios intradía, en un solo sitio: lo usan las barras y el negocio de la meta al leer la respuesta de Yahoo
 * (`yahoo.ts`), el guardado del negocio (`guardar.ts`) y el precio más fresco (`mas-fresco.ts`). Días de Colombia (UTC-5 fijo, sin
 * horario de verano): `fechaEnBogota` del horario.
 */
import { fechaEnBogota } from "../horario";

/** El día de Colombia de un instante en milisegundos: la medianoche UTC de su fecha, comparable entre instantes. */
export const diaCot = (ms: number): number => fechaEnBogota(new Date(ms)).getTime();

/** ¿El instante es de hoy en Colombia (el día de `ahora`) y no es posterior a `ahora`? Una fecha inválida no lo es. */
export function esDeHoyCot(instante: Date, ahora: Date): boolean {
  const ms = instante.getTime();
  return !Number.isNaN(ms) && ms <= ahora.getTime() && diaCot(ms) === diaCot(ahora.getTime());
}
