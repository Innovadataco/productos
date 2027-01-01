/**
 * Catálogo cerrado de parámetros por cliente (ADR_004). Lo que no está aquí no se lee ni se escribe. Cada uno tiene su
 * validador, su omisión documentada y, si quiere, una variable de entorno.
 */
import { crearTemas } from "@/clasificador/temas";
import { ErrorMostrable } from "@/errores";

const HORAS_POR_DIA = 24;
const MINUTOS_POR_HORA = 60;
const DIAS_MAXIMOS_DE_RETENCION = 30;
const TOPE_X_MICROUSD = 22_000_000;
const TOPE_X_PROPIO_MICROUSD = 12_000_000;
const DUDOSO_X_MICROUSD = 500_000;
const AUTORES_PARA_ALERTA = 10;
/** Con una bastaría una sola cuenta para encenderla. */
const AUTORES_MINIMOS = 2;
const AUTORES_MAXIMOS = 1_000;
const VENTANA_MINIMA_MIN = 15;
const DIAS_DE_CLASIFICACION = 90;
const DIAS_MINIMOS_DE_CLASIFICACION = 7;
const DIAS_MAXIMOS_DE_CLASIFICACION = 365;
// Los dos de los avisos: la base repite el rango.
const CIERRE_DE_PICO_MIN = 6 * MINUTOS_POR_HORA;
const AVISO_MINIMO_MIN = MINUTOS_POR_HORA;
const AVISO_MAXIMO_MIN = MINUTOS_POR_HORA * HORAS_POR_DIA;

/**
 * Qué rige cuando lo guardado no vale. Es un dato que cada clave declara; la conducta misma está en `leer.ts`, y una
 * nueva se agrega allí y aquí.
 */
export type AnteUnDanado =
  /** La última versión que sí vale; sin ninguna, la variable de entorno o la omisión. */
  | "ultima_valida"
  /** Además, el menor entre esa versión y la variable u omisión. */
  | "menor"
  /** El máximo del catálogo, sin mirar versiones anteriores; también si lo que no vale es su variable. */
  | "maximo";

/** `O` es la omisión: la del valor, salvo en los que no tienen (`undefined`, o `null` = sin configurar). */
export interface Parametro<T, O extends T | null | undefined = T> {
  readonly descripcion: string;
  readonly omision: O;
  readonly variable: string;
  /** No se toma de la base ni se escribe en ella: solo de la variable de entorno. */
  readonly soloEntorno?: boolean;
  /** La base solo puede apretarlo: rige el menor entre su fila y la variable de entorno (u omisión). */
  readonly soloAprieta?: boolean;
  readonly anteUnDanado: AnteUnDanado;
  /** Solo en los enteros. La base lo repite (migración 0057). */
  readonly rango?: { readonly minimo: number; readonly maximo: number };
  /** Devuelve el valor si vale; si no, lanza con el motivo (sin repetir el valor). */
  validar(valor: unknown): T;
  /** El texto de la variable de entorno, como el valor que entiende `validar`. */
  desdeTexto(texto: string): unknown;
}

const entero = (minimo: number, maximo: number) => ({
  rango: Object.freeze({ minimo, maximo }),
  validar(valor: unknown): number {
    if (typeof valor === "number" && Number.isInteger(valor) && valor >= minimo && valor <= maximo) return valor;
    throw new ErrorMostrable(`debe ser un entero entre ${minimo} y ${maximo}`);
  },
  // Solo cifras: `Number` aceptaría « 7», «0x7» o «1e1».
  desdeTexto: (texto: string): unknown => (/^\d+$/.test(texto) ? Number(texto) : texto),
});

const FORMA_ZONA = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/;

function validarZona(valor: unknown): string {
  if (typeof valor === "string" && FORMA_ZONA.test(valor)) {
    try {
      new Intl.DateTimeFormat("es", { timeZone: valor });
      return valor;
    } catch {
      // Zona desconocida: cae al mismo error.
    }
  }
  throw new ErrorMostrable("debe ser una zona horaria IANA, como «America/Bogota»");
}

