/**
 * Mensajes entre sesiones listos para la foto: UN mensaje es UNA flecha. El enviado (`SendMessage`) y el
 * recibido (`cross-session-message`) se unen 1 a 1, por cuerpo normalizado (entidades HTML desescapadas, NFC,
 * espacios y minusculas), dentro de una ventana larga (la recepcion puede llegar tarde, con el receptor ocupado),
 * por cercania y, si se conocen, con el mismo rol de origen y de destino. Las recepciones repetidas (mismo
 * receptor, mismo origen, mismo cuerpo, pocos segundos) cuentan una. Lo que quede sin pareja exacta se une por
 * prefijo (el recibido empieza con el enviado y sigue tras un espacio, cuerpo de 8 o mas, 2 min): asi un aviso
 * ajeno no listado no rompe la union.
 *
 * PRIVACIDAD: el TEXTO del mensaje nunca sale ni se guarda. El evento es solo de, para, para_nombre y hora. El
 * cuerpo se usa en memoria, al leer la linea, para calcular su ficha (`fichaDeCuerpo`: huella sha256 truncada del
 * cuerpo normalizado con una CLAVE SECRETA por instalacion (HMAC-SHA256, `clave-union.mjs`) y, en los recibidos, las
 * huellas de sus prefijos que acaban en un espacio y miden 8 o mas; sin la clave no se puede adivinar un mensaje); el
 * estado guarda solo la ficha y la union compara huellas. Los ids `local_` no son los de las transcripciones: solo
 * sirven para hallar el rol de destino por el nombre que esa sesion uso al escribir, y nunca salen. `para` es un rol o `null`.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { normalizarRol } from './roles.mjs';
import { NOMBRE_ROL } from './constantes.mjs';
import { cortar } from './texto.mjs';

/** Ventana para unir un enviado con su recibido: 15 min (el mensaje espera si el receptor esta ocupado). */
export const VENTANA_UNION_MS = 15 * 60 * 1000;
/** Dos recepciones iguales del mismo receptor y origen a 10 s o menos son la misma. */
/** Sin ningun rol (origen o destino) conocido y coincidente en ambos lados, solo se une dentro de 60 s. */
export const VENTANA_UNION_SIN_ROL_MS = 60 * 1000;
export const MISMA_RECEPCION_MS = 10 * 1000;
/** Recepcion = envio + aviso ajeno no listado: se une por prefijo a 2 min o menos. */
export const VENTANA_PREFIJO_MS = 2 * 60 * 1000;
/** Un cuerpo normalizado de menos de 8 caracteres solo une por igualdad. */
export const MINIMO_PREFIJO = 8;
const TOPE_NOMBRE = 80;
const BASE_HEX = 16;
const BASE_DEC = 10;
const MAXIMO_CODIGO = 0x10ffff;
const TAB = 0x09;
const SALTO = 0x0a;
const ULTIMO_CONTROL_C0 = 0x1f;
const PRIMER_CONTROL_C1 = 0x7f;
const ULTIMO_CONTROL_C1 = 0x9f;
const PRIMER_SUSTITUTO = 0xd800;
const ULTIMO_SUSTITUTO = 0xdfff;
const PRIMER_BIDI = 0x202a;
const ULTIMO_BIDI = 0x202e;
const PRIMER_AISLADO_BIDI = 0x2066;
const ULTIMO_AISLADO_BIDI = 0x2069;
const ENTIDADES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

const entre = (c, a, b) => c >= a && c <= b;

/** Codigos que nunca se materializan: sustitutos solitarios, controles (salvo tab y salto) y controles bidi. */
const esCodigoPeligroso = (c) => entre(c, PRIMER_SUSTITUTO, ULTIMO_SUSTITUTO) || entre(c, PRIMER_BIDI, ULTIMO_BIDI)
  || entre(c, PRIMER_AISLADO_BIDI, ULTIMO_AISLADO_BIDI) || entre(c, PRIMER_CONTROL_C1, ULTIMO_CONTROL_C1)
  || (c <= ULTIMO_CONTROL_C0 && c !== TAB && c !== SALTO);

/** Desescapa las entidades HTML mas comunes en una sola pasada (un `&amp;lt;` queda `&lt;`, no `<`). */
function desescapar(texto) {
  return texto.replace(/&(?:(lt|gt|amp|quot|apos)|#([0-9]{1,7})|#x([0-9a-f]{1,6}));/gi, (todo, nombre, dec, hex) => {
    if (nombre !== undefined) return ENTIDADES[nombre.toLowerCase()];
    const codigo = dec === undefined ? Number.parseInt(hex, BASE_HEX) : Number.parseInt(dec, BASE_DEC);
    return codigo > 0 && codigo <= MAXIMO_CODIGO && !esCodigoPeligroso(codigo) ? String.fromCodePoint(codigo) : todo;
  });
}

