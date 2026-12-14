// @ts-check
/**
 * Tabla fija del grafo (FORMA §9b): las 19 cajas y las líneas fijas. Es la ÚNICA fuente: de ella salen el dibujo,
 * la búsqueda de rutas y los extremos de cada mensaje. Coordenadas en unidades del `viewBox` del boceto aprobado
 * (360 × 664). Los ids son los nodos de la foto; `mision` y `direccion` son las dos cajas de Dirección.
 */
import { tablaCongelada } from './textos.mjs';

/** Tamaño del lienzo del grafo, en unidades del `viewBox`. */
export const LIENZO = Object.freeze({ ancho: 360, alto: 664 });

/**
 * @typedef {Readonly<{
 *   id: string, tipo: 'ancho' | 'medio' | 'rama' | 'dev' | 'lat', x: number, y: number, w: number, h: number,
 *   rotulo: string, nombre: string, icono: string, clases: string, etiqueta: string,
 * }>} Caja
 */

/** @type {(id: string, tipo: Caja['tipo'], g: number[], rotulo: string, nombre: string, icono: string, clases: string, etiqueta: string) => Caja} */
const caja = (id, tipo, [x, y, w, h], rotulo, nombre, icono, clases, etiqueta) => Object.freeze({
  id, tipo, x, y, w, h, rotulo, nombre, icono, clases, etiqueta,
});

/** Las 19 cajas, en el orden de lectura de arriba abajo (también es el desempate de las rutas). */
export const CAJAS = Object.freeze([
  caja('mision', 'ancho', [16, 6, 328, 54], '', 'MISIÓN · ESPERAN A DIRECCIÓN', 'crown', 'dec', 'Misión · Esperan a Dirección'),
  caja('ceo_idc', 'ancho', [66, 76, 228, 54], '', 'CEO IDC', 'brief', '', 'CEO IDC'),
  caja('lider', 'medio', [66, 146, 228, 54], 'ROUTER', 'LÍDER DE FÁBRICA', 'hub', '', 'Líder de Fábrica'),
  caja('fabrica_pi', 'rama', [16, 230, 104, 134], 'FÁBRICA', 'PI', 'factory', '', 'Fábrica PI'),
  caja('fabrica_inv', 'rama', [128, 230, 104, 134], 'FÁBRICA', 'INV', 'factory', '', 'Fábrica Inv'),
  caja('fabrica_cerebro', 'rama', [240, 230, 104, 134], 'FÁBRICA', 'CEREBRO', 'factory', '', 'Fábrica Cerebro'),
  caja('desarrollo_pi', 'dev', [22, 300, 92, 58], 'ÁREA PRIVADA', 'DESARROLLO', 'code', 'dev', 'Desarrollo PI'),
  caja('desarrollo_inv', 'dev', [134, 300, 92, 58], 'ÁREA PRIVADA', 'DESARROLLO', 'code', 'dev', 'Desarrollo Inv'),
  caja('desarrollo_cerebro', 'dev', [246, 300, 92, 58], 'ÁREA PRIVADA', 'DESARROLLO', 'code', 'dev', 'Desarrollo Cerebro'),
  caja('bandeja', 'medio', [102, 390, 156, 54], 'ESTADO COMPARTIDO', 'ODIN · BANDEJA', 'db', 'compartido', 'ODIN · BANDEJA'),
  caja('auditoria', 'lat', [6, 390, 88, 54], '', 'AUDITORÍA', 'eye', 'int', 'Auditoría'),
  caja('parte_diario', 'lat', [266, 390, 88, 54], '', 'PARTE DIARIO', 'clock', 'int', 'Parte diario'),
  caja('github', 'medio', [102, 460, 156, 54], 'INTEGRADOR', 'GITHUB · CI', 'git', '', 'GitHub · CI'),
  caja('telegram', 'lat', [6, 460, 88, 54], '', 'TELEGRAM', 'plane', 'int', 'Telegram'),
  caja('google_mcp', 'lat', [266, 460, 88, 54], '', 'GMAIL·DRIVE·MCP', 'mail', 'int', 'Gmail · Drive · MCP'),
  caja('direccion', 'medio', [102, 530, 156, 54], 'HUMAN CHECKPOINT', 'DIRECCIÓN', 'shield', 'dec', 'Dirección'),
  caja('produccion', 'medio', [102, 600, 156, 54], 'SHIP', 'PRODUCCIÓN', 'rocket', '', 'Ship · Producción'),
  caja('vps', 'lat', [6, 600, 88, 54], '', 'VPS', 'server', 'int', 'VPS'),
  caja('cloudflare', 'lat', [266, 600, 88, 54], '', 'CLOUDFLARE', 'cloud', 'int', 'Cloudflare'),
]);

