// @ts-check
/**
 * Une el sondeo de `monitor.json` (el mismo ciclo del Mapa vivo y del Inicio) con el panel de tokens de Control de operación.
 * La curva de «Ahora» se arma aquí con las lecturas sucesivas: en memoria de la pestaña, tope de 60 puntos, sin guardar nada.
 * Si el monitor no se lee, el panel dice «sin dato»; hasta la primera lectura dice «cargando».
 */
import { crearCicloMonitor } from './monitor-ciclo.mjs';
import { modeloPanel, agregarLectura, valorAhora, SERIE_VACIA } from './tokens-modelo.mjs';
import { pintarPanel, pintarCargando } from './tokens-pintar.mjs';
import { crearPanelRol } from './tokens-rol-control.mjs';
import { crearMarcaFlujo } from './tokens-rol-marca.mjs';
import { crearAlertasFlujo } from './tokens-rol-flujo.mjs';

/**
 * @typedef {object} EntornoTokens
 * @property {any} doc
 * @property {(url: string, opciones: object) => Promise<any>} pedir `fetch`
 * @property {(fn: () => void, ms: number) => (() => void)} unaVez temporizador de una vez; devuelve su cancelación
 */

/**
 * @param {EntornoTokens} entorno
 * @returns {{ciclo: ReturnType<typeof crearCicloMonitor>, detener: () => void}}
 */
export function iniciarTokens({ doc, pedir, unaVez }) {
  let serie = SERIE_VACIA;
  pintarCargando(doc);
  const panelRol = crearPanelRol(doc);
  const marcaFlujo = crearMarcaFlujo(doc);
  const alertasFlujo = crearAlertasFlujo(doc);
  const ciclo = crearCicloMonitor({
    pedir, unaVez, oculto: () => doc.hidden === true,
    alMonitor: (nuevo) => {
      serie = agregarLectura(serie, nuevo.generado, valorAhora(nuevo.tokens));
      pintarPanel(doc, modeloPanel(nuevo.tokens, nuevo.generado), nuevo.tokens, serie.valores);
      panelRol.actualizar(nuevo.tokens, nuevo.generado);
      marcaFlujo.actualizar(nuevo.eventos);
      alertasFlujo.actualizar(nuevo.tokens && !nuevo.tokens.calculando ? nuevo.tokens.porRol : null);
    },
    alError: () => { pintarPanel(doc, modeloPanel(null, ''), null, serie.valores); panelRol.sinDato(); alertasFlujo.actualizar(null); },
    alPausa: () => {},
  });
  doc.addEventListener('visibilitychange', () => ciclo.visibilidad());
  ciclo.iniciar();
  return { ciclo, detener: () => ciclo.detener() };
}
