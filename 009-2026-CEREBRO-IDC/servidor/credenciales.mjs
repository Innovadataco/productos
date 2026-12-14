// Credenciales: lectura del formulario de login y derivación scrypt de la clave.
import { randomBytes, scrypt } from 'node:crypto';
import { ACCESO } from './constantes.mjs';

const BLOQUE_SCRYPT = 128;
const CONTROLES = /[\u0000-\u001f\u007f]/;

/** Memoria máxima que scrypt necesita para N, r y p (con holgura). */
export function memoriaScrypt({ N, r, p }) {
  return 2 * BLOQUE_SCRYPT * r * (N + p + 2);
}

/** scrypt asíncrono: no bloquea el bucle de eventos. */
export function derivarClave(clave, sal, largo, { N, r, p }) {
  return new Promise((resolver, rechazar) => {
    scrypt(clave, sal, largo, { N, r, p, maxmem: memoriaScrypt({ N, r, p }) }, (error, llave) => (error ? rechazar(error) : resolver(llave)));
  });
}

/** Línea `usuario:scrypt$N$r$p$sal$hash` con sal aleatoria nueva. */
export async function formatearAcceso(usuario, clave, parametros = ACCESO.porOmision) {
  const { N, r, p } = parametros;
  const sal = randomBytes(ACCESO.salNueva);
  const hash = await derivarClave(clave, sal, ACCESO.hashNuevo, { N, r, p });
  return `${usuario}:scrypt$${N}$${r}$${p}$${sal.toString('hex')}$${hash.toString('hex')}`;
}

const CAMPOS = ['usuario', 'clave'];

function decodificarCampo(crudo) {
  try {
    return decodeURIComponent(crudo.replaceAll('+', ' '));
  } catch {
    return null;
  }
}

/**
 * Lee el cuerpo `application/x-www-form-urlencoded` del login: exactamente `usuario` y `clave`, una vez cada uno.
 * Devuelve {usuario, clave} o null si falta algo, sobra algo, el UTF-8 es inválido, el usuario está vacío o con controles
 * o alguno pasa su tope.
 * @param {string | undefined | null} cuerpo
 */
export function analizarLogin(cuerpo) {
  if (typeof cuerpo !== 'string' || cuerpo === '') return null;
  const pares = cuerpo.split('&').map((par) => {
    const corte = par.indexOf('=');
    return corte < 0 ? [null, null] : [decodificarCampo(par.slice(0, corte)), decodificarCampo(par.slice(corte + 1))];
  });
  const nombres = pares.map(([nombre]) => nombre).sort();
  if (pares.length !== CAMPOS.length || nombres.join() !== [...CAMPOS].sort().join() || pares.some(([, valor]) => valor === null)) return null;
  const { usuario, clave } = Object.fromEntries(pares);
  if (usuario === '' || CONTROLES.test(usuario) || usuario.length > ACCESO.usuarioDadoMax || clave.length > ACCESO.claveDadaMax) return null;
  return { usuario, clave };
}
