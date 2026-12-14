/**
 * Orquestador de la corrida: lee las fuentes (`fuentes.mjs`) y pasa por la compuerta
 * (`compuerta.mjs`: derivar, validar la forma, entregar y guardar el estado), con todas
 * las dependencias inyectadas. Nunca lanza: devuelve `{ok:true}` o
 * `{ok:false, paso, codigo, salida}` con el codigo de salida del proceso. Una excepcion
 * no clasificada es `CAIDA` del paso donde ocurrio. Ningun texto de una fuente ni de una
 * excepcion llega al resultado.
 */
import { crearLectorGit } from './fuente-commits.mjs';
import { guardarEstado } from './estado.mjs';
import { entregar } from './entrega.mjs';
import { leerFuentes } from './fuentes.mjs';
import { compuerta } from './compuerta.mjs';
import { fechaValida } from './tiempo.mjs';
import { SALIDAS, salidaCaida } from './config.mjs';
import { ok, congelar } from './resultado.mjs';

/** Referencia de cada repo (Fabrica Cerebro, 13-12): codigo `origin/main` (nunca HEAD), gestion y odin `main`. Sin fetch. */
const REFERENCIAS = congelar({ codigo: 'origin/main', gestion: 'main', odin: 'main' });

/**
 * Dependencias reales a partir de la configuracion.
 * @param {{config: Record<string, string>, validarFoto: Function, git: Function}} datos
 */
export function dependenciasReales({ config, validarFoto, git }) {
  const repos = {
    codigo: { ruta: config.repoCodigo, ref: REFERENCIAS.codigo },
    gestion: { ruta: config.repoGestion, ref: REFERENCIAS.gestion },
    odin: { ruta: config.odin, ref: REFERENCIAS.odin },
  };
  return {
    git,
    leerCommits: crearLectorGit({ git, repos }),
    validarFoto,
    entregar: (bytes) => entregar({ dir: config.entrega, bytes }),
    guardarEstado: (estado) => guardarEstado({ dir: config.estado, estado }),
  };
}

const fallaDe = (paso, codigo, salida) => Object.freeze({ ok: false, paso, codigo, salida });

/**
 * @param {{config: Record<string, string>, ahoraMs: number, deps: object}} datos
 * @returns {Promise<Readonly<{ok: true, valor: true}|{ok: false, paso: number, codigo: string, salida: number}>>}
 */
export async function recolectar({ config, ahoraMs, deps }) {
  if (!fechaValida(ahoraMs)) return fallaDe(1, 'FUENTE', SALIDAS.RELOJ);
  try {
    const leidas = await leerFuentes({ config, deps, ahoraMs });
    if (!leidas.ok) return fallaDe(1, 'FUENTE', leidas.salida);
    const r = await compuerta({ leidos: leidas.valor, ahoraMs, deps });
    return r.ok ? ok(true) : r;
  } catch {
    return fallaDe(1, 'CAIDA', salidaCaida(1));
  }
}
