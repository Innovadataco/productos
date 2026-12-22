/**
 * Tipos de la «hoja de vida de la acción» de /operar (HOJA-1: encabezado, historial y los tres renglones). Puro: sin base ni
 * servidor. Cada sección es una unión con su motivo (`Seccion`): lo que no se puede decir no se pinta como un 0 inventado, se
 * dice «datos insuficientes», «sin posición» o el error. Lleva Decimal, bigint y Date: quien lo pase al navegador lo serializa.
 * Nada de aquí recomienda comprar, vender ni mantener.
 */
import type { LadoOrden, OrigenLote, Prisma, TipoDividendo, TipoEventoCorporativo } from "@prisma/client";
import type { ReferenciaPintada } from "../../app/datos-oficiales/fuentes";
import type { ChipVista } from "../../app/dividendos/tipos";
import type { Proximo, ProximoEnUsd } from "../../datos-oficiales/decretos/proximos";
import type { DecretoEntrada, FilaYahoo } from "../../dividendos/tipos";
import type { DecisionLeida, ReglaLeida } from "../../plan/lectura";
import type { Veredicto } from "../../plan/resultado";
import type { ResultadoDecision } from "../../plan/resultados-lote";
import type { EntradasProyeccion } from "../../proyecciones/tipos";

type Decimal = Prisma.Decimal;

// ───────────── Secciones con motivo ─────────────
/** Por qué una sección no tiene cifras. */
export const MOTIVOS_INSUFICIENTES = [
  "SIN_CIERRES", "SIN_CIERRE_PREVIO", "SIN_MOVIMIENTOS", "ESPECIE_INCOMPLETA", "SIN_DECRETOS", "SIN_REGLA", "HISTORIA_CORTA",
] as const;
export type MotivoInsuficiente = (typeof MOTIVOS_INSUFICIENTES)[number];

export type CodigoErrorHoja = "ESPECIE_NO_ENCONTRADA" | "LECTURA_FALLIDA" | "CALCULO_FALLIDO";

export type Seccion<T> =
  | { readonly tipo: "OK"; readonly valor: T }
  /** «Datos insuficientes» (sin cierres o con historia corta): con su motivo. */
  | { readonly tipo: "DATOS_INSUFICIENTES"; readonly motivo: MotivoInsuficiente }
  /** La especie ya no se tiene (o nunca): no hay cantidad ni costo promedio. */
  | { readonly tipo: "SIN_POSICION" }
  /** Un error de carga: el código, nunca el mensaje del sistema. */
  | { readonly tipo: "ERROR"; readonly codigo: CodigoErrorHoja };

// ───────────── Lo que lee `leer.ts` (la base, sin la fila cifrada ni el encargo) ─────────────
export interface OrdenHoja {
  readonly id: string;
  readonly lado: LadoOrden;
  /** Fecha de la operación (columna DATE, medianoche UTC). */
  readonly fecha: Date;
  readonly cantidad: bigint;
  readonly precio: Decimal;
  /** Sin comisión. */
  readonly totalInvertido: Decimal;
  readonly comision: Decimal;
}

export interface LoteHoja {
  readonly id: string;
  readonly origen: OrigenLote;
  readonly ordenId: string | null;
  /** El evento corporativo del que salió (lote de escisión); null en una compra. */
  readonly eventoId: string | null;
  readonly fecha: Date;
  readonly cantidad: bigint;
  /** El costo del lote sin comisión (`costoSinComisionDelLote`): las comisiones se restan aparte en el resultado total. */
  readonly costo: Decimal;
}

export interface AsignacionHoja {
  readonly ordenVentaId: string;
  readonly loteId: string;
  readonly cantidad: bigint;
  readonly costoBase: Decimal;
}

export interface DividendoHoja {
  readonly id: string;
  readonly fechaPago: Date;
  readonly tipo: TipoDividendo;
  readonly montoNeto: Decimal;
  /** FRACCION_ESCISION: el evento cuya fracción pagó. */
  readonly eventoId: string | null;
}

/** Un evento corporativo en el que la especie es el origen o el destino. */
export interface EventoHoja {
  readonly id: string;
  readonly tipo: TipoEventoCorporativo;
  readonly fecha: Date;
  readonly origenId: string;
  readonly origenNemotecnico: string | null;
  readonly destinoId: string;
  readonly destinoNemotecnico: string | null;
  /** Acciones nuevas por acción madre; null si no se registró. */
  readonly razon: Decimal | null;
}

