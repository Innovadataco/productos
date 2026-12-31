/**
 * Lo que la lectura le pide a quien guarda. Una instancia ve los datos de UN cliente. El texto llega ya
 * cifrado: aquí no hay forma de entregarlo en claro.
 */
import type { Sobre } from "@/cifrado/sobre";
import { ErrorMostrable } from "@/errores";
import type { CifrasX } from "@/x/esquema";
import type { EstadoFuente, FilaPublicacion, Fuente, RegistroTerceros } from "./tipos";

/** Mayor que el peor caso de una página (tres plazos y dos esperas máximas): se renueva con cada guardado. */
export const DURACION_TURNO_MS = 5 * 60_000;

export interface ClaveDePublicacion {
  readonly xId: string;
  readonly huella: Buffer;
}

export interface Conocidas {
  /** Ids de X que ya tienen fila. */
  readonly presentes: ReadonlySet<string>;
  /** Ids de X cuya huella sigue vigente. */
  readonly conHuella: ReadonlySet<string>;
}

export type FilaCifrada = Omit<FilaPublicacion, "texto"> & {
  /** El uuid de la fila: a él queda atado el texto cifrado. */
  readonly id: string;
  readonly textoSobre: Sobre | null;
  readonly llaveVersion: number;
};

export interface PublicacionNueva {
  readonly fila: FilaCifrada;
  readonly terceros: RegistroTerceros | null;
  readonly huella: Buffer;
  readonly huellaVenceEn: Date;
}

export interface CifrasLeidas {
  readonly xId: string;
  readonly leidaEn: Date;
  readonly cifras: CifrasX;
}

export interface LotePagina {
  readonly estado: EstadoFuente;
  readonly nuevas: readonly PublicacionNueva[];
  readonly cifras: readonly CifrasLeidas[];
}

export class ErrorTurnoPerdido extends ErrorMostrable {
  constructor() {
    super("Otro proceso tomó el turno de lectura; esta página no se guardó.");
    this.name = "ErrorTurnoPerdido";
  }
}

export interface Almacen {
  /** `false`: otro lo tiene y no ha vencido. */
  tomarTurno(turnoId: string): Promise<boolean>;
  /** Sin efecto si el turno ya es de otro. */
  soltarTurno(turnoId: string): Promise<void>;
  /** El inicial si la fuente nunca se leyó. */
  leerEstado(fuente: Fuente): Promise<EstadoFuente>;
  consultar(claves: readonly ClaveDePublicacion[]): Promise<Conocidas>;
  /**
   * Todo o nada. Si `turnoId` ya no tiene el turno, `ErrorTurnoPerdido`; si lo tiene, lo renueva.
   * Una nueva cuyo id ya está o cuya huella sigue vigente no se inserta, ni sus terceros ni su huella: así
   * un borrado que entró después de `consultar` manda. Las cifras solo entran si la publicación queda guardada.
   */
  guardarPagina(turnoId: string, lote: LotePagina): Promise<void>;
}
