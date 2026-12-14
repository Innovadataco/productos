/**
 * Listas cerradas de la ESPECIFICACION §4.1 que usa el recolector, y los
 * limites de lectura. Una sola copia dentro de F4; R15 las cruza contra
 * `sitio/esquema/esquema.mjs` cuando F2 este en main.
 */
import { congelar } from './resultado.mjs';

export const ROLES = congelar([
  'ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv',
  'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro',
]);

/** Nombre de cada rol, como lo escribe la gente (el destino de un mensaje entrante). */
export const NOMBRE_ROL = congelar({
  ceo_idc: 'CEO IDC', lider: 'Líder de Fábrica', fabrica_pi: 'Fábrica PI', desarrollo_pi: 'Desarrollo PI',
  fabrica_inv: 'Fábrica Inv', desarrollo_inv: 'Desarrollo Inv', fabrica_cerebro: 'Fábrica Cerebro',
  desarrollo_cerebro: 'Desarrollo Cerebro',
});

export const PRODUCTOS = congelar(['pi', 'bi', 'piweb', 'inversiones', 'cerebro']);

/** Productos que lee el vigia (ESPECIFICACION §3): todos menos `cerebro`. */
export const PRODUCTOS_VIGIA = congelar(['pi', 'bi', 'piweb', 'inversiones']);

/** Carpeta de primer nivel de `productos` -> producto (ESPECIFICACION §4.3). */
export const CARPETA_PRODUCTO = congelar({
  '002-2026-PROTECCION-INFANTIL': 'pi',
  '006-2026-BI-INTELIGENCIA-NEGOCIO': 'bi',
  '007-2026-PIWEB': 'piweb',
  '008-2026-INVERSIONES': 'inversiones',
  '009-2026-CEREBRO-IDC': 'cerebro',
});

/** Producto -> Desarrollo que lo produce (ESPECIFICACION §4.3). */
export const DESARROLLO_DE_PRODUCTO = congelar({
  pi: 'desarrollo_pi',
  bi: 'desarrollo_pi',
  piweb: 'desarrollo_pi',
  inversiones: 'desarrollo_inv',
  cerebro: 'desarrollo_cerebro',
});

/** Producto de cada rol, para el evento INTEGRACION (el Lider y el CEO IDC no son de un producto). */
export const PRODUCTO_DE_ROL = congelar({
  fabrica_pi: 'pi', desarrollo_pi: 'pi', fabrica_inv: 'inversiones', desarrollo_inv: 'inversiones',
  fabrica_cerebro: 'cerebro', desarrollo_cerebro: 'cerebro',
});

export const REPOS = congelar(['codigo', 'gestion', 'odin']);
/** Repos que admite el esquema en un evento: los de commits más `cerebro` (solo DESPLIEGUE). */
export const REPOS_EVENTO = congelar([...REPOS, 'cerebro']);

export const TOPE_BANDEJA_BYTES = 1024 * 1024;
export const TOPE_SESIONES_LOG_BYTES = 4 * 1024 * 1024;
/** Tope de bytes de transcripciones que se leen en una corrida; el resto queda para la siguiente. */
export const TOPE_CORRIDA_BYTES = 64 * 1024 * 1024;
export const VENTANA_EVENTOS_MS = 24 * 60 * 60 * 1000;
export const VENTANA_TRANSCRIPCION_MS = 61 * 60 * 1000;
/** Una integracion esta USADA si tuvo una llamada en los ultimos 5 minutos. */
export const USADA_MS = 5 * 60 * 1000;
export const TRABAJANDO_MS = 2 * 60 * 1000;
export const ACTIVO_MS = 60 * 60 * 1000;

export const TOPE_BANDEJA_ABIERTOS = 99;
export const TOPE_COMMITS_HOY = 999;
export const TOPE_GRUPO_COMMIT = 99;

/** Unidades de tiempo (ms) para armar valores como productos y no como literales redondos. */
export const MINUTO_MS = 60 * 1000;
export const HORA_MS = 60 * MINUTO_MS;
export const DIA_MS = 24 * HORA_MS;

/** El commit sin subir mas viejo de ODIN, con mas de esto de edad: ATENCION. */
export const SYNC_ATENCION_MS = 70 * MINUTO_MS;
/** Eventos que lleva la foto (ESPECIFICACION §4.2). */
export const MAXIMO_EVENTOS_FOTO = 200;
