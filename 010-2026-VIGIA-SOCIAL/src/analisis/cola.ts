/**
 * La cola de análisis, por cliente. Solo tipos: la de PostgreSQL y la de memoria de las pruebas cumplen el mismo
 * contrato (tests/unit/analisis/apoyo/contrato-cola.ts). Cada operación es una transacción corta; el descifrado y la
 * llamada al modelo van fuera.
 */
import type { Etiquetas } from "@/analisis/decidir";
import type { MotivoAnalisis } from "@/analisis/motivos";
import type { Dependencias, Mencion } from "@/clasificador/clasificador";

/** Con qué contexto se clasificó; es lo único que se guarda de él. */
export type ContextoUsado = "propia" | "sin_contexto" | "no_aplica";

export interface MencionTomada {
  readonly id: string;
  readonly turnoId: string;
  readonly fallosPropios: number;
  /** El texto cifrado y su contexto, tal como los guarda la cola: solo `abrir` sabe leerlos. */
  readonly sobre: unknown;
}

/** Lista cerrada y sin campo libre: por aquí no puede entrar texto ajeno. */
export type Cierre =
  | {
      readonly tipo: "clasificada";
      readonly etiquetas: Etiquetas;
      readonly contexto: ContextoUsado;
      readonly modelo: string;
      readonly versionInstrucciones: string;
      readonly duracionMs: number;
    }
  | { readonly tipo: "por_revisar"; readonly motivo: MotivoAnalisis; readonly fallosPropios?: number }
  | { readonly tipo: "sin_texto" }
  | { readonly tipo: "fallo"; readonly fallosPropios: number; readonly proximoEn: Date };

export interface Toma {
  readonly ahora: Date;
  readonly turnoMs: number;
}

export interface Suelta {
  readonly ahora: Date;
  readonly motivo?: "sin_saldo";
}

export interface ColaPorCliente {
  /** Cada turno vencido suma un fallo propio (`trasSonda`): al final de la cola o, al tercero, `por_revisar`. */
  barrerTurnosVencidos(cliente: string, ahora: Date): Promise<number>;
  /**
   * Primero las que nunca fallaron y, entre ellas, la más nueva; las ya falladas, al final y con `proximoEn` cumplido.
   * No entrega una con turno puesto, aunque esté vencido, ni una mención vencida.
   */
  tomar(cliente: string, toma: Toma): Promise<MencionTomada | null>;
  /** `false` y no escribe nada si el turno ya no es este, venció, o la mención venció. */
  cerrar(cliente: string, turnoId: string, cierre: Cierre, ahora: Date): Promise<boolean>;
  /** Devuelve la mención sin contar el intento. `false` si el turno ya no es este. */
  soltar(cliente: string, turnoId: string, suelta: Suelta): Promise<boolean>;
  /** Anota `modelo_no_responde` en una pendiente de ese cliente, sin contar. */
  marcarSinRespuesta(cliente: string, ahora: Date): Promise<void>;
  /** Quita esa marca de todas sus pendientes, también de las que esperan reintento. */
  limpiarSinRespuesta(cliente: string): Promise<void>;
}

/** Lo que usa el agente. */
export interface Cola extends ColaPorCliente {
  clientes(): Promise<readonly string[]>;
}

export type Apertura =
  | { readonly estado: "abierta"; readonly mencion: Mencion; readonly contexto: ContextoUsado }
  /** Este sobre no se descifra: lo ve una persona. */
  | { readonly estado: "ilegible" }
  /** No abre la llave del cliente: no es culpa de la mención. */
  | { readonly estado: "sin_llave" };

export interface ClientePreparado {
  readonly clasificador: Dependencias;
  /** Si lanza, la mención se suelta sin contar y vuelve a salir primero: por algo de esa fila, `ilegible`, no lanzar. */
  abrir(tomada: MencionTomada): Promise<Apertura>;
}

/** `null`: faltan nombres o temas, y de ese cliente no se toma nada. */
export type PrepararCliente = (cliente: string) => Promise<ClientePreparado | null>;
