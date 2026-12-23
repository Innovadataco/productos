// @ts-check
/**
 * Apoyo de los e2e de los tableros (Home, barra de tableros y capturas): servidor de prueba con el Home como indice,
 * fixtures inventados, horas de Bogota y medidas del navegador. Nada de red externa; todo en 127.0.0.1.
 */
import { readFileSync } from 'node:fs';
import { iniciarServidor } from '../servidor.mjs';
import { abrirPagina, crearProveedor } from './navegador.mjs';
import { peticionesEsperadas } from './peticiones-esperadas.mjs';

export const MS = 10 ** 3;
export const MIN_MS = 60 * MS;
/** Espera maxima de una condicion de la pagina. */
export const ESPERA_MS = 4 * MS;
/** Tiempo real que se deja pasar para que termine una lectura que ya salio (el reloj de la pagina esta detenido). */
export const ASENTAR_MS = 150;
/** Ancho del apaisado de la orden (cuatro veces 256). */
export const ANCHO_APAISADO = 4 * 256;
export const ALTO_APAISADO = 600;
export const ANCHO_VERTICAL = 390;
export const ALTO_VERTICAL = 844;

export const SITIO = new URL('../../../sitio', import.meta.url).pathname;
export const MONITOR = readFileSync(new URL('../fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
export const FOTO = readFileSync(new URL('../foto-pagina.ficticio.json', import.meta.url), 'utf8');

/** Lo que el Home pide al cargar: su documento (`/`), hojas y modulos derivados del HTML, y las dos lecturas. */
export const PETICIONES_DEL_HOME = Object.freeze(peticionesEsperadas(SITIO, 'home.html', { documento: '/', fijas: ['/monitor.json', '/foto.json'] }));
/** Lo que pide el Mapa: igual, con su documento y las dos lecturas. */
export const PETICIONES_DEL_MAPA = Object.freeze(peticionesEsperadas(SITIO, 'monitor.html', { documento: '/monitor.html', fijas: ['/monitor.json', '/foto.json'] }));

/**
 * @param {string} hhmm hora de Bogota del 17-12-2026, `HH:MM`
 * @param {number} [segundos]
 * @returns {number} instante en ms UTC
 */
export function bogota(hhmm, segundos = 0) {
  return Date.parse(`2026-12-17T${hhmm}:${String(segundos).padStart(2, '0')}-05:00`);
}

/** @param {(o: any) => void} mutar @param {string} [base] @returns {string} el JSON de `base` con el cambio hecho */
export function jsonCon(mutar, base = MONITOR) {
  const o = JSON.parse(base);
  mutar(o);
  return JSON.stringify(o);
}

/** Siembra el ultimo tablero en el almacenamiento local antes de que cargue la pagina (una sola vez por pestana). @param {any} page @param {string} valor */
export function sembrarUltimo(page, valor) {
  return page.addInitScript((/** @type {string} */ v) => {
    if (sessionStorage.getItem('sembrado') === null) { sessionStorage.setItem('sembrado', 'si'); localStorage.setItem('cerebro.ultimo', v); }
  }, valor);
}

/**
 * Abre un servidor de prueba (con `home.html` como indice, igual que el real) y una pagina; corre `fn` y cierra todo.
 * `fn` recibe `{page, ir, peticiones, consola, errores, servidor, ctlMonitor, ctlFoto, contexto}`.
 * @param {any} navegador
 * @param {{monitor?: string, foto?: string, estadoMonitor?: number, estadoFoto?: number, antes?: (page: any) => Promise<void>, ancho?: number, alto?: number, ahoraMs?: number, reducido?: boolean, sinJs?: boolean, tactil?: boolean, escala?: number}} o
 * @param {(c: any) => Promise<any>} fn
 * @returns {Promise<any>} lo que devuelva `fn`
 */
export async function conTableros(navegador, { monitor = MONITOR, foto = FOTO, estadoMonitor = 200, estadoFoto = 200, antes, reducido = true, ...vista }, fn) {
  const ctlMonitor = crearProveedor(monitor);
  ctlMonitor.estado = estadoMonitor;
  const ctlFoto = crearProveedor(foto);
  ctlFoto.estado = estadoFoto;
  const servidor = await iniciarServidor({ indice: 'home.html', monitor: ctlMonitor.proveedor, foto: ctlFoto.proveedor });
  // Movimiento reducido por omisión: las cifras cuentan con `requestAnimationFrame` y el reloj de la página está detenido,
  // así que sin la preferencia se quedarían en «cargando». La cuenta animada se prueba aparte (rediseno.e2e.mjs).
  const p = await abrirPagina(navegador, servidor, { ...vista, reducido });
  /** @type {string[]} */ const errores = [];
  p.page.on('pageerror', (/** @type {Error} */ e) => errores.push(e.message));
  try {
    if (antes) await antes(p.page);
    return await fn({ ...p, errores, ctlMonitor, ctlFoto });
  } finally {
    await p.contexto.close();
    await servidor.cerrar();
  }
}

/**
 * Rutas distintas que pidio la pagina, ordenadas y sin el origen.
 * @param {string[]} peticiones
 * @param {{url: string}} servidor
 * @returns {string[]}
 */
export function rutasPedidas(peticiones, servidor) {
  return [...new Set(peticiones.map((u) => u.replace(servidor.url, '')))].sort();
}

/** Espera a que el Home termine de pintar el monitor (la cifra deja de ser «sin dato») y la barra haya pintado su estado. @param {any} page */
export function hastaHomeListo(page) {
  return page.waitForFunction(
    () => {
      const cifra = document.querySelector('#home-c-decide')?.textContent ?? '';
      return cifra !== '' && cifra !== 'sin dato' && (document.querySelector('#bn-vivo')?.textContent ?? '') !== '';
    },
    null,
    { timeout: ESPERA_MS },
  );
}

/** Espera a que la barra haya pintado su estado. @param {any} page */
export function hastaBarraLista(page) {
  return page.waitForFunction(() => (document.querySelector('#bn-vivo')?.textContent ?? '') !== '', null, { timeout: ESPERA_MS });
}

/** Deja pasar tiempo real para que una lectura ya lanzada termine de pintarse. */
export const asentar = () => new Promise((ok) => { setTimeout(ok, ASENTAR_MS); });

/**
 * Medidas de desborde y de desplazamiento de la pagina.
 * @param {any} page
 * @returns {Promise<{ancho: number, anchoUtil: number, alto: number, altoTotal: number, desbordeX: number, desbordeY: number}>}
 */
export function medirPagina(page) {
  return page.evaluate(() => {
    const raiz = document.documentElement;
    return {
      ancho: window.innerWidth, anchoUtil: raiz.clientWidth, alto: window.innerHeight, altoTotal: raiz.scrollHeight,
      desbordeX: raiz.scrollWidth - raiz.clientWidth, desbordeY: raiz.scrollHeight - window.innerHeight,
    };
  });
}
