// @ts-check
/**
 * Une el sondeo, el pintado y el panel lateral del Mapa vivo. Todo entra por parámetro (navegador real o prueba).
 */
import { elemento } from './dom.mjs';
import { crearCicloMonitor } from './monitor-ciclo.mjs';
import { cambios, MOTIVO_ESQUEMA_DISTINTO } from './monitor-modelo.mjs';
import { MONITOR_VERSION } from '../esquema/monitor-esquema.mjs';
import { pintarMonitor, pintarAviso, pintarPausa, pintarPie } from './monitor-pintar.mjs';
import { pintarLateral } from './monitor-lateral.mjs';
import { abrirLateral, cerrarLateral, lateralAbierto } from './monitor-panel.mjs';
import { escribir } from './monitor-dom.mjs';

export const AVISO_LECTURA = 'No se pudo leer el monitor. Se conserva lo último y se reintenta cada 5 s.';
/** El `monitor.json` leído es de otro esquema (p. ej. el anterior): no se pinta nada suyo y la página se recupera sola con el siguiente que sea del vigente. */
export const AVISO_ESQUEMA = `Esquema distinto: el monitor leído no es del esquema que esta página entiende (${MONITOR_VERSION}). No se pintan sus datos; se reintenta cada 5 s y se recupera sola.`;

/**
 * @typedef {object} EntornoMonitor
 * @property {any} doc
 * @property {(url: string, opciones: object) => Promise<any>} pedir
 * @property {(fn: () => void, ms: number) => (() => void)} unaVez
 */

/**
 * @param {EntornoMonitor} entorno
 * @returns {{ciclo: ReturnType<typeof crearCicloMonitor>}}
 */
export function iniciarMonitor({ doc, pedir, unaVez }) {
  /** @type {string | null} */ let filtro = null;
  /** @type {ReturnType<typeof crearCicloMonitor> | null} */ let ciclo = null;

  /** Repinta con lo último leído (sin pedir nada). Un filtro cuyo proyecto ya no viene se limpia. */
  function repintar(/** @type {any} */ previo = null) {
    const ultimo = ciclo?.ultimo() ?? null;
    if (ultimo === null) return '';
    if (filtro !== null && !ultimo.proyectos.some((/** @type {any} */ p) => p.id === filtro)) filtro = null;
    const aviso = pintarMonitor(doc, ultimo, { filtro, pausada: ciclo?.pausada() === true, cambios: cambios(previo, ultimo), programar: unaVez });
    pintarLateral(doc, ultimo, filtro);
    return aviso;
  }

  ciclo = crearCicloMonitor({
    pedir, unaVez, oculto: () => doc.hidden === true,
    alMonitor: (_nuevo, previo) => {
      const aviso = repintar(previo);
      pintarAviso(doc, null);
      if (aviso !== '') escribir(elemento(doc, 'mv-vivo'), aviso);
    },
    alError: (motivo) => pintarAviso(doc, motivo === MOTIVO_ESQUEMA_DISTINTO ? AVISO_ESQUEMA : AVISO_LECTURA),
    alPausa: (p) => { pintarPausa(doc, p); const u = ciclo?.ultimo() ?? null; if (u !== null) pintarPie(doc, u, p); },
  });
  const sondeo = ciclo;

  /** @param {string | null} id */
  const elegir = (id) => { filtro = id === '' ? null : id; repintar(); };
  const cerrar = () => { if (cerrarLateral(doc)) elegir(null); };

  elemento(doc, 'mv-menu').addEventListener('click', () => { if (lateralAbierto(doc)) cerrar(); else { repintar(); abrirLateral(doc, elemento(doc, 'mv-menu')); } });
  elemento(doc, 'mv-cerrar').addEventListener('click', cerrar);
  elemento(doc, 'mv-pausa').addEventListener('click', () => { if (sondeo.pausada()) sondeo.reanudar(); else sondeo.pausar(); });
  elemento(doc, 'mv-filtro').addEventListener('change', (/** @type {any} */ e) => elegir(e.target.value));
  doc.addEventListener('keydown', (/** @type {any} */ e) => { if (e.key === 'Escape') cerrar(); });
  doc.addEventListener('visibilitychange', () => sondeo.visibilidad());
  for (const id of ['mv-filas', 'mv-bandas']) {
    elemento(doc, id).addEventListener('click', (/** @type {any} */ e) => {
      const boton = e.target?.closest?.('button[data-id]');
      if (boton === null || boton === undefined) return;
      elegir(boton.getAttribute('data-id'));
      abrirLateral(doc, boton);
    });
  }
  sondeo.iniciar();
  return { ciclo: sondeo };
}
