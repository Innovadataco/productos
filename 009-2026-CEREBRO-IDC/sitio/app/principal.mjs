// @ts-check
/**
 * Arranque de la página: une el navegador real con el ciclo. Sin lógica propia.
 */
import { validarFoto } from '../esquema/validar.mjs';
import { iniciarCiclo } from './ciclo.mjs';

iniciarCiclo({
  doc: document,
  pedir: (url, opciones) => fetch(url, opciones),
  validar: validarFoto,
  ahora: () => Date.now(),
  irALogin: () => location.assign('/login'),
});