/** Un cierre vigente por día, de cualquier fuente (la regla del tablero). */
export interface CierreHoja {
  readonly fecha: Date;
  readonly precio: Decimal;
  readonly fuente: string;
  readonly traidoEn: Date;
  readonly verificado: boolean;
}

export interface PosicionHoja {
  readonly cantidad: bigint;
  /** Costo de lo que queda, sin comisiones. */
  readonly costoVivo: Decimal;
  /** Lo que queda CON la comisión de compra de las acciones que quedan (src/lotes/costo.ts). Solo para mostrar el costo promedio con comisión. null si no se pudo calcular: nunca se rellena con el de sin comisión. */
  readonly costoVivoConComision: Decimal | null;
  readonly lotesVivos: number;
}

/** Un decreto que cuenta, con su referencia oficial (de ahí sale la fuente) y su tipo. */
export interface DecretoHoja extends DecretoEntrada {
  readonly tipo: TipoDividendo;
  readonly referenciaOficial: string;
  /** La nota que se cargó en D1 con el decreto (`dividendo_decretado.nota`, hasta 500 caracteres); null si no tiene. */
  readonly nota: string | null;
  readonly version: number;
}

/** Todo lo que se lee de UNA especie, en una sola foto de solo lectura. */
export interface DatosEspecie {
  readonly hoy: Date;
  /** `dominioEmisor` (D-042): el dominio guardado del emisor de la especie, null si no tiene; solo decide qué referencias de sus decretos son enlace, nunca se pinta. */
  readonly instrumento: { readonly id: string; readonly nemotecnico: string | null; readonly nombre: string; readonly dominioEmisor: string | null };
  /** null si la especie ya no se tiene o quedó incompleta. */
  readonly posicion: PosicionHoja | null;
  /** Con ventas que sus lotes no cubren: el tablero la saca y la hoja no cuenta su resultado. */
  readonly incompleta: boolean;
  /** Aprobadas y con cantidad completada. */
  readonly ordenes: readonly OrdenHoja[];
  readonly lotes: readonly LoteHoja[];
  readonly asignaciones: readonly AsignacionHoja[];
  /** Todos los tipos, fracciones de escisión incluidas. */
  readonly dividendos: readonly DividendoHoja[];
  /** Los eventos corporativos (escisiones) en los que la especie es el origen o el destino. */
  readonly eventos: readonly EventoHoja[];
  /** Los dos cierres vigentes más recientes (uno por día), del más reciente al más viejo. */
  readonly ultimosCierres: readonly CierreHoja[];
  /** La historia para el motor de proyecciones y las gráficas: los cierres de Yahoo desde el primero. */
  readonly entradas: EntradasProyeccion;
  /** Los decretos con fecha ex desde hoy, de esta especie. */
  readonly proximos: readonly Proximo[];
  /** Los decretos con ex pasada y pago desde hoy, de esta especie: dinero por recibir que `proximos` ya no lista. */
  readonly pagosPendientes: readonly Proximo[];
  /** Los de USD (DIV-USD), con ex desde hoy: en dólares, sin convertir; nunca entran a una cifra en pesos. */
  readonly proximosUsd: readonly ProximoEnUsd[];
  /** Los de USD con ex pasada y pago desde hoy. */
  readonly pagosPendientesUsd: readonly ProximoEnUsd[];
  /** Todos los decretos que cuentan EN PESOS (vigentes, no anulados) de esta especie, de cualquier fecha: para los controles de D2. */
  readonly decretos: readonly DecretoHoja[];
  /** Las filas de dividendo_yahoo de esta especie (fuente NO oficial), para los controles de D2. */
  readonly yahoo: readonly FilaYahoo[];
  /** Número de la versión vigente del plan; null si no hay plan vigente hoy. */
  readonly versionPlan: number | null;
  /** Las reglas de la versión vigente que son de esta especie. */
  readonly reglas: readonly ReglaLeida[];
  /** Todas las versiones del plan, de la más vieja a la más reciente, cada una con SUS reglas de esta especie (vacías si no tiene). */
  readonly versionesPlan: readonly VersionDeEspecie[];
  /** Las decisiones de esta especie (las más recientes, con tope), con la corrección que las reemplaza si la hay. */
  readonly decisiones: readonly DecisionLeida[];
  /** Solo de las decisiones vigentes: las corregidas no se miden. */
  readonly resultadosDecisiones: ReadonlyMap<string, ResultadoDecision>;
  /** Había más decisiones que el tope del diario: la hoja muestra las más recientes y lo dice. */
  readonly decisionesCortadas: boolean;
}

