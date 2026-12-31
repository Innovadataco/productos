/**
 * La frontera entre la consulta SQL y las funciones puras de «Ahora»: conteos ya hechos, nunca un id de autor, cuenta o
 * publicación, ni texto. Solo tipos.
 *
 * Para quien escribe el SQL:
 * - Toda hora es la de la mención en X (`creada_en`), no la de lectura.
 * - La ventana de alerta se cuenta desde `ahora`, NUNCA desde la última lectura: (ahora - ventanaMin, ahora]. La anterior
 *   es (ahora - 2·ventanaMin, ahora - ventanaMin]. Por eso una alerta sin lecturas nuevas se apaga sola.
 * - «Hoy» empieza en `medianocheDe(ahora, zona)` y los tramos son los de `tramosDeHoy(ahora, zona)`, en `tiempo.ts`.
 * - Los autores se cuentan con `count(DISTINCT)`, y solo si TODAS las menciones que entran en el conteo conservan su
 *   publicación (y la retención cubre el periodo). Si falta una, `null`: nunca un número parcial.
 * - Si `retencion_texto_horas` no supera la ventana de alerta, los autores de `ventana` y de `anterior` van en `null`.
 */

/** Conteos de MENCIONES. Lo que sobra de `menciones` sin las otras tres partidas es `sin_texto` o `vencida`. */
export interface Conteos {
  /** Todas las recibidas. */
  readonly menciones: number;
  /** Estado `clasificada`. */
  readonly analizadas: number;
  /** Clasificadas con postura `en_contra`. */
  readonly enContra: number;
  /** Estado `pendiente`. */
  readonly sinAnalizar: number;
  readonly porRevisar: number;
}

/** Conteos de AUTORES distintos. */
export interface Autores {
  /** |A|: con alguna mención en contra. */
  readonly autoresEnContra: number | null;
  /** |A ∪ P|: en contra, o con algo pendiente o por revisar. Es la unión, no la suma. */
  readonly autoresEnContraOPendientes: number | null;
}

export interface MencionesPorTema {
  /** Tal como está en la lista del cliente, o «otro». */
  readonly nombre: string;
  readonly enContra: number;
}

export interface VentanaActual extends Conteos, Autores {
  /** Menciones en contra de la ventana por tema, incluido «otro». Los temas en cero pueden faltar. */
  readonly temas: readonly MencionesPorTema[];
}

export interface TemaDeHoy extends MencionesPorTema {
  /** De las que están en contra, las de gravedad alta. */
  readonly enContraGravedadAlta: number;
  /** Autores distintos de las que están en contra; `null` si ya se borró alguna de esas publicaciones. */
  readonly autores: number | null;
}

export interface MencionGrave {
  readonly en: Date;
  /** `null` si es «otro» o el tema ya no está en la lista. */
  readonly tema: string | null;
}

/** Clasificadas con gravedad `alta`: las de hoy y, además, las de la ventana que sean de antes de la medianoche. */
export interface GravedadAlta {
  readonly total: number;
  /** Cuántas de `total` son de antes de la medianoche. */
  readonly deAyer: number;
  /** Las más recientes primero; tres como mucho. */
  readonly recientes: readonly MencionGrave[];
}

export interface TramoResumen extends Conteos, Autores {
  /** Inicio del tramo de reloj, de `tramosDeHoy`. */
  readonly desde: Date;
}

/** Todo lo que falta, sin límite de día. */
export interface PendientesResumen {
  readonly sinAnalizar: number;
  /** `creada_en` de la más vieja de las que faltan; `null` si no falta ninguna. */
  readonly masViejaEn: Date | null;
  readonly porRevisar: number;
  /** `vencida` con `cerrada_en` en las últimas 24 horas. */
  readonly vencidas: number;
}

export interface Resumen {
  readonly ahora: Date;
  /** Zona IANA del cliente. */
  readonly zona: string;
  readonly ventanaMin: number;
  /** Hay nombres cargados para la cuenta conectada y `temas` no es `null`. */
  readonly configurado: boolean;
  readonly ventana: VentanaActual;
  readonly anterior: { readonly autoresEnContraOPendientes: number | null };
  readonly hoy: Conteos;
  /** Un elemento por cada tema de la lista del cliente, en su orden, aunque hoy tenga cero. Sin «otro». */
  readonly temas: readonly TemaDeHoy[];
  readonly gravedadAlta: GravedadAlta;
  /** Todos los tramos de reloj de hoy, también los que están en cero. */
  readonly tramos: readonly [TramoResumen, ...TramoResumen[]];
  readonly pendientes: PendientesResumen;
}
