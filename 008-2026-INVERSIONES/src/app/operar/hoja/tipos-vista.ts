/**
 * Los tipos de la vista de la hoja de vida (H10): todo ya en TEXTO y números, sin Decimal, bigint ni Date, para que viaje al navegador
 * (la gráfica y la proyección son de cliente) y se pueda medir en bytes (`tope.ts`). Lo arma `armarVistaHoja` (vista.ts); la pantalla (HojaDeVida.tsx) solo pinta.
 * Nada de aquí recomienda comprar, vender ni mantener.
 */
import type { CodigoErrorHoja, Seccion } from "@/operar/hoja/tipos";
import type { ProyeccionHoja } from "@/operar/hoja/proyeccion";
import type { IaPrevia } from "./RecomendacionesHoja";
import type { EsperadoVista } from "../../dividendos/serializar-esperados";
import type { ChipVista } from "../../dividendos/tipos";
import type { PropsGraficaHoja } from "./GraficaHoja";

/** El color solo con significado: verde ganancia, rojo pérdida, gris lo demás. */
export type Tono = "gain" | "loss" | "neutro";

export interface LineaVista {
  readonly precio: string | null;
  /** «15:30 · hoy» (Yahoo) o «cierre del 14-jun-2027». */
  readonly cuando: string | null;
  /** El precio de Yahoo llegó con retraso. */
  readonly viejo: boolean;
  readonly variacion: { readonly texto: string; readonly tono: Tono; readonly contra: string } | null;
}

export interface CifraVista {
  /** null: no hay cifra y `nota` dice por qué (nunca un 0 inventado). */
  readonly valor: string | null;
  readonly tono: Tono;
  readonly nota: string;
  /**
   * Solo el costo promedio: las dos cifras por separado (`valor` trae las dos en una línea con sus rótulos), para que la pantalla las pinte en
   * dos bloques que no se parten y el único corte posible sea el «·».
   */
  readonly dos?: { readonly sin: string; readonly con: string | null };
}

export interface RenglonVista {
  readonly rotulo: string;
  readonly texto: string;
}

export interface RenglonProyeccionVista {
  readonly rotulo: string;
  /** La cifra grande; null si no hay (entonces `texto` dice por qué). */
  readonly mediana: string | null;
  /** «rango p5–p95: $ A a $ B», aparte, en gris y más chico. */
  readonly rango: string | null;
  readonly texto: string | null;
}

export interface RenglonesVista {
  readonly dividendo: RenglonVista;
  readonly plan: RenglonVista;
  readonly proyeccion: RenglonProyeccionVista;
}

// ───────────── Plegados ─────────────
export interface DesgloseVista { readonly rotulo: string; readonly valor: string; readonly tono: Tono }

export interface FilaHistorialVista {
  readonly clave: string;
  readonly fecha: string;
  readonly tipo: "Compra" | "Venta" | "Dividendo" | "Evento";
  /** Solo en un evento: de qué escisión es. */
  readonly detalle: string | null;
  readonly cantidad: string;
  readonly precio: string;
  readonly comision: string;
  readonly resultado: string;
  readonly tono: Tono;
}

export type VistaHistorial =
  | { readonly tipo: "VACIO"; readonly texto: string }
  | {
      readonly tipo: "OK";
      readonly resumen: string;
      /** De dónde sale el resultado total; vacío si no hay resultado total. */
      readonly desglose: readonly DesgloseVista[];
      readonly filas: readonly FilaHistorialVista[];
      readonly omitidas: string | null;
      readonly totales: string;
    };

export interface ProximoVista {
  readonly clave: string;
  readonly clase: "Próximo" | "Pago pendiente";
  readonly valor: string;
  readonly ex: string;
  readonly pago: string;
  readonly estimado: string | null;
  /** El rótulo VISIBLE de quién respalda la referencia («el emisor» para la página del emisor de la especie; el token interno de la fuente sigue siendo EMISOR). */
  readonly fuente: "SFC" | "BVC" | "el emisor" | "sin fuente reconocida";
  readonly referencia: { readonly tipo: "ENLACE"; readonly href: string } | { readonly tipo: "TEXTO"; readonly texto: string };
  /** La nota cargada con el decreto, TEXTO (la pantalla no la interpreta); null si no tiene. */
  readonly nota: string | null;
  readonly chips: readonly ChipVista[];
  readonly notas: readonly string[];
  /** INV-SPEC-18 · F4: el movimiento esperado de ESTE decreto (mismo id y misma versión), en texto; null si no hay. Siempre presente. */
  readonly esperado: EsperadoVista | null;
}

