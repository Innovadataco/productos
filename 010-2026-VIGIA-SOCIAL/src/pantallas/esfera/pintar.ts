/** Fondo, halo y puntos sobre un contexto recibido. No calcula posiciones. */
import { type Paleta, pasoDe } from "./paleta";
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
  readonly puntos: Puntos;
}

function pintarFondo(contexto: ContextoPintor, { medidas, paleta, s, habla }: Cuadro): void {
  const { ancho, alto, cx, cy, radio } = medidas;
  contexto.globalAlpha = 1;
  contexto.fillStyle = FONDO;
  contexto.fillRect(0, 0, ancho, alto);
  const color = paleta.halo[pasoDe(s)];
  const halo = contexto.createRadialGradient(cx, cy, 0, cx, cy, radio * RADIO_HALO);
  halo.addColorStop(0, `rgba(${color},${OPACIDAD_HALO + habla * OPACIDAD_HALO_POR_HABLA})`);
  halo.addColorStop(0.5, `rgba(${color},${OPACIDAD_HALO_MEDIO})`);
  halo.addColorStop(1, `rgba(${color},0)`);
  contexto.fillStyle = halo;
  contexto.fillRect(0, 0, ancho, alto);
}

export function pintar(contexto: ContextoPintor, cuadro: Cuadro): void {
  const { paleta, s, liso = 0, puntos } = cuadro;
  pintarFondo(contexto, cuadro);
  const tabla = liso > 0 ? paleta.lisos[Math.round(liso * (paleta.lisos.length - 1))] : paleta.puntos;
  const tonos = tabla[pasoDe(s)];
  for (let i = 0; i < puntos.cantidad; i += 1) {
    contexto.globalAlpha = puntos.opacidad[i];
    contexto.fillStyle = tonos[puntos.tono[i]];
    contexto.fillRect(puntos.u[i], puntos.v[i], puntos.lado[i], puntos.lado[i]);
  }
  contexto.globalAlpha = 1;
}
