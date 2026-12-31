/** Fórmula de la superficie y proyección. Escribe en la memoria reservada de `Puntos`. */
import {
  CAMARA,
  LADO_BASE,
  LADO_POR_ESCALA,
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

export function calcularPuntos(nube: Nube, forma: Forma, medidas: Medidas, limite: number, destino: Puntos): void {
  const { base, dispersion, matiz } = nube;
  const { radio, cx, cy } = medidas;
  const suelta = 1 - forma.forma;
  const recogida = forma.recogida ?? 0;
  const radioPuntos = radio * (1 - RECOGIDA_RADIO * recogida);
  const coseno = Math.cos(forma.giro);
  const seno = Math.sin(forma.giro);
  const total = Math.min(limite, nube.cantidad);
  let escritos = 0;
  for (let i = 0; i < total; i += 1) {
    const j = 3 * i;
    const n = relieve(base[j], base[j + 1], base[j + 2], forma) * (1 - recogida);
    const x = base[j] * (1 + n) + dispersion[j] * suelta;
    const y = base[j + 1] * (1 + n) + dispersion[j + 1] * suelta;
    const z = base[j + 2] * (1 + n) + dispersion[j + 2] * suelta;
    const profundidad = z * coseno - x * seno;
    if (profundidad > PROFUNDIDAD_MAXIMA) continue;
    const escala = CAMARA / (CAMARA - profundidad * PERSPECTIVA);
    const opacidad = OPACIDAD_BASE + profundidad * OPACIDAD_BASE;
    destino.u[escritos] = cx + (x * coseno + z * seno) * radioPuntos * escala;
    destino.v[escritos] = cy + y * radioPuntos * escala;
    destino.lado[escritos] = (LADO_BASE + escala * LADO_POR_ESCALA) * (radio / RADIO_REFERENCIA);
    destino.opacidad[escritos] = Math.max(OPACIDAD_MINIMA, Math.min(1, opacidad));
    destino.tono[escritos] = Math.max(0, Math.min(TONOS - 1, Math.trunc(matiz[i] * 5 + n * 6)));
    escritos += 1;
  }
  destino.cantidad = escritos;
}
