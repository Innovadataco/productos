/** Listas cerradas del radicado: el esquema, el lector y las instrucciones salen de aquí. */
export const POSTURAS = Object.freeze(["a_favor", "en_contra", "sin_postura", "no_habla_de_el"] as const);
export const GRAVEDADES = Object.freeze(["baja", "media", "alta"] as const);
/** Lo agrega el código a toda lista de temas. */
export const TEMA_OTRO = "otro";

export type Postura = (typeof POSTURAS)[number];
export type Gravedad = (typeof GRAVEDADES)[number];

export interface Clasificacion {
  readonly postura: Postura;
  readonly tema: string;
  readonly gravedad: Gravedad;
  readonly ordenesEscondidas: boolean;
}
/** La publicación a la que responde o que cita la mención, y nada más. */
export interface Contexto {
  readonly tipo: "respuesta" | "cita";
  readonly autor: "la_persona" | "otra_cuenta";
  readonly texto: string;
}
