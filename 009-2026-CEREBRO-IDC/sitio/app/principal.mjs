// @ts-check
/**
 * Arranque de la página: une el navegador real con el ciclo. Sin lógica propia.
 */
import { validarFoto } from '../esquema/validar.mjs';
import { iniciarCiclo } from './ciclo.mjs';
import { instalarEscape } from './pintar.mjs';
import { instalarPanel } from './panel.mjs';
import { reajustarGrafo } from './grafo-pintar.mjs';
import { instalarPlegables } from './plegable.mjs';
import { iniciarTokens } from './tokens-app.mjs';

instalarEscape(document);
instalarPanel(document);
instalarPlegables(document);

iniciarCiclo({
  doc: document,
  pedir: (url, opciones) => fetch(url, opciones),
  validar: validarFoto,
  ahora: () => Date.now(),
  crearFuente: (url) => new EventSource(url),
  irALogin: () => location.assign('/login'),
});

// El panel de tokens lee monitor.json con el mismo ciclo del Mapa vivo y del Inicio (cada 5 s, con plazo y sin pedir con la pestaña oculta).
iniciarTokens({
  doc: document,
  pedir: (url, opciones) => fetch(url, opciones),
  unaVez: (fn, ms) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); },
});

/** El texto de las cajas se recorta con la medida real: se repite al cambiar el ancho y al llegar las fuentes. */
const reajustar = () => reajustarGrafo(document);
globalThis.addEventListener('resize', reajustar);
document.fonts?.ready.then(reajustar);
const grafo = document.getElementById('grafo');
if (grafo !== null && typeof ResizeObserver === 'function') new ResizeObserver(reajustar).observe(grafo);
