// @ts-check
/**
 * Pinta la parte común del panel «Consumo de tokens» de Control de operación: «Ahora», la leyenda parcial y la curva.
 * Todo texto va por `textContent`; las clases salen de la lista cerrada; alturas y anchos van por clases de paso (`pc-N`)
 * y la curva por atributos del SVG: nunca estilos desde el código. Los textos de la leyenda de la fuente son del HTML.
 */
import { elemento, poner, atributo, fijarClase } from './dom.mjs';
import { pintarAhora, pintarParcial } from './tokens-ahora.mjs';
import { valorAhora } from './tokens-modelo.mjs';
import { trazoChispa, DESPLAZA_PUNTA } from './tokens-modelo.mjs';
import { CARGANDO } from './tokens-formato.mjs';

/** Lo que no es una cifra («cargando», «calculando…», «sin dato») va en tipo chico y una línea, en la misma caja de alto fijo que la cifra (sin salto al llegar el número). */
const MARCADOR = 'tk-sd';

/** La curva de «Ahora»: línea, área y punta; sin dos lecturas no hay línea y sin ninguna no hay punta. @param {any} doc @param {readonly number[]} valores @param {boolean} hayDato */
function pintarChispa(doc, valores, hayDato) {
  const t = hayDato ? trazoChispa(valores) : null;
  atributo(elemento(doc, 'tk-trazo'), 'd', t?.linea ?? '');
  atributo(elemento(doc, 'tk-area'), 'd', t?.area ?? '');
  for (const id of ['tk-halo', 'tk-punta']) {
    const punto = elemento(doc, id);
    fijarClase(punto, 'oculto', t === null);
    if (t === null) continue;
    atributo(punto, 'cx', String(t.punta.x - DESPLAZA_PUNTA));
    atributo(punto, 'cy', String(t.punta.y));
  }
}

/**
 * La parte del panel que no depende de `por_rol`: «Ahora», la leyenda de cifra parcial y la curva. El resto (rango, tipos, gráfica y roles)
 * lo pinta `tokens-rol-control.mjs`.
 * @param {any} doc
 * @param {ReturnType<typeof import('./tokens-modelo.mjs').modeloPanel>} panel
 * @param {unknown} tokens `monitor.tokens` (para la cifra «Ahora»)
 * @param {readonly number[]} serie lecturas de «Ahora» de esta pestaña (en memoria)
 */
export function pintarPanel(doc, panel, tokens, serie) {
  const ahora = elemento(doc, 'tk-ahora');
  pintarAhora(ahora, tokens);
  fijarClase(ahora, MARCADOR, valorAhora(tokens) === null); // «calculando…» y «sin dato» son marcador, no cifra
  pintarParcial(elemento(doc, 'tk-parcial'), tokens);
  pintarChispa(doc, serie, panel.estado === 'dato');
}

/** Hasta la primera lectura: «cargando», sin columnas ni cifras. @param {any} doc */
export function pintarCargando(doc) {
  const ahora = elemento(doc, 'tk-ahora');
  poner(ahora, CARGANDO);
  fijarClase(ahora, MARCADOR, true);
}
