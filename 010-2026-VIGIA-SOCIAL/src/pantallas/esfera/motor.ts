/** Une la escena y el bucle con un `EntornoEsfera`: decide cuándo se anima, se fija o se detiene. */
import { type Bucle, crearBucle } from "./bucle";
import { crearEscena } from "./escena";
import { calcularMedidas } from "./medidas";
import type { AspectoEsfera, Azar, ContextoPintor, EntornoEsfera, EstadoEsfera, LienzoEsfera, MotorEsfera } from "./tipos";

export interface PartesMotor {
  readonly lienzo: LienzoEsfera;
  readonly contexto: ContextoPintor;
  readonly entorno: EntornoEsfera;
  readonly azar: Azar;
  /** Nace sin animar: ni siquiera pide el primer cuadro. */
  readonly quieta?: boolean;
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

export function crearMotor(partes: PartesMotor): MotorEsfera {
  const { entorno } = partes;
  const escena = crearEscena(partes.contexto, partes.azar);
  const bucle = crearBucle(entorno, escena.avanzarCuadro);
  let quieta = partes.quieta ?? false;
  let montado = true;

  const sinMovimiento = () => quieta || entorno.reducirMovimiento();
  const detener = () => {
    bucle.parar();
    escena.pausar();
  };
  /** Decide qué toca según el tamaño, la visibilidad, `quieta` y «reducir movimiento». */
  const revisar = () => {
    const { medidas, borrado } = ajustarLienzo(partes);
    escena.fijarMedidas(medidas, borrado);
    if (!entorno.seVe() || medidas.ancho <= 0 || medidas.alto <= 0) return detener();
    if (!sinMovimiento()) return seguirAnimando(bucle, borrado, escena.dibujar);
    detener();
    // Si coinciden la pausa y «reducir movimiento», manda «reducir movimiento».
    if (entorno.reducirMovimiento()) return escena.dibujarFinal();
    escena.congelar();
  };

  const soltar = entorno.alCambiar(revisar);
  revisar();

  return {
    cambiar: (estado: EstadoEsfera, aspecto?: AspectoEsfera) => {
      if (montado && escena.cambiar(estado, aspecto) && sinMovimiento()) revisar();
    },
    fijarQuieta: (nueva: boolean) => {
      if (!montado || nueva === quieta) return;
      quieta = nueva;
      revisar();
    },
    desmontar: () => {
      if (!montado) return;
      montado = false;
      bucle.parar();
      soltar();
    },
  };
}

const MOTOR_INERTE: MotorEsfera = Object.freeze({ cambiar: () => {}, fijarQuieta: () => {}, desmontar: () => {} });

interface Opciones {
  readonly azar?: Azar;
  readonly quieta?: boolean;
}

/** Sin contexto 2D (navegador sin lienzo) la pantalla sigue igual, solo que sin esfera. */
export function montarEsfera(lienzo: LienzoEsfera, entorno: EntornoEsfera, opciones: Opciones = {}): MotorEsfera {
  const contexto = lienzo.getContext("2d");
  const { azar = Math.random, quieta } = opciones;
  return contexto ? crearMotor({ lienzo, contexto, entorno, azar, quieta }) : MOTOR_INERTE;
}
