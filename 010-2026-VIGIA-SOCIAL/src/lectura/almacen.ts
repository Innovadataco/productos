/**
 * Lo que la lectura le pide a quien guarda. Una instancia ve los datos de UN cliente. El texto llega ya
 * cifrado: aquí no hay forma de entregarlo en claro.
 */
import type { MotivoPausa } from "@/gasto/pausa";
import type { Sobre } from "@/cifrado/sobre";
import type { RepositorioEstado } from "@/gasto/ciclo";
import { ErrorMostrable } from "@/errores";
import type { CifrasX } from "@/x/esquema";
import type { EstadoFuente, FechasDePropia, FilaPublicacion, Fuente, RegistroTerceros } from "./tipos";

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
  /** La clave: con una vigente no se inserta, porque algo borrado por id no vuelve. */
  readonly huella: Buffer;
  /** Hasta cuándo se recuerda al insertarla. Nulo en las propias: no dejan huella, las frena su fila. */
  readonly huellaVenceEn: Date | null;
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

export interface CifraSeguidores {
  /** Día UTC (AAAA-MM-DD). */
  readonly dia: string;
  readonly leidaEn: Date;
  readonly seguidores: number;
}

/**
 * Los días son UTC (AAAA-MM-DD). `horaDia`, `dia` y `seguidoresDia` anotan el último intento, saliera bien o
 * no; `*AciertoEn`, cuándo quedaron guardadas las cifras por última vez; `*SinAciertoDesde`, desde qué día van
 * seguidos los intentos sin acierto. `horaHasta`, solo lo leído.
 */
export interface EstadoRelectura {
  /** Hasta qué creación llegó la relectura a la hora. */
  readonly horaHasta: Date | null;
  /** Espera propia de la relectura a la hora, aparte de la pausa: se pone antes de llamar. */
  readonly horaNoAntesDe: Date | null;
  readonly horaDia: string | null;
  readonly horaAciertoEn: Date | null;
  readonly horaSinAciertoDesde: string | null;
  readonly dia: string | null;
  readonly diaAciertoEn: Date | null;
  readonly diaSinAciertoDesde: string | null;
  readonly seguidoresDia: string | null;
  readonly seguidoresAciertoEn: Date | null;
  readonly seguidoresSinAciertoDesde: string | null;
  /** La pausa de lo propio (`pausa-propia.ts`), aparte de la común. */
  readonly propioFallas: number;
  readonly propioHasta: Date | null;
  readonly propioMotivo: MotivoPausa | null;
  readonly propioSinLeerDesde: Date | null;
  /** X pidió esperar en un extra: antes de esta hora no se pide ninguno. */
  readonly extrasNoAntesDe: Date | null;
}

/** Solo cambia lo que trae. */
export interface LoteRelectura {
  readonly cifras?: readonly CifrasLeidas[];
  readonly horaHasta?: Date;
  /** `null` la quita. */
  readonly horaNoAntesDe?: Date | null;
  readonly horaDia?: string;
  readonly horaAciertoEn?: Date;
  /** `null` corta la racha, como en las otras dos. */
  readonly horaSinAciertoDesde?: string | null;
  readonly dia?: string;
  readonly diaAciertoEn?: Date;
  readonly diaSinAciertoDesde?: string | null;
  readonly seguidoresDia?: string;
  readonly seguidoresAciertoEn?: Date;
  readonly seguidoresSinAciertoDesde?: string | null;
  readonly propioFallas?: number;
  readonly propioHasta?: Date | null;
  readonly propioMotivo?: MotivoPausa | null;
  readonly propioSinLeerDesde?: Date | null;
  readonly extrasNoAntesDe?: Date | null;
  readonly seguidores?: CifraSeguidores;
}

export interface Borradas {
  readonly menciones: number;
  readonly terceros: number;
  readonly huellas: number;
}

export class ErrorTurnoPerdido extends ErrorMostrable {
  constructor() {
    super("Otro proceso tomó el turno de lectura; no se guardó.");
    this.name = "ErrorTurnoPerdido";
  }
}

export interface Almacen {
  /** El cliente al que está atado: debe ser el mismo del cifrador, el permiso y el contador. */
  readonly clienteId: string;
  /** Lo que dura un turno sin renovar. */
  readonly turnoMs: number;
  /** `false`: otro lo tiene y no ha vencido. */
  tomarTurno(turnoId: string): Promise<boolean>;
  /** Sin efecto si el turno ya es de otro. */
  soltarTurno(turnoId: string): Promise<void>;
  /**
   * La pausa y el freno del cliente, atados al turno: `guardar` lanza `ErrorTurnoPerdido` si `turnoId` ya no lo
   * tiene. Comprobar y escribir son un solo paso.
   */
  estadoDeCiclo(turnoId: string): RepositorioEstado;
  /** El inicial si la fuente nunca se leyó. */
  leerEstado(fuente: Fuente): Promise<EstadoFuente>;
  consultar(claves: readonly ClaveDePublicacion[]): Promise<Conocidas>;
  /**
   * Todo o nada. Si `turnoId` ya no tiene el turno, `ErrorTurnoPerdido`; si lo tiene, lo renueva. Comprobar el
   * turno y guardar son un solo paso: nadie puede tomarlo entre medias. Borrar una publicación por id toma el
   * mismo bloqueo, para que no quede a medias con una página que se está guardando.
   * Una nueva cuyo id ya está o cuya huella sigue vigente no se inserta, ni sus terceros ni su huella: así
   * un borrado que entró después de `consultar` manda. Las cifras solo entran si la publicación queda guardada.
   */
  guardarPagina(turnoId: string, lote: LotePagina): Promise<void>;
  /**
   * Un lote: borra lo que vence ahora o antes, como mucho `maximo` de cada clase. Las menciones con sus cifras,
   * los ids de terceros y las huellas. Nunca una publicación propia.
   * No pide turno ni lo renueva: el plazo no puede depender de quien esté leyendo. Es idempotente, y ni dos a la
   * vez ni un `guardarPagina` en curso chocan o se bloquean con él: en PostgreSQL, `FOR UPDATE SKIP LOCKED`.
   */
  borrarVencido(maximo: number): Promise<Borradas>;
  leerRelectura(): Promise<EstadoRelectura>;
  /**
   * Las publicaciones propias creadas desde esa fecha, incluida. `cifraEn` es la mayor hora de sus cifras
   * guardadas, vinieran de la lectura normal o de una relectura (en la base, el mayor `leida_en` de
   * `publicacion_cifras`): con ella se sabe qué falta, sin anotarlo aparte.
   */
  propiasDesde(desde: Date): Promise<readonly FechasDePropia[]>;
  /**
   * Con el turno, como `guardarPagina`: todo o nada y lo renueva. No crea publicaciones ni toca las fuentes:
   * las cifras de lo que no está guardado se descartan. De seguidores hay una fila por día y la primera manda.
   */
  guardarRelectura(turnoId: string, lote: LoteRelectura): Promise<void>;
}