/** Las cajas laterales punteadas: una integración nunca sirve de paso en una ruta. */
export const INTEGRACIONES = Object.freeze(['auditoria', 'parte_diario', 'google_mcp', 'telegram', 'cloudflare', 'vps']);

/** Peso (en centésimas) de un tramo normal y de un tramo Fábrica → ODIN: a igual largo, la ruta va por el Líder. */
export const PESO_NORMAL = 100;
export const PESO_FABRICA_ODIN = 105;

/** @typedef {Readonly<{id: string, a: string, b: string, ruta: string, punteada: boolean, peso: number}>} Linea */

/** @type {(a: string, b: string, ruta: string, punteada?: boolean, peso?: number) => Linea} */
const linea = (a, b, ruta, punteada = false, peso = PESO_NORMAL) => Object.freeze({
  id: `${a}-${b}`, a, b, ruta, punteada, peso,
});

/** Las líneas fijas; la ruta SVG va de `a` hacia `b`. */
export const LINEAS = Object.freeze([
  linea('mision', 'ceo_idc', 'M180 60V76'),
  linea('ceo_idc', 'lider', 'M180 130V146'),
  linea('lider', 'fabrica_pi', 'M180 200V215H68V230'),
  linea('lider', 'fabrica_inv', 'M180 200V230'),
  linea('lider', 'fabrica_cerebro', 'M180 200V215H292V230'),
  linea('fabrica_pi', 'desarrollo_pi', 'M68 288V300'),
  linea('fabrica_inv', 'desarrollo_inv', 'M180 288V300'),
  linea('fabrica_cerebro', 'desarrollo_cerebro', 'M292 288V300'),
  linea('fabrica_pi', 'bandeja', 'M68 364V377H180V390', false, PESO_FABRICA_ODIN),
  linea('fabrica_inv', 'bandeja', 'M180 364V390', false, PESO_FABRICA_ODIN),
  linea('fabrica_cerebro', 'bandeja', 'M292 364V377H180V390', false, PESO_FABRICA_ODIN),
  linea('bandeja', 'auditoria', 'M102 417H94', true),
  linea('bandeja', 'parte_diario', 'M258 417H266', true),
  linea('bandeja', 'github', 'M180 444V460'),
  linea('github', 'telegram', 'M102 487H94', true),
  linea('github', 'google_mcp', 'M258 487H266', true),
  linea('github', 'direccion', 'M180 514V530'),
  linea('direccion', 'produccion', 'M180 584V600'),
  linea('produccion', 'vps', 'M102 627H94', true),
  linea('produccion', 'cloudflare', 'M258 627H266', true),
  linea('lider', 'telegram', 'M66 173H2V487H6', true),
  linea('lider', 'cloudflare', 'M294 173H358V627H354', true),
]);

/** Caja por id. */
export const CAJA_POR_ID = tablaCongelada(CAJAS.map((c) => /** @type {const} */ ([c.id, c])));

/** Línea por id (`a-b`). */
export const LINEA_POR_ID = tablaCongelada(LINEAS.map((l) => /** @type {const} */ ([l.id, l])));
