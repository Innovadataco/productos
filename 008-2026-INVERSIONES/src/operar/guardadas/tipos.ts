/**
 * D-038 · los tipos de la simulación guardada (R2, dominio puro). Lo que se guarda en cada fila de `simulacion_guardada`: las
 * columnas tipadas y los cuatro jsonb (entradas, precio, versiones, resultado), y lo que la pantalla recibe tras guardar.
 * Solo tipos: sin base, sin reloj y sin cifrado. Los decimales viajan en TEXTO (el JSON canónico solo admite enteros seguros).
 */
import type { MotivoPunta } from "@/operar/pantalla/punta";

/** Un valor JSON: lo único que entra a un jsonb (sin Decimal, Date, bigint ni undefined). */
export type JsonValor = string | number | boolean | null | readonly JsonValor[] | { readonly [clave: string]: JsonValor };
export type JsonObjeto = { readonly [clave: string]: JsonValor };

export type LadoGuardado = "COMPRAR" | "VENDER";
export type ComisionistaGuardado = "TRII" | "AV";
export type FuentePrecioGuardada = "ESCRITO_TRII" | "YAHOO" | "ULTIMO_CIERRE" | "SIN_CIERRE";

export type OrigenYahoo = "BARRA" | "NEGOCIO";
export type AvisoYahoo = "YAHOO_NO_COINCIDE" | "YAHOO_NO_ENCONTRADO";
/** Las partes opcionales que pueden degradarse sin tumbar el guardado (D12). */
export type ParteDegradable = "ANALISIS" | "CALENDARIO" | "PRACTICA" | "DECISION" | "SENALES";

/** La punta escrita: la leída (con su hora «HH:MM» o null) o la ignorada, de la que solo se guarda el motivo. */
export type PuntaGuardada =
  | { readonly estado: "OK"; readonly compra: string; readonly venta: string; readonly hora: string | null }
  | { readonly estado: "IGNORADA"; readonly motivo: MotivoPunta };

/** Las entradas NORMALIZADAS, más `recibidas`: las claves recibidas tal cual, como texto (sin controles ni U+0000, con tope de largo). */
export interface EntradasGuardadas {
  readonly instrumentoId: string;
  readonly nemotecnico: string;
  readonly lado: LadoGuardado;
  readonly cantidad: string;
  readonly precioLimite: string;
  readonly comisionista: ComisionistaGuardado;
  /** El saldo que escribió el dueño; null si lo dejó vacío. */
  readonly saldo: string | null;
  /** El precio de trii Pro que escribió; null si lo dejó vacío. */
  readonly precioActual: string | null;
  readonly punta: PuntaGuardada | null;
  readonly recibidas: Readonly<Record<string, string>>;
  /** D-039 fase 2 (G3) · las claves de `recibidas` cuyo valor se cortó a 32 puntos de código. Solo existe si algo se cortó (las filas viejas y las sin recorte no la traen). */
  readonly recortadas?: readonly string[];
}

/** B2 · en vez de una decisión no enviada de más de 32 KiB: solo su tamaño (octetos del jsonb, siempre mayor que el tope). */
export interface DecisionOmitida {
  readonly omitida: "TAMANO";
  readonly bytes: number;
}

/** De dónde salió el precio con que se calculó, y las horas que lo ubican. `SIN_CIERRE` ⇔ precio null. */
export interface PrecioUsado {
  readonly fuente: FuentePrecioGuardada;
  readonly precio: string | null;
  /** El instante (ISO, UTC) de la barra de Yahoo; null si la fuente no es YAHOO. */
  readonly instanteBarra: string | null;
  /** La fecha (AAAA-MM-DD) del último cierre usado; null si la fuente no es ULTIMO_CIERRE. */
  readonly fechaCierre: string | null;
  /** Cuándo se trajo el dato (ISO, UTC); null si no se sabe. */
  readonly traidoEn: string | null;
  /** Solo con fuente YAHOO: de dónde salió, la barra (precio_intradia) o el negocio (precio_negocio); si no, null. */
  readonly origenYahoo: OrigenYahoo | null;
  /** Si el puntero de Yahoo no sirvió y el precio cayó a «escrito (trii)»: por qué; si no, null. */
  readonly avisoYahoo: AvisoYahoo | null;
}

