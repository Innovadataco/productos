// Punto único donde se arman las respuestas: encabezados de seguridad, no-store y Vary: Cookie siempre.
import { ESTADOS, TEXTOS, TIPO_ERROR, TIPO_EVENTOS } from './constantes.mjs';
import { cspLogin, htmlFormulario } from './formulario.mjs';

const TIPO_HTML = 'text/html; charset=utf-8';

/** Base de toda respuesta: los de `_headers`, el caché cerrado y el tipo. */
function encabezadosBase(contexto, tipo) {
  return { ...contexto.encabezados, 'Cache-Control': 'no-store', Vary: 'Cookie', 'Content-Type': tipo };
}

/** Encabezados de una respuesta con cuerpo: la base, su largo y los propios (que pisan). */
export function armarEncabezados(contexto, { tipo, largo, extra }) {
  return { ...encabezadosBase(contexto, tipo), 'Content-Length': String(largo), ...extra };
}

/** Encabezados del flujo de eventos: la misma base, sin `Content-Length` (el cuerpo no tiene fin). */
export function armarEncabezadosFlujo(contexto) {
  return encabezadosBase(contexto, TIPO_EVENTOS);
}

export function responder(res, contexto, { estado, cuerpo, tipo, extra = {}, esHead = false }) {
  res.writeHead(estado, armarEncabezados(contexto, { tipo, largo: cuerpo.length, extra }));
  res.end(esHead ? undefined : cuerpo);
}

export function responderError(res, contexto, estado, esHead, extra = {}) {
  responder(res, contexto, { estado, cuerpo: Buffer.from(TEXTOS[estado]), tipo: TIPO_ERROR, esHead, extra });
}

/** 303 sin cuerpo. */
export function redirigir(res, contexto, ubicacion, extra = {}) {
  responder(res, contexto, { estado: ESTADOS.VER_OTRO, cuerpo: Buffer.alloc(0), tipo: TIPO_ERROR, extra: { Location: ubicacion, ...extra } });
}

/** El formulario con su propia CSP y, si hay, uno de los textos fijos. */
export function responderFormulario(res, contexto, estado, mensaje = null) {
  responder(res, contexto, { estado, cuerpo: Buffer.from(htmlFormulario(mensaje)), tipo: TIPO_HTML, extra: { 'Content-Security-Policy': cspLogin() } });
}
