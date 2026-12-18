import type { CampoUmbralSenal } from "@/operar/senales/umbrales";

/** Lo que /edicion/senales le pasa a su formulario y a sus secciones: solo texto, ya formateado en el servidor (porcentajes con coma, como en la ficha). */
export type ValoresSenales = { readonly [C in CampoUmbralSenal]: string };

export interface VigenteSenales {
  /** La versión vigente (la de mayor número): contra ella se crea la nueva. Nunca es 0: la v1 la siembra la migración. */
  readonly version: number;
  /** Lo que el formulario trae precargado. */
  readonly valores: ValoresSenales;
}

export interface VersionSenalVista {
  readonly version: number;
  /** «11-ene-2027 18:41», hora de Colombia. */
  readonly creada: string;
  readonly motivo: string;
  /** «Dividendo 20 días · Comisión 1,5 % · …». */
  readonly resumen: string;
}

export interface DatosEdicionSenales {
  /** null si la tabla no tiene ninguna fila: no hay versión de partida, así que no se pinta el formulario. */
  readonly vigente: VigenteSenales | null;
  readonly historia: readonly VersionSenalVista[];
  /** La versión recién guardada (de ?guardada=N), si es una de la historia. */
  readonly guardada: number | null;
}
