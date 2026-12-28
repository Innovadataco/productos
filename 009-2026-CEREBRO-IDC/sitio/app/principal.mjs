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
import { crearAlmacenProgramadas } from './tareas-monitor.mjs';

instalarEscape(document);
instalarPanel(document);
instalarPlegables(document);

// Las cajas de Auditoría y Parte diario salen de `programadas` de monitor.json: el ciclo del monitor las deja aquí (en memoria) y el de la foto las lee al pintar.
// Si llega un monitor distinto (o se cae) el almacén hace repintar la última foto: la caja no espera al siguiente ciclo de la foto.
/** @type {{repintar: () => void} | null} */
let ciclo = null;
const programadas = crearAlmacenProgramadas(() => ciclo?.repintar());

ciclo = iniciarCiclo({
  doc: document,
  pedir: (url, opciones) => fetch(url, opciones),
  validar: validarFoto,
  ahora: () => Date.now(),
  crearFuente: (url) => new EventSource(url),
  irALogin: () => location.assign('/login'),
  programadas: programadas.leer,
});

// El panel de tokens lee monitor.json con el mismo ciclo del Mapa vivo y del Inicio (cada 5 s, con plazo y sin pedir con la pestaña oculta).
iniciarTokens({
  doc: document,
  pedir: (url, opciones) => fetch(url, opciones),
  unaVez: (fn, ms) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); },
  alProgramadas: programadas.poner,
});

/** El texto de las cajas se recorta con la medida real: se repite al cambiar el ancho y al llegar las fuentes. */
const reajustar = () => reajustarGrafo(document);
globalThis.addEventListener('resize', reajustar);
document.fonts?.ready.then(reajustar);
const grafo = document.getElementById('grafo');
if (grafo !== null && typeof ResizeObserver === 'function') new ResizeObserver(reajustar).observe(grafo);
