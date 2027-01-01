/** Tipos internos de la esfera. La pantalla solo conoce `EstadoEsfera`. */
export const ESTADOS_ESFERA = ["calma", "alerta", "pensando"] as const;
export type EstadoEsfera = (typeof ESTADOS_ESFERA)[number];

/** Matiz de las pantallas de entrada. No es una alerta de X y solo cuenta en «calma». */
export type TonoEsfera = "reposo" | "orienta" | "tropiezo";

export interface AspectoEsfera {
  readonly tono?: TonoEsfera;
  readonly recogida?: boolean;
  /** No se sabe el nivel: solo el contorno, sin el color de la calma ni el de la alerta. */
  readonly vacia?: boolean;
  /** El nivel de los datos, para que «pensando» tome su color. Sin él, «pensando» sigue como venía. */
  readonly alerta?: boolean;
}

/** Número al azar en [0, 1). Se inyecta para que las pruebas repitan la misma nube. */
export type Azar = () => number;

export interface Medida {
  readonly ancho: number;
  readonly alto: number;
  readonly densidad: number;
  /** Lo que el contenido deja libre para la esfera. Sin el campo, toda la ventana. */
  readonly zona?: Zona;
}

/** Entre qué alturas del lienzo cabe la esfera, en píxeles CSS. */
export interface Zona {
  readonly techo: number;
  readonly piso: number;
}

export interface EntornoEsfera {
  readonly pedirCuadro: (fn: (ms: number) => void) => number;
  readonly cancelarCuadro: (id: number) => void;
  readonly medir: () => Medida;
  readonly seVe: () => boolean;
  readonly reducirMovimiento: () => boolean;
  /** Avisa si cambia el tamaño, la visibilidad o «reducir movimiento». Devuelve cómo soltarlo. */
  readonly alCambiar: (fn: () => void) => () => void;
}

export interface MotorEsfera {
  readonly cambiar: (estado: EstadoEsfera, aspecto?: AspectoEsfera) => void;
  readonly fijarQuieta: (quieta: boolean) => void;
  readonly desmontar: () => void;
}

/** Medida ya ajustada, con el centro y el radio de la esfera en píxeles CSS. */
export interface Medidas extends Medida {
  readonly radio: number;
  readonly cx: number;
  readonly cy: number;
}

/**
 * Partículas. Excepción a la inmutabilidad: estas memorias (y las de `Puntos`) se reservan una vez
 * y se escriben en su sitio para no asignar memoria por partícula en cada cuadro.
 */
export interface Nube {
  readonly cantidad: number;
  /** x, y, z sobre la esfera de radio 1. */
  readonly base: Float32Array;
  /** x, y, z de la dispersión que se apaga al juntarse la nube. */
  readonly dispersion: Float32Array;
  readonly matiz: Float32Array;
}

/** Puntos proyectados del cuadro en curso; valen los primeros `cantidad`. */
export interface Puntos {
  cantidad: number;
  readonly u: Float32Array;
  readonly v: Float32Array;
  readonly lado: Float32Array;
  readonly opacidad: Float32Array;
  readonly tono: Uint8Array;
}

/** Lo que la fórmula necesita de la animación en un cuadro. */
export interface Forma {
  readonly s: number;
  readonly habla: number;
  readonly forma: number;
  readonly t: number;
  readonly giro: number;
  /** 0 suelta, 1 recogida. Sin el campo, suelta. */
  readonly recogida?: number;
  /** 0 la superficie sigue a `s`, con sus puntas; 1 lisa y tenue. Sin el campo, 0. */
  readonly liso?: number;
  /** 0 llena; 1 solo el contorno. Sin el campo, 0. */
  readonly vacia?: number;
}

/** Lo único del contexto 2D que usa el pintor. */
export interface ContextoPintor {
  globalAlpha: number;
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, ancho: number, alto: number): void;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradient;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
}

/** Lo único del `<canvas>` que usa el motor. */
export interface LienzoEsfera {
  width: number;
  height: number;
  getContext(tipo: "2d"): ContextoPintor | null;
}