/** Una versión del plan con las reglas de la especie de la hoja. */
export interface VersionDeEspecie {
  readonly version: number;
  readonly vigenteDesde: Date;
  readonly motivo: string;
  readonly reglas: readonly ReglaLeida[];
}

// ───────────── Encabezado ─────────────
export interface PrecioMostrado {
  readonly precio: Decimal;
  /** YAHOO: el del día con su hora; CIERRE: el último cierre con su fecha. */
  readonly origen: "YAHOO" | "CIERRE";
  /** Día del cierre; null si el origen es Yahoo (es de hoy). */
  readonly fecha: Date | null;
  /** hh:mm de Bogotá de la barra; null si el origen es el cierre. */
  readonly hora: string | null;
  /** Yahoo con retraso (la regla de DATO_VIEJO); un cierre nunca es «viejo» aquí: su fecha lo dice. */
  readonly viejo: boolean;
}

export interface VariacionDia {
  readonly absoluta: Decimal;
  readonly pct: Decimal;
  /** El cierre contra el que se mide. */
  readonly contraFecha: Date;
}

export interface PosicionMostrada {
  readonly cantidad: bigint;
  /** Por acción, SIN comisiones (la base del tablero y de la gráfica). */
  readonly costoPromedio: Decimal;
  readonly costoVivo: Decimal;
  /** Por acción, CON la comisión de compra de las acciones que quedan: solo se muestra, junto al de sin comisiones. */
  readonly costoPromedioConComision: Decimal | null;
}

/** Lo que va en el plegado del resultado total: de dónde sale el monto. */
export interface DesgloseResultado {
  readonly realizado: Decimal;
  /**
   * Lo no realizado con su único porcentaje, el del tablero (`rentabilidadPct` de la fila: lo no realizado sobre el costo de lo que
   * se tiene, sin comisiones en el costo). Es el % de ESTA cifra y se rotula «no realizado»: el tablero no define uno del total.
   * El % es null si la especie ya no se tiene.
   */
  readonly noRealizado: { readonly monto: Decimal; readonly rentabilidadPct: Decimal | null };
  readonly dividendos: Decimal;
  /** El tablero las resta aparte (el costo es sin ellas). */
  readonly comisiones: Decimal;
}

export interface ResultadoTotal {
  /** A la vista va SOLO este monto, sin porcentaje: realizado + no realizado + dividendos − comisiones (`gananciaTotalDe`, la cuenta del tablero). */
  readonly total: Decimal;
  /** El cierre con el que se midió lo no realizado; null si la especie ya no se tiene. */
  readonly medidoConCierre: Date | null;
  /** Para un plegado. */
  readonly desglose: DesgloseResultado;
}

export interface Encabezado {
  readonly instrumentoId: string;
  readonly nemotecnico: string | null;
  readonly nombre: string;
  readonly precio: Seccion<PrecioMostrado>;
  readonly variacionDia: Seccion<VariacionDia>;
  readonly posicion: Seccion<PosicionMostrada>;
  readonly resultadoTotal: Seccion<ResultadoTotal>;
}

// ───────────── Historial ─────────────
export type TipoFila = "COMPRA" | "VENTA" | "DIVIDENDO" | "EVENTO";

/** De qué evento es la fila, cuando es de tipo EVENTO. */
export interface DetalleEvento {
  readonly tipo: TipoEventoCorporativo;
  /** ORIGEN: la especie se escindió; DESTINO: nació de la escisión; null en una fila sin su evento (un lote o una fracción sueltos). */
  readonly rol: "ORIGEN" | "DESTINO" | null;
  /** Nemotécnico de la otra especie del evento; null si no se sabe. */
  readonly contraparte: string | null;
  readonly razon: Decimal | null;
}

export interface FilaHistorial {
  readonly clave: string;
  readonly fecha: Date;
  readonly tipo: TipoFila;
  /** null en un dividendo y en la fracción de una escisión; en un evento, las acciones que recibió esta especie. */
  readonly cantidad: bigint | null;
  /** null donde no hay precio (dividendo, escisión). */
  readonly precio: Decimal | null;
  readonly comision: Decimal | null;
  /**
   * Compra: null. Venta: precio de venta menos el costo FIFO de los lotes que cubrió, sin descontar la comisión (la misma cifra que
   * suma el tablero en «realizada»). Dividendo: el neto recibido. Fracción de escisión: la fracción. Evento: null (no hay flujo).
   */
  readonly resultado: Decimal | null;
  /** Solo en las filas EVENTO. */
  readonly evento: DetalleEvento | null;
}

