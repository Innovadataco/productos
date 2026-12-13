/**
 * «Mi plan» · tipos del núcleo puro. Una fila por especie, con palabras del dueño (comprar, vender, hasta, nota), y los
 * generales del portafolio. Sin enums de la base: el servidor traduce a reglas del plan (reglas-de-fila.ts) y de vuelta
 * (fila-de-reglas.ts). Solo tipos: los importan servidor y cliente.
 */
export type SiNo = "SI" | "NO";
export type SentidoPrecio = "BAJO" | "SOBRE";

/** Lo que condiciona vender: un precio (lo evalúa el sistema) o un texto (queda escrito y no se evalúa). */
export type SoloSi =
  | {
      readonly tipo: "PRECIO";
      readonly sentido: SentidoPrecio;
      /** Decimal canónico de la base («1250.5»). */
      readonly nivel: string;
      /** Entero como texto; nulo = todas. «La mitad» es una nota: el veredicto no calcula la cantidad. */
      readonly cantidad: string | null;
    }
  | { readonly tipo: "TEXTO"; readonly texto: string };

export type CampoPorDefinir = "COMPRAR" | "VENDER" | "HASTA";

export interface FilaEspecie {
  readonly especieId: string;
  /** Nulo = por definir (la propuesta no pudo leerlo): la fila no se guarda así. */
  readonly comprar: SiNo | null;
  readonly vender: SiNo | "SOLO_SI" | null;
  /** Solo con `vender === "SOLO_SI"`. */
  readonly soloSi: SoloSi | null;
  /** AAAA-MM-DD, ese día incluido; rige para los «No» y el «solo si». Nulo = sin fecha. */
  readonly hasta: string | null;
  /** El plazo de la regla vieja era un texto que no se puede leer como fecha. */
  readonly hastaPorDefinir: boolean;
  /** Nota corta; vacía = sin nota. */
  readonly nota: string;
}

/** Lo del portafolio entero: el mínimo por orden, sus excepciones y «sin tope de peso». */
export interface Generales {
  /** Decimal canónico de la base; nulo = sin mínimo. */
  readonly minimo: string | null;
  readonly excepciones: readonly string[];
  readonly sinTopeDePeso: boolean;
}

export const camposPorDefinir = (f: FilaEspecie): CampoPorDefinir[] => [
  ...(f.comprar === null ? (["COMPRAR"] as const) : []),
  ...(f.vender === null ? (["VENDER"] as const) : []),
  ...(f.hastaPorDefinir ? (["HASTA"] as const) : []),
];
