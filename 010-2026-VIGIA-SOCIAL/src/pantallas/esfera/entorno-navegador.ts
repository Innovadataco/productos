/** Único archivo de la esfera que toca `window`, `document` y los observadores. */
import type { EntornoEsfera } from "./tipos";

const MOVIMIENTO_REDUCIDO = "(prefers-reduced-motion: reduce)";

export function crearEntornoNavegador(lienzo: HTMLCanvasElement, hueco: HTMLElement | null = null): EntornoEsfera {
  const movimiento = window.matchMedia(MOVIMIENTO_REDUCIDO);
  let enPantalla = true;

  const alCambiar = (fn: () => void) => {
    const tamano = new ResizeObserver(() => fn());
    const interseccion = new IntersectionObserver((entradas) => {
      enPantalla = entradas.at(-1)?.isIntersecting ?? enPantalla;
      fn();
    });
    tamano.observe(lienzo);
    if (hueco) tamano.observe(hueco);
    interseccion.observe(lienzo);
    // `resize` cubre el cambio de densidad (zoom), que no cambia el tamaño del lienzo en píxeles CSS.
    window.addEventListener("resize", fn);
    document.addEventListener("visibilitychange", fn);
    movimiento.addEventListener("change", fn);
    // El contexto restaurado vuelve en blanco y sin escala: con ancho 0 el motor lo mide y dibuja de nuevo.
    const restaurar = () => {
      lienzo.width = 0;
      fn();
    };
    lienzo.addEventListener("contextrestored", restaurar);
    return () => {
      lienzo.removeEventListener("contextrestored", restaurar);
      tamano.disconnect();
      interseccion.disconnect();
      window.removeEventListener("resize", fn);
      document.removeEventListener("visibilitychange", fn);
      movimiento.removeEventListener("change", fn);
    };
  };

  const medirZona = (elemento: HTMLElement) => {
    const origen = lienzo.getBoundingClientRect().top;
    const { top, bottom } = elemento.getBoundingClientRect();
    return { techo: top - origen, piso: bottom - origen };
  };

  return {
    pedirCuadro: (fn) => window.requestAnimationFrame(fn),
    cancelarCuadro: (id) => window.cancelAnimationFrame(id),
    medir: () => ({
      ancho: lienzo.clientWidth,
      alto: lienzo.clientHeight,
      densidad: window.devicePixelRatio,
      ...(hueco && { zona: medirZona(hueco) }),
    }),
    seVe: () => enPantalla && document.visibilityState !== "hidden",
    reducirMovimiento: () => movimiento.matches,
    alCambiar,
  };
}
