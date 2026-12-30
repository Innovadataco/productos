/**
 * Catálogo cerrado de parámetros por cliente (ADR_004). Lo que no está aquí no se lee ni se escribe. Cada uno tiene su
 * validador, su omisión documentada y, si quiere, una variable de entorno.
 */
const HORAS_POR_DIA = 24;
const MINUTOS_POR_HORA = 60;
const DIAS_MAXIMOS_DE_RETENCION = 30;

export interface Parametro<T> {
  readonly descripcion: string;
  readonly omision: T;
  readonly variable: string;
  /** Devuelve el valor si vale; si no, lanza con el motivo (sin repetir el valor). */
  validar(valor: unknown): T;
  /** El texto de la variable de entorno, como el valor que entiende `validar`. */
  desdeTexto(texto: string): unknown;
}

const entero = (minimo: number, maximo: number) => ({
  validar(valor: unknown): number {
    if (typeof valor === "number" && Number.isInteger(valor) && valor >= minimo && valor <= maximo) return valor;
    throw new Error(`debe ser un entero entre ${minimo} y ${maximo}`);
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
  throw new Error("debe ser una zona horaria IANA, como «America/Bogota»");
}

export const CATALOGO = Object.freeze({
  intervalo_lectura_min: {
    descripcion: "Cada cuántos minutos se leen las redes.",
    omision: 5,
    variable: "VIGIA_INTERVALO_LECTURA_MIN",
    ...entero(1, MINUTOS_POR_HORA * HORAS_POR_DIA),
  } satisfies Parametro<number>,
  zona_horaria: {
    descripcion: "Zona horaria con la que se muestran y agrupan las fechas.",
    omision: "America/Bogota",
    variable: "VIGIA_ZONA_HORARIA",
    validar: validarZona,
    desdeTexto: (texto: string): unknown => texto,
  } satisfies Parametro<string>,
  retencion_texto_horas: {
    descripcion: "Cuántas horas se conserva el texto de terceros.",
    omision: 72,
    variable: "VIGIA_RETENCION_TEXTO_HORAS",
    ...entero(1, DIAS_MAXIMOS_DE_RETENCION * HORAS_POR_DIA),
  } satisfies Parametro<number>,
});

export type ClaveParametro = keyof typeof CATALOGO;
export type ValorDe<K extends ClaveParametro> = ReturnType<(typeof CATALOGO)[K]["validar"]>;

/** La definición de una clave del catálogo; `hasOwn` para que «toString» y compañía no pasen. */
export function definicionDe<K extends ClaveParametro>(clave: K): Parametro<ValorDe<K>> {
  if (!Object.hasOwn(CATALOGO, clave)) throw new Error("La clave del parámetro no está en el catálogo.");
  return CATALOGO[clave] as unknown as Parametro<ValorDe<K>>;
}
