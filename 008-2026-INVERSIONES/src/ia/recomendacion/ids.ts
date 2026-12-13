/**
 * Catálogo CERRADO de ids del paquete de RECOMENDACION (D-035, frente R). Cada id tiene su sección del núcleo, su tipo de
 * valor y su patrón. La IA local VE `v` para razonar, pero su salida cita por id: el texto que se muestra es `p`, que escribe
 * el código con `presentar` (nunca un modelo). Nada de texto libre del dueño: `v` es número, fecha o enum del catálogo.
 *
 * Secciones: A operación · B costos · C posición y lotes · D dividendos · E historia resumida · N el día resumido ·
 * F probabilidad · G portafolio · H plan · R memoria · V veredicto · T impuestos. (La sección O, CDT, queda fuera por orden de Jelk.)
 * Con `CALIDAD_<sección>` = DATOS_INSUFICIENTES la sección no trae cifras calculadas (lo exige `validarPaqueteReco`).
 */
import { presentar } from "@/ia/presentar";
import type { Unidad } from "@/ia/contrato";
import { esDiaIso, esNombreEspecie } from "@/ia/formas";

export const SECCIONES = Object.freeze(["A", "B", "C", "D", "E", "N", "F", "G", "H", "R", "V", "T"] as const);
export type Seccion = (typeof SECCIONES)[number];
/** Secciones con cifras calculadas: cada una lleva su CALIDAD. A (la operación), R (memoria) y T (texto fijo) no. */
export const SECCIONES_CON_CALIDAD: readonly Seccion[] = Object.freeze(["B", "C", "D", "E", "N", "F", "G", "H", "V"] as const);

/** Una unidad del contrato (la presenta `presentar`) o una de las tres propias del paquete. */
export type TipoDato = Unidad | "ENUM" | "FECHA_O_ENUM" | "HORA" | "MINUTOS";
export interface Dato { readonly v: string; readonly p: string }

export interface EntradaId {
  /** «LOTE_{n}_PRECIO» para los que se repiten; el id literal para los demás. */
  readonly plantilla: string;
  readonly seccion: Seccion;
  readonly tipo: TipoDato;
  /** Solo en ENUM: valor permitido → presentación fija. */
  readonly etiquetas?: Readonly<Record<string, string>>;
  /** Cuántas repeticiones admite (1 si no se repite). */
  readonly tope: number;
  readonly patron: RegExp;
}

const MINUTOS_DIA = 1440;
const MINUTOS_MAX = 999;

/**
 * Los enums son los CÓDIGOS REALES de los módulos dueños (src/operar/…): `veredicto.ts` (CodigoVeredicto y Motivo), `plan.ts`
 * (CodigoEstadoPlan), `plazo.ts` (PlazoMinimo), `secciones.ts` (Calidad), `dia.ts` (EstadoDia y Tendencia) y
 * `simulador/tipos.ts` (LadoSimulado). Aquí solo se les pone la etiqueta fija en español. El candado
 * `enums-alineados.candado.test.ts` los compara con el módulo dueño para que no diverjan.
 */
const CALIDAD = Object.freeze({ OK: "datos completos", DATOS_INSUFICIENTES: "datos insuficientes" });
const LADO = Object.freeze({ COMPRAR: "comprar", VENDER: "vender" });
const DECISION = Object.freeze({ SI: "sí", NO: "no", ESPERAR: "esperar", SIN_VEREDICTO: "sin veredicto" });
const MOTIVOS = Object.freeze({
  MENOR_QUE_MINIMO: "menor que el mínimo del plan", PLAN_PROHIBE: "el plan prohíbe la operación", REGLA_CONTRARIA_TOCADA: "regla contraria tocada", SIN_TARIFA: "sin tarifa",
  HISTORIA_CORTA: "historia corta", SIN_CIERRES: "sin cierres", NIVEL_NO_ALCANZADO: "nivel no alcanzado",
  DIVIDENDO_PENDIENTE: "dividendo pendiente", PROBABILIDAD_BAJA: "probabilidad baja",
});
const ESTADO_PLAN = Object.freeze({
  MENOR_QUE_MINIMO: "menor que el mínimo del plan", PLAN_PROHIBE: "el plan prohíbe la operación", REGLA_CONTRARIA_TOCADA: "regla contraria tocada", NIVEL_NO_ALCANZADO: "nivel no alcanzado",
  EN_REGLA: "en regla", SIN_REGLA: "sin regla",
});
const ESTADO_DIA = Object.freeze({ EN_RUEDA_CON_RETRASO: "en rueda, con retraso", BOLSA_CERRADA_ULTIMA_RUEDA: "bolsa cerrada, última rueda", SIN_DATOS: "sin datos" });
const TENDENCIA = Object.freeze({ SUBE: "sube", BAJA: "baja", LATERAL: "lateral" });
/** El plazo mínimo es una fecha o, si ningún horizonte alcanza, NO_VALE_LA_PENA (`plazo.ts`). */
const SIN_PLAZO = Object.freeze({ NO_VALE_LA_PENA: "no vale la pena" });