/** Se revisa con la lista del clasificador; se guardan los textos, sin el «otro» que agrega el sistema. */
function validarTemas(valor: unknown): readonly string[] {
  return Object.freeze(crearTemas(valor).valores.slice(0, -1));
}

export const CATALOGO = Object.freeze({
  intervalo_lectura_min: {
    descripcion: "Cada cuántos minutos se leen las redes.",
    anteUnDanado: "ultima_valida",
    omision: 5,
    variable: "VIGIA_INTERVALO_LECTURA_MIN",
    ...entero(1, MINUTOS_POR_HORA * HORAS_POR_DIA),
  } satisfies Parametro<number>,
  zona_horaria: {
    descripcion: "Zona horaria con la que se muestran y agrupan las fechas.",
    anteUnDanado: "ultima_valida",
    omision: "America/Bogota",
    variable: "VIGIA_ZONA_HORARIA",
    validar: validarZona,
    desdeTexto: (texto: string): unknown => texto,
  } satisfies Parametro<string>,
  retencion_texto_horas: {
    descripcion: "Cuántas horas se conserva el texto de terceros.",
    anteUnDanado: "menor",
    omision: 72,
    variable: "VIGIA_RETENCION_TEXTO_HORAS",
    ...entero(1, DIAS_MAXIMOS_DE_RETENCION * HORAS_POR_DIA),
  } satisfies Parametro<number>,
  // Los del gasto de X: sus rangos solo dejan apretar.
  tope_x_ciclo_microusd: {
    descripcion: "Gasto máximo en X por ciclo de cobro, en microdólares.",
    anteUnDanado: "ultima_valida",
    omision: TOPE_X_MICROUSD,
    variable: "VIGIA_TOPE_X_CICLO_MICROUSD",
    soloAprieta: true,
    ...entero(0, TOPE_X_MICROUSD),
  } satisfies Parametro<number>,
  tope_x_propio_microusd: {
    descripcion: "Parte del tope del ciclo que puede gastar lo propio; menor que ese tope, en microdólares.",
    anteUnDanado: "ultima_valida",
    omision: TOPE_X_PROPIO_MICROUSD,
    variable: "VIGIA_TOPE_X_PROPIO_MICROUSD",
    soloAprieta: true,
    ...entero(0, TOPE_X_PROPIO_MICROUSD),
  } satisfies Parametro<number>,
  dudoso_x_dia_microusd: {
    descripcion: "Gasto dudoso en X que frena las lecturas del día (UTC), en microdólares.",
    anteUnDanado: "ultima_valida",
    omision: DUDOSO_X_MICROUSD,
    variable: "VIGIA_DUDOSO_X_DIA_MICROUSD",
    soloAprieta: true,
    ...entero(1, DUDOSO_X_MICROUSD),
  } satisfies Parametro<number>,
  pausa_x_fallas: {
    descripcion: "Fallas seguidas que pausan la lectura de X.",
    anteUnDanado: "ultima_valida",
    omision: 3,
    variable: "VIGIA_PAUSA_X_FALLAS",
    ...entero(1, 3),
  } satisfies Parametro<number>,
  pausa_x_inicial_min: {
    descripcion: "Minutos de la primera pausa de la lectura de X.",
    anteUnDanado: "ultima_valida",
    omision: 30,
    variable: "VIGIA_PAUSA_X_INICIAL_MIN",
    ...entero(30, 6 * MINUTOS_POR_HORA),
  } satisfies Parametro<number>,
  pausa_x_maxima_min: {
    descripcion: "Minutos de la pausa más larga de la lectura de X.",
    anteUnDanado: "ultima_valida",
    omision: 6 * MINUTOS_POR_HORA,
    variable: "VIGIA_PAUSA_X_MAXIMA_MIN",
    ...entero(6 * MINUTOS_POR_HORA, HORAS_POR_DIA * MINUTOS_POR_HORA),
  } satisfies Parametro<number>,
  ciclo_x_dia: {
    descripcion: "Día del mes en que empieza el ciclo de cobro de X. Sin él no se lee.",
    anteUnDanado: "ultima_valida",
    omision: undefined,
    variable: "VIGIA_CICLO_X_DIA",
    soloEntorno: true,
    ...entero(1, 31),
  } satisfies Parametro<number, undefined>,
  alerta_autores: {
    descripcion: "Cuántas cuentas distintas en contra, dentro de la ventana, encienden la alerta.",
    anteUnDanado: "ultima_valida",
    omision: AUTORES_PARA_ALERTA,
    variable: "VIGIA_ALERTA_AUTORES",
    ...entero(AUTORES_MINIMOS, AUTORES_MAXIMOS),
  } satisfies Parametro<number>,
  alerta_ventana_min: {
    descripcion: "Minutos hacia atrás que se miran para la alerta.",
    anteUnDanado: "ultima_valida",
    omision: MINUTOS_POR_HORA,
    variable: "VIGIA_ALERTA_VENTANA_MIN",
    ...entero(VENTANA_MINIMA_MIN, MINUTOS_POR_HORA * HORAS_POR_DIA),
  } satisfies Parametro<number>,
  retencion_clasificacion_dias: {
    descripcion: "Cuántos días se conserva la clasificación de cada mención.",
    anteUnDanado: "maximo",
    omision: DIAS_DE_CLASIFICACION,
    variable: "VIGIA_RETENCION_CLASIFICACION_DIAS",
    ...entero(DIAS_MINIMOS_DE_CLASIFICACION, DIAS_MAXIMOS_DE_CLASIFICACION),
  } satisfies Parametro<number>,
  temas: {
    descripcion: "Temas del cliente. Sin ellos no se clasifica.",
    anteUnDanado: "ultima_valida",
    omision: null,
    variable: "VIGIA_TEMAS",
    validar: validarTemas,
    // Son de cada cliente: un texto de la variable no pasa `validar` y el error se ve.
    desdeTexto: (texto: string): unknown => texto,
  } satisfies Parametro<readonly string[], null>,
  // De los avisos: solo del entorno, porque con una fila de la base se podrían callar.
  aviso_cierre_pico_min: {
    descripcion: "Minutos sin alerta tras los que un pico se cierra, se sepa o no el nivel.",
    anteUnDanado: "ultima_valida",
    omision: CIERRE_DE_PICO_MIN,
    variable: "VIGIA_AVISO_CIERRE_PICO_MIN",
    soloEntorno: true,
    ...entero(AVISO_MINIMO_MIN, AVISO_MAXIMO_MIN),
  } satisfies Parametro<number>,
  aviso_calma_min: {
    descripcion: "Minutos sin alerta para que la calma cierre un pico.",
    anteUnDanado: "ultima_valida",
    omision: AVISO_MINIMO_MIN,
    variable: "VIGIA_AVISO_CALMA_MIN",
    soloEntorno: true,
    ...entero(AVISO_MINIMO_MIN, AVISO_MAXIMO_MIN),
  } satisfies Parametro<number>,
});

export type ClaveParametro = keyof typeof CATALOGO;
export type ValorDe<K extends ClaveParametro> = ReturnType<(typeof CATALOGO)[K]["validar"]>;
/** Lo que se obtiene al leerlo: `undefined` o `null` solo en los que no tienen omisión. */
export type VigenteDe<K extends ClaveParametro> = ValorDe<K> | Extract<(typeof CATALOGO)[K]["omision"], null | undefined>;

/** La definición de una clave del catálogo; `hasOwn` para que «toString» y compañía no pasen. */
export function definicionDe<K extends ClaveParametro>(clave: K): Parametro<ValorDe<K>, VigenteDe<K>> {
  if (!Object.hasOwn(CATALOGO, clave)) throw new Error("La clave del parámetro no está en el catálogo.");
  return CATALOGO[clave] as unknown as Parametro<ValorDe<K>, VigenteDe<K>>;
}
