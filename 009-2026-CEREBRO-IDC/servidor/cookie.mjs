// Cookie de sesión `__Host-cerebro`: lectura estricta y atributos exactos.
import { SESION } from './constantes.mjs';

const PAR = /^([!#$%&'*+.^_`|~0-9A-Za-z-]+)=(.*)$/;
const VALOR = /^[A-Za-z0-9_-]{43}$/;
const ATRIBUTOS = 'HttpOnly; Secure; SameSite=Strict; Path=/';

/**
 * Valor de la cookie de sesión, o null si la cabecera falta, está mal formada, trae la cookie repetida o ausente.
 * @param {string | undefined} cabecera
 */
export function leerSesion(cabecera) {
  if (typeof cabecera !== 'string') return null;
  const pares = cabecera.split(';').map((trozo) => PAR.exec(trozo.trim()));
  if (pares.some((p) => p === null)) return null;
  const propias = pares.filter((p) => p[1] === SESION.cookie);
  return propias.length === 1 && VALOR.test(propias[0][2]) ? propias[0][2] : null;
}

export const cookieNueva = (valor) => `${SESION.cookie}=${valor}; ${ATRIBUTOS}; Max-Age=${SESION.vigenciaMs / 1000}`;
export const cookieBorrada = () => `${SESION.cookie}=; ${ATRIBUTOS}; Max-Age=0`;