/** Cuerpo normalizado: sin entidades, NFC, sin espacios de mas y en minusculas. */
export const claveNormal = (texto) => desescapar(texto).normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

/** Largo (hex) de las huellas: 64 bits del HMAC-SHA256. */
const LARGO_HUELLA = 16;
const ESPACIO = ' ';
/** Clave de este proceso para los mensajes que aun traen su cuerpo y no pasaron por el estado (pruebas); la real viene del estado. */
export const CLAVE_EFIMERA = randomBytes(32).toString('hex');

/** @returns {string} la huella (HMAC-SHA256 truncado) de un cuerpo ya normalizado: sin la clave no se puede volver al texto ni comprobar una frase */
const huellaDe = (clave, normal) => createHmac('sha256', Buffer.from(clave, 'hex')).update(normal).digest('hex').slice(0, LARGO_HUELLA);

/** @returns {string[]} las huellas de cada prefijo del cuerpo normalizado que acaba antes de un espacio y mide `MINIMO_PREFIJO` o mas */
function huellasDePrefijos(clave, normal) {
  const huellas = [];
  for (let i = normal.indexOf(ESPACIO); i !== -1; i = normal.indexOf(ESPACIO, i + 1)) {
    if (i >= MINIMO_PREFIJO) huellas.push(huellaDe(clave, normal.slice(0, i)));
  }
  return huellas;
}

/**
 * La ficha de union de un cuerpo: lo unico que se guarda de el (ni el texto ni su largo).
 * @param {string} cuerpo
 * @param {{entrante?: boolean, normalizar?: (texto: string) => string, clave?: string}} [opciones] `clave`: hex de 64; solo los recibidos llevan huellas de prefijos
 * @returns {{clave: string, prefijos?: string[]}}
 */
export function fichaDeCuerpo(cuerpo, { entrante = false, normalizar = claveNormal, clave = CLAVE_EFIMERA } = {}) {
  const normal = normalizar(cuerpo);
  const ficha = { clave: huellaDe(clave, normal) };
  return entrante ? { ...ficha, prefijos: huellasDePrefijos(clave, normal) } : ficha;
}

/**
 * Rol de quien envio un recibido: primero el de su sesion de origen (linea ROL o rol deducido) y, si no hay,
 * el del `from-name`. El `from-session` es un id `local_...` que no es el de las transcripciones: decide, por la
 * tabla de nombres, el rol que esa sesion declaro al escribir.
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

/** @returns {string|null} el rol del destinatario de un saliente: por su nombre, por la tabla de direcciones o por la sesion `local_` */
const paraDeSaliente = (saliente, contexto) => normalizarRol(saliente.para) ?? contexto.rolDeDireccion(saliente.paraDireccion)
  ?? (typeof saliente.paraSesion === 'string' ? contexto.resolver(saliente.paraSesion).rol : null);

/** @returns {object} el evento interno (con `ms`) de un mensaje, con la mejor informacion de las dos puntas; sin texto ni detalle */
function evento({ saliente, entrante }, contexto) {
  const { resolver } = contexto;
  const base = saliente ?? entrante;
  const deSaliente = saliente === undefined ? null : resolver(saliente.sesion).rol;
  const deEntrante = entrante === undefined ? null : rolDeOrigen(entrante, resolver);
  // Un rol deducido de la carpeta del emisor cede ante el nombre con que el propio mensaje se anuncio.
  const de = (saliente !== undefined && rolFirme(resolver, saliente.sesion) !== null ? deSaliente : null) ?? deEntrante ?? deSaliente;
  const paraRol = saliente === undefined ? null : paraDeSaliente(saliente, contexto);
  const receptor = entrante === undefined ? null : resolver(entrante.sesion).rol;
  const para = paraRol ?? receptor;
  // El nombre visible es el que se escribio o el del rol; una direccion o un id `local_` no se escribe nunca.
  const nombre = para === null ? (saliente?.para ?? null) : NOMBRE_ROL[para];
  return { tipo: 'SESION_MSG', ms: base.ms, de, para, para_nombre: nombre === null ? null : cortar(nombre, TOPE_NOMBRE) };
}

