// Entrada INVENTADA que mezcla commits, mensajes entre sesiones, items del historial y despliegues de [002], [006], [007], [008], [009], [010] y de nadie, para comparar el
// campo `proyecto` de cada evento de `monitor.json` con el que producia la base (origin/main antes de monitor-6). Solo datos inventados.
import { congelar } from '../../../recolector/resultado.mjs';
import { MINUTO_MS } from '../../../recolector/constantes.mjs';

export const AHORA_MEZCLA = Date.parse('2027-03-18T16:00:00Z');
export const PUNTA_MEZCLA = '1d4f8a2c6e90b3175d2a9c48f6e01b73a5c9d824';
const hace = (min) => AHORA_MEZCLA - min * MINUTO_MS;
const commit = (carpeta, min, extra = {}) => ({ repo: 'codigo', carpeta, ms: hace(min), autoSync: false, asunto: 'cambio inventado', ...extra });
const mensaje = (min, de, para, texto) => ({ tipo: 'MENSAJE', de, para, texto, detalle: null, ms: hace(min) });
const cierre = (min, de, texto) => ({ tipo: 'CIERRE', de, para: 'lider', texto, detalle: null, ms: hace(min) });

/** Lo «leido» por las fuentes: la misma entrada para la base y para la rama. */
export const LEIDOS_MEZCLA = congelar({
  bandeja: [],
  historial: [
    mensaje(3, 'lider', 'fabrica_cerebro', 'Revision de [009] inventada'),
    mensaje(6, 'lider', 'fabrica_pi', 'Pendiente 002 inventado'),
    mensaje(9, 'lider', 'fabrica_pi', 'Notas de 006 y 007 inventadas'),
    mensaje(12, 'fabrica_inv', 'lider', 'Mensaje de Inversiones inventado'),
    mensaje(15, 'lider', 'fabrica_cerebro', 'Habla de 008 en el titulo'),
    mensaje(18, 'lider', 'fabrica_cerebro', 'Sin proyecto nombrado'),
    cierre(21, 'desarrollo_cerebro', 'Cierre de 009 inventado'),
    cierre(24, 'desarrollo_inv', 'Cierre de Inversiones inventado'),
    mensaje(27, 'lider', 'fabrica_cerebro', 'Cruce de 002 y 009 inventado'),
    mensaje(30, 'lider', 'fabrica_cerebro', 'Pendiente de 010 inventado'),
  ],
  commits: {
    commits: [
      commit('009-2026-CEREBRO-IDC', 4), commit('008-2026-INVERSIONES', 8), commit('002-2026-PROTECCION-INFANTIL', 11),
      commit('006-2026-BI-INTELIGENCIA-NEGOCIO', 14), commit('007-2026-PIWEB', 17), commit('010-2026-VIGIA-SOCIAL', 20),
      commit('009-2026-CEREBRO-IDC', 23, { autoSync: true }), commit('009-2026-CEREBRO-IDC', 26, { repo: 'gestion' }), commit('carpeta-inventada', 29),
    ],
    puntas: { codigo: PUNTA_MEZCLA },
  },
  // despliegues inventados: de 009 (sin producto), de 008, de 002 y de un producto que no existe
  despliegues: [
    { ms: hace(1), texto: 'abc123abc123 · EN PRODUCCIÓN' }, { ms: hace(19), texto: 'def456def456 · EN PRODUCCIÓN', producto: 'inversiones' },
    { ms: hace(22), texto: '7f3a9c1d52be · EN PRODUCCIÓN', producto: 'pi' }, { ms: hace(25), texto: '5e2b8d4a91cf · EN PRODUCCIÓN', producto: 'otro' },
  ],
  sesiones: {
    registros: [],
    mensajes: [
      { ms: hace(2), de: 'desarrollo_cerebro', para: 'fabrica_cerebro' }, { ms: hace(5), de: 'fabrica_inv', para: 'lider' }, { ms: hace(7), de: 'desarrollo_inv', para: 'fabrica_inv' },
      { ms: hace(10), de: 'desarrollo_pi', para: 'fabrica_pi' }, { ms: hace(13), de: 'lider', para: 'fabrica_cerebro' }, { ms: hace(16), de: 'fabrica_cerebro', para: 'lider' },
    ],
    actividad: {},
  },
});
