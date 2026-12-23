// @ts-check
/**
 * Une el reloj, el sondeo de `monitor.json` y el pintado del Home. Todo entra por parametro (navegador real o prueba).
 * Hasta la primera lectura todo dice «cargando». Sin monitor (falla, plazo vencido o dato invalido) las cifras dicen «sin dato» y las tarjetas siguen enlazando:
 * sus href viven en el HTML y no dependen del dato. «Continuar» llega ya leido por `leerUltimo` y nunca navega.
 */
import { MS_MINUTO } from './hora.mjs';
import { crearCicloMonitor } from './monitor-ciclo.mjs';
import { resumenProyectos, cifrasDeMonitor, anuncioDeCambio, ESTADO_DATOS } from './home-modelo.mjs';
import { pintarReloj, pintarCifras, pintarProyectos, pintarContinuar, pintarCargando, pintarAnuncio } from './home-pintar.mjs';
import { pintarFranjaTokens } from './tokens-inicio.mjs';

/**
 * @typedef {object} EntornoHome
 * @property {any} doc
 * @property {(url: string, opciones: object) => Promise<any>} pedir `fetch`
 * @property {() => number} ahora reloj en ms UTC
 * @property {(fn: () => void, ms: number) => (() => void)} unaVez temporizador de una vez; devuelve su cancelacion
 * @property {(fn: () => void, ms: number) => (() => void)} cadaIntervalo temporizador repetido; devuelve su cancelacion
 * @property {() => unknown} leerUltimo ultimo tablero guardado: 'operacion', 'mapa' o null
 */

/**
 * Pinta los datos y avisa al lector de pantalla solo cuando cambia el tipo de estado (M3).
 * @param {any} doc
 * @returns {{sinDato: () => void, conMonitor: (monitor: any) => void}}
 */
function crearPintor(doc) {
  let tipo = ESTADO_DATOS.CARGANDO;
  /** @param {string} nuevo */
  const cambiar = (nuevo) => {
    const aviso = anuncioDeCambio(tipo, nuevo);
    tipo = nuevo;
    if (aviso !== '') pintarAnuncio(doc, aviso);
  };
  return {
    sinDato() { pintarCifras(doc, null); pintarProyectos(doc, null); pintarFranjaTokens(doc, null); cambiar(ESTADO_DATOS.SIN_DATO); },
    conMonitor(monitor) {
      pintarCifras(doc, cifrasDeMonitor(monitor));
      pintarProyectos(doc, resumenProyectos(monitor.proyectos));
      pintarFranjaTokens(doc, monitor.tokens);
      cambiar(ESTADO_DATOS.DATO);
    },
  };
}

/** El almacen puede estar bloqueado: un fallo se trata como «sin ultimo». @param {() => unknown} leerUltimo @returns {unknown} */
function ultimoSeguro(leerUltimo) {
  try { return leerUltimo(); } catch { return null; }
}

/**
 * @param {EntornoHome} entorno
 * @returns {{ciclo: ReturnType<typeof crearCicloMonitor>, detener: () => void}}
 */
export function iniciarHome({ doc, pedir, ahora, unaVez, cadaIntervalo, leerUltimo }) {
  const repintarReloj = () => pintarReloj(doc, ahora());
  repintarReloj();
  const cancelarReloj = cadaIntervalo(repintarReloj, MS_MINUTO);
  pintarContinuar(doc, ultimoSeguro(leerUltimo));
  pintarCargando(doc);
  const pintor = crearPintor(doc);

  const ciclo = crearCicloMonitor({
    pedir, unaVez, oculto: () => doc.hidden === true,
    alMonitor: (nuevo) => pintor.conMonitor(nuevo),
    alError: () => pintor.sinDato(),
    alPausa: () => {},
  });
  doc.addEventListener('visibilitychange', () => ciclo.visibilidad());
  ciclo.iniciar();
  return { ciclo, detener: () => { cancelarReloj(); ciclo.detener(); } };
}