export interface TotalesHistorial {
  readonly compras: number;
  readonly ventas: number;
  readonly accionesCompradas: bigint;
  readonly accionesVendidas: bigint;
  /** Resultado de las ventas y fracciones de escisión: igual a `realizada` del tablero. */
  readonly realizado: Decimal;
  readonly dividendos: Decimal;
  readonly comisiones: Decimal;
}

export interface Historial {
  /** Lo más reciente arriba; con tope de filas. */
  readonly filas: readonly FilaHistorial[];
  readonly filasOmitidas: number;
  /** Sobre TODAS las filas, también las omitidas. */
  readonly totales: TotalesHistorial;
}

// ───────────── Los tres renglones de una línea ─────────────
interface RenglonDividendoBase {
  /**
   * PROXIMO: el decreto con ex desde hoy («Próximo dividendo: $X · ex DD-mmm»). PAGO_PENDIENTE: no hay ninguno, pero uno con ex pasada
   * y pago desde hoy deja dinero por recibir («Pago pendiente: $X · pago DD-mmm», con `brutoEstimado` como $X, nunca null).
   */
  readonly estado: "PROXIMO" | "PAGO_PENDIENTE";
  readonly fechaEx: Date;
  readonly fechaPago: Date;
  readonly tipo: TipoDividendo;
}

/**
 * DIV-USD: el renglón dice la unidad en el nombre. En pesos, `valorPorAccion` y `brutoEstimado`; en USD (sin convertir), `valorPorAccionUsd` y
 * `brutoEstimadoUsd`, y no existe `valorPorAccion`: nadie puede leer dólares como pesos sin darse cuenta.
 */
export type RenglonDividendo = RenglonDividendoBase & (
  | {
    readonly moneda: "COP";
    readonly valorPorAccion: Decimal;
    /** Valor × acciones al día de la ex (estimado, el de src/datos-oficiales), en PESOS; null si no había acciones o no se pudo estimar. */
    readonly brutoEstimado: Decimal | null;
    readonly brutoEstimadoUsd: null;
  }
  | {
    readonly moneda: "USD";
    readonly valorPorAccionUsd: Decimal;
    readonly brutoEstimado: null;
    /** Lo mismo, en dólares; null si no había acciones o no se pudo estimar. */
    readonly brutoEstimadoUsd: Decimal | null;
  }
);

export interface RenglonPlan {
  readonly version: number;
  /** Las reglas vigentes de la especie, por id; el renglón pinta la primera y dice cuántas más hay. */
  readonly reglas: readonly ReglaLeida[];
}

export interface RenglonProyeccion {
  readonly meses: 12;
  /** El precio de arranque: el actual (Yahoo del día o, sin él, el último cierre). */
  readonly referencia: Decimal;
  /** La cifra grande. */
  readonly mediana: number;
  /** El rango, aparte: la pantalla lo pinta más chico y en gris. */
  readonly rango: { readonly p5: number; readonly p95: number };
}

export interface Renglones {
  readonly dividendo: Seccion<RenglonDividendo>;
  readonly plan: Seccion<RenglonPlan>;
  readonly proyeccion: Seccion<RenglonProyeccion>;
}

// ───────────── Dividendos de la empresa (plegable) ─────────────
/** De dónde viene el decreto, según su referencia oficial: el radicado y la SFC son SFC; la BVC, BVC; la página del emisor de la especie, EMISOR; null si no se reconoce. */
export type FuenteDecreto = "SFC" | "BVC" | "EMISOR" | null;

interface DecretoProximoBase {
  readonly id: string;
  /** PROXIMO: con ex desde hoy. PAGO_PENDIENTE: la ex ya pasó y el pago llega desde hoy. */
  readonly clase: "PROXIMO" | "PAGO_PENDIENTE";
  readonly tipo: TipoDividendo;
  readonly cuota: number;
  readonly fechaEx: Date;
  readonly fechaPago: Date;
  readonly tenencia: bigint;
  readonly fuente: FuenteDecreto;
  /** La referencia con su enlace ya validado (solo la respalda `referenciaAceptada`: la SFC, la BVC o el emisor de la especie). */
  readonly referencia: ReferenciaPintada;
  readonly version: number;
  /** La nota que se cargó en D1 con el decreto, recortada; null (y no se pinta nada) si no tiene. No hay un «estado» en la base. */
  readonly nota: string | null;
  /** Los chips de D2 del evento de Yahoo a ±5 días de la ex (✓ cuadra, «por verificar» si no); vacío si no hay evento cerca. */
  readonly chips: readonly ChipVista[];
  readonly notas: readonly string[];
}

