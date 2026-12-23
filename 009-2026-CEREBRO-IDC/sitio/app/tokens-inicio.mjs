// @ts-check
/**
 * Franja de tokens del Inicio: las tres cifras (Ahora, hoy y el mes) de `monitor.tokens`. «Ahora» se pinta con la misma
 * función que Control de operación (`pintarAhora`). Calculando, sin dato y cargando son texto (clase `hm-sd`), nunca 0.
 * Solo `textContent`; la única clase que se mueve es `hm-sd`, de la lista cerrada del Inicio.
 */
import { elemento } from './dom.mjs';
import { fijarTexto } from './numeros.mjs';
import { pintarAhora, pintarParcial } from './tokens-ahora.mjs';
import { resumenTokens, CALCULANDO } from './tokens-modelo.mjs';
import { CARGANDO, SIN_DATO } from './tokens-formato.mjs';

const ETIQUETA_MES = 'Este mes';
const TEXTOS_SIN_CIFRA = Object.freeze([CARGANDO, SIN_DATO, CALCULANDO]);

/** Escribe el texto de una cifra y la marca `hm-sd` si no es un número. @param {any} doc @param {string} id @param {string} texto */
function escribir(doc, id, texto) {
  const el = elemento(doc, id);
  fijarTexto(el, texto);
  marcar(el, texto);
}

/** @param {any} el @param {string} texto */
function marcar(el, texto) {
  const sinCifra = TEXTOS_SIN_CIFRA.includes(texto);
  if (el.classList.contains('hm-sd') !== sinCifra) el.classList.toggle('hm-sd', sinCifra);
}

/**
 * @param {any} doc
 * @param {unknown} tokens `monitor.tokens` (null = sin dato)
 */
export function pintarFranjaTokens(doc, tokens) {
  const r = resumenTokens(tokens);
  const ahora = elemento(doc, 'home-tk-ahora');
  pintarAhora(ahora, tokens);
  marcar(ahora, r.ahora);
  pintarParcial(elemento(doc, 'home-tk-parcial'), tokens);
  escribir(doc, 'home-tk-hoy', r.hoy);
  escribir(doc, 'home-tk-mes', r.mes);
  escribir(doc, 'home-tk-mes-rotulo', r.mesNombre === '' ? ETIQUETA_MES : r.mesNombre);
}

/** Hasta la primera lectura las tres cifras dicen «cargando». @param {any} doc */
export function pintarFranjaCargando(doc) {
  for (const id of ['home-tk-ahora', 'home-tk-hoy', 'home-tk-mes']) escribir(doc, id, CARGANDO);
}
