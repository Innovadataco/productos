/** Valores del cuadro siguiente. Puro: recibe la animación y devuelve otra. */
import {
  CUADROS_POR_SEGUNDO,
  DECAIMIENTO_HABLA,
  DT_MAXIMO_S,
  GIRO_BASE,
  GIRO_POR_S,
  HABLA_PENSANDO,
  HABLA_PENSANDO_AMPLITUD,
  HABLA_PENSANDO_FRECUENCIA,
  S_ALERTA,
  S_CALMA,
  SUAVIZADO_FORMA,
  SUAVIZADO_GIRO,
  SUAVIZADO_S,
} from "./parametros";
import type { EstadoEsfera, Forma } from "./tipos";

export interface Animacion extends Forma {
  readonly estado: EstadoEsfera;
  /** Color y forma hacia los que va `s`. «Pensando» no la cambia. */
  readonly metaS: number;
  /** Giro en radianes por cuadro de referencia. */
  readonly velocidad: number;
}

export function crearAnimacion(): Animacion {
  return { estado: "calma", metaS: S_CALMA, velocidad: GIRO_BASE, s: S_CALMA, habla: 0, forma: 0, t: 0, giro: 0 };
}

export function cambiarEstado(anterior: Animacion, estado: EstadoEsfera): Animacion {
  const metas = { calma: S_CALMA, alerta: S_ALERTA, pensando: anterior.metaS } as const;
  return { ...anterior, estado, metaS: metas[estado] };
}

export function avanzar(anterior: Animacion, dt: number): Animacion {
  const paso = Math.max(0, Math.min(dt, DT_MAXIMO_S));
  const cuadros = paso * CUADROS_POR_SEGUNDO;
  // Suavizado independiente del ritmo de pantalla: a 120 Hz no va al doble de velocidad.
  const acercar = (valor: number, meta: number, base: number) => valor + (meta - valor) * (1 - (1 - base) ** cuadros);
  const t = anterior.t + paso;
  const s = acercar(anterior.s, anterior.metaS, SUAVIZADO_S);
  const apagada = anterior.habla * DECAIMIENTO_HABLA ** cuadros;
  const sostenida = HABLA_PENSANDO + HABLA_PENSANDO_AMPLITUD * Math.sin(t * HABLA_PENSANDO_FRECUENCIA);
  const velocidad = acercar(anterior.velocidad, GIRO_BASE + s * GIRO_POR_S, SUAVIZADO_GIRO);
  return {
    ...anterior,
    t,
    s,
    velocidad,
    forma: acercar(anterior.forma, 1, SUAVIZADO_FORMA),
    habla: anterior.estado === "pensando" ? Math.max(apagada, sostenida) : apagada,
    giro: anterior.giro + velocidad * cuadros,
  };
}

/** El cuadro fijo de «reducir movimiento»: color y forma ya en su final. */
export function estadoFinal(anterior: Animacion): Animacion {
  return {
    ...anterior,
    s: anterior.metaS,
    velocidad: GIRO_BASE + anterior.metaS * GIRO_POR_S,
    habla: anterior.estado === "pensando" ? HABLA_PENSANDO : 0,
    forma: 1,
    t: 0,
    giro: 0,
  };
}
