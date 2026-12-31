/** Lo que se dibuja: partículas, animación, fluidez y medidas. Cuándo dibujar lo decide el motor. */
import { type Animacion, avanzar, cambiarEstado, crearAnimacion, estadoFinal } from "./animacion";
import { crearFluidez, cuantosPuntos, pausarFluidez, registrarCuadro } from "./fluidez";
import { calcularMedidas } from "./medidas";
import { crearNube } from "./nube";
import { crearPaleta } from "./paleta";
import { pintar } from "./pintar";
import { calcularPuntos, crearPuntos } from "./puntos";
import type { Azar, ContextoPintor, EstadoEsfera, Medidas } from "./tipos";

const MS_POR_SEGUNDO = 1000;

/** Reserva una sola vez las memorias y la paleta; devuelve cómo dibujar un cuadro. */
function prepararDibujo(contexto: ContextoPintor, azar: Azar) {
  const nube = crearNube(azar);
  const puntos = crearPuntos(nube.cantidad);
  const paleta = crearPaleta();
  return (medidas: Medidas, animacion: Animacion, cuantos: number) => {
    calcularPuntos(nube, animacion, medidas, cuantos, puntos);
    pintar(contexto, { medidas, paleta, s: animacion.s, habla: animacion.habla, puntos });
  };
}

export function crearEscena(contexto: ContextoPintor, azar: Azar) {
  const pintarCuadro = prepararDibujo(contexto, azar);
  let animacion = crearAnimacion();
  let fluidez = crearFluidez();
  let medidas = calcularMedidas({ ancho: 0, alto: 0, densidad: 1 });
  const dibujar = () => pintarCuadro(medidas, animacion, cuantosPuntos(fluidez));

  return {
    dibujar,
    fijarMedidas: (nuevas: Medidas) => {
      medidas = nuevas;
    },
    avanzarCuadro: (ms: number) => {
      const dt = fluidez.anterior === null ? 0 : (ms - fluidez.anterior) / MS_POR_SEGUNDO;
      fluidez = registrarCuadro(fluidez, ms);
      animacion = avanzar(animacion, dt);
      dibujar();
    },
    /** El siguiente cuadro no avanza ni cuenta como lento. */
    pausar: () => {
      fluidez = pausarFluidez(fluidez);
    },
    dibujarFinal: () => {
      animacion = estadoFinal(animacion);
      dibujar();
    },
    /** Devuelve si el estado era otro. */
    cambiar: (estado: EstadoEsfera): boolean => {
      if (estado === animacion.estado) return false;
      animacion = cambiarEstado(animacion, estado);
      return true;
    },
  };
}