function entrada(plantilla: string, seccion: Seccion, tipo: TipoDato, etiquetas?: Readonly<Record<string, string>>): EntradaId {
  const tope = plantilla.includes("{n}") ? TOPES[plantilla.split("_")[0] as string] ?? 1 : 1;
  const fuente = plantilla.replace("{n}", `[1-${tope}]`);
  return Object.freeze({ plantilla, seccion, tipo, etiquetas, tope, patron: new RegExp(`^${fuente}$`) });
}
/** Topes de las secciones que se repiten (por prefijo del id). */
const TOPES: Readonly<Record<string, number>> = Object.freeze({ LOTE: 5, DIV: 4, ESP: 8, MEM: 3, VERED: 3 });

const PORC: TipoDato = "PORCENTAJE";
export const ENTRADAS: readonly EntradaId[] = Object.freeze([
  // A · operación
  entrada("OP_LADO", "A", "ENUM", LADO), entrada("OP_ESPECIE", "A", "NOMBRE"),
  entrada("OP_CANTIDAD", "A", "ACCIONES"), entrada("OP_PRECIO_TRII", "A", "PESOS"), entrada("OP_VALOR", "A", "PESOS"), entrada("OP_FECHA", "A", "FECHA"),
  // B · costos
  entrada("CALIDAD_B", "B", "ENUM", CALIDAD),
  ...["COSTO_COMISION_COMPRA", "COSTO_COMISION_VENTA", "COSTO_EQUILIBRIO", "COSTO_EQUILIBRIO_CON_DIVIDENDO", "VENTA_REALIZADA", "VENTA_RECOMPRA", "COSTO_SPREAD", "COSTO_SALIDA_INMEDIATA"].map((i) => entrada(i, "B", "PESOS")),
  // C · posición y lotes
  entrada("CALIDAD_C", "C", "ENUM", CALIDAD), entrada("POS_CANTIDAD", "C", "ACCIONES"), entrada("POS_COSTO_PROMEDIO", "C", "PESOS"), entrada("POS_VALOR", "C", "PESOS"),
  entrada("POS_GP", "C", "PESOS"), entrada("POS_GP_PCT", "C", PORC), entrada("POS_PESO", "C", PORC),
  entrada("LOTE_{n}_CANTIDAD", "C", "ACCIONES"), entrada("LOTE_{n}_PRECIO", "C", "PESOS"), entrada("LOTE_{n}_FECHA", "C", "FECHA"), entrada("LOTE_{n}_DIAS", "C", "DIAS"),
  // D · dividendos
  entrada("CALIDAD_D", "D", "ENUM", CALIDAD), entrada("DIV_PROX_FECHA", "D", "FECHA"), entrada("DIV_PROX_MONTO", "D", "PESOS"), entrada("DIV_PROX_TOTAL", "D", "PESOS"), entrada("DIV_PROX_DIAS", "D", "DIAS"),
  entrada("DIV_HIST_{n}_FECHA", "D", "FECHA"), entrada("DIV_HIST_{n}_MONTO", "D", "PESOS"),
  // E · historia resumida
  entrada("CALIDAD_E", "E", "ENUM", CALIDAD), entrada("HIST_ULTIMO_CIERRE", "E", "PESOS"),
  ...["HIST_VAR_1M", "HIST_VAR_3M", "HIST_VAR_12M", "HIST_VOLATILIDAD", "HIST_CAIDA_MAX"].map((i) => entrada(i, "E", PORC)),
  // N · el día resumido
  entrada("CALIDAD_N", "N", "ENUM", CALIDAD), entrada("N_VAR", "N", PORC), entrada("N_RANGO_MIN", "N", "PESOS"), entrada("N_RANGO_MAX", "N", "PESOS"), entrada("N_POSICION_RANGO", "N", PORC),
  entrada("N_TENDENCIA_1H", "N", "ENUM", TENDENCIA), entrada("N_HORA_ULTIMO", "N", "HORA"), entrada("N_RETRASO_MIN", "N", "MINUTOS"),
  entrada("N_ESTADO", "N", "ENUM", ESTADO_DIA), entrada("N_DIF_TRII", "N", PORC),
  // F · probabilidad (por plazo)
  entrada("CALIDAD_F", "F", "ENUM", CALIDAD),
  ...[1, 3, 6, 12].flatMap((m) => [
    entrada(`PROB_${m}M_SUPERA`, "F", PORC), entrada(`PROB_${m}M_P5`, "F", "PESOS"), entrada(`PROB_${m}M_P95`, "F", "PESOS"),
    entrada(`PROB_${m}M_GANANCIA`, "F", "PESOS"), entrada(`PROB_${m}M_PERDIDA_P5`, "F", "PESOS"),
  ]),
  // G · portafolio
  entrada("CALIDAD_G", "G", "ENUM", CALIDAD), entrada("PORT_CAJA_ANTES", "G", "PESOS"), entrada("PORT_CAJA_DESPUES", "G", "PESOS"), entrada("PORT_HHI_ANTES", "G", "PUNTOS"), entrada("PORT_HHI_DESPUES", "G", "PUNTOS"),
  entrada("ESP_{n}_NOMBRE", "G", "NOMBRE"), entrada("ESP_{n}_PESO_ANTES", "G", PORC), entrada("ESP_{n}_PESO_DESPUES", "G", PORC),
  // H · plan
  entrada("CALIDAD_H", "H", "ENUM", CALIDAD), entrada("PLAN_MINIMO_ORDEN", "H", "PESOS"), entrada("PLAN_NIVEL", "H", "PESOS"), entrada("PLAN_PLAZO", "H", "MESES"),
  entrada("PLAN_ESTADO", "H", "ENUM", ESTADO_PLAN),
  // R · memoria de recomendaciones anteriores
  entrada("MEM_{n}_RECOMENDACION", "R", "ENUM", DECISION), entrada("MEM_{n}_FECHA", "R", "FECHA"),
  entrada("MEM_{n}_RESULTADO_1M", "R", PORC), entrada("MEM_{n}_RESULTADO_3M", "R", PORC), entrada("MEM_{n}_RESULTADO_6M", "R", PORC),
  // V · veredicto
  entrada("CALIDAD_V", "V", "ENUM", CALIDAD), entrada("VERED_DECISION", "V", "ENUM", DECISION), entrada("VERED_HASTA", "V", "FECHA"), entrada("VERED_HASTA_NIVEL", "V", "PESOS"), entrada("VERED_PLAZO_MINIMO", "V", "FECHA_O_ENUM", SIN_PLAZO),
  entrada("VERED_MOTIVO_{n}", "V", "ENUM", MOTIVOS),
  // T · impuestos (texto fijo)
  entrada("T_IMPUESTOS", "T", "ENUM", { POR_CONFIRMAR: "por confirmar con el contador" }),
]);

