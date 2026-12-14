// Credenciales: lectura de `Authorization: Basic` y derivación scrypt de la clave.
import { randomBytes, scrypt } from 'node:crypto';
import { ACCESO } from './constantes.mjs';

const BLOQUE_SCRYPT = 128;
const CONTROLES = /[\u0000-\u001f\u007f]/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const ESQUEMA = /^basic ([^ ]+)$/i;
const decodificador = new TextDecoder('utf-8', { fatal: true });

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

function decodificarBase64(texto) {
  if (!BASE64.test(texto) || texto.length % 4 !== 0) return null;
  const bytes = Buffer.from(texto, 'base64');
  if (bytes.toString('base64') !== texto) return null;
  try {
    return decodificador.decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Lee la cabecera Authorization. Devuelve {usuario, clave} o null si falta o está mal formada
 * (otro esquema, base64 inválido, UTF-8 inválido, sin «:», usuario vacío o con controles, demasiado larga).
 * @param {string | undefined | null} cabecera
 */
export function analizarBasic(cabecera) {
  const coincide = typeof cabecera === 'string' ? ESQUEMA.exec(cabecera) : null;
  const texto = coincide === null ? null : decodificarBase64(coincide[1]);
  const corte = texto === null ? -1 : texto.indexOf(':');
  if (corte < 1) return null;
  const usuario = texto.slice(0, corte);
  const clave = texto.slice(corte + 1);
  if (CONTROLES.test(usuario) || usuario.length > ACCESO.usuarioDadoMax || clave.length > ACCESO.claveDadaMax) return null;
  return { usuario, clave };
}
