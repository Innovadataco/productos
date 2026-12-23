// @ts-check
/**
 * Control del panel «Por rol»: guarda lo que elige quien lee (rango, modo y columna señalada) y repinta con cada lectura de `monitor.json`.
 * El estado es de la pestaña, en memoria: nada se guarda. Un repintado con los mismos datos no toca el DOM (firma del modelo).
 * Sin `por_rol` el panel dice «sin dato» (o «calculando…»), sin tumbar el resto del panel de tokens.
 */
import { elemento } from './dom.mjs';
import { aBogota } from './monitor-modelo.mjs';
import { SIN_DATO, CARGANDO } from './tokens-formato.mjs';
import { CALCULANDO } from './tokens-modelo.mjs';
import { RANGOS, MODOS, modeloRol } from './tokens-rol-modelo.mjs';
import { pintarRol, pintarSinDato } from './tokens-rol-pintar.mjs';
import { instalarGrafica, marcarActiva, pintarDesglose } from './tokens-rol-grafica.mjs';

const RANGO_INICIAL = 'd7';
const MODO_INICIAL = 'todo';
const FLECHAS = Object.freeze({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 });

/** La hora de Bogotá (0 a 23) de `generado`, o -1 si no se puede leer. @param {unknown} generado */
function horaDe(generado) {
  const b = aBogota(generado);
  return b === null ? -1 : Number(b.hora.slice(0, 2));
}

/**
 * Engancha un grupo de botones tipo radio: clic y flechas.
 * @param {any} doc @param {readonly string[]} ids @param {(i: number) => void} elegir
 */
function instalarRadios(doc, ids, elegir) {
  ids.forEach((id, i) => {
    const b = elemento(doc, id);
    b.addEventListener('click', () => elegir(i));
    b.addEventListener('keydown', (/** @type {any} */ e) => {
      const d = /** @type {Record<string, number>} */ (FLECHAS)[e?.key];
      if (d === undefined) return;
      e.preventDefault?.();
      const n = (i + d + ids.length) % ids.length;
      elemento(doc, ids[n]).focus?.();
      elegir(n);
    });
  });
}

/** @param {any} doc */
export function crearPanelRol(doc) {
  let rango = RANGO_INICIAL;
  let modo = MODO_INICIAL;
  /** @type {number | null} */ let activa = null;
  /** @type {{porRol: any, hoy: string, hora: number} | null} */ let entrada = null;
  /** @type {ReturnType<typeof modeloRol> | null} */ let modelo = null;
  let firma = '';

  const mostrar = () => {
    marcarActiva(doc, activa);
    pintarDesglose(doc, activa === null || modelo === null ? null : (modelo.columnas[activa]?.desglose ?? null));
  };
  const ganchos = { columna: (/** @type {number} */ i) => { activa = i; mostrar(); }, fuera: () => { activa = null; mostrar(); } };

  const repintar = () => {
    if (entrada === null) return;
    modelo = modeloRol(entrada.porRol, { hoy: entrada.hoy, hora: entrada.hora, rango, modo });
    const nueva = JSON.stringify(modelo);
    if (nueva !== firma) { firma = nueva; pintarRol(doc, modelo, ganchos); }
    mostrar();
  };
  /** @param {string} texto */
  const sinDato = (texto) => { entrada = null; modelo = null; firma = ''; activa = null; pintarSinDato(doc, texto); };

  instalarRadios(doc, RANGOS.map((r) => `rr-r-${r.id}`), (i) => { rango = RANGOS[i].id; activa = null; repintar(); });
  instalarRadios(doc, MODOS.map((m) => `rr-m-${m}`), (i) => { modo = MODOS[i]; repintar(); });
  instalarGrafica(doc, ganchos, (d) => {
    const n = modelo?.columnas.length ?? 0;
    if (n === 0) return;
    const sigue = typeof d === 'number' ? (activa === null ? (d > 0 ? 0 : n - 1) : Math.min(n - 1, Math.max(0, activa + d))) : (d === 'inicio' ? 0 : n - 1);
    ganchos.columna(sigue);
  });
  sinDato(CARGANDO);

  return {
    /** @param {any} tokens `monitor.tokens` ya leído (null, `{calculando: true}` o completo) @param {unknown} generado `monitor.generado` */
    actualizar(tokens, generado) {
      if (tokens === null || typeof tokens !== 'object') { sinDato(SIN_DATO); return; }
      if (tokens.calculando === true) { sinDato(CALCULANDO); return; }
      if (tokens.porRol === null || tokens.porRol === undefined) { sinDato(SIN_DATO); return; }
      entrada = { porRol: tokens.porRol, hoy: tokens.hoy.fecha, hora: horaDe(generado) };
      repintar();
    },
    sinDato: () => sinDato(SIN_DATO),
  };
}
