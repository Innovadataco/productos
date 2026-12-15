/**
 * Arnes de contadores (fase 3 de la medicion): corre el residente REAL en este proceso (misma `arrancar`, misma
 * vigilancia, misma memoria por fuente) con la `recolectar` envuelta, y cuenta (a) las corridas por minuto y (b) las
 * fuentes que de verdad se RELEEN en cada corrida. Una fuente servida desde la memoria no toca la configuracion ni las
 * dependencias; una releida si: por eso se les pasa un `Proxy` que anota el primer acceso. No cambia lo que se lee ni
 * lo que se entrega.
 *
 * Modo de linea de comandos (las demas opciones son las de `residente.mjs`):
 *   node arnes-contadores.mjs --duracion-s <n> --salida <archivo.json> --odin <ruta> ... --entrega <ruta>
 */
import fs from 'node:fs';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { arrancar } from '../../recolector/residente.mjs';
import { recolectar as recolectarReal } from '../../recolector/recolectar.mjs';
import { REGISTRO } from '../../recolector/fuentes.mjs';
import { SEGUNDO_MS, MINUTO_MS } from '../../recolector/constantes.mjs';

const SEGUNDOS_POR_MINUTO = MINUTO_MS / SEGUNDO_MS;

/** @returns {{corrida: () => void, lectura: (nombre: string) => void, resumen: (duracionS: number) => object}} */
export function crearContadores() {
  const estado = { corridas: 0, lecturas: new Map() };
  return Object.freeze({
    corrida: () => { estado.corridas += 1; },
    lectura: (nombre) => { estado.lecturas.set(nombre, (estado.lecturas.get(nombre) ?? 0) + 1); },
    resumen(duracionS) {
      const lecturasPorFuente = Object.fromEntries(estado.lecturas);
      const lecturasTotales = [...estado.lecturas.values()].reduce((s, n) => s + n, 0);
      const porCorrida = (n) => (estado.corridas > 0 ? n / estado.corridas : null);
      return {
        corridas: estado.corridas,
        duracionS,
        corridasPorMin: duracionS > 0 ? estado.corridas / (duracionS / SEGUNDOS_POR_MINUTO) : null,
        lecturasPorFuente,
        lecturasTotales,
        releidasPorCorrida: porCorrida(lecturasTotales),
        releidasPorCorridaPorFuente: Object.fromEntries(Object.entries(lecturasPorFuente).map(([k, n]) => [k, porCorrida(n)])),
      };
    },
  });
}

/** Un `Proxy` de solo lectura que anota si alguien leyo alguna propiedad. */
function sondear(objeto, marca) {
  return new Proxy(objeto, { get(destino, clave, receptor) { marca.tocado = true; return Reflect.get(destino, clave, receptor); } });
}

/** La fuente con su lectura contada: cuenta solo si la lectura toco `config` o `deps`. */
function contarFuente(fuente, contadores) {
  return Object.freeze({
    nombre: fuente.nombre,
    leer: async (config, deps, ahoraMs, previos) => {
      const marca = { tocado: false };
      try {
        return await fuente.leer(sondear(config, marca), sondear(deps, marca), ahoraMs, previos);
      } finally {
        if (marca.tocado) contadores.lectura(fuente.nombre);
      }
    },
  });
}

/**
 * @param {{recolectar?: Function, contadores: {corrida: () => void, lectura: (n: string) => void}}} datos
 * @returns {Function} una `recolectar` con la misma firma que la real
 */
export function envolverRecolectar({ recolectar = recolectarReal, contadores }) {
  return (datos) => {
    contadores.corrida();
    const registro = (datos.registro ?? REGISTRO).map((f) => contarFuente(f, contadores));
    return recolectar({ ...datos, registro });
  };
}

const dormirHasta = (ms, signal) => new Promise((resolver) => {
  const reloj = setTimeout(resolver, ms);
  signal?.addEventListener('abort', () => { clearTimeout(reloj); resolver(); }, { once: true });
});

/**
 * Corre el residente `duracionS` segundos (o hasta que `signal` se aborte) y devuelve los contadores.
 * @param {{argv: string[], duracionS: number, signal?: AbortSignal}} datos las opciones de CLI de `residente.mjs`
 */
export async function medirArnes({ argv, duracionS, signal }) {
  const contadores = crearContadores();
  const forzada = { codigo: null };
  const avisos = { n: 0 };
  const residente = await arrancar(argv, {
    recolectar: envolverRecolectar({ contadores }), avisar: () => { avisos.n += 1; }, salir: (codigo) => { forzada.codigo = codigo; },
  });
  if (residente.salida !== null) throw new Error(`el residente no arranco (salida ${residente.salida})`);
  const inicio = Date.now();
  await dormirHasta(duracionS * SEGUNDO_MS, signal);
  const real = (Date.now() - inicio) / SEGUNDO_MS;
  await residente.cerrar();
  return { ...contadores.resumen(real), avisos: avisos.n, salidaForzada: forzada.codigo };
}

// ---------- linea de comandos ----------

/** @returns {{duracionS: number, salida: string, argv: string[]}|null} */
export function leerOpcionesDelArnes(args) {
  const resto = [];
  const propias = {};
  for (let i = 0; i < args.length; i += 2) {
    if (args[i] === '--duracion-s' || args[i] === '--salida') propias[args[i]] = args[i + 1];
    else resto.push(args[i], args[i + 1]);
  }
  const duracionS = Number(propias['--duracion-s']);
  if (args.length % 2 !== 0 || !(duracionS > 0) || typeof propias['--salida'] !== 'string') return null;
  return { duracionS, salida: propias['--salida'], argv: resto };
}

async function principal(args) {
  const opciones = leerOpcionesDelArnes(args);
  if (opciones === null) {
    process.stderr.write('uso: node arnes-contadores.mjs --duracion-s <n> --salida <archivo.json> <opciones de residente.mjs>\n');
    process.exit(2);
  }
  const control = new AbortController();
  for (const senal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(senal, () => control.abort());
  try {
    const resultado = await medirArnes({ argv: opciones.argv, duracionS: opciones.duracionS, signal: control.signal });
    fs.writeFileSync(opciones.salida, `${JSON.stringify(resultado, null, 2)}\n`);
    process.exit(0);
  } catch {
    process.stderr.write('el arnes no pudo medir\n');
    process.exit(1);
  }
}

function esElPrograma() {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esElPrograma()) principal(process.argv.slice(2));
