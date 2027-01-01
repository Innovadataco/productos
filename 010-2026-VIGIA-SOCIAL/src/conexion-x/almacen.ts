/**
 * Lo que la conexión con X le pide a quien guarda. Son dos interfaces, como los permisos de la base: la de la
 * web no tiene ningún método que devuelva el permiso. Una instancia ve los datos de UN cliente.
 *
 * Cada operación es atómica: comprobar y escribir son un solo paso. El reloj es el de quien implementa.
 * Guardar es repetible: quien no supo si entró lo manda otra vez.
 *
 * Contra la base, cada instancia usa su propia conexión o transacción.
 *
 * Lo que no se puede hacer (turno ajeno, estado que no toca, id de otro cliente) no escribe nada y lo dice
 * con `null`, `false` o `turno_perdido`; solo un dato imposible (permiso de más, id de cuenta mal formado,
 * motivo que ese rol no puede dar) lanza.
 */
import type { Sobre } from "@/cifrado/sobre";
import type { Permiso } from "@/x/permisos";
import type { Constancia } from "./constancia";
import type { MotivoX } from "./contrato";
import type { Cierre, DesenlaceRenovacion } from "./desenlace";
import type { CuentaX, EstadoFila, FilaVisible } from "./tipos";

export interface PermisoCifrado {
  readonly sobre: Sobre;
  readonly llaveVersion: number;
  readonly accesoVenceEn: Date;
  /** Exactamente los de lectura. */
  readonly permisos: readonly Permiso[];
}

export interface Huellas {
  readonly state: Buffer;
  readonly sesion: Buffer;
}

export interface IntentoNuevo {
  /** Lo genera quien llama: a él queda atado el verificador cifrado, y será el id de la autorización. */
  readonly id: string;
  readonly huellas: Huellas;
  readonly verificadorSobre: Sobre;
  readonly llaveVersion: number;
}

export type IntentoTomado = Omit<IntentoNuevo, "huellas">;

export interface FilaConPermiso {
  readonly id: string;
  readonly estado: EstadoFila;
  readonly motivo: MotivoX | null;
  readonly permisoSobre: Sobre;
  readonly llaveVersion: number;
  readonly accesoVenceEn: Date;
  /** Sube de a uno con cada renovación guardada. */
  readonly version: number;
  readonly permisos: readonly Permiso[];
  readonly cuenta: CuentaX | null;
  /** `true` solo si la marcada como dueña es esta misma cuenta. */
  readonly esDuena: boolean;
  /** Cuándo llegó el acceso: de ahí sale cuánto vive. */
  readonly accesoEmitidoEn: Date;
  /** Envíos de renovación sin resolver, contando el que se va a hacer: 2 es el reintento. */
  readonly enviosRenovacion: number;
  /** De identificación o de retiro, según el estado. */
  readonly intentos: number;
  /** Lo que X ya contestó al retirar esta versión del permiso. */
  readonly constancia: Constancia;
}

export type ResultadoRenovacion =
  /** `pudoSobrar`: funcionó el reintento y en X puede haber quedado un permiso que nadie tiene. */
  | { readonly estado: "vigente" | "por_retirar"; readonly pudoSobrar: boolean }
  | { readonly estado: "turno_perdido" };

/** Lo que se avisa en el registro: solo el id propio y el motivo. */
export interface Corte {
  readonly id: string;
  readonly motivo: MotivoX;
}

export type FalloIdentificacion = "reintentar" | "sin_saldo" | "sin_configurar" | "no_se_supo_la_cuenta";

