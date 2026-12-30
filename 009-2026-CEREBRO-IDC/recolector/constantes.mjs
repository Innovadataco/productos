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

/**
 * Carpeta de primer nivel de `productos` -> numero de proyecto del MONITOR (`monitor.json`), SOLO para la etapa (ultimo commit en main por carpeta).
 * Es aparte de `CARPETA_PRODUCTO` (la lista de la foto `cerebro-2`, que no se amplia): [010] Vigia Social es un proyecto de desarrollo del monitor
 * sin producto en la foto, asi que su carpeta no puede entrar a `CARPETA_PRODUCTO` ni a `PRODUCTOS`. Una prueba cruza los cinco primeros con
 * `CARPETA_PRODUCTO` y `PROYECTO_DE_PRODUCTO`.
 */
export const CARPETA_PROYECTO_MONITOR = congelar({
  '002-2026-PROTECCION-INFANTIL': '002',
  '006-2026-BI-INTELIGENCIA-NEGOCIO': '006',
  '007-2026-PIWEB': '007',
  '008-2026-INVERSIONES': '008',
  '009-2026-CEREBRO-IDC': '009',
  '010-2026-VIGIA-SOCIAL': '010',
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

/** Un segundo en ms (los plazos del residente se escriben como producto, no como literal redondo). */
export const SEGUNDO_MS = 1000;
/** Residente: espera tras el primer cambio para juntar la rafaga de eventos de una misma escritura. */
export const ANTIRREBOTE_MS = 200;
/** Residente: espera minima entre el fin de una corrida y el inicio de la siguiente. */
export const INTERVALO_MINIMO_MS = 2 * SEGUNDO_MS;
/** Residente: latido. Releer todas las fuentes y volver a escribir la foto aunque nada haya cambiado. */
export const LATIDO_FOTO_MS = MINUTO_MS;
/** Residente: un `setTimeout` puede disparar unos ms antes; el latido que llega con tanto adelanto cuenta como vencido. */
export const TOLERANCIA_LATIDO_MS = 100;
/** Residente: el mismo aviso fijo se repite como mucho una vez por este plazo. */
export const AVISO_REPETIR_MS = MINUTO_MS;
/** Residente: tope de una corrida. Es el `TOPE_SEGUNDOS` de `scripts/recolectar.sh` (una prueba los cruza). */
export const TOPE_CORRIDA_MS = 240 * SEGUNDO_MS;
/** Residente: margen del candado sobre el tope. Es el `MARGEN_CANDADO_SEGUNDOS` del script. */
export const MARGEN_CANDADO_MS = 60 * SEGUNDO_MS;
/** Residente: cada cuanto reintenta el candado mientras lo tiene un `recolectar.sh` vivo. */
export const ESPERA_CANDADO_MS = 5 * SEGUNDO_MS;
/** Residente: lo que espera al cerrar a que termine la corrida en curso. */
export const ESPERA_CIERRE_MS = 10 * SEGUNDO_MS;

/** Monitor de trabajo: dias que se guarda el historial de eventos (`<estado>/historial/AAAA-MM-DD.json`); los archivos mas viejos se podan. */
export const RETENCION_DIAS = 30;
