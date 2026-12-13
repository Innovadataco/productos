/**
 * El resultado práctico del simulador de /operar: solo TEXTO ya formateado por el servidor (la pantalla no calcula ni
 * importa el dominio). Cada bloque es un dato o un hecho calculado con los datos del dueño: nunca un consejo. Sin
 * ids ni cifras crudas. Lo arma `aVistaPractica` (vista.ts).
 */

/** Un título y sus líneas de texto. */
export interface BloqueLineas {
  readonly titulo: string;
  readonly lineas: readonly string[];
}

export type NivelMirar = "alta" | "media" | "baja";

export interface ItemMirar {
  /** Para el borde de la pantalla; la importancia va además en TEXTO. */
  readonly nivel: NivelMirar;
  /** «Importancia alta». */
  readonly importancia: string;
  readonly frase: string;
}

export interface FilaSensibilidad {
  /** El % REAL del precio que se muestra frente al límite («−2,02 %», «+1,01 %»; con el salto de precio puede alejarse del nominal) o «Su límite». */
  readonly etiqueta: string;
  /** La fila del precio límite (la pantalla la resalta; no se deduce del texto). */
  readonly esLimite: boolean;
  readonly precio: string;
  readonly comision: string;
  /** La compra pasa de la caja registrada en este precio (solo el modo «con mi plan y portafolio» lo dice). */
  readonly superaCaja: boolean;
  /** Lo que recibe o paga a ese precio, o «no se calcula»; sin el aviso de caja. */
  readonly resultado: string;
}

export interface VistaPractica {
  /** «Vender 100 FICTICIA-A a $ 4.613,27». */
  readonly titular: string;
  /** Los avisos del motor van aparte (la pantalla los marca). */
  readonly resumen: BloqueLineas & {
    readonly avisos: readonly string[];
    /** Para «La acción sola»: Recibe o Paga, la orden y las acciones, sin la caja ni el peso. */
    readonly lineasAccion: readonly string[];
    /** Los avisos que tratan de la acción misma (los de caja o de portafolio no entran). */
    readonly avisosAccion: readonly string[];
  };
  /** Una sola línea visible («Precios al cierre del … · Caja: …»); el resto va en «Fuentes de los datos» (un `<details>` cerrado). */
  readonly datos: {
    readonly titulo: string;
    readonly linea: string;
    /** La misma línea sin «Caja: …» (para «La acción sola»). */
    readonly lineaAccion: string;
    readonly fuentes: BloqueLineas & { readonly lineasAccion: readonly string[] };
  };
  /** Solo la familia: al dueño no se le arma ni se le guarda (D-039 fase 1). `alerta`: la orden toca una regla (la pantalla lo marca; sin reglas es una línea neutra). */
  readonly suPlan?: BloqueLineas & { readonly alerta: boolean };
  /** Hasta 3 ítems; `mas` dice cuántos más están en «Ver detalle»; `vacio` dice por qué no hay ítems. */
  readonly dondeMirar: { readonly titulo: string; readonly items: readonly ItemMirar[]; readonly mas: string | null; readonly vacio: string | null };
  readonly riesgo: BloqueLineas;
  readonly limite: BloqueLineas;
  readonly sensibilidad: {
    readonly titulo: string;
    readonly encabezados: { readonly precio: string; readonly comision: string; readonly resultado: string };
    readonly filas: readonly FilaSensibilidad[];
    /** La tabla del salto de precio con que se redondearon los precios y si alguno cae en un borde; la pantalla pinta el rótulo y el aviso UNA sola vez. Null sin filas. */
    readonly tick: { readonly rotulo: string; readonly enBorde: boolean } | null;
    /** Junto a la tabla: qué dice cada porcentaje y, si hay menos de cinco filas, por qué. Vacío sin filas. */
    readonly notas: readonly string[];
  };
  readonly historia: BloqueLineas;
  readonly proyeccion: BloqueLineas;
}
