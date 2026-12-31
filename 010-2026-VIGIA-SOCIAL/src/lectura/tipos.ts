/** Contratos de la lectura y el guardado. Los ajustes y la hora siempre entran como argumento. */
import type { TipoPublicacion } from "@/x/esquema";
import type { PaginaLeida } from "@/x/leer";

export interface AjustesLectura {
  readonly ventanaMencionesDias: number;
  /** Lo que una mención puede pasarse de la ventana, entre pedirla y procesarla, sin avisar un hueco. */
  readonly margenVentanaMin: number;
  readonly retencionTextoHoras: number;
  /** Tamaño de página: ciclo normal, primera lectura y sondeo. */
  readonly porPagina: number;
  readonly porPaginaHistoria: number;
  readonly porPaginaSondeo: number;
  /** Lo más que X entrega de menciones; al llegar pudo quedar algo sin recuperar. */
  readonly maximoMenciones: number;
  readonly vueltasParaFalla: number;
  readonly primeraLecturaMaxPropias: number;
  readonly primeraLecturaTopeMicroUsd: number;
  /** 0 apaga la relectura diaria. */
  readonly relecturaPropiasDias: number;
  readonly relecturaHoraMin: number;
  /** La relectura a la hora no busca propias más viejas que esto. */
  readonly relecturaHoraAtrasMaxHoras: number;
  readonly porPaginaRelecturaHora: number;
  /** Lo que espera la relectura a la hora tras no terminar. No toca la pausa común. */
  readonly relecturaHoraEsperaMin: number;
  /** Lo que la cifra de la hora puede guardarse pasado `relecturaHoraAtrasMaxHoras` y seguir contando. */
  readonly relecturaHoraMargenMin: number;
  readonly porPaginaRelecturaDia: number;
  /** Lo más que borra de cada clase una sola sentencia. */
  readonly borradoPorLote: number;
  readonly borradoLotesPorPasada: number;
}

export interface AjustesRecorrido extends AjustesLectura {
  /** Sale de `maximoDePrimeraLectura`: depende de la tarifa de la cuenta. */
  readonly maximoPrimeraLectura: number;
}

export type Fuente = "menciones" | "propias";
export type Modo = "normal" | "sondeo";
export type Desde = { readonly tipo: "id"; readonly id: string } | { readonly tipo: "fecha"; readonly fecha: Date };

export interface Recorrido {
  readonly desde: Desde;
  readonly porPagina: number;
  readonly cursor: string | null;
  /** La marca que quedará si el recorrido termina. */
  readonly candidata: string | null;
  readonly recibidas: number;
  readonly iniciadoEn: Date;
}

export interface EstadoFuente {
  readonly fuente: Fuente;
  readonly marca: string | null;
  /**
   * Hasta cuándo consta que está al día: el inicio del último recorrido terminado, trajera algo o no. En las
   * propias, sin `marca`, es desde dónde se lee: la historia ya terminó o no hubo presupuesto para ella.
   */
  readonly marcaEn: Date | null;
  readonly recorrido: Recorrido | null;
  /** Cursores tirados sin que entre medias terminara un recorrido. */
  readonly vueltas: number;
  readonly descartadas: number;
  /** Las que no pudieron guardarse (`apartar.ts`). Se acumulan, como las descartadas. */
  readonly apartadas: number;
  readonly posibleHueco: boolean;
  /**
   * Se saltó una página que no se entendió, y lo perdido es de este momento o de antes. Las demás causas
   * del hueco pierden lo más viejo; esta puede perder lo de hace un minuto.
   */
  readonly dudosoHasta: Date | null;
  readonly historiaParcial: boolean;
}

export interface ResumenPagina {
  /** Todo lo que X entregó, sirva o no. */
  readonly recibidas: number;
  readonly descartadas: number;
  readonly masNueva: string | null;
  readonly siguiente: string | null;
  readonly fin: PaginaLeida["fin"];
  readonly todaFueraDeVentana: boolean;
  /** Varias recibidas y ninguna legible. */
  readonly ilegible: boolean;
  /** Solo menciones: alguna se pasó de la ventana más que el margen, y no se va a guardar. */
  readonly algunaFueraDeVentana: boolean;
}

export type Origen = "propia" | "mencion";

export interface FilaPublicacion {
  readonly xId: string;
  readonly origen: Origen;
  /** Nulo en las propias. */
  readonly autorXId: string | null;
  readonly tipo: TipoPublicacion;
  readonly conversacionXId: string | null;
  readonly respondeAXId: string | null;
  readonly creadaEn: Date;
  /** Nulo en las propias: no vencen. */
  readonly venceEn: Date | null;
  /** Nulo solo en una republicación propia. Va en claro hasta cifrarlo. */
  readonly texto: string | null;
}

/**
 * Ids de terceros de una publicación propia: viven aparte y vencen.
 * Contrato: solo se insertan junto con una fila de publicación NUEVA. La historia puede volver a traer una
 * propia ya guardada, y eso no debe recrear ids que ya vencieron y se borraron.
 */
export interface RegistroTerceros {
  readonly xId: string;
  readonly respondeAXId: string | null;
  readonly conversacionXId: string | null;
  readonly venceEn: Date;
}

export type Filtrada =
  | { readonly guardar: false; readonly motivo: "mencion_propia" | "fuera_de_ventana" | "autor_ajeno" }
  | {
      readonly guardar: true;
      readonly fila: FilaPublicacion;
      readonly terceros: RegistroTerceros | null;
      /** Nulo en las propias: al leerlas no se deja huella. */
      readonly huellaVenceEn: Date | null;
    };

export interface FechasDePropia {
  readonly creadaEn: Date;
  /** Cuándo se tomó su cifra más nueva. Nula si no tiene ninguna. */
  readonly cifraEn: Date | null;
}

export type Relectura =
  | {
      readonly tipo: "hora";
      readonly desdeFecha: Date;
      readonly hastaFecha: Date;
      readonly porPagina: number;
      /** Para que quepan todas las pendientes. */
      readonly topePaginas: number;
      /** Se anota solo si la lectura terminó: lo que quede se pide después. */
      readonly horaHasta: Date;
    }
  | { readonly tipo: "dia"; readonly desdeFecha: Date; readonly porPagina: number; readonly dia: string };
