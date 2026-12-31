/** Fondo, halo y puntos sobre un contexto recibido. No calcula posiciones. */
import { type Paleta, pasoDe } from "./paleta";
import { VACIA_DESDE, VACIA_HASTA, VACIA_OPACIDAD_MINIMA } from "./parametros";
import type { ContextoPintor, Medidas, Puntos } from "./tipos";

const FONDO = "#09090d";
const RADIO_HALO = 2.1;
const OPACIDAD_HALO = 0.5;
const OPACIDAD_HALO_POR_HABLA = 0.2;
const OPACIDAD_HALO_MEDIO = 0.15;

export interface Cuadro {
  readonly medidas: Medidas;
  readonly paleta: Paleta;
  readonly s: number;
  readonly habla: number;
  /** Sin el campo, 0: los colores de siempre. */
  readonly liso?: number;
  /** Sin el campo, 0: llena. */
  readonly vacia?: number;
  readonly puntos: Puntos;
}

/** El escalón de una tabla que corresponde a un peso entre 0 y 1. */
const escalon = <T>(tablas: readonly T[], peso: number): T => tablas[Math.round(peso * (tablas.length - 1))];

/** Opacidad de un punto: llena, la suya; vacía, nada en el centro y completa en el contorno. */
function opacidadEn(puntos: Puntos, i: number, { cx, cy, radio }: Medidas, vacia: number): number {
  const suya = puntos.opacidad[i];
  if (vacia === 0) return suya;
  const distancia = Math.hypot(puntos.u[i] - cx, puntos.v[i] - cy) / radio;
  const k = Math.max(0, Math.min(1, (distancia - VACIA_DESDE) / (VACIA_HASTA - VACIA_DESDE)));
  const contorno = (VACIA_OPACIDAD_MINIMA + suya * (1 - VACIA_OPACIDAD_MINIMA)) * k * k * (3 - 2 * k);
  return suya + (contorno - suya) * vacia;
}

function pintarFondo(contexto: ContextoPintor, { medidas, paleta, s, habla, vacia = 0 }: Cuadro): void {
  const { ancho, alto, cx, cy, radio } = medidas;
  contexto.globalAlpha = 1;
  contexto.fillStyle = FONDO;
  contexto.fillRect(0, 0, ancho, alto);
  const color = vacia > 0 ? escalon(paleta.halosVacios, vacia)[pasoDe(s)] : paleta.halo[pasoDe(s)];
  const halo = contexto.createRadialGradient(cx, cy, 0, cx, cy, radio * RADIO_HALO);
  halo.addColorStop(0, `rgba(${color},${(OPACIDAD_HALO + habla * OPACIDAD_HALO_POR_HABLA) * (1 - vacia)})`);
  halo.addColorStop(0.5, `rgba(${color},${OPACIDAD_HALO_MEDIO})`);
  halo.addColorStop(1, `rgba(${color},0)`);
  contexto.fillStyle = halo;
  contexto.fillRect(0, 0, ancho, alto);
}

export function pintar(contexto: ContextoPintor, cuadro: Cuadro): void {
  const { medidas, paleta, s, liso = 0, vacia = 0, puntos } = cuadro;
  pintarFondo(contexto, cuadro);
  // «Lisa» es solo de la entrada y «vacía» solo de «Ahora»: nunca van juntas.
  const tablaLlena = liso > 0 ? escalon(paleta.lisos, liso) : paleta.puntos;
  const tabla = vacia > 0 ? escalon(paleta.vacios, vacia) : tablaLlena;
  const tonos = tabla[pasoDe(s)];
  for (let i = 0; i < puntos.cantidad; i += 1) {
    contexto.globalAlpha = opacidadEn(puntos, i, medidas, vacia);
    contexto.fillStyle = tonos[puntos.tono[i]];
    contexto.fillRect(puntos.u[i], puntos.v[i], puntos.lado[i], puntos.lado[i]);
  }
  contexto.globalAlpha = 1;
}
