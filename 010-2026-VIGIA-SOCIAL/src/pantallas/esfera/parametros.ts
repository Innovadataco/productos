/** Constantes de la esfera, tomadas del boceto de referencia (sin mapa, balance ni panel). */
export const PARTICULAS = 3000;
export const PARTICULAS_REDUCIDAS = 1200;
/** Paso con que se recorre la espiral. Es primo con `PARTICULAS`: cualquier prefijo cubre la esfera. */
export const PASO_PERMUTACION = 7919;
export const ANGULO_DORADO = 2.399963;

/** Promedio entre cuadros a partir del cual (estrictamente) se baja de partículas. */
export const LIMITE_CUADRO_MS = 20;
export const CUADROS_PROMEDIO = 30;
/** Tandas lentas seguidas que hacen falta para bajar de partículas. */
export const TANDAS_LENTAS = 2;
export const MUESTRA_MAXIMA_MS = 100;
export const DT_MAXIMO_S = 0.05;
/** Ritmo en que se calibraron los suavizados del boceto. */
export const CUADROS_POR_SEGUNDO = 60;

export const S_CALMA = 0;
export const S_ALERTA = 0.85;
export const S_ORIENTA = 0.3;
export const S_TROPIEZO = 0.55;
/**
 * «Liso»: la esfera de «orienta» y «tropiezo» como la dibuja BOCETO-4-ENTRADA. Sin puntas ni perspectiva, con un
 * rizo leve, menos puntos, más pequeños y tenues. Medidas en píxeles CSS, como en el boceto.
 */
export const SUAVIZADO_LISO = 0.1;
export const LISO_PARTICULAS = 1600;
export const LISO_RIZO_BASE = 0.05;
export const LISO_RIZO_POR_S = 0.12;
export const LISO_RIZO_FRECUENCIA = 1.6;
export const LISO_RIZO_FRECUENCIA_POR_S = 2;
export const LISO_LADO_BASE = 0.7;
export const LISO_LADO_POR_CERCANIA = 1.3;
export const LISO_OPACIDAD_BASE = 0.18;
export const LISO_OPACIDAD_POR_CERCANIA = 0.82;
/** Escalones de color entre la paleta de siempre y la del boceto. */
export const LISO_PASOS = 9;
/** Recogida del todo, el radio de los puntos se encoge en esta fracción. */
export const RECOGIDA_RADIO = 0.28;
export const SUAVIZADO_RECOGIDA = 0.06;
/** «Vacía»: no se sabe el nivel. Solo queda el contorno, en gris y girando más lento. Distancias en radios. */
export const VACIA_DESDE = 0.74;
export const VACIA_HASTA = 0.98;
export const VACIA_OPACIDAD_MINIMA = 0.4;
export const VACIA_GIRO = 0.4;
export const VACIA_PASOS = 9;
export const SUAVIZADO_VACIA = 0.06;
export const SUAVIZADO_S = 0.045;
export const SUAVIZADO_FORMA = 0.05;
export const DECAIMIENTO_HABLA = 0.965;
export const HABLA_PENSANDO = 0.45;
export const HABLA_PENSANDO_AMPLITUD = 0.35;
export const HABLA_PENSANDO_FRECUENCIA = 5;
/** Giro en radianes por cuadro de referencia: base, extra con `s` en 1 y suavizado. */
export const GIRO_BASE = 0.004;
export const GIRO_POR_S = 0.006;
export const SUAVIZADO_GIRO = 0.03;

export const DENSIDAD_MAXIMA = 2;
export const ANCHO_MAXIMO_RADIO = 480;
export const RADIO_POR_ANCHO = 0.33;
export const RADIO_POR_ALTO = 0.17;
export const CENTRO_POR_ALTO = 0.285;
/** Hasta dónde llega casi toda la esfera en alerta, en radios. Las puntas que salen más se difuminan. */
export const ALCANCE = 1.4;
/** Con qué suavidad se acomoda al sitio que le deja el texto. */
export const SUAVIZADO_ZONA = 0.12;

export const CAMARA = 2.9;
export const PERSPECTIVA = 0.8;
export const PROFUNDIDAD_MAXIMA = 3.4;
export const OPACIDAD_BASE = 0.6;
export const OPACIDAD_MINIMA = 0.16;
export const LADO_BASE = 0.9;
export const LADO_POR_ESCALA = 1.5;
export const RADIO_REFERENCIA = 125;
export const TONOS = 8;
export const PASOS_COLOR = 33;