function expandir(e: EntradaId): string[] {
  return e.tope > 1 ? Array.from({ length: e.tope }, (_, k) => e.plantilla.replace("{n}", String(k + 1))) : [e.plantilla];
}
/** Todos los ids del catálogo, con los topes llenos. */
export const IDS: readonly string[] = Object.freeze(ENTRADAS.flatMap(expandir));

/** La entrada del catálogo a la que pertenece el id, o null si no es del catálogo (los topes ya van en el patrón). */
export function entradaDeId(id: unknown): EntradaId | null {
  if (typeof id !== "string") return null;
  return ENTRADAS.find((e) => e.patron.test(id)) ?? null;
}

const dosDigitos = (n: number): string => String(n).padStart(2, "0");

const ENTERO_TEXTO = /^[0-9]+$/;

/**
 * ¿`v` es un valor válido de la entrada? Fecha AAAA-MM-DD, nombre de especie, enum del catálogo o un NÚMERO FINITO escrito
 * como decimal canónico en texto (el JSON canónico del repo no admite decimales en número: «2.4», nunca 2.4).
 */
export function valorValido(e: EntradaId, v: unknown): v is string {
  if (typeof v !== "string") return false;
  switch (e.tipo) {
    case "ENUM": return Object.hasOwn(e.etiquetas ?? {}, v);
    case "FECHA": return esDiaIso(v);
    case "FECHA_O_ENUM": return Object.hasOwn(e.etiquetas ?? {}, v) || esDiaIso(v);
    case "NOMBRE": return esNombreEspecie(v);
    case "HORA": return ENTERO_TEXTO.test(v) && v.length <= 4 && Number(v) < MINUTOS_DIA && String(Number(v)) === v;
    case "MINUTOS": return ENTERO_TEXTO.test(v) && v.length <= 3 && String(Number(v)) === v;
    default:
      try { presentar(v, e.tipo); return true; } catch { return false; }
  }
}

/** La presentación de un valor ya válido: la que escribe el código. */
export function presentacionDe(e: EntradaId, v: string): string {
  switch (e.tipo) {
    case "ENUM": return (e.etiquetas as Readonly<Record<string, string>>)[v] as string;
    case "FECHA_O_ENUM": return Object.hasOwn(e.etiquetas ?? {}, v) ? (e.etiquetas as Readonly<Record<string, string>>)[v] as string : presentar(v, "FECHA");
    case "HORA": return `${dosDigitos(Math.floor(Number(v) / 60))}:${dosDigitos(Number(v) % 60)}`;
    case "MINUTOS": return `${v} min`;
    default: return presentar(v, e.tipo);
  }
}

/** Un número finito JS pasa a su decimal canónico en texto (lo demás no se toca). */
function comoTexto(v: unknown): unknown {
  return typeof v === "number" && Number.isFinite(v) && !Object.is(v, -0) ? String(v) : v;
}

/** Arma un dato `{v, p}` (acepta un número finito o su texto). Lanza TypeError (sin repetir el valor) si el id no es del catálogo o el valor no tiene su forma. */
export function crearDato(id: string, v: unknown): Dato {
  const e = entradaDeId(id);
  if (e === null) throw new TypeError("Id fuera del catálogo de RECOMENDACION.");
  const texto = comoTexto(v);
  if (!valorValido(e, texto)) throw new TypeError(`Valor sin la forma de ${e.plantilla}.`);
  return { v: texto, p: presentacionDe(e, texto) };
}
