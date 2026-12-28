// @ts-check
/**
 * Pinta el panel «Por rol» de Control de operación desde el modelo (`modeloRol`): selector, cifras, tipos, avisos, gráfica, filas por rol
 * y «Ahora» por rol. Solo `textContent`, clases de la lista cerrada y clases de paso `pc-N`. Sin `por_rol` (o sin lectura) el panel dice «sin dato»
 * y esconde todo lo que depende de ese dato; «Ahora», la leyenda de la fuente y la cifra parcial siguen igual.
 */
import { elemento, crear, poner, fijarClase, atributo } from './dom.mjs';
import { contar, fijarTexto } from './numeros.mjs';
import { fijarPaso, ajustar, claseUnica } from './tokens-paso.mjs';
import { formatoTokens, SIN_DATO } from './tokens-formato.mjs';
import { ROLES, TIPOS, ORDEN_BARRA } from './tokens-roles.mjs';
import { RANGOS, MODOS } from './tokens-rol-modelo.mjs';
import { pintarGrafica } from './tokens-rol-grafica.mjs';

const POSICIONES = Object.freeze(RANGOS.map((_, i) => `rr-pos-${i}`));
const TIPOS_CLASE = Object.freeze(TIPOS.map((t) => t.clase));
const CLASES_ROL = Object.freeze(ROLES.map((r) => r.clase));
const CLASES_TEXTO = Object.freeze(['rr-v', 'rr-ya', 'rr-rojo', 'rr-aviso-sin-base']);
/** Lo que se esconde cuando no hay `por_rol` (los ids con su propia lógica de aviso, `rr-alerta` y `rr-aviso`, se tratan aparte). */
const CUERPO = Object.freeze(['rr-rango', 'rr-c-hoy', 'rr-c-rng', 'rr-tipos', 'rr-desglose', 'rr-grafica', 'rr-ejes', 'rr-roles', 'rr-clave', 'rr-ley-alerta', 'rr-ahora']);
const SIN_BASE = 'sin base suficiente para alertar';

/**
 * El cuerpo vive en `#rr-cuerpo`, con un alto mínimo fijo en CSS (el del cuerpo pintado): cargando, calculando y con lectura ocupan el mismo
 * alto y la página no se mueve al llegar el dato. Solo «sin dato» (`vacio`) lo suelta: ahí no va a llegar nada que lo llene.
 * @param {any} doc @param {boolean} ver @param {boolean} [vacio]
 */
function mostrarCuerpo(doc, ver, vacio = false) {
  for (const id of CUERPO) fijarClase(elemento(doc, id), 'oculto', !ver);
  fijarClase(elemento(doc, 'rr-cuerpo'), 'rr-vacio', vacio);
}

/** Los botones de un radiogroup: el elegido con aria-checked y tabindex 0 (el resto -1). @param {any} doc @param {string[]} ids @param {number} elegido */
function marcarRadios(doc, ids, elegido) {
  ids.forEach((id, i) => {
    const b = elemento(doc, id);
    atributo(b, 'aria-checked', String(i === elegido));
    atributo(b, 'tabindex', i === elegido ? '0' : '-1');
  });
}

/** @param {any} doc @param {string} rango @param {string} modo */
export function pintarSelector(doc, rango, modo) {
  const i = RANGOS.findIndex((r) => r.id === rango);
  marcarRadios(doc, RANGOS.map((r) => `rr-r-${r.id}`), i);
  claseUnica(elemento(doc, 'rr-indicador'), POSICIONES, POSICIONES[i]);
  marcarRadios(doc, MODOS.map((m) => `rr-m-${m}`), MODOS.indexOf(modo));
}

/** @param {any} el @param {number | null} valor @param {string} texto */
function cifra(el, valor, texto) {
  if (valor === null) fijarTexto(el, texto);
  else contar(el, valor, (n) => formatoTokens(n, 'millones'));
}

/** @param {any} doc @param {any} m */
function pintarCifras(doc, m) {
  cifra(elemento(doc, 'rr-hoy'), m.cifraHoy.valor, m.cifraHoy.texto);
  poner(elemento(doc, 'rr-hoy-u'), m.cifraHoy.unidad);
  poner(elemento(doc, 'rr-rng-rot'), m.cifraRango.rotulo);
  cifra(elemento(doc, 'rr-rng'), m.cifraRango.valor, m.cifraRango.texto);
  poner(elemento(doc, 'rr-rng-u'), m.cifraRango.unidad);
}

/** La barra al 100 % y su leyenda con cifra y %. @param {any} doc @param {readonly any[]} tipos */
function pintarTipos(doc, tipos) {
  const barra = elemento(doc, 'rr-tipos-barra');
  const ley = elemento(doc, 'rr-tipos-ley');
  ajustar(barra, tipos.length, () => crear(doc, 'span', ['rr-t']));
  ORDEN_BARRA.forEach((k, i) => { claseUnica(barra.children[i], TIPOS_CLASE, tipos[k].clase); fijarPaso(barra.children[i], tipos[k].paso); });
  ajustar(ley, tipos.length, () => {
    const li = crear(doc, 'li', ['rr-tipo']);
    for (const [etiqueta, clases] of [['i', ['tk-k']], ['span', []], ['b', []], ['span', []]]) li.appendChild(crear(doc, /** @type {string} */ (etiqueta), /** @type {string[]} */ (clases)));
    return li;
  });
  tipos.forEach((t, i) => {
    const li = ley.children[i];
    fijarClase(li, 'rr-fuera', t.fuera);
    claseUnica(li.children[0], TIPOS_CLASE, t.clase);
    poner(li.children[1], t.nombre); poner(li.children[2], t.texto); poner(li.children[3], t.pct);
  });
}

