/**
 * La proyección de una especie para el resultado práctico de /operar: p5, p50 y p95 de su precio a 3 y 12 meses, desde el
 * precio de referencia (el de trii Pro que escribió el dueño o su último cierre). Es el motor de src/proyecciones/ tal
 * cual, con una cartera de UNA acción (la historia propia, como src/analisis/historia-propia.ts, con los ajustes de
 * escisión y de saltos), sin aportes, sin caída inicial y sin reinvertir dividendos. No es una predicción: son percentiles
 * de trayectorias sorteadas con la historia. Con menos de MINIMO_DIAS días de cierres no da cifras. Puro y determinista
 * con la semilla; quien lo llama lo corre dentro del turno de las proyecciones (el cálculo es síncrono y bloquea).
 */
import { cierresDeDestinos } from "@/analisis/historia-propia";
import { armarHistoria } from "@/proyecciones/historia";
import { simular } from "@/proyecciones/simulacion";
import type { AccionEntrada, EntradasProyeccion, ParametrosProyeccion } from "@/proyecciones/tipos";
import type { ProyeccionEspecie } from "./tipos";

export const HORIZONTE_ESPECIE_MESES = 12;
export const MESES_ESPECIE = [3, 12] as const;
/** Lo que se fija de la proyección de la especie; las trayectorias y la semilla las pone quien llama. */
export const PARAMETROS_ESPECIE = {
  horizonteMeses: HORIZONTE_ESPECIE_MESES,
  aportePeriodico: 0,
  frecuenciaAporte: "MENSUAL",
  reinvertirDividendos: false,
  caidaInicialPct: 0,
} as const;

export interface EntradaProyeccionEspecie {
  /** Las entradas de la historia del portafolio (de `leerEntradas`). */
  readonly historia: EntradasProyeccion;
  /** La acción operada tal como está en `historia.posiciones`. */
  readonly accion: AccionEntrada;
  /** El precio de arranque de cada trayectoria: positivo. */
  readonly referencia: number;
  /** Con las trayectorias y la semilla ya validadas (`validarParametros`). */
  readonly parametros: ParametrosProyeccion;
}

export function proyectarEspecie(e: EntradaProyeccionEspecie): ProyeccionEspecie {
  const armado = armarHistoria({ ...e.historia, posiciones: [e.accion], cierresDestino: cierresDeDestinos(e.historia), incompletas: [] });
  const posicion = armado.posiciones[0]!;
  if (posicion.estado === "EXCLUIDA_SIN_VALOR") return { estado: "SIN_CIERRES" };
  if (posicion.estado === "FIJA_HISTORIA_CORTA") return { estado: "HISTORIA_CORTA", dias: posicion.diasTotales };
  const r = simular(armado.historia, { valores: Float64Array.of(e.referencia), fijo: 0 }, e.parametros);
  return {
    estado: "OK",
    referencia: e.referencia,
    puntos: MESES_ESPECIE.flatMap((mes) => {
      const p = r.puntos.find((x) => x.mes === mes);
      return p === undefined ? [] : [{ mes, p5: p.p5, p50: p.p50, p95: p.p95 }];
    }),
  };
}