export interface AlmacenWeb {
  readonly clienteId: string;
  /**
   * Antes de responder aparta lo vencido del cliente. «demasiados»: los canjes de la última hora más los intentos
   * vivos ya llegan al tope. Reemplaza los intentos anteriores del mismo usuario. «comprobando»: hay una abierta
   * que todavía no se puede confirmar.
   */
  guardarIntento(nuevo: IntentoNuevo): Promise<"guardado" | "ya_conectada" | "por_confirmar" | "comprobando" | "demasiados">;
  /**
   * Un solo uso: el intento se gasta aunque responda «ocupada». `null`: no existe, venció, es de otra sesión o
   * de otro cliente. Con `abrirCanje` deja la autorización en `canjeando` con el mismo id.
   */
  tomarIntento(huellas: Huellas, abrirCanje: boolean): Promise<IntentoTomado | "ocupada" | null>;
  /**
   * El intento es de un solo uso: si la fila de ese id ya pasó de `canjeando` y no está `cerrada`, responde `true`
   * sin escribir. `false`: consta que no quedó (venció o ya no está) y quien llama retira con lo que tiene en memoria.
   */
  guardarCanje(id: string, permiso: PermisoCifrado): Promise<boolean>;
  cerrarCanje(id: string, cierre: Cierre): Promise<void>;
  /** Solo quien empezó, sin vencer y con la cuenta que ya está fija (o fijándola si es la primera). */
  confirmar(id: string): Promise<boolean>;
  pedirRetiro(id: string, motivo: "rechazada" | "pedido"): Promise<boolean>;
  /**
   * La abierta; si no hay, la última que se está retirando; si no, la más reciente. Su `revisarEnX` acumula las filas creadas desde la última con `confirmadaEn`, incluida ella;
   * sin ninguna, todas. Por eso cerrar una fila no borra `confirmadaEn`.
   */
  ultima(): Promise<FilaVisible | null>;
  /** El de esa fila, aunque no sea la que se muestra. `null`: no existe o es de otro cliente. */
  estadoDe(id: string): Promise<EstadoFila | null>;
}

/**
 * `salio`: algo llegó a salir hacia X. `no_abre`: el sobre guardado no abre, así que no hay qué enviar; no cuenta como
 * envío, pero pasado el plazo se abandona para no trabar la baja para siempre.
 */
export type ResultadoDeRetiro =
  | { readonly clase: "intentado"; readonly salio: boolean; readonly constancia: Constancia }
  | { readonly clase: "no_abre" };

export interface AlmacenAgente {
  /** El de todo lo que entrega: la lectura exige que sus piezas sean del mismo. */
  readonly clienteId: string;
  /** `null` también si la renovación ya no tiene salida y toca cortar. */
  vigente(): Promise<FilaConPermiso | null>;
  /**
   * Anota el envío ANTES de que salga, para esa autorización y esa versión. `null`: es otra, otro lo tiene, hay
   * que esperar, o toca cortar (y entonces deja la fila en `por_retirar`). `turno` es un uuid nuevo cada vez.
   */
  tomarRenovacion(turno: string, id: string, version: number): Promise<FilaConPermiso | null>;
  /**
   * Si pidieron retirar mientras tanto, guarda los tokens nuevos y la fila sigue en `por_retirar`. Se ACEPTA con
   * el turno vencido si nadie lo tomó: el permiso viejo ya se gastó y perder el nuevo es peor. Repetido con un turno
   * ya aplicado, responde lo mismo sin escribir. `turno_perdido`: consta que no
   * quedó.
   */
  guardarRenovacion(turno: string, permiso: PermisoCifrado): Promise<ResultadoRenovacion>;
  /** Devuelve el corte, si dejó de usarse. */
  terminarRenovacion(turno: string, desenlace: DesenlaceRenovacion): Promise<Corte | undefined>;
  /** Devuelve las filas que cambiaron de estado. También borra los intentos vencidos. */
  apartarVencidas(): Promise<readonly Corte[]>;
  /** Cuenta el intento antes de llamar. */
  tomarIdentificacion(turno: string): Promise<FilaConPermiso | null>;
  guardarCuenta(turno: string, cuenta: CuentaX): Promise<"por_confirmar" | "cuenta_distinta" | "turno_perdido">;
  /** «reintentar» suelta el turno; agotados los intentos, se retira. Los demás retiran ya. */
  /** `volverEn`: lo que pidió X. Si cae fuera del plazo de la fila, se retira ya. */
  terminarIdentificacion(turno: string, fallo: FalloIdentificacion, volverEn?: Date): Promise<void>;
  /** Espera a que termine una renovación en curso: así se retiran los últimos tokens. */
  tomarRetiro(turno: string): Promise<FilaConPermiso | null>;
  /**
   * Se llama después de que X respondió o falló. Guarda la constancia y decide: cierra solo si se comprobó, o a
   * revisar en X si el acceso venció con la renovación confirmada (`finDeRetiro`). Lo que `salio` cuenta como envío,
   * que es lo que la baja toma por intento de verdad; si el proceso muere antes, no cuenta y se repite, que es seguro.
   */
  /** Devuelve el corte solo si se ABANDONÓ sin que X confirmara. */
  terminarRetiro(turno: string, resultado: ResultadoDeRetiro): Promise<Corte | undefined>;
}