/** Un aviso con su texto; sin texto va oculto. @param {any} doc @param {string} id @param {string | null} texto */
function aviso(doc, id, texto) {
  const el = elemento(doc, id);
  poner(el, texto ?? '');
  fijarClase(el, 'oculto', texto === null);
}

/** El texto de la línea numérica de una fila: [texto, clase] en orden. @param {any} f @param {{rango: {nombre: string}, modo: string}} m @returns {[string, string | null][]} */
function partesDeFila(f, m) {
  const partes = /** @type {[string, string | null][]} */ (m.rango.id === 'hoy' ? [[f.hoyTexto, 'rr-v'], [` · ${f.pct}`, null]]
    : [['hoy ', null], [f.hoyTexto, 'rr-v'], [` · ${m.rango.nombre.toLowerCase()} `, null], [f.rangoTexto, 'rr-v'], [` · ${f.pct}`, null]]);
  if (f.ahoraTexto !== null) partes.push([` · ahora ${f.ahoraTexto}/min${m.modo === 'sin' ? ' (todo)' : ''}`, 'rr-ya']);
  if (f.alarma) partes.push([' · ⚠ anormal', 'rr-rojo']);
  if (f.sinBase) partes.push([` · ${SIN_BASE}`, 'rr-aviso-sin-base']);
  return partes;
}

/** @param {any} doc */
function nuevaFila(doc) {
  const li = crear(doc, 'li', ['rr-fila']);
  const nom = crear(doc, 'span', ['rr-nom']);
  for (const c of ['rr-pulso', 'rr-pt']) nom.appendChild(crear(doc, 'span', [c]));
  nom.appendChild(crear(doc, 'span'));
  const pista = crear(doc, 'span', ['rr-pista']);
  for (const c of ['rr-r', 'rr-h']) pista.appendChild(crear(doc, 'span', [c]));
  li.appendChild(nom); li.appendChild(pista); li.appendChild(crear(doc, 'span', ['rr-num']));
  return li;
}

/** @param {any} doc @param {any} li @param {any} f @param {any} m */
function pintarFila(doc, li, f, m) {
  claseUnica(li, CLASES_ROL, f.clase);
  fijarClase(li, 'rr-alarma', f.alarma);
  const [pulso, punto, nombre] = li.children[0].children;
  fijarClase(pulso, 'oculto', f.ahoraTexto === null);
  fijarClase(punto, 'oculto', f.ahoraTexto !== null);
  poner(nombre, f.nombre);
  fijarPaso(li.children[1].children[0], f.pasoRango);
  fijarPaso(li.children[1].children[1], f.pasoHoy);
  const num = li.children[2];
  const partes = partesDeFila(f, m);
  ajustar(num, partes.length, () => crear(doc, 'span'));
  partes.forEach(([texto, clase], i) => { claseUnica(num.children[i], CLASES_TEXTO, clase); poner(num.children[i], texto); });
}

/** @param {any} doc @param {readonly any[]} filas @param {any} m */
function pintarFilas(doc, filas, m) {
  const lista = elemento(doc, 'rr-roles');
  ajustar(lista, filas.length, () => nuevaFila(doc));
  filas.forEach((f, i) => pintarFila(doc, lista.children[i], f, m));
}

/** «Ahora» por rol: los roles que consumen, cada uno con su pulso. @param {any} doc @param {readonly any[]} roles */
function pintarAhoraRoles(doc, roles) {
  const ul = elemento(doc, 'rr-ahora');
  ajustar(ul, roles.length, () => {
    const li = crear(doc, 'li', ['rr-ahora-fila']);
    li.appendChild(crear(doc, 'span', ['rr-pulso'])); li.appendChild(crear(doc, 'span')); li.appendChild(crear(doc, 'b'));
    return li;
  });
  roles.forEach((r, i) => {
    const li = ul.children[i];
    claseUnica(li, CLASES_ROL, r.clase);
    poner(li.children[1], r.nombre); poner(li.children[2], r.texto);
  });
}

/**
 * @param {any} doc
 * @param {ReturnType<typeof import('./tokens-rol-modelo.mjs').modeloRol>} m
 * @param {import('./tokens-rol-grafica.mjs').Ganchos} ganchos
 */
export function pintarRol(doc, m, ganchos) {
  mostrarCuerpo(doc, true);
  poner(elemento(doc, 'rr-sindato'), '');
  fijarClase(elemento(doc, 'rr-sindato'), 'oculto', true);
  pintarSelector(doc, m.rango.id, m.modo);
  pintarCifras(doc, m);
  pintarTipos(doc, m.tipos);
  aviso(doc, 'rr-alerta', m.alerta);
  aviso(doc, 'rr-aviso', m.aviso);
  poner(elemento(doc, 'rr-ley-alerta'), m.leyendaAlerta);
  aviso(doc, 'rr-otras', m.otrasHoy);
  pintarGrafica(doc, m, ganchos);
  pintarFilas(doc, m.filas, m);
  pintarAhoraRoles(doc, m.ahora);
}

/** Sin `por_rol`: el panel por rol dice el texto («sin dato» o «calculando…») y esconde el resto. @param {any} doc @param {string} texto */
export function pintarSinDato(doc, texto) {
  mostrarCuerpo(doc, false, texto === SIN_DATO);
  aviso(doc, 'rr-alerta', null);
  aviso(doc, 'rr-aviso', null);
  aviso(doc, 'rr-otras', null);
  const el = elemento(doc, 'rr-sindato');
  poner(el, `Por rol: ${texto}`);
  fijarClase(el, 'oculto', false);
}
