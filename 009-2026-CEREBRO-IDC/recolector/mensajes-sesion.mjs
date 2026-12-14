/**
 * Mensajes entre sesiones listos para la foto: el enviado (`SendMessage`) y el recibido
 * (`cross-session-message`) del mismo mensaje se unen UNA sola vez, por texto normalizado y una
 * diferencia de hora de 60 s o menos. Los ids `local_...` de los mensajes no son los de las
 * transcripciones y no se cruzan. `para` es un rol o `null`; `para_nombre`, el nombre visible.
 */
import { normalizarRol } from './roles.mjs';
import { NOMBRE_ROL } from './constantes.mjs';
import { cortar, TOPE_TITULO, TOPE_TEXTO } from './texto.mjs';
import { enmascararTexto } from './direcciones.mjs';

const MISMO_MENSAJE_MS = 60 * 1000;
const TOPE_NOMBRE = 80;

/** Texto normalizado: NFC, sin espacios de mas y en minusculas. */
const clave = (texto) => texto.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

const primeraLinea = (texto) => texto.split('\n').find((l) => l.trim() !== '')?.trim() ?? '';

/**
 * Rol de quien envio un recibido: primero el de su sesion de origen (linea ROL o rol deducido) y, si no hay,
 * el del `from-name`. Limite: el `from-session` de un mensaje es un id `local_...` que no es el de las
 * transcripciones, asi que casi nunca tiene linea ROL; en la practica decide el nombre.
 * @returns {string|null}
 */
function rolDeOrigen(entrante, resolver) {
  const porSesion = entrante.deSesion == null ? null : resolver(entrante.deSesion).rol;
  return porSesion ?? entrante.de ?? null;
}

const AMBIGUA = Symbol('ambigua');

/**
 * Tabla direccion -> rol, armada SOLO con los recibidos (`from=` ya validado como `deDireccion`). Una
 * direccion vista con dos roles distintos queda ambigua y no resuelve. No se guarda en ninguna parte.
 * @returns {(direccion: string|null|undefined) => string|null}
 */
function tablaDirecciones(mensajes, resolver) {
  const tabla = new Map();
  for (const m of mensajes) {
    if (!m.entrante || typeof m.deDireccion !== 'string') continue;
    const rol = rolDeOrigen(m, resolver);
    if (rol === null) continue;
    const previo = tabla.get(m.deDireccion);
    tabla.set(m.deDireccion, previo === undefined || previo === rol ? rol : AMBIGUA);
  }
  return (direccion) => {
    const rol = typeof direccion === 'string' ? tabla.get(direccion) : undefined;
    return rol === undefined || rol === AMBIGUA ? null : rol;
  };
}

/** @returns {object} el evento interno (con `ms`) de un mensaje, con la mejor informacion de las dos puntas */
function evento({ saliente, entrante }, resolver, rolDeDireccion) {
  const base = saliente ?? entrante;
  const deSaliente = saliente === undefined ? null : resolver(saliente.sesion).rol;
  const de = deSaliente ?? (entrante === undefined ? null : rolDeOrigen(entrante, resolver));
  const paraRol = saliente === undefined ? null : paraDeSaliente(saliente, rolDeDireccion);
  const receptor = entrante === undefined ? null : resolver(entrante.sesion).rol;
  const para = paraRol ?? receptor;
  // El nombre visible es el que se escribio o el del rol; una direccion no se escribe nunca.
  const nombre = para === null ? (saliente?.para ?? null) : NOMBRE_ROL[para];
  const texto = saliente?.resumen ?? primeraLinea(base.texto);
  return {
    tipo: 'SESION_MSG', ms: base.ms, de, para, para_nombre: nombre === null ? null : cortar(nombre, TOPE_NOMBRE),
    texto: cortar(enmascararTexto(texto), TOPE_TITULO), detalle: base.texto === texto ? null : cortar(enmascararTexto(base.texto), TOPE_TEXTO),
  };
}

/** @returns {string|null} el rol del destinatario de un saliente: por su nombre o, si es una direccion, por la tabla */
const paraDeSaliente = (saliente, rolDeDireccion) => normalizarRol(saliente.para) ?? rolDeDireccion(saliente.paraDireccion);

/**
 * La entrante libre que corresponde a un saliente: mismo texto, 60 s o menos, y si los dos lados traen el
 * destinatario, que coincida; entre las que cumplen, la de menor diferencia de hora.
 * @returns {number} su indice en `libres`, o -1
 */
function mejorEntrante(libres, saliente, k, resolver, rolDeDireccion) {
  const paraRol = paraDeSaliente(saliente, rolDeDireccion);
  let mejor = -1;
  let mejorDif = Infinity;
  libres.forEach((e, i) => {
    const dif = Math.abs(e.ms - saliente.ms);
    if (clave(e.texto) !== k || dif > MISMO_MENSAJE_MS || dif >= mejorDif) return;
    const receptor = resolver(e.sesion).rol;
    if (paraRol !== null && receptor !== null && receptor !== paraRol) return;
    mejor = i;
    mejorDif = dif;
  });
  return mejor;
}

/**
 * @param {ReadonlyArray<object>} mensajes los guardados en el estado (con `sesion`, `entrante`, `ms`, `texto`)
 * @param {(id: string) => {rol: string|null}} resolver
 * @returns {object[]} eventos SESION_MSG internos, del mas nuevo al mas viejo
 */
export function unirEnviadoYRecibido(mensajes, resolver) {
  const salientes = mensajes.filter((m) => !m.entrante).sort((a, b) => a.ms - b.ms);
  const libres = mensajes.filter((m) => m.entrante);
  const rolDeDireccion = tablaDirecciones(mensajes, resolver);
  const eventos = [];
  for (const saliente of salientes) {
    const k = clave(saliente.texto);
    const i = mejorEntrante(libres, saliente, k, resolver, rolDeDireccion);
    const [entrante] = i === -1 ? [undefined] : libres.splice(i, 1);
    eventos.push(evento({ saliente, entrante }, resolver, rolDeDireccion));
  }
  for (const entrante of libres) eventos.push(evento({ entrante }, resolver, rolDeDireccion));
  return eventos.sort((a, b) => b.ms - a.ms);
}
