/**
 * Los escenarios de precio de UNA especie a 1, 3, 6 y 12 meses para la decisión de /operar (frente R, S2): el motor de
 * src/proyecciones/ tal cual (cartera de una acción con su historia propia, sin aportes, sin caída inicial y sin dividendos),
 * pero entregando el precio de CADA trayectoria y no solo sus percentiles. No es una predicción. Con menos de MINIMO_DIAS días
 * de cierres no da cifras. Puro y determinista con la semilla; el cálculo es síncrono y bloquea: quien lo llama lo corre dentro
 * del turno de las proyecciones.
 */
import { cierresDeDestinos } from "@/analisis/historia-propia";
import { percentil } from "@/proyecciones/estadistica";
import { armarHistoria } from "@/proyecciones/historia";
import { simularTrayectorias } from "@/proyecciones/simulacion";
import type { AccionEntrada, EntradasProyeccion, ParametrosProyeccion } from "@/proyecciones/tipos";
import { HORIZONTE_ESPECIE_MESES } from "../practico/proyeccion";

export const HORIZONTES_DECISION = [1, 3, 6, 12] as const;

export interface AbanicoPrecio {
  readonly p5: number;
  readonly p50: number;
  readonly p95: number;
}

export interface EntradaEscenariosEspecie {
  /** Las entradas de la historia del portafolio (de `leerEntradas`). */
  readonly historia: EntradasProyeccion;
  /** La acción tal como está en `historia.posiciones`. */
  readonly accion: AccionEntrada;
  /** El precio de arranque de cada trayectoria: positivo. */
  readonly referencia: number;
  /** Con las trayectorias y la semilla ya validadas (`validarParametros`); el horizonte se fija en 12 meses. */
  readonly parametros: ParametrosProyeccion;
}

export type EscenariosEspecie =
  | {
      readonly estado: "OK";
      readonly referencia: number;
      /** Mes → el precio de cada trayectoria (SIN ordenar; copias que quien llama puede ordenar). */
      readonly precios: ReadonlyMap<number, Float64Array>;
      /** Mes → p5, p50 y p95 del precio (los mismos de `proyectarEspecie` a 3 y 12 meses). */
      readonly abanicos: ReadonlyMap<number, AbanicoPrecio>;
      /** Los días HÁBILES con cierre propio de la especie (`posicion.diasTotales`): la cuenta de cierres de la señal 8 sale de aquí, no de las filas que lee el lector (que no filtra fines de semana ni festivos). */
      readonly dias: number;
    }
  | { readonly estado: "HISTORIA_CORTA"; readonly dias: number }
  | { readonly estado: "SIN_CIERRES" };

function abanicoDe(precios: Float64Array): AbanicoPrecio {
  const orden = precios.slice().sort();
  return { p5: percentil(orden, 0.05), p50: percentil(orden, 0.5), p95: percentil(orden, 0.95) };
}

export function escenariosEspecie(e: EntradaEscenariosEspecie): EscenariosEspecie {
  const armado = armarHistoria({ ...e.historia, posiciones: [e.accion], cierresDestino: cierresDeDestinos(e.historia), incompletas: [] });
  const posicion = armado.posiciones[0]!;
  if (posicion.estado === "EXCLUIDA_SIN_VALOR") return { estado: "SIN_CIERRES" };
  if (posicion.estado === "FIJA_HISTORIA_CORTA") return { estado: "HISTORIA_CORTA", dias: posicion.diasTotales };
  const parametros: ParametrosProyeccion = { ...e.parametros, horizonteMeses: HORIZONTE_ESPECIE_MESES };
  const t = simularTrayectorias(armado.historia, { valores: Float64Array.of(e.referencia), fijo: 0 }, parametros);
  const precios = new Map(HORIZONTES_DECISION.map((m) => [m, t.valores.slice(m * t.N, (m + 1) * t.N)] as const));
  const abanicos = new Map([...precios].map(([m, p]) => [m, abanicoDe(p)] as const));
  return { estado: "OK", referencia: e.referencia, precios, abanicos, dias: posicion.diasTotales };
}
