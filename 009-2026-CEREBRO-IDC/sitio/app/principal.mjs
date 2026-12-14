// @ts-check
/**
 * Arranque de la página: une el navegador real con el ciclo. Sin lógica propia.
 */
import { validarFoto } from '../esquema/validar.mjs';
import { iniciarCiclo } from './ciclo.mjs';
import { instalarEscape } from './pintar.mjs';

instalarEscape(document);

iniciarCiclo({
  doc: document,
  pedir: (url, opciones) => fetch(url, opciones),
  validar: validarFoto,
  ahora: () => Date.now(),
  crearFuente: (url) => new EventSource(url),
  irALogin: () => location.assign('/login'),
});