/** DIV-USD: como el renglón, el nombre dice la unidad (`valorPorAccion` en pesos; `valorPorAccionUsd` en dólares, sin convertir). */
export type DecretoProximo = DecretoProximoBase & (
  | {
    readonly moneda: "COP";
    readonly valorPorAccion: Decimal;
    /** Valor × acciones al cierre previo a la ex (ESTIMADO), en PESOS; null si no había acciones o no se pudo estimar. */
    readonly brutoEstimado: Decimal | null;
    readonly brutoEstimadoUsd: null;
  }
  | {
    readonly moneda: "USD";
    readonly valorPorAccionUsd: Decimal;
    readonly brutoEstimado: null;
    /** Lo mismo, en dólares. */
    readonly brutoEstimadoUsd: Decimal | null;
  }
);

export interface PagoDelAnio {
  readonly fechaPago: Date;
  readonly neto: Decimal;
}

export interface PagadoAnio {
  readonly anio: number;
  readonly pagos: number;
  readonly neto: Decimal;
  readonly ultimoPago: Date | null;
  /** Lo más reciente arriba. */
  readonly detalle: readonly PagoDelAnio[];
}

export interface DividendosEspecie {
  /** Por fecha ex: primero los pagos pendientes (ex pasada), luego los próximos. */
  readonly proximos: readonly DecretoProximo[];
  /** Por año, el más reciente arriba. La fracción de una escisión no es un dividendo y no cuenta. */
  readonly pagadoPorAnio: readonly PagadoAnio[];
  /** Lo mismo que `pagadoNeto` da al panel de D2 para esta especie; null si no hubo pagos en los 12 meses. */
  readonly ultimos12Meses: { readonly instrumentoId: string; readonly pagos: number; readonly ultimoPago: string | null; readonly neto: Decimal } | null;
}

// ───────────── Su plan (plegable) ─────────────
export type CampoCambiado = "nivel" | "accion" | "plazo" | "cantidad";

export type CambioDeRegla =
  /** La versión nueva trae una regla que la anterior no tenía. */
  | { readonly tipo: "APARECE"; readonly regla: ReglaLeida }
  /** La versión nueva ya no la trae. */
  | { readonly tipo: "DESAPARECE"; readonly regla: ReglaLeida }
  /** La misma condición, con otro nivel, otra acción, otro plazo u otra cantidad. */
  | { readonly tipo: "CAMBIA"; readonly antes: ReglaLeida; readonly despues: ReglaLeida; readonly campos: readonly CampoCambiado[] };

export interface CambiosEntreVersiones {
  readonly desde: number;
  readonly hasta: number;
  /** Desde cuándo rige la versión nueva. */
  readonly vigenteDesde: Date;
  readonly motivo: string;
  readonly cambios: readonly CambioDeRegla[];
  /** Reglas que pasaron sin cambio. */
  readonly iguales: number;
}

/** El resultado de una decisión a un plazo (30 o 90 días); «pendiente» mientras no pasan los días. */
export type ResultadoPlazo =
  | { readonly estado: "PENDIENTE" }
  | { readonly estado: "SIN_PRECIO" }
  | { readonly estado: "SIN_ORDEN" }
  /** No hay resultado calculado para la decisión: no se inventa uno. */
  | { readonly estado: "SIN_RESULTADO" }
  | {
      readonly estado: "MEDIDO";
      /** null si una escisión de la especie cayó en la ventana: el precio cae por la escisión y no hay veredicto. */
      readonly veredicto: Veredicto | null;
      /** Precio más dividendos, con signo; si los dividendos no se pudieron medir, solo el precio. */
      readonly resultadoPesos: Decimal | null;
      readonly escisionEnVentana: boolean;
    };

export interface DecisionConResultado {
  readonly id: string;
  readonly fecha: Date;
  readonly accion: DecisionLeida["accion"];
  readonly cantidad: bigint | null;
  readonly excepcion: boolean;
  readonly motivo: string;
  readonly reglaId: string | null;
  readonly d30: ResultadoPlazo;
  readonly d90: ResultadoPlazo;
}

export interface PlanEspecie {
  /** La regla vigente: la misma del renglón «Su plan»; null si la versión vigente no tiene regla de la especie. */
  readonly vigente: { readonly version: number; readonly vigenteDesde: Date | null; readonly reglas: readonly ReglaLeida[] } | null;
  /** Lo más reciente arriba; solo las versiones donde algo cambió. */
  readonly cambios: readonly CambiosEntreVersiones[];
  /** Lo más reciente arriba. */
  readonly decisiones: readonly DecisionConResultado[];
  readonly decisionesCortadas: boolean;
}
