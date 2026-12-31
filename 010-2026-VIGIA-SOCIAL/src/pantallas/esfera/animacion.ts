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
  S_ORIENTA,
  S_TROPIEZO,
  SUAVIZADO_FORMA,
  SUAVIZADO_GIRO,
  SUAVIZADO_LISO,
  SUAVIZADO_RECOGIDA,
  SUAVIZADO_S,
  SUAVIZADO_VACIA,
  VACIA_GIRO,
} from "./parametros";
import type { AspectoEsfera, EstadoEsfera, Forma, TonoEsfera } from "./tipos";

const METAS_DE_TONO: Readonly<Record<TonoEsfera, number>> = {
  reposo: S_CALMA,
  orienta: S_ORIENTA,
  tropiezo: S_TROPIEZO,
};

export interface Animacion extends Forma {
  readonly estado: EstadoEsfera;
  /** Color y forma hacia los que va `s`. «Pensando» solo la cambia si le dicen el nivel. */
  readonly metaS: number;
  /** Giro en radianes por cuadro de referencia. */
  readonly velocidad: number;
  readonly recogida: number;
  readonly metaRecogida: number;
  readonly liso: number;
  readonly metaLiso: number;
  readonly vacia: number;
  readonly metaVacia: number;
}

export function crearAnimacion(): Animacion {
  return { estado: "calma", metaS: S_CALMA, velocidad: GIRO_BASE, s: S_CALMA, habla: 0, forma: 0, t: 0, giro: 0, recogida: 0, metaRecogida: 0, liso: 0, metaLiso: 0, vacia: 0, metaVacia: 0 };
}

/** A dónde va «pensando»: al nivel de los datos o, si no lo dicen, donde ya iba. */
function metasPensando({ metaS, metaLiso }: Animacion, alerta: boolean | undefined) {
  if (alerta === undefined) return { s: metaS, liso: metaLiso };
  return { s: alerta ? S_ALERTA : S_CALMA, liso: 0 };
}

export function cambiarEstado(anterior: Animacion, estado: EstadoEsfera, aspecto: AspectoEsfera = {}): Animacion {
  const tono = aspecto.tono ?? "reposo";
  const pensando = metasPensando(anterior, aspecto.alerta);
  const metas = { calma: METAS_DE_TONO[tono], alerta: S_ALERTA, pensando: pensando.s } as const;
  // Los tonos de entrada van lisos; la alerta recupera sus puntas.
  const lisas = { calma: tono === "reposo" ? 0 : 1, alerta: 0, pensando: pensando.liso } as const;
  const metaRecogida = aspecto.recogida ? 1 : 0;
  const metaVacia = aspecto.vacia ? 1 : 0;
  // Recién montada nace vacía: ni por un momento se ve en calma.
  const vacia = anterior.t === 0 ? metaVacia : anterior.vacia;
  return { ...anterior, estado, metaS: metas[estado], metaLiso: lisas[estado], metaRecogida, metaVacia, vacia };
}

/** Giro al que tiende: más rápido hacia la alerta, más lento vacía. */
const giroPara = (s: number, vacia: number): number => (GIRO_BASE + s * GIRO_POR_S) * (1 - (1 - VACIA_GIRO) * vacia);

export function avanzar(anterior: Animacion, dt: number): Animacion {
  const paso = Math.max(0, Math.min(dt, DT_MAXIMO_S));
  const cuadros = paso * CUADROS_POR_SEGUNDO;
  // Suavizado independiente del ritmo de pantalla: a 120 Hz no va al doble de velocidad.
  const acercar = (valor: number, meta: number, base: number) => valor + (meta - valor) * (1 - (1 - base) ** cuadros);
  const t = anterior.t + paso;
  const s = acercar(anterior.s, anterior.metaS, SUAVIZADO_S);
  const apagada = anterior.habla * DECAIMIENTO_HABLA ** cuadros;
  const sostenida = HABLA_PENSANDO + HABLA_PENSANDO_AMPLITUD * Math.sin(t * HABLA_PENSANDO_FRECUENCIA);
  const velocidad = acercar(anterior.velocidad, giroPara(s, anterior.vacia), SUAVIZADO_GIRO);
  return {
    ...anterior,
    t,
    s,
    velocidad,
    forma: acercar(anterior.forma, 1, SUAVIZADO_FORMA),
    recogida: acercar(anterior.recogida, anterior.metaRecogida, SUAVIZADO_RECOGIDA),
    liso: acercar(anterior.liso, anterior.metaLiso, SUAVIZADO_LISO),
    vacia: acercar(anterior.vacia, anterior.metaVacia, SUAVIZADO_VACIA),
    habla: anterior.estado === "pensando" ? Math.max(apagada, sostenida) : apagada,
    giro: anterior.giro + velocidad * cuadros,
  };
}

/** Por debajo de esta distancia a la meta, el cuadro dibujado no se distingue del final. */
const TOLERANCIA = 1e-3;
/** Lo mínimo que habla la esfera mientras piensa. */
const HABLA_MINIMA = HABLA_PENSANDO - HABLA_PENSANDO_AMPLITUD;

/** El habla no tiene meta fija: pensando se respeta la que lleve; si apenas empieza, la media. */
function hablaAsentada({ estado, habla }: Animacion): number {
  if (estado !== "pensando") return 0;
  return habla >= HABLA_MINIMA ? habla : HABLA_PENSANDO;
}

/** Color y forma en su meta, sin tocar el tiempo ni el giro: es lo que se ve al pausar. */
export function asentar(anterior: Animacion): Animacion {
  return {
    ...anterior,
    s: anterior.metaS,
    velocidad: giroPara(anterior.metaS, anterior.metaVacia),
    habla: hablaAsentada(anterior),
    forma: 1,
    recogida: anterior.metaRecogida,
    liso: anterior.metaLiso,
    vacia: anterior.metaVacia,
  };
}

export function estaAsentada(animacion: Animacion): boolean {
  const meta = asentar(animacion);
  const campos = ["s", "habla", "forma", "recogida", "liso", "vacia"] as const;
  return campos.every((campo) => Math.abs(animacion[campo] - meta[campo]) < TOLERANCIA);
}

/** El cuadro fijo de «reducir movimiento»: asentado y además en la pose del principio. */
export function estadoFinal(anterior: Animacion): Animacion {
  const habla = anterior.estado === "pensando" ? HABLA_PENSANDO : 0;
  return { ...asentar(anterior), habla, t: 0, giro: 0 };
}