const sinDato = (v) => v === null || v === undefined;
/** Mismo origen: misma sesion `from-session`, o mismo `from-name`, o ninguno de los dos en ambas. */
const mismoOrigen = (a, b) => (!sinDato(a.deSesion) && a.deSesion === b.deSesion) || (!sinDato(a.deNombre) && a.deNombre === b.deNombre)
  || (sinDato(a.deSesion) && sinDato(a.deNombre) && sinDato(b.deSesion) && sinDato(b.deNombre));

/** Las recepciones repetidas (mismo receptor, origen y cuerpo, a 10 s o menos de la anterior) quedan en una. */
function sinRepetidas(entrantes, contexto) {
  const vistas = [];
  for (const e of [...entrantes].sort((a, b) => a.ms - b.ms)) {
    const k = contexto.claveDe(e);
    const igual = vistas.some((v) => v.k === k && v.e.sesion === e.sesion && mismoOrigen(v.e, e) && e.ms - v.e.ms <= MISMA_RECEPCION_MS);
    if (!igual) vistas.push({ k, e });
  }
  return vistas.map((v) => v.e);
}

const destinoDe = (m) => JSON.stringify([m.para ?? null, m.paraDireccion ?? null, m.paraSesion ?? null]);

/** @returns {boolean} si dos salientes son el mismo envio: mismo cuerpo y destino y, o el mismo id de `tool_use`, o (sin ids que los distingan) mismo remitente a 10 s o menos */
function mismoEnvio(a, b, contexto) {
  if (contexto.claveDe(a) !== contexto.claveDe(b) || destinoDe(a) !== destinoDe(b)) return false;
  if (!sinDato(a.idUso) && !sinDato(b.idUso)) return a.idUso === b.idUso;
  const remitente = (m) => contexto.resolver(m.sesion).rol ?? m.sesion;
  return remitente(a) === remitente(b) && Math.abs(a.ms - b.ms) <= MISMA_RECEPCION_MS;
}

/** Un envio visto dos veces (dos archivos, o dos lineas del mismo mensaje) queda en uno; dos envios con ids distintos o separados siguen siendo dos. */
function sinSalientesRepetidos(salientes, contexto) {
  const vistos = [];
  for (const s of salientes) if (!vistos.some((v) => mismoEnvio(v, s, contexto))) vistos.push(s);
  return vistos;
}

/** Rol de una sesion solo si es firme (linea ROL): un rol deducido (carpeta, nombre) orienta pero no contradice a nadie. */
const rolFirme = (resolver, id) => {
  const r = resolver(id);
  return r.deducido === true ? null : r.rol;
};

/** Origen del recibido solo si es firme: el de su sesion si es firme; si no, el `from-name` cuenta como dato propio de ese mensaje. */
const origenFirme = (entrante, resolver) => (entrante.deSesion == null ? null : rolFirme(resolver, entrante.deSesion));

/** @returns {boolean} si dos roles conocidos se contradicen (los deducidos no cuentan) */
const sePisan = (a, b) => a !== null && b !== null && a !== b;

/**
 * @returns {number} la ventana (ms) en que un recibido puede ser el del enviado segun sus roles, o -1 si los
 * roles firmes de destino u origen se contradicen
 */
function ventanaPorRoles(saliente, entrante, contexto) {
  const { resolver } = contexto;
  const paraRol = paraDeSaliente(saliente, contexto);
  const receptor = resolver(entrante.sesion).rol;
  if (sePisan(paraRol, rolFirme(resolver, entrante.sesion))) return -1;
  const origen = resolver(saliente.sesion).rol;
  const rolEntrante = rolDeOrigen(entrante, resolver);
  const origenDuro = rolFirme(resolver, saliente.sesion);
  const entranteDuro = origenFirme(entrante, resolver) ?? entrante.de ?? null;
  if (sePisan(origenDuro, entranteDuro)) return -1;
  const hayRol = (paraRol !== null && receptor !== null && paraRol === receptor) || (origen !== null && rolEntrante !== null && origen === rolEntrante);
  return hayRol ? VENTANA_UNION_MS : VENTANA_UNION_SIN_ROL_MS;
}

/** @returns {boolean} si el recibido puede ser el del enviado: mismo cuerpo, dentro de la ventana y sin contradecir rol de destino ni de origen */
function compatible(saliente, entrante, contexto) {
  if (contexto.claveDe(entrante) !== contexto.claveDe(saliente)) return false;
  return Math.abs(entrante.ms - saliente.ms) <= ventanaPorRoles(saliente, entrante, contexto);
}

