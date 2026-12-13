/**
 * Lo que `/mi-plan` le pasa a sus formularios de cliente: ya serializado, con palabras del dueño (Sí, No, hasta) y el nivel
 * y la cantidad en es-CO como los escribe. Sin enums de la base. Solo tipos: los importan servidor y cliente.
 */
import type { ReglaSerie } from "@/plan/mi-plan/se-quita";
import type { SentidoPrecio, SiNo } from "@/plan/mi-plan/tipos";

export type OrigenFila = "GUARDADA" | "PROPUESTA";

/** Una fila en el formulario: lo que el dueño ve y escribe. `comprar` o `vender` nulos son «por definir». */
export interface FilaFormulario {
  readonly comprar: SiNo | null;
  readonly vender: SiNo | "SOLO_SI" | null;
  /** La forma del «solo si»: un precio (lo evalúa el sistema) o un texto (queda escrito y no se evalúa). */
  readonly cuando: "PRECIO" | "TEXTO";
  readonly sentido: SentidoPrecio;
  readonly nivel: string;
  readonly cantidadModo: "TODAS" | "NUMERO";
  readonly cantidad: string;
  readonly texto: string;
  readonly hasta: string;
  readonly hastaPorDefinir: boolean;
  readonly nota: string;
}

/** Una regla que la fila no lee. `choca`: tiene efecto en el motor y un «No» o un «solo si» de la fila la reemplaza (o impide guardar). */
export interface ConservadaMiPlan {
  readonly texto: string;
  readonly choca: boolean;
}

export interface EspecieMiPlan {
  readonly id: string;
  readonly nemotecnico: string;
  readonly fila: FilaFormulario;
  /** PROPUESTA: la fila se leyó de reglas que no están en la forma de «Mi plan». */
  readonly origen: OrigenFila;
  /** Reglas de la especie que no caben en una fila: se conservan tal cual al guardar, y la pantalla las muestra con su texto. */
  readonly conservadas: readonly ConservadaMiPlan[];
  readonly conReglas: boolean;
  /** Las reglas vigentes del plan que NO son de esta especie ni las reclama su fila (otras especies, generales, lo conservado). */
  readonly otrasReglas: number;
  /** La fila no representa fielmente sus reglas (2+ prohibiciones, 2+ condicionales del mismo lado, plazos que no cuadran): solo lectura. */
  readonly soloTecnico: boolean;
  /** Las reglas vigentes de la especie (si no es de solo lectura): con ellas la pantalla calcula el «Se quita» con la misma función que el servidor. */
  readonly reglas: readonly ReglaSerie[];
  /** El texto de cada regla vigente de la especie, tal cual (solo si es de solo lectura). */
  readonly reglasTexto: readonly string[];
}

export interface GeneralesFormulario {
  readonly minimo: string;
  readonly excepciones: readonly string[];
  readonly sinTopeDePeso: boolean;
}

export interface VersionMiPlan {
  readonly numero: number;
  readonly desde: string;
}

export interface DatosMiPlan {
  readonly estado: "SIN_PLAN" | "LISTO";
  readonly hoy: string;
  /** La última versión (contra ella se guarda); 0 si todavía no hay plan. */
  readonly versionBase: number;
  readonly vigente: VersionMiPlan | null;
  /** Una versión que todavía no rige: mientras exista, «Mi plan» no guarda. */
  readonly programada: VersionMiPlan | null;
  readonly especies: readonly EspecieMiPlan[];
  readonly generales: GeneralesFormulario;
  readonly generalesOrigen: OrigenFila;
  /** El texto de cada regla general que no es el mínimo, una excepción ni «sin tope»: se conserva tal cual. */
  readonly generalesConservadas: readonly string[];
  /** B1: lo que decía la regla del mínimo si no es el texto del sistema (al guardar se reemplaza). */
  readonly generalesTextoMinimo: string | null;
  /** Las reglas vigentes que no son del portafolio (especies): si no hay, guardar generales vacíos dejaría el plan sin reglas. */
  readonly generalesOtras: number;
}

/** Lo que comparten los campos de una fila: sus ids, su estado, cómo cambiarlo y el error de cada campo. */
export interface CamposFila {
  readonly id: (campo: string) => string;
  readonly fila: FilaFormulario;
  readonly cambiar: (cambio: Partial<FilaFormulario>) => void;
  readonly error: (campo: string) => string | undefined;
}

/** Una fila de «Guardar todo» (la pantalla de la especie la maneja desde fuera): su estado, cómo cambiarlo y sus errores del pedido. */
export interface ControlFila {
  readonly fila: FilaFormulario;
  readonly cambiar: (cambio: Partial<FilaFormulario>) => void;
  readonly errorTodo: (campo: string) => string | undefined;
}
