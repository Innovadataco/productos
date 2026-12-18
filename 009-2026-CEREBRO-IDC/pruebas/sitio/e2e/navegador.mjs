// @ts-check
/**
 * Ayudas del e2e: carga `playwright-core` desde la carpeta que indica `PLAYWRIGHT_CORE`
 * (fuera del repo) y falla alto si falta. Nunca salta pruebas.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';

/** Reloj fijo de las pruebas: 17-12-2026 10:22:00 en Bogotá (UTC-5). */
export const AHORA_MS = Date.UTC(2026, 11, 17, 15, 22, 0);
/** Espera máxima de la página para salir de «cargando». */
const ESPERA_REPOSO_MS = 4000;

/**
 * URL de una ruta del mismo servidor; rechaza lo que no sea una ruta absoluta de ese origen.
 * @param {{url: string}} servidor
 * @param {string} ruta
 */
function urlDe(servidor, ruta) {
  if (typeof ruta !== 'string' || !/^\/(?![/\\])/.test(ruta)) throw new Error('ruta: se espera una ruta absoluta del mismo servidor');
  return `${servidor.url}${ruta}`;
}

/** @returns {any} el módulo `playwright-core` */
export function cargarPlaywright() {
  const dir = process.env.PLAYWRIGHT_CORE;
  if (!dir) throw new Error('Falta PLAYWRIGHT_CORE: carpeta con node_modules/playwright-core (herramienta del e2e, fuera del repo)');
  return createRequire(join(dir, 'x.js'))('playwright-core');
}

/** @returns {Promise<any>} Chromium headless */
export async function abrirNavegador() {
  return cargarPlaywright().chromium.launch();
}

/**
 * Página nueva con reloj fijo, registro de peticiones, de violaciones de CSP y de consola.
 * Devuelve, entre otras cosas, `ir(ruta = '/')`: navega a esa ruta del servidor.
 * @param {any} navegador
 * @param {{url: string}} servidor
 * @param {{ancho?: number, alto?: number, reducido?: boolean, ahoraMs?: number, sinJs?: boolean, escala?: number, sinCsp?: boolean, tactil?: boolean}} [o]
 */
export async function abrirPagina(navegador, servidor, { ancho = 1280, alto = 800, reducido = false, ahoraMs = AHORA_MS, sinJs = false, escala = 1, sinCsp = false, tactil = false } = {}) {
  const contexto = await navegador.newContext({
    viewport: { width: ancho, height: alto },
    deviceScaleFactor: escala,
    bypassCSP: sinCsp,
    hasTouch: tactil,
    reducedMotion: reducido ? 'reduce' : 'no-preference',
    javaScriptEnabled: !sinJs,
  });
  const page = await contexto.newPage();
  /** @type {string[]} */ const peticiones = [];
  /** @type {string[]} */ const consola = [];
  page.on('request', (/** @type {any} */ r) => peticiones.push(r.url()));
  page.on('console', (/** @type {any} */ m) => consola.push(`${m.type()}: ${m.text()}`));
  if (sinJs) return { page, contexto, peticiones, consola, servidor, ir: (ruta = '/') => page.goto(urlDe(servidor, ruta), { waitUntil: 'load' }) };
  await page.addInitScript(() => {
    /** @type {any} */ (window).__violaciones = [];
    document.addEventListener('securitypolicyviolation', (e) => /** @type {any} */ (window).__violaciones.push(e.violatedDirective));
  });
  await page.clock.install({ time: ahoraMs - 1000 });
  await page.clock.pauseAt(ahoraMs);
  return { page, contexto, peticiones, consola, servidor, ir: (ruta = '/') => page.goto(urlDe(servidor, ruta), { waitUntil: 'load' }) };
}

/**
 * Espera a que la página salga de «cargando»; devuelve si lo logró (no lanza: la prueba afirma después).
 * @param {any} page
 */
export async function reposo(page) {
  try {
    await page.waitForFunction(() => !document.body.classList.contains('estado-cargando'), null, { timeout: ESPERA_REPOSO_MS });
    return true;
  } catch {
    return false;
  }
}

/**
 * Texto de un elemento, o null si no existe.
 * @param {any} page
 * @param {string} selector
 * @returns {Promise<string | null>}
 */
export const texto = (page, selector) => page.evaluate((/** @type {string} */ s) => document.querySelector(s)?.textContent ?? null, selector);

/**
 * Propiedad calculada de un elemento, o null si no existe.
 * @param {any} page
 * @param {string} selector
 * @param {string} propiedad
 * @returns {Promise<string | null>}
 */
export const estilo = (page, selector, propiedad) => page.evaluate(
  ([s, p]) => { const e = document.querySelector(s); return e ? getComputedStyle(e).getPropertyValue(p) : null; },
  [selector, propiedad],
);

/**
 * Clases del body.
 * @param {any} page
 * @returns {Promise<string[]>}
 */
export const clasesBody = (page) => page.evaluate(() => [...document.body.classList]);

/**
 * Proveedor de `/foto.json` controlado por la prueba.
 * @param {string} cuerpoInicial
 */
export function crearProveedor(cuerpoInicial) {
  const ctl = {
    estado: 200,
    cuerpo: cuerpoInicial,
    /** @type {Promise<void> | null} */ compuerta: null,
    lecturas: 0,
    proveedor: async () => {
      ctl.lecturas += 1;
      if (ctl.compuerta) await ctl.compuerta;
      return { estado: ctl.estado, cuerpo: ctl.cuerpo };
    },
  };
  return ctl;
}

/**
 * Espera (en el navegador, con tope) a que se cumpla una condición del DOM.
 * @param {any} page
 * @param {() => boolean} condicion
 * @param {number} [topeMs]
 */
export const hastaDom = (page, condicion, topeMs = ESPERA_REPOSO_MS) => page.waitForFunction(condicion, null, { timeout: topeMs });
