/**
 * Entrada de linea de comandos del recolector. No imprime nada: lo unico que sale
 * es el codigo de salida (config.mjs), que `scripts/recolectar.sh` traduce a la
 * plantilla fija del aviso. La unica linea que escribe, como programa y sin `--nombre-dueno`, es `AVISO_SIN_NOMBRE`
 * (una vez, por stderr). El validador de F2 se carga de `sitio/esquema/` en el momento de correr; si no se puede
 * cargar, es paso 2 ESQUEMA.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { leerConfig, SALIDAS } from './config.mjs';
import { recolectar, dependenciasReales } from './recolectar.mjs';
import { crearGit } from './git.mjs';
import { AVISO_SIN_NOMBRE } from './nombre-dueno.mjs';

/**
 * @param {string[]} argv opciones `--nombre valor`
 * @param {{ahoraMs?: number, git?: Function, cargarValidador?: () => Promise<{validarFoto?: unknown}>}} [opciones]
 * @returns {Promise<number>} codigo de salida del proceso
 */
export async function ejecutar(argv, {
  ahoraMs = Date.now(),
  git = crearGit(),
  cargarValidador = () => import('../sitio/esquema/validar.mjs'),
} = {}) {
  const config = leerConfig(argv);
  if (!config.ok) return SALIDAS.CONFIG;
  let validarFoto;
  try {
    ({ validarFoto } = await cargarValidador());
  } catch {
    return SALIDAS.ESQUEMA_FALLA;
  }
  if (typeof validarFoto !== 'function') return SALIDAS.ESQUEMA_FALLA;
  const deps = dependenciasReales({ config: config.valor, validarFoto, git });
  const r = await recolectar({ config: config.valor, ahoraMs, deps });
  return r.ok ? 0 : r.salida;
}

/** @returns {boolean} este archivo es el programa que se lanzo (y no una importacion) */
function esElPrograma() {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esElPrograma()) {
  process.on('uncaughtException', () => process.exit(1));
  // Sin `--nombre-dueno` el nombre no se limpia: una linea fija por stderr, UNA vez por proceso (solo si la configuracion vale).
  const configurada = leerConfig(process.argv.slice(2));
  if (configurada.ok && configurada.valor.nombreDueno === null) process.stderr.write(`${AVISO_SIN_NOMBRE}\n`);
  ejecutar(process.argv.slice(2)).then((codigo) => process.exit(codigo), () => process.exit(1));
}
