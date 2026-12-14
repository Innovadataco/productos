/** Entradas del armador que reproducen pruebas/fixtures/foto.ficticio.json (datos inventados). */
import { MINUTO_MS } from '../../../recolector/constantes.mjs';

export const AHORA = Date.parse('2026-12-17T15:20:00Z');
/** `hora` es la hora de Bogota (las 5 horas de desfase se suman aqui). */
export const msDe = (hora) => Date.parse(`2026-12-17T${hora}:00Z`) + 5 * 60 * MINUTO_MS;
const ev = (hora, extra) => ({ ms: msDe(hora), texto: null, detalle: null, ...extra });
const NUL = { repo: null, producto: null, cantidad: null };
export const CUERPO = 'Primera línea del cuerpo.\n  - Segunda línea con ñ y «comillas».';
const accion = (hora, texto) => ({ ms: msDe(hora), texto });
export { accion, ev, NUL };

export function entradaFicticia(cambios = {}) {
  return {
    ahoraMs: AHORA,
    bandeja: [
      { de: 'ceo_idc', para: 'lider', clave: 'x|y|17-12|09:58', fecha: '17-12 09:58', titulo: 'Revisar el plan de ejemplo', cuerpo: CUERPO },
      { de: null, para: 'lider', clave: '|lider|16-12|', fecha: '16-12', titulo: 'Pendiente ficticio sin remitente', cuerpo: '' },
    ],
    roles: {
      ceo_idc: 'ESPERANDO', lider: 'TRABAJANDO', fabrica_pi: 'EN_PAUSA', desarrollo_pi: 'EN_PAUSA', fabrica_inv: 'ACTIVO',
      desarrollo_inv: 'TRABAJANDO', fabrica_cerebro: 'ACTIVO', desarrollo_cerebro: 'TRABAJANDO',
    },
    acciones: {
      lider: accion('10:19', 'Edit plan-ficticio.md · actualiza el plan de ejemplo'),
      fabrica_inv: accion('09:30', 'Respondió: todo listo para la revisión de ejemplo.'),
      desarrollo_inv: accion('10:18', 'Bash · corre las pruebas de ejemplo'),
      fabrica_cerebro: accion('10:02', 'Respondió con «comillas» y <etiquetas> de ejemplo.'),
      desarrollo_cerebro: accion('10:20', 'Read · lee el archivo de ejemplo'),
    },
    deducidos: { fabrica_inv: true },
    integraciones: {
      github: { ms: msDe('10:16'), texto: 'gh pr create · PR ficticio 12' },
      vps: { ms: msDe('10:18'), texto: 'ssh · servidor-ficticio' },
    },
    tareas: { parte_diario: { ms: msDe('10:00'), accion: { ms: msDe('07:00'), texto: 'Escribió el parte diario de ejemplo.' } } },
    odin: { sincronizado: true, pendientes: '0', ultimaSyncMs: msDe('10:07'), masViejoSinSubirMs: null },
    commitsHoy: 12,
    produccion: { estado: 'SANO', arriba: 4, total: 4 },
    eventos: [
      ev('10:20', { tipo: 'SESION', de: 'desarrollo_cerebro', para: null, ...NUL, texto: 'Read · lee el archivo de ejemplo' }),
      ev('10:15', { tipo: 'COMMIT', de: 'desarrollo_cerebro', para: 'github', repo: 'codigo', producto: 'cerebro', cantidad: 2, texto: 'feat: agrega el ejemplo uno', detalle: 'feat: agrega el ejemplo uno\nfix: corrige el ejemplo dos' }),
      ev('10:12', { tipo: 'SESION_MSG', de: 'lider', para: 'fabrica_cerebro', para_nombre: 'Fábrica Cerebro', ...NUL, texto: 'Hola, esto es un mensaje de ejemplo.' }),
      ev('10:07', { tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', ...NUL }),
      ev('10:01', { tipo: 'CIERRE', de: 'ceo_idc', para: 'lider', ...NUL, texto: 'Título del ítem cerrado' }),
      ev('09:58', { tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', ...NUL, texto: 'Revisar el plan de ejemplo', detalle: CUERPO }),
      ev('09:40', { tipo: 'RECUPERA', de: null, para: 'produccion', repo: null, producto: 'bi', cantidad: null }),
      ev('09:30', { tipo: 'INTEGRACION', de: 'desarrollo_inv', para: 'vps', repo: null, producto: 'inversiones', cantidad: null, herramienta: 'ssh', objetivo: 'servidor-ficticio' }),
    ],
    ...cambios,
  };
}

