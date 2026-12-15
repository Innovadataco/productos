/**
 * Parametros de la medicion (`medir.mjs`). Por omision: N=15 corridas de recolectar.sh cada 60 s, M=15 min de residente,
 * R=20 repeticiones de punta a punta y las tasas del plan (una linea por transcripcion cada 2 s, BANDEJA cada 5 min, un
 * commit cada 10 min). Un valor invalido se rechaza con un mensaje fijo que nombra la opcion y nunca el valor.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MINUTO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';

const RAIZ_009 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SEGUNDOS_POR_MINUTO = MINUTO_MS / SEGUNDO_MS;
const KIB = 1024;
const MIB = KIB * KIB;
const FASES_VALIDAS = Object.freeze([1, 2, 3, 4]);

const esPositivo = (n) => Number.isFinite(n) && n > 0;
const esEnteroPositivo = (n) => Number.isInteger(n) && n > 0;
const esNoNegativo = (n) => Number.isFinite(n) && n >= 0;
const esEnteroNoNegativo = (n) => Number.isInteger(n) && n >= 0;

/** opcion -> {campo, valida, convierte}. Lista cerrada. */
const OPCIONES = Object.freeze({
  '--corridas': { campo: 'corridas', valida: esEnteroPositivo },
  '--intervalo-s': { campo: 'intervaloS', valida: esPositivo },
  '--residente-min': { campo: 'residenteS', valida: esPositivo, aSegundos: true },
  '--muestreo-s': { campo: 'muestreoS', valida: esPositivo },
  '--arnes-min': { campo: 'arnesS', valida: esPositivo, aSegundos: true },
  '--repeticiones': { campo: 'repeticiones', valida: esEnteroPositivo },
  '--pausa-rep-s': { campo: 'pausaRepS', valida: esNoNegativo },
  '--transcripciones': { campo: 'transcripciones', valida: esEnteroPositivo },
  '--mib-por-transcripcion': { campo: 'bytesPorTranscripcion', valida: (n) => esPositivo(n) && n * MIB >= KIB, porMib: true },
  '--commits': { campo: 'commits', valida: esEnteroPositivo },
  '--commits-bandeja': { campo: 'commitsBandeja', valida: esEnteroNoNegativo },
  '--commits-repos': { campo: 'commitsRepos', valida: esEnteroPositivo },
  '--cambio-transcripcion-s': { campo: 'transcripcionS', valida: esNoNegativo, tasa: true },
  '--cambio-bandeja-s': { campo: 'bandejaS', valida: esNoNegativo, tasa: true },
  '--cambio-commit-s': { campo: 'commitS', valida: esNoNegativo, tasa: true },
});

const POR_OMISION = Object.freeze({
  corridas: 15, intervaloS: 60, residenteS: 15 * SEGUNDOS_POR_MINUTO, muestreoS: 60, arnesS: 3 * SEGUNDOS_POR_MINUTO, repeticiones: 20, pausaRepS: 3,
  transcripciones: 100, bytesPorTranscripcion: 15 * MIB, commits: 300, commitsBandeja: 100, commitsRepos: 30,
  tasas: Object.freeze({ transcripcionS: 2, bandejaS: 5 * SEGUNDOS_POR_MINUTO, commitS: 10 * SEGUNDOS_POR_MINUTO }),
  fases: FASES_VALIDAS,
});

const mal = (opcion) => ({ ok: false, error: `parametro invalido: ${opcion}` });
const rutaAbsolutaLimpia = (v) => typeof v === 'string' && path.isAbsolute(v) && path.normalize(v) === v && !v.includes('..');
const dentroDe = (ruta, raiz) => ruta === raiz || ruta.startsWith(`${raiz}${path.sep}`);

function leerFases(texto) {
  const fases = texto.split(',').map((f) => Number(f));
  return fases.length > 0 && fases.every((f) => FASES_VALIDAS.includes(f)) && new Set(fases).size === fases.length ? fases.sort() : null;
}

/** Aplica una opcion a lo ya leido. @returns {object|null} el valor nuevo o `null` si el valor no sirve */
function aplicar(valores, opcion, texto) {
  if (opcion === '--salida') return rutaAbsolutaLimpia(texto) && !dentroDe(texto, RAIZ_009) ? { ...valores, salida: texto } : null;
  if (opcion === '--tmp') return rutaAbsolutaLimpia(texto) ? { ...valores, tmp: texto } : null;
  if (opcion === '--fases') {
    const fases = texto === '' ? null : leerFases(texto);
    return fases === null ? null : { ...valores, fases };
  }
  const def = OPCIONES[opcion];
  const numero = texto.trim() === '' ? Number.NaN : Number(texto);
  if (!def.valida(numero)) return null;
  if (def.tasa) return { ...valores, tasas: { ...valores.tasas, [def.campo]: numero } };
  if (def.porMib) return { ...valores, [def.campo]: Math.round(numero * MIB) };
  return { ...valores, [def.campo]: def.aSegundos ? numero * SEGUNDOS_POR_MINUTO : numero };
}

/**
 * @param {unknown} argv lista de `--opcion valor`
 * @returns {{ok: true, valor: object}|{ok: false, error: string}}
 */
export function leerParametros(argv) {
  if (!Array.isArray(argv) || argv.length % 2 !== 0) return { ok: false, error: 'parametros: se esperaban pares --opcion valor' };
  let valores = { ...POR_OMISION, salida: null, tmp: null };
  const vistas = new Set();
  for (let i = 0; i < argv.length; i += 2) {
    const opcion = argv[i];
    const conocida = opcion === '--salida' || opcion === '--tmp' || opcion === '--fases' || Object.hasOwn(OPCIONES, opcion);
    if (!conocida || vistas.has(opcion) || typeof argv[i + 1] !== 'string') return { ok: false, error: 'parametros: opcion desconocida o repetida' };
    vistas.add(opcion);
    valores = aplicar(valores, opcion, argv[i + 1]);
    if (valores === null) return mal(opcion);
  }
  if (valores.salida === null) return mal('--salida');
  if (valores.commitsBandeja > valores.commits) return mal('--commits-bandeja');
  return { ok: true, valor: Object.freeze(valores) };
}
