/** Une el cálculo, el pintor y el bucle con un `EntornoEsfera`. */
import { type Animacion, avanzar, cambiarEstado, crearAnimacion, estadoFinal } from "./animacion";
import { type Bucle, crearBucle } from "./bucle";
import { crearFluidez, cuantosPuntos, pausarFluidez, registrarCuadro } from "./fluidez";
import { calcularMedidas } from "./medidas";
import { crearNube } from "./nube";
import { crearPaleta } from "./paleta";
import { pintar } from "./pintar";
import { calcularPuntos, crearPuntos } from "./puntos";
import type {
  Azar,
  ContextoPintor,
  EntornoEsfera,
  EstadoEsfera,
  LienzoEsfera,
  Medidas,
  MotorEsfera,
} from "./tipos";

const MS_POR_SEGUNDO = 1000;

export interface PartesMotor {
  readonly lienzo: LienzoEsfera;
  readonly contexto: ContextoPintor;
  readonly entorno: EntornoEsfera;
  readonly azar: Azar;
}

/** Ajusta el tamaño real del lienzo. Asignarlo lo borra: solo se toca si cambió, y lo dice. */
function ajustarLienzo({ lienzo, contexto, entorno }: PartesMotor) {
  const medidas = calcularMedidas(entorno.medir());
  const ancho = Math.round(medidas.ancho * medidas.densidad);
  const alto = Math.round(medidas.alto * medidas.densidad);
  const borrado = lienzo.width !== ancho || lienzo.height !== alto;
  if (lienzo.width !== ancho) lienzo.width = ancho;
  if (lienzo.height !== alto) lienzo.height = alto;
  contexto.setTransform(medidas.densidad, 0, 0, medidas.densidad, 0, 0);
  return { medidas, borrado };
}

/** El aviso de tamaño llega antes de pintar: si el lienzo se borró, se redibuja ya, sin avanzar. */
function seguirAnimando(bucle: Bucle, borrado: boolean, dibujar: () => void): void {
  if (borrado) dibujar();
  bucle.arrancar();
}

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

export function crearMotor(partes: PartesMotor): MotorEsfera {
  const { contexto, entorno } = partes;
  const pintarCuadro = prepararDibujo(contexto, partes.azar);
  let animacion = crearAnimacion();
  let fluidez = crearFluidez();
  let medidas = calcularMedidas(entorno.medir());
  let montado = true;

  const dibujar = () => pintarCuadro(medidas, animacion, cuantosPuntos(fluidez));
  const bucle = crearBucle(entorno, (ms) => {
    const dt = fluidez.anterior === null ? 0 : (ms - fluidez.anterior) / MS_POR_SEGUNDO;
    fluidez = registrarCuadro(fluidez, ms);
    animacion = avanzar(animacion, dt);
    dibujar();
  });
  const detener = () => {
    bucle.parar();
    fluidez = pausarFluidez(fluidez);
  };
  /** Decide qué toca según el tamaño, la visibilidad y «reducir movimiento». */
  const revisar = () => {
    const ajuste = ajustarLienzo(partes);
    medidas = ajuste.medidas;
    if (!entorno.seVe() || medidas.ancho <= 0 || medidas.alto <= 0) return detener();
    if (!entorno.reducirMovimiento()) return seguirAnimando(bucle, ajuste.borrado, dibujar);
    detener();
    animacion = estadoFinal(animacion);
    dibujar();
  };

  const soltar = entorno.alCambiar(revisar);
  revisar();

  return {
    cambiar: (estado: EstadoEsfera) => {
      if (!montado || estado === animacion.estado) return;
      animacion = cambiarEstado(animacion, estado);
      if (entorno.reducirMovimiento()) revisar();
    },
    desmontar: () => {
      if (!montado) return;
      montado = false;
      bucle.parar();
      soltar();
    },
  };
}

const MOTOR_INERTE: MotorEsfera = Object.freeze({ cambiar: () => {}, desmontar: () => {} });

/** Sin contexto 2D (navegador sin lienzo) la pantalla sigue igual, solo que sin esfera. */
export function montarEsfera(lienzo: LienzoEsfera, entorno: EntornoEsfera, azar: Azar = Math.random): MotorEsfera {
  const contexto = lienzo.getContext("2d");
  return contexto ? crearMotor({ lienzo, contexto, entorno, azar }) : MOTOR_INERTE;
}
