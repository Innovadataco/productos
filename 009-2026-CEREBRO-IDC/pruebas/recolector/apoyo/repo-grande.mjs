/**
 * Commits GRANDES en repos git de prueba (solo en temporales, datos inventados), sin crear un archivo por ruta: un solo blob y `git fast-import`.
 * `confirmar` de `repo-git.mjs` escribe archivo por archivo y no sirve para 150 mil rutas ni para un asunto de varios MiB.
 *
 * Aviso: `git fast-import` mueve la rama y NO toca el indice ni el arbol de trabajo. Despues de un commit de este modulo no se debe volver a usar `confirmar`
 * en el mismo repo (su `git add -A` registraria como borrado todo lo que este modulo creo): los commits siguientes tambien salen de aqui.
 */
import { execFileSync } from 'node:child_process';
import { SEGUNDO_MS } from '../../../recolector/constantes.mjs';
import { entorno, revParse } from './repo-git.mjs';

const AUTOR = 'Prueba <prueba@example.invalid>';
const RAMA = 'refs/heads/main';
const MODO_ARCHIVO = '100644';
const ZONA = '+0130';

/** @returns {boolean} si la rama ya tiene un commit */
function ramaExiste(repo) {
  try {
    revParse(repo, RAMA);
    return true;
  } catch {
    return false;
  }
}

/**
 * Un commit sobre `main` con las rutas dadas (todas con el mismo contenido) y el mensaje tal cual (sin salto de linea al final).
 * @param {string} repo
 * @param {{rutas?: string[], mensaje: string|Buffer, ms: number, contenido?: string}} datos `contenido` por omision depende de la hora (dos commits seguidos sobre la misma ruta cambian de verdad); las rutas son normales: sin comillas, saltos de linea ni barras invertidas
 * @returns {string} hash del commit
 */
export function confirmarGrande(repo, { rutas = [], mensaje, ms, contenido = `contenido inventado ${ms}` }) {
  const cuerpo = Buffer.isBuffer(mensaje) ? mensaje : Buffer.from(mensaje, 'utf8');
  const segundos = Math.floor(ms / SEGUNDO_MS);
  const partes = [
    Buffer.from(`blob\nmark :1\ndata ${Buffer.byteLength(contenido)}\n${contenido}\n`),
    Buffer.from(`commit ${RAMA}\ncommitter ${AUTOR} ${segundos} ${ZONA}\ndata ${cuerpo.length}\n`),
    cuerpo,
    Buffer.from(`\n${ramaExiste(repo) ? `from ${RAMA}^0\n` : ''}`),
    Buffer.from(rutas.map((r) => `M ${MODO_ARCHIVO} :1 ${r}\n`).join('')),
    Buffer.from('\n'),
  ];
  execFileSync('git', ['fast-import', '--quiet'], { cwd: repo, env: entorno(ms), input: Buffer.concat(partes), maxBuffer: 2 ** 20 });
  return revParse(repo, 'main');
}

/**
 * `cantidad` commits seguidos (uno cada `pasoMs`, el primero en `msInicial`), todos con un cambio distinto en `carpeta`, en un solo `fast-import`.
 * @param {string} repo
 * @param {{cantidad: number, carpeta: string, msInicial: number, pasoMs: number}} datos
 * @returns {string} hash del ultimo commit
 */
export function confirmarSerie(repo, { cantidad, carpeta, msInicial, pasoMs }) {
  const partes = [];
  for (let i = 0; i < cantidad; i += 1) {
    const mensaje = `serie ${i}`;
    const contenido = `contenido ${i}`;
    partes.push(`commit ${RAMA}\ncommitter ${AUTOR} ${Math.floor((msInicial + i * pasoMs) / SEGUNDO_MS)} ${ZONA}\ndata ${mensaje.length}\n${mensaje}\n`);
    if (i === 0 && ramaExiste(repo)) partes.push(`from ${RAMA}^0\n`);
    partes.push(`M ${MODO_ARCHIVO} inline ${carpeta}/serie.txt\ndata ${contenido.length}\n${contenido}\n\n`);
  }
  execFileSync('git', ['fast-import', '--quiet'], { cwd: repo, env: entorno(msInicial), input: partes.join(''), maxBuffer: 2 ** 20 });
  return revParse(repo, 'main');
}

/** Archivos por subcarpeta en `rutasLargas`: un arbol con cientos de miles de entradas en UNA carpeta hace lento a `fast-import` (cada alta reordena la carpeta). */
const ARCHIVOS_POR_SUBCARPETA = 299;

/**
 * Rutas largas e inventadas dentro de `carpeta`: `cantidad` rutas de unos `largo` caracteres cada una, todas distintas, repartidas en subcarpetas.
 * @param {string} carpeta
 * @param {number} cantidad
 * @param {number} largo
 * @returns {string[]}
 */
export function rutasLargas(carpeta, cantidad, largo) {
  const relleno = 'segmento-largo-inventado-'.repeat(Math.ceil(largo / 25)).slice(0, largo);
  return Array.from({ length: cantidad }, (_, i) => `${carpeta}/${relleno}-${Math.floor(i / ARCHIVOS_POR_SUBCARPETA)}/archivo-${i}.txt`);
}

/**
 * Un asunto de al menos `bytes` bytes hecho con la unidad dada (una cadena o un Buffer), con un primer caracter visible; sin saltos de linea.
 * @param {string|Buffer} unidad
 * @param {number} bytes
 * @returns {Buffer}
 */
export function asuntoEnorme(unidad, bytes) {
  const u = Buffer.isBuffer(unidad) ? unidad : Buffer.from(unidad, 'utf8');
  return Buffer.concat([Buffer.from('x'), Buffer.alloc(Math.ceil(bytes / u.length) * u.length, u)]);
}
