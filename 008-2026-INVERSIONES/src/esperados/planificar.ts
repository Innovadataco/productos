/**
 * INV-SPEC-18 · F1 (ROJO): stub. Compara lo que se debe tener (los objetivos, de calcularEsperado) con lo vigente en la tabla y dice qué se escribe:
 * nuevo, versión, anulado o sin cambios. Idempotente: contenido igual no escribe. Un estado que este módulo no conoce (p. ej. CONFIRMADO, SPEC 20)
 * NO se toca. Puro: empareja por los cuatro campos de la clave natural (instrumento, tipo, anuncio, cuota); `claveDeEsperado` es su sha256.
 */
import type { Esperado } from "./tipos";

/** Un esperado vigente en la tabla: su clave (sha256 de [tipo, instrumentoId, tipoDividendo, fechaAnuncio, cuota], SIN versión) y su versión. */
export type EsperadoGuardado = Omit<Esperado, "estado"> & {
  /** Un texto: la tabla puede traer estados que este módulo no conoce todavía (CONFIRMADO, de la SPEC 20). */
  readonly estado: string;
  readonly clave: string;
  readonly version: number;
};

export type TipoEscritura = "NUEVO" | "VERSION" | "ANULADO";

export interface Escritura {
  readonly tipo: TipoEscritura;
  readonly clave: string;
  /** La versión que se inserta: 1 si es nuevo; la vigente + 1 si no. */
  readonly version: number;
  /** La versión vigente que se retira al insertar esta; null si es nuevo. */
  readonly retira: number | null;
  readonly esperado: Esperado;
}

export interface ConteosPlan {
  readonly nuevos: number;
  readonly versiones: number;
  readonly anulados: number;
  readonly sinCambios: number;
  /** De lo que se escribe. */
  readonly provisionales: number;
  /** De lo que se escribe. */
  readonly revisar: number;
  /** Vigentes en un estado desconocido: no se tocan. */
  readonly intactos: number;
}

export interface Plan {
  readonly escrituras: readonly Escritura[];
  readonly conteos: ConteosPlan;
}

/** sha256 en hexadecimal (64) de [TIPO_ESPERADO, instrumentoId, tipoDividendo, fechaAnuncio, cuota]. Sin la versión. */
export function claveDeEsperado(_c: Pick<Esperado, "instrumentoId" | "tipoDividendo" | "fechaAnuncio" | "cuota">): string {
  throw new Error("no implementado: INV-SPEC-18 F2");
}

export function planificar(_objetivos: readonly Esperado[], _vigentes: readonly EsperadoGuardado[]): Plan {
  throw new Error("no implementado: INV-SPEC-18 F2");
}
