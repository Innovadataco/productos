// @ts-check
/** Arranque del Home: el navegador real con el ciclo. Sin logica propia. */
import { iniciarHome } from './home-app.mjs';
import { leerUltimo } from './ultimo-tablero.mjs';

iniciarHome({
  doc: document,
  pedir: (url, opciones) => fetch(url, opciones),
  ahora: () => Date.now(),
  unaVez: (fn, ms) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); },
  cadaIntervalo: (fn, ms) => { const id = setInterval(fn, ms); return () => clearInterval(id); },
  leerUltimo: () => leerUltimo(),
});
