import type { ContextoPintor, LienzoEsfera } from "@/pantallas/esfera/tipos";

export interface Rectangulo {
  readonly x: number;
  readonly y: number;
  readonly ancho: number;
  readonly alto: number;
  readonly estilo: unknown;
  readonly alfa: number;
}

export interface Degradado {
  readonly argumentos: readonly number[];
  readonly paradas: [number, string][];
  readonly addColorStop: (donde: number, color: string) => void;
}

/** Contexto 2D que solo anota lo que le piden. `limpiar` olvida lo anotado. */
export function contextoDoble() {
  const rectangulos: Rectangulo[] = [];
  const degradados: Degradado[] = [];
  const transformaciones: number[][] = [];
  const contexto: ContextoPintor = {
    globalAlpha: 0.5,
    fillStyle: "",
    fillRect(x, y, ancho, alto) {
      rectangulos.push({ x, y, ancho, alto, estilo: this.fillStyle, alfa: this.globalAlpha });
    },
    createRadialGradient(...argumentos) {
      const paradas: [number, string][] = [];
      const degradado = { argumentos, paradas, addColorStop: (d: number, c: string) => void paradas.push([d, c]) };
      degradados.push(degradado);
      return degradado;
    },
    setTransform(...valores) {
      transformaciones.push(valores);
    },
  };
  const lienzo: LienzoEsfera = { width: 0, height: 0, getContext: () => contexto };
  const limpiar = () => {
    rectangulos.length = 0;
    degradados.length = 0;
  };
  /** Los rectángulos de partículas: todos menos el fondo y el halo, que cubren el lienzo desde (0, 0). */
  const puntos = () => rectangulos.filter((r) => !(r.x === 0 && r.y === 0));
  return { contexto, lienzo, rectangulos, degradados, transformaciones, puntos, limpiar };
}
