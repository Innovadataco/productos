/**
 * Mensajes entre sesiones listos para la foto: el enviado (`SendMessage`) y el recibido
 * (`cross-session-message`) del mismo mensaje se unen UNA sola vez, por texto normalizado y una
 * diferencia de hora de 60 s o menos. Los ids `local_...` de los mensajes no son los de las
 * transcripciones y no se cruzan. `para` es un rol o `null`; `para_nombre`, el nombre visible.
 */
import { normalizarRol } from './roles.mjs';
import { NOMBRE_ROL } from './constantes.mjs';
import { cortar, TOPE_TITULO, TOPE_TEXTO } from './texto.mjs';

const MISMO_MENSAJE_MS = 60 * 1000;
const TOPE_NOMBRE = 80;

/** Texto normalizado: NFC, sin espacios de mas y en minusculas. */
const clave = (texto) => texto.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

const primeraLinea = (texto) => texto.split('\n').find((l) => l.trim() !== '')?.trim() ?? '';

/** @returns {object} el evento interno (con `ms`) de un mensaje, con la mejor informacion de las dos puntas */
function evento({ saliente, entrante }, resolver) {
  const base = saliente ?? entrante;
  const deSaliente = saliente === undefined ? null : resolver(saliente.sesion).rol;
  const de = deSaliente ?? entrante?.de ?? null;
  const paraRol = saliente === undefined ? null : normalizarRol(saliente.para);
  const receptor = entrante === undefined ? null : resolver(entrante.sesion).rol;
  const para = paraRol ?? receptor;
  const nombre = saliente?.para ?? (receptor === null ? null : NOMBRE_ROL[receptor]) ?? null;
  const texto = saliente?.resumen ?? primeraLinea(base.texto);
  return {
    tipo: 'SESION_MSG', ms: base.ms, de, para, para_nombre: nombre === null ? null : cortar(nombre, TOPE_NOMBRE),
    texto: cortar(texto, TOPE_TITULO), detalle: base.texto === texto ? null : cortar(base.texto, TOPE_TEXTO),
  };
}

/**
 * @param {ReadonlyArray<object>} mensajes los guardados en el estado (con `sesion`, `entrante`, `ms`, `texto`)
 * @param {(id: string) => {rol: string|null}} resolver
 * @returns {object[]} eventos SESION_MSG internos, del mas nuevo al mas viejo
 */
export function unirEnviadoYRecibido(mensajes, resolver) {
  const salientes = mensajes.filter((m) => !m.entrante).sort((a, b) => a.ms - b.ms);
  const libres = mensajes.filter((m) => m.entrante);
  const eventos = [];
  for (const saliente of salientes) {
    const k = clave(saliente.texto);
    const i = libres.findIndex((e) => clave(e.texto) === k && Math.abs(e.ms - saliente.ms) <= MISMO_MENSAJE_MS);
    const [entrante] = i === -1 ? [undefined] : libres.splice(i, 1);
    eventos.push(evento({ saliente, entrante }, resolver));
  }
  for (const entrante of libres) eventos.push(evento({ entrante }, resolver));
  return eventos.sort((a, b) => b.ms - a.ms);
}
