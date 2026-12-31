/** Fórmula de la superficie y proyección. Escribe en la memoria reservada de `Puntos`. */
import {
  CAMARA,
  LADO_BASE,
  LADO_POR_ESCALA,
  LISO_LADO_BASE,
  LISO_LADO_POR_CERCANIA,
  LISO_OPACIDAD_BASE,
  LISO_OPACIDAD_POR_CERCANIA,
  LISO_PARTICULAS,
  LISO_RIZO_BASE,
  LISO_RIZO_FRECUENCIA,
  LISO_RIZO_FRECUENCIA_POR_S,
  LISO_RIZO_POR_S,
  OPACIDAD_BASE,
  OPACIDAD_MINIMA,
  PERSPECTIVA,
  PROFUNDIDAD_MAXIMA,
  RADIO_REFERENCIA,
  RECOGIDA_RADIO,
  TONOS,
} from "./parametros";
import type { Forma, Medidas, Nube, Puntos } from "./tipos";

export function crearPuntos(capacidad: number): Puntos {
  return {
    cantidad: 0,
    u: new Float32Array(capacidad),
    v: new Float32Array(capacidad),
    lado: new Float32Array(capacidad),
    opacidad: new Float32Array(capacidad),
    tono: new Uint8Array(capacidad),
  };
}

/** Cuánto sale del radio 1 el punto (x, y, z): ondas suaves y, en alerta, puntas. */
function relieve(x: number, y: number, z: number, { s, habla, t }: Forma): number {
  const amplitud = 0.05 + s * 0.2 + habla * 0.07;
  const frecuencia = 2 + s * 2.6;
  const ondas =
    Math.sin(x * frecuencia + t * 1.1) * Math.sin(y * frecuencia * 1.2 + t * 0.8) +
    Math.sin(z * frecuencia * 1.1 - t * 1.3 + y * 2);
  const punta = Math.max(0, Math.sin(x * 7 + t * 2) * Math.sin(y * 8 - t) * Math.sin(z * 7));
  return ondas * amplitud + punta * punta * s * 1.5;
}

const mezclar = (desde: number, hasta: number, peso: number): number => desde + (hasta - desde) * peso;

/** El rizo leve del boceto, desfasado punto a punto: sin puntas. */
function rizo(x: number, y: number, matiz: number, { s, habla, t }: Forma): number {
  const amplitud = LISO_RIZO_BASE + s * LISO_RIZO_POR_S + habla * 0.07;
  const ritmo = LISO_RIZO_FRECUENCIA + s * LISO_RIZO_FRECUENCIA_POR_S;
  return amplitud * Math.sin(t * ritmo + x * 4 + y * 5 + matiz * 3);
}

/** Tamaño, opacidad y color del punto `k`, entre los de siempre y los del boceto según `liso`. */
function vestir(destino: Puntos, k: number, datos: Vestido): void {
  const { profundidad, escala, proporcion, liso, matiz, n } = datos;
  const cercania = Math.max(0, Math.min(1, (profundidad + 1) / 2));
  const lado = (LADO_BASE + escala * LADO_POR_ESCALA) * proporcion;
  const opacidad = Math.max(OPACIDAD_MINIMA, Math.min(1, OPACIDAD_BASE + profundidad * OPACIDAD_BASE));
  const tono = mezclar(matiz * 5 + n * 6, matiz * TONOS, liso);
  destino.lado[k] = mezclar(lado, LISO_LADO_BASE + cercania * LISO_LADO_POR_CERCANIA, liso);
  destino.opacidad[k] = mezclar(opacidad, LISO_OPACIDAD_BASE + cercania * LISO_OPACIDAD_POR_CERCANIA, liso);
  destino.tono[k] = Math.max(0, Math.min(TONOS - 1, Math.trunc(tono)));
}

interface Vestido {
  readonly profundidad: number;
  readonly escala: number;
  /** Radio de la esfera frente al de referencia. */
  readonly proporcion: number;
  readonly liso: number;
  readonly matiz: number;
  readonly n: number;
}

export function calcularPuntos(nube: Nube, forma: Forma, medidas: Medidas, limite: number, destino: Puntos): void {
  const { base, dispersion, matiz } = nube;
  const { radio, cx, cy } = medidas;
  const suelta = 1 - forma.forma;
  const liso = forma.liso ?? 0;
  const recogida = forma.recogida ?? 0;
  const radioPuntos = radio * (1 - RECOGIDA_RADIO * recogida);
  const coseno = Math.cos(forma.giro);
  const seno = Math.sin(forma.giro);
  // Lisa se dibujan menos puntos; cualquier prefijo de la nube cubre la esfera.
  const cuantos = Math.round(mezclar(nube.cantidad, Math.min(nube.cantidad, LISO_PARTICULAS), liso));
  const total = Math.min(limite, cuantos);
  let escritos = 0;
  for (let i = 0; i < total; i += 1) {
    const j = 3 * i;
    const puntas = relieve(base[j], base[j + 1], base[j + 2], forma);
    const n = (liso > 0 ? mezclar(puntas, rizo(base[j], base[j + 1], matiz[i], forma), liso) : puntas) * (1 - recogida);
    const x = base[j] * (1 + n) + dispersion[j] * suelta;
    const y = base[j + 1] * (1 + n) + dispersion[j + 1] * suelta;
    const z = base[j + 2] * (1 + n) + dispersion[j + 2] * suelta;
    const profundidad = z * coseno - x * seno;
    if (profundidad > PROFUNDIDAD_MAXIMA) continue;
    const escala = CAMARA / (CAMARA - profundidad * PERSPECTIVA * (1 - liso));
    destino.u[escritos] = cx + (x * coseno + z * seno) * radioPuntos * escala;
    destino.v[escritos] = cy + y * radioPuntos * escala;
    vestir(destino, escritos, { profundidad, escala, proporcion: radio / RADIO_REFERENCIA, liso, matiz: matiz[i], n });
    escritos += 1;
  }
  destino.cantidad = escritos;
}
