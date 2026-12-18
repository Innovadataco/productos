// @ts-check
/** Arranque del Mapa vivo: el navegador real con el ciclo. Sin lógica propia. */
import { iniciarMonitor } from './monitor-app.mjs';

iniciarMonitor({
  doc: document,
  pedir: (url, opciones) => fetch(url, opciones),
  unaVez: (fn, ms) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); },
});