export interface VersionTarifaGuardada {
  readonly version: number;
  readonly comisionista: ComisionistaGuardado;
  /** La fecha (AAAA-MM-DD) desde la que rige. */
  readonly vigenteDesde: string;
}

/**
 * De dónde salió la caja (VB del Líder): ESCRITA (el saldo del dueño), AV (el corte de A&V) o SIN_CERTIFICACION.
 * El id y la fecha de corte existen SOLO con AV. Nunca los fondos, la carga ni el nombre del archivo.
 * D-039 fase 2 (G2) · NO_APLICA: la fila del DUEÑO (veredicto-v4) no cita la caja, que ya no entra a lo que recibe ni a lo que se guarda; sin id ni corte (ni como null).
 * Las filas v2 y v3 siguen con ESCRITA, AV o SIN_CERTIFICACION.
 */
export type CajaGuardada =
  | { readonly fuenteCaja: "ESCRITA" }
  | { readonly fuenteCaja: "SIN_CERTIFICACION" }
  | { readonly fuenteCaja: "NO_APLICA" }
  | { readonly fuenteCaja: "AV"; readonly certificacionId: string; readonly fechaCorte: string };

/** Con qué se calculó: lo necesario para reproducir o explicar la simulación. */
export type VersionesGuardadas = {
  readonly instanteCalculo: string;
  readonly hoy: string;
  readonly cierre: { readonly fecha: string; readonly fuente: string | null; readonly traidoEn: string | null } | null;
  readonly tarifaCompra: VersionTarifaGuardada | null;
  readonly tarifaVenta: VersionTarifaGuardada | null;
  readonly plan: { readonly id: string; readonly version: number; readonly vigenteDesde: string } | null;
  readonly veredicto: string;
  readonly puntos: string;
  /** El sha de 40 hex del despliegue (APP_VERSION). */
  readonly motor: string;
  readonly reproduccion: { readonly semilla: number; readonly trayectorias: number };
} & CajaGuardada;

/** Una parte opcional que se degradó: solo su nombre y el NOMBRE del error (formato acotado, sin datos). */
export interface ParteDegradada {
  readonly parte: ParteDegradable;
  readonly error: string;
}

/** Lo que va a la pantalla, tal cual: las dos pestañas, y la decisión calculada que no cupo en su bloque de 6 KiB (D8). */
export interface ResultadoGuardado {
  readonly practica: JsonObjeto | null;
  readonly tecnica: JsonObjeto;
  /** D8: true si la decisión calculada llegó a la pantalla; false si su bloque pasó de 6 KiB (PASA_DEL_TOPE) y quedó solo en `decisionNoEnviada`. */
  readonly decisionEnviada: boolean;
  /** La decisión calculada que no se envió; si pasó de 32 KiB (octetos del jsonb), solo el marcador `DecisionOmitida`. */
  readonly decisionNoEnviada: JsonObjeto | DecisionOmitida | null;
  /** D12: las partes opcionales que se degradaron, como las vio la pantalla. Vacío si ninguna. */
  readonly degradadas: readonly ParteDegradada[];
}

/** La fila de `simulacion_guardada` lista para insertar: sin `id`, `numero`, `creadaEn` ni `usuarioId` (los pone la base y el escritor). */
export interface FilaSimulacion {
  readonly instrumentoId: string;
  readonly nemotecnico: string;
  readonly lado: LadoGuardado;
  /** Entero positivo (columna BigInt). */
  readonly cantidad: bigint;
  /** Decimal(20,6) en texto. */
  readonly precioLimite: string;
  readonly comisionista: ComisionistaGuardado;
  readonly saldo: string | null;
  readonly fuentePrecio: FuentePrecioGuardada;
  readonly precioUsado: string | null;
  readonly semilla: number;
  readonly trayectorias: number;
  readonly huella: string;
  readonly formato: string;
  readonly entradas: EntradasGuardadas;
  readonly precio: PrecioUsado;
  readonly versiones: VersionesGuardadas;
  readonly resultado: ResultadoGuardado;
}

/** Lo que la pantalla recibe tras guardar: «SIM-000123», «04-dic-2026 15:26 COT» y el ISO con «-05:00» para `<time dateTime>`. */
export interface SimulacionGuardadaInfo {
  readonly numero: string;
  readonly fecha: string;
  readonly fechaHora: string;
}
