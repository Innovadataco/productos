/** Lo que se dibuja: partículas, animación, fluidez y medidas. Cuándo dibujar lo decide el motor. */
import {
  type Animacion,
  asentar,
  avanzar,
  cambiarEstado,
  crearAnimacion,
  estaAsentada,
  estadoFinal,
} from "./animacion";
import { crearFluidez, cuantosPuntos, pausarFluidez, registrarCuadro } from "./fluidez";
import { calcularMedidas } from "./medidas";
import { crearNube } from "./nube";
import { crearPaleta } from "./paleta";
import { pintar } from "./pintar";
import { calcularPuntos, crearPuntos } from "./puntos";
import type { AspectoEsfera, Azar, ContextoPintor, EstadoEsfera, Medidas } from "./tipos";

const MS_POR_SEGUNDO = 1000;

/** Nada que redibujar: mismo estado y mismas metas de color y de forma. */
const mismoDestino = (a: Animacion, b: Animacion): boolean =>
  a.estado === b.estado && a.metaS === b.metaS && a.metaRecogida === b.metaRecogida && a.metaVacia === b.metaVacia;

/** Reserva una sola vez las memorias y la paleta; devuelve cómo dibujar un cuadro. */
function prepararDibujo(contexto: ContextoPintor, azar: Azar) {
  const nube = crearNube(azar);
  const puntos = crearPuntos(nube.cantidad);
  const paleta = crearPaleta();
  return (medidas: Medidas, animacion: Animacion, cuantos: number) => {
    calcularPuntos(nube, animacion, medidas, cuantos, puntos);
    const { s, habla, liso, vacia } = animacion;
    pintar(contexto, { medidas, paleta, s, habla, liso, vacia, puntos });
  };
}

export function crearEscena(contexto: ContextoPintor, azar: Azar) {
  const pintarCuadro = prepararDibujo(contexto, azar);
  let animacion = crearAnimacion();
  let fluidez = crearFluidez();
  let medidas = calcularMedidas({ ancho: 0, alto: 0, densidad: 1 });
  /** Lo que se ve no vale (recién montado, borrado al medirlo o con otras medidas) hasta que se dibuje. */
  let porDibujar = true;
  const dibujar = () => {
    porDibujar = false;
    pintarCuadro(medidas, animacion, cuantosPuntos(fluidez));
  };

  return {
    dibujar,
    fijarMedidas: (nuevas: Medidas, borrado: boolean) => {
      // Con zoom pueden cambiar las medidas en CSS sin que cambien los píxeles del lienzo.
      porDibujar ||= borrado || nuevas.ancho !== medidas.ancho || nuevas.alto !== medidas.alto;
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
    /** Pausa: lo que ya se ve asentado no se redibuja, para que no dé ni un salto. */
    congelar: () => {
      const yaSeVe = !porDibujar && estaAsentada(animacion);
      animacion = asentar(animacion);
      if (!yaSeVe) dibujar();
    },
    /** Devuelve si cambió algo que haya que dibujar. */
    cambiar: (estado: EstadoEsfera, aspecto?: AspectoEsfera): boolean => {
      const siguiente = cambiarEstado(animacion, estado, aspecto);
      if (mismoDestino(animacion, siguiente)) return false;
      animacion = siguiente;
      return true;
    },
  };
}
