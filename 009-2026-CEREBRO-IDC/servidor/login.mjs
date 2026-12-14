// Rutas de sesión: POST /login y POST /logout (Origin, cuerpo acotado, verificador, cookie).
import { ESTADOS, SESION, TEXTO_BLOQUEO, TEXTO_FALLO } from './constantes.mjs';
import { analizarLogin } from './credenciales.mjs';
import { cookieBorrada, cookieNueva, leerSesion } from './cookie.mjs';
import { redirigir, responderError, responderFormulario } from './respuesta.mjs';

const FORMULARIO = /^application\/x-www-form-urlencoded\s*(?:;.*)?$/i;
const CERRAR = { Connection: 'close' };

/**
 * El Origin debe ser del mismo host que la cabecera Host; sin Origin, no. No hay respaldo por Referer.
 * Con `Referrer-Policy: no-referrer` Chromium manda `Origin: null` en sus propios formularios: eso vale
 * solo si además trae `Sec-Fetch-Site: same-origin` (cabecera que el navegador fija y el script no puede cambiar).
 */
export function mismoOrigen(req) {
  const { origin, host } = req.headers;
  if (origin === 'null') return req.headers['sec-fetch-site'] === 'same-origin';
  if (typeof origin !== 'string' || typeof host !== 'string') return false;
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.host === host.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Lee el cuerpo hasta `max` bytes y `tiempoMs`. Resuelve {texto} o {estado} (413, 408 o 400).
 * @returns {Promise<{texto: string} | {estado: number}>}
 */
export function leerCuerpo(req, max, tiempoMs) {
  const declarado = Number(req.headers['content-length']);
  if (Number.isFinite(declarado) && declarado > max) return Promise.resolve({ estado: ESTADOS.CUERPO_GRANDE });
  return new Promise((resolver) => {
    let trozos = [];
    let total = 0;
    const terminar = (resultado) => {
      clearTimeout(reloj);
      req.off('data', alDato);
      req.off('end', alFin);
      req.off('error', alError);
      req.off('aborted', alError);
      resolver(resultado);
    };
    const alDato = (trozo) => {
      total += trozo.length;
      if (total > max) return terminar({ estado: ESTADOS.CUERPO_GRANDE });
      trozos = [...trozos, trozo];
      return undefined;
    };
    const alFin = () => terminar({ texto: Buffer.concat(trozos).toString('utf8') });
    const alError = () => terminar({ estado: ESTADOS.SOLICITUD_INVALIDA });
    const reloj = setTimeout(() => terminar({ estado: ESTADOS.TIEMPO_AGOTADO }), tiempoMs);
    req.on('data', alDato);
    req.on('end', alFin);
    req.on('error', alError);
    req.on('aborted', alError);
  });
}

function cortar(req, res, contexto, estado) {
  res.once('finish', () => req.socket?.destroySoon());
  responderError(res, contexto, estado, false, CERRAR);
}

/** POST /login. */
export async function iniciarSesion(contexto, req, res) {
  if (!mismoOrigen(req)) return cortar(req, res, contexto, ESTADOS.PROHIBIDO);
  if (!FORMULARIO.test(req.headers['content-type'] ?? '')) return cortar(req, res, contexto, ESTADOS.SOLICITUD_INVALIDA);
  const cuerpo = await leerCuerpo(req, SESION.cuerpoMax, contexto.tiempoCuerpoMs);
  if (cuerpo.estado !== undefined) return cortar(req, res, contexto, cuerpo.estado);
  const estado = await contexto.verificar(analizarLogin(cuerpo.texto));
  if (estado === ESTADOS.OK) return redirigir(res, contexto, '/', { 'Set-Cookie': cookieNueva(contexto.sesiones.crear()) });
  if (estado === ESTADOS.DEMASIADOS) return responderFormulario(res, contexto, ESTADOS.DEMASIADOS, TEXTO_BLOQUEO);
  return responderFormulario(res, contexto, ESTADOS.NO_AUTORIZADO, TEXTO_FALLO);
}

/** POST /logout: igual con o sin sesión válida, para que el botón funcione siempre. */
export function cerrarSesion(contexto, req, res) {
  if (!mismoOrigen(req)) return cortar(req, res, contexto, ESTADOS.PROHIBIDO);
  const valor = leerSesion(req.headers.cookie);
  contexto.sesiones.cerrar(valor);
  contexto.canal?.cerrarSesion(valor);
  return redirigir(res, contexto, '/login', { 'Set-Cookie': cookieBorrada(), 'Clear-Site-Data': '"cache", "storage"' });
}
