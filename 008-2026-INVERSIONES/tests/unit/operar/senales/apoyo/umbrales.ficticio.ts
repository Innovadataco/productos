/**
 * Una fila de umbrales INVENTADA para las pruebas de las señales (D-039): la forma de la tabla de F1, no sus valores.
 * E3' T3 (A6): sale de `leerUmbralesSenales` con un doble (apoyo/lector-umbrales.ficticio.ts), porque `umbralDeFila` solo acepta la fila marcada por el lector.
 * `FILA_FICTICIA` se arma con un await de nivel superior para no tocar a sus usuarios; `filaDe` con cambios es asíncrona (un spread ya no sirve: pierde la marca).
 */
import type { UmbralesSenales } from "@/operar/senales/tipos";
import { filaDelLector, type CambiosFila } from "./lector-umbrales.ficticio";

export const FILA_FICTICIA: UmbralesSenales = await filaDelLector();

export const filaDe = (cambios: CambiosFila = {}): Promise<UmbralesSenales> => filaDelLector(cambios);