/** @returns {boolean} si el cuerpo recibido empieza con el enviado y lo continua tras un espacio (nunca corta una palabra), por huellas */
function empiezaCon(entrante, saliente, contexto) {
  // los prefijos guardados miden 8 o mas: un enviado mas corto no puede coincidir (la regla del minimo vive en `huellasDePrefijos`)
  return contexto.fichaDe(entrante).prefijos.includes(contexto.fichaDe(saliente).clave);
}

/** @returns {boolean} si el recibido es el enviado mas un aviso ajeno (mismos roles y ventana corta, mas la de roles) */
function compatiblePrefijo(saliente, entrante, contexto) {
  if (!empiezaCon(entrante, saliente, contexto)) return false;
  const ventana = ventanaPorRoles(saliente, entrante, contexto);
  return ventana >= 0 && Math.abs(entrante.ms - saliente.ms) <= Math.min(ventana, VENTANA_PREFIJO_MS);
}

/**
 * @param {(texto: string) => string} normalizar
 * @returns {(mensaje: object) => {clave: string, prefijos?: string[]}} la ficha de un mensaje, calculada una sola vez:
 *   la que ya trae el estado (`clave`) o, si el mensaje aun trae su cuerpo en memoria (`texto`), la que sale de el
 */
function memoriaDeFichas(normalizar, clave) {
  const memoria = new Map();
  return (m) => {
    if (!memoria.has(m)) memoria.set(m, typeof m.clave === 'string' ? m : fichaDeCuerpo(m.texto, { entrante: m.entrante, normalizar, clave }));
    return memoria.get(m);
  };
}

/** Une 1 a 1, por cercania de hora, los pares libres que cumplen `sirve`, sobre `unidos` y `usadas`. */
function unirLibres(salientes, entrantes, sirve, { unidos, usadas }) {
  const libres = entrantes.filter((e) => !usadas.has(e));
  const pares = salientes.filter((s) => !unidos.has(s)).flatMap((s) => libres.filter((e) => sirve(s, e)).map((e) => ({ s, e, dif: Math.abs(e.ms - s.ms) })))
    .sort((a, b) => a.dif - b.dif);
  for (const { s, e } of pares) {
    if (unidos.has(s) || usadas.has(e)) continue;
    unidos.set(s, e);
    usadas.add(e);
  }
}

/** Une 1 a 1: primero los pares de cuerpo igual y, con lo que quede, los de prefijo. @returns {Map<object, object>} saliente -> entrante */
function emparejar(salientes, entrantes, contexto) {
  const union = { unidos: new Map(), usadas: new Set() };
  unirLibres(salientes, entrantes, (s, e) => compatible(s, e, contexto), union);
  unirLibres(salientes, entrantes, (s, e) => compatiblePrefijo(s, e, contexto), union);
  return union.unidos;
}

/**
 * @param {ReadonlyArray<object>} mensajes los guardados en el estado (con `sesion`, `entrante`, `ms` y su ficha `clave`, `prefijos`)
 * @param {(id: string) => {rol: string|null}} resolver
 * @param {(texto: string) => string} [normalizar] normalizacion del cuerpo (inyectable para contarla en pruebas)
 * @param {string} [clave] clave de las huellas, la del estado
 * @returns {object[]} eventos SESION_MSG internos, del mas nuevo al mas viejo
 */
export function unirEnviadoYRecibido(mensajes, resolver, normalizar = claveNormal, clave = CLAVE_EFIMERA) {
  const fichaDe = memoriaDeFichas(normalizar, clave);
  const contexto = { resolver, rolDeDireccion: tablaDirecciones(mensajes, resolver), fichaDe, claveDe: (m) => fichaDe(m).clave };
  const salientes = sinSalientesRepetidos(mensajes.filter((m) => !m.entrante).sort((a, b) => a.ms - b.ms), contexto);
  const entrantes = sinRepetidas(mensajes.filter((m) => m.entrante), contexto);
  const unidos = emparejar(salientes, entrantes, contexto);
  const usadas = new Set(unidos.values());
  const eventos = [
    ...salientes.map((saliente) => evento({ saliente, entrante: unidos.get(saliente) }, contexto)),
    ...entrantes.filter((e) => !usadas.has(e)).map((entrante) => evento({ entrante }, contexto)),
  ];
  return eventos.sort((a, b) => b.ms - a.ms);
}
