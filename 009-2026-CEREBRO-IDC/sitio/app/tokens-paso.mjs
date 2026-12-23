// @ts-check
/**
 * Ayudas de pintado del panel de tokens: alturas y anchos por clases de paso (`pc-N`; la CSP no admite estilos en línea),
 * listas de hijos que se reutilizan (para no reiniciar animaciones) y una clase única de un grupo.
 */
import { fijarClase } from './dom.mjs';
import { clasePaso } from './tokens-clases.mjs';
import { despuesDelPrimerCuadro } from './numeros.mjs';

/** Paso pintado de cada elemento y el que se quiere (el primer pintado parte de 0 y sube en el cuadro siguiente: así la barra se anima). */
const PINTADO = new WeakMap();
const QUERIDO = new WeakMap();

/** @param {any} el @param {number} paso */
function aplicarPaso(el, paso) {
  const previo = PINTADO.get(el);
  if (previo === paso) return;
  if (previo !== undefined) el.classList.remove(clasePaso(previo));
  el.classList.add(clasePaso(paso));
  PINTADO.set(el, paso);
}

/** @param {any} el @param {number} paso 0 a 100 */
export function fijarPaso(el, paso) {
  QUERIDO.set(el, paso);
  if (PINTADO.has(el)) { aplicarPaso(el, paso); return; }
  aplicarPaso(el, 0);
  despuesDelPrimerCuadro(() => aplicarPaso(el, QUERIDO.get(el) ?? 0));
}

/** Deja `n` hijos del tipo que crea `nuevo`. @param {any} padre @param {number} n @param {() => any} nuevo */
export function ajustar(padre, n, nuevo) {
  while (padre.childElementCount < n) padre.appendChild(nuevo());
  while (padre.childElementCount > n) padre.removeChild(padre.lastElementChild);
}

/**
 * Deja puesta solo `clase` de un grupo (o ninguna con null).
 * @param {any} el @param {readonly string[]} grupo @param {string | null} clase
 */
export function claseUnica(el, grupo, clase) {
  for (const g of grupo) if (g !== clase) fijarClase(el, g, false);
  if (clase !== null) fijarClase(el, clase, true);
}
