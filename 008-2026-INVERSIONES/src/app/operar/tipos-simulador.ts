/**
 * Lo que viaja entre el simulador «¿Y si…?» de /operar y POST /api/operar/simular: solo texto ya formateado por el
 * servidor (src/app/operar/serializar-simulacion.ts), así la pantalla de cliente no calcula ni importa el dominio.
 */
import type { VistaAnalisisSimulacion } from "@/operar/analisis/vista";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import type { DecisionRespuesta } from "./decision/vista";
import type { VistaPractica } from "./practico/tipos";

export interface EspecieSimulable {
  readonly id: string;
  readonly nemotecnico: string;
  /** Acciones de hoy, ya formateadas («3.172»). */
  readonly cantidad: string;
  /** Su último cierre guardado (el del tablero), ya con el formato de la ficha y la fecha en palabras (null si no se conoce): el último recurso para prellenar el precio. */
  readonly cierre?: { readonly precio: string; readonly fecha: string | null } | null;
}

export interface FilaSimulada {
  readonly nemotecnico: string;
  readonly operada: boolean;
  readonly cantidadAntes: string;
  readonly cantidadDespues: string;
  readonly pesoAntes: string;
  readonly pesoDespues: string;
}

export type FuenteComision = "TARIFA" | "HISTORIA" | "SIN_HISTORIA";

/** La vista de la FAMILIA : con la caja, los pesos, el análisis y el práctico. */
export interface VistaFamilia {
  /** Solo de tipos (E2': contrato §2): la familia NO emite `tipo`; así la unión se discrimina por `tipo` y su payload no cambia. */
  readonly tipo?: never;
  readonly especies: readonly FilaSimulada[];
  readonly valorOrden: string;
  readonly comision: { readonly fuente: FuenteComision; readonly valor: string | null; readonly texto: string };
  readonly cajaAntes: string;
  readonly cajaDespues: string;
  /** De dónde sale la caja de antes. */
  readonly cajaFuente: string;
  readonly valorAccionesAntes: string;
  readonly valorAccionesDespues: string;
  /** Solo la familia: al dueño no se le arma ni se le guarda (D-039 fase 1). */
  readonly reglas?: readonly { readonly texto: string; readonly afectaciones: readonly string[] }[];
  readonly avisos: readonly string[];
  readonly notas: readonly string[];
  /** El análisis del antes y el después; null si no se pudo calcular. */
  readonly analisis: VistaAnalisisSimulacion | null;
  /** El resultado práctico (titular, datos al día, resumen, su plan, dónde mirar, riesgo, límite, sensibilidad, historia y proyección); null si no se pudo armar. */
  readonly practico?: VistaPractica | null;
  /** S-PUNTA · solo si se escribió una punta mal escrita: por qué se ignoró (la simulación siguió sin ella). La ruta también se lo da a la familia. */
  readonly avisoPunta?: string;
}

/** D-039 fase 2 · la especie de la orden, solo con sus cantidades: ni pesos ni nada del resto del portafolio. */
export interface EspecieDeLaOrden {
  readonly nemotecnico: string;
  readonly cantidadAntes: string;
  readonly cantidadDespues: string;
}

/** D-039 fase 2 · D7: la comisión del dueño sale solo de la señal 2 (tarifa de Trii); sin tarifa, SIN_TARIFA y sin valor. La familia conserva `FuenteComision`. */
export type FuenteComisionDueno = "TARIFA" | "SIN_TARIFA";

/**
 * D-039 fase 2 · lo que recibe y guarda el DUEÑO: la orden (la especie, el valor, la comisión), las notas del precio usado, lo que calcula el sistema y su línea de condiciones.
 * Sin caja, sin pesos, sin el resto del portafolio, sin análisis y sin vista práctica. Es también lo que se guarda en `resultado.tecnica` (con `practica` null).
 */
export interface VistaDueno {
  /** La etiqueta de la unión (E2': contrato §2); viaja en el HTTP y en `resultado.tecnica` de la v5. */
  readonly tipo: "DUENO";
  readonly especies: readonly EspecieDeLaOrden[];
  readonly valorOrden: string;
  readonly comision: { readonly fuente: FuenteComisionDueno; readonly valor: string | null; readonly texto: string };
  readonly notas: readonly string[];
  readonly decision: DecisionRespuesta;
  /** S-PUNTA · solo si el dueño escribió una punta mal escrita: por qué se ignoró (la simulación siguió sin ella). */
  readonly avisoPunta?: string;
  readonly condiciones: string;
}

/** La vista de una respuesta ok: la de la familia o la del dueño (la del dueño trae `decision`, la de la familia no la trae). */
export type VistaSimulacion = VistaFamilia | VistaDueno;
/** E2' (B3, MEDIO R1 y M7): el dueño es quien trae la etiqueta `tipo: "DUENO"`; una vista de la familia con una `decision` inyectada NO lo es. */
export const esVistaDueno = (v: VistaSimulacion): v is VistaDueno => v.tipo === "DUENO";

/** D-038 · lo que el dueño recibe tras guardar: «SIM-000123», «04-dic-2026 15:26 COT» y el ISO con «-05:00». */
export interface SimulacionGuardadaVista {
  readonly numero: string;
  readonly fecha: string;
  readonly fechaHora: string;
}

export type RespuestaSimulacion =
  | { readonly ok: true; readonly vista: VistaFamilia; readonly guardada?: SimulacionGuardadaVista }
  | { readonly ok: true; readonly vista: VistaDueno; readonly senales: SenalesDueno | null; readonly guardada?: SimulacionGuardadaVista }
  | { readonly ok: false; readonly errores: readonly string[] };

/** D-039 fase 2 · la respuesta del DUEÑO: siempre con su vista reducida (`VistaDueno`), nunca la de la familia. Es asignable a `RespuestaSimulacion`. */
export type RespuestaDueno =
  | { readonly ok: true; readonly vista: VistaDueno; readonly senales: SenalesDueno | null; readonly guardada?: SimulacionGuardadaVista }
  | { readonly ok: false; readonly errores: readonly string[] };

/** La respuesta que arma `aRespuestaSimulacion` (la de la familia): siempre con la vista de la familia. Es asignable a `RespuestaSimulacion`. */
export type RespuestaFamilia =
  | { readonly ok: true; readonly vista: VistaFamilia; readonly guardada?: SimulacionGuardadaVista }
  | { readonly ok: false; readonly errores: readonly string[] };

/** E2' · la respuesta ok del dueño: su vista con la etiqueta y las señales AL LADO (`SenalesDueno` o `null` si se degradaron; la clave nunca falta). Lee `r.senales` sin cast. */
export function esRespuestaDueno(r: RespuestaSimulacion): r is Extract<RespuestaDueno, { readonly ok: true }> {
  return r.ok && r.vista.tipo === "DUENO" && "senales" in r && r.senales !== undefined;
}