/** Los esperados de la especie por decreto: la clave es `claveDeDecretoVigente(id, versión)`. Solo texto. */
export type EsperadosPorDecreto = ReadonlyMap<string, EsperadoVista>;

export interface PagadoVista {
  readonly anio: string;
  readonly pagos: string;
  readonly neto: string;
  readonly detalle: readonly { readonly fecha: string; readonly neto: string }[];
}

export type VistaDividendos =
  | { readonly tipo: "VACIO"; readonly texto: string }
  | { readonly tipo: "OK"; readonly resumen: string; readonly proximos: readonly ProximoVista[]; readonly pagados: readonly PagadoVista[]; readonly ultimos12: string | null };

export interface FilaRangoVista {
  readonly rango: string;
  readonly estado: "CALCULADO" | "TEXTO";
  readonly variacion: string;
  readonly tono: Tono;
  readonly maximo: string;
  readonly minimo: string;
  readonly volatilidad: string;
  readonly caida: string;
  readonly ruedas: string;
  /** En una fila sin cifras, por qué. */
  readonly texto: string | null;
}

export type RiesgoVista =
  | {
      readonly tipo: "FILA";
      readonly peso: string;
      /** 1, 3, 6 y 12 meses. */
      readonly ventanas: readonly [string, string, string, string];
      readonly volatilidad: string;
      readonly rotuloVolatilidad: string;
      readonly caida: string;
      readonly dividendo: string;
      readonly contribucion: string;
    }
  | { readonly tipo: "TEXTO"; readonly texto: string };

export interface VistaComportamiento {
  readonly resumen: string;
  readonly rangos: readonly FilaRangoVista[];
  readonly rotuloVolatilidad: string;
  readonly aviso: string | null;
  readonly nota: string;
  readonly riesgo: RiesgoVista;
}

export interface CambioVista { readonly marca: "cambia" | "aparece" | "desaparece"; readonly texto: string }
export interface CambiosVersionVista { readonly titulo: string; readonly motivo: string; readonly lineas: readonly CambioVista[]; readonly iguales: string | null }
export interface DecisionVista { readonly clave: string; readonly fecha: string; readonly accion: string; readonly d30: string; readonly d90: string; readonly tono30: Tono; readonly tono90: Tono }

export interface VistaPlan {
  readonly resumen: string;
  readonly vacio: string | null;
  readonly vigente: { readonly titulo: string; readonly desde: string | null; readonly reglas: readonly string[] } | null;
  readonly cambios: readonly CambiosVersionVista[];
  readonly decisiones: readonly DecisionVista[];
  readonly decisionesCortadas: string | null;
}

export type VistaProyeccion = Seccion<ProyeccionHoja> | { readonly tipo: "RECHAZADA"; readonly texto: string };

export interface VistaHoja {
  readonly id: string;
  readonly nemo: string;
  readonly nombre: string;
  readonly estado: "NORMAL" | "SIN_POSICION" | "DATOS_INSUFICIENTES";
  /** El aviso de un estado que no es el normal. */
  readonly aviso: string | null;
  readonly linea: LineaVista;
  readonly cifras: { readonly resultado: CifraVista; readonly costo: CifraVista };
  readonly grafica: PropsGraficaHoja;
  readonly renglones: RenglonesVista;
  readonly historial: VistaHistorial;
  readonly dividendos: VistaDividendos;
  readonly comportamiento: VistaComportamiento;
  readonly plan: VistaPlan;
  readonly proyeccion: VistaProyeccion;
  /** Lo que la IA dijo antes sobre la acción y cómo le fue (hoy vacío: todavía no se guarda). */
  readonly iaPrevia: Seccion<IaPrevia>;
}

/** Lo que la página entrega a la pantalla. */
export type EstadoHoja =
  | { readonly tipo: "SIN_ELEGIR" }
  | { readonly tipo: "ERROR"; readonly codigo: CodigoErrorHoja }
  | { readonly tipo: "OK"; readonly vista: VistaHoja };
