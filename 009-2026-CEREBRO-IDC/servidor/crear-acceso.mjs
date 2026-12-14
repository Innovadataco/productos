// Crea el archivo de acceso: usuario y clave por la terminal (clave oculta), hash scrypt, modo 600.
// Uso: node servidor/crear-acceso.mjs --acceso <ruta absoluta>
// Nunca imprime la clave ni el hash. Exige una TTY.
import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { lstat, mkdir, open, rename, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCESO } from './constantes.mjs';
import { formatearAcceso } from './credenciales.mjs';

const MODO_ARCHIVO = 0o600;
const MODO_CARPETA = 0o700;
const BYTES_SUFIJO = 6;
const RESPUESTA_SI = 's';
const TECLAS = Object.freeze({ intro: new Set(['\r', '\n']), borrar: new Set(['\u007f', '\b']), cancelar: '\u0003', escape: '\u001b' });

const falla = (mensaje) => new Error(mensaje);

/** Comprueba el destino: nada, o un archivo regular que el usuario confirma reemplazar. */
async function confirmarDestino(ruta, leer) {
  const st = await lstat(ruta).catch((error) => (error.code === 'ENOENT' ? null : Promise.reject(falla('no se pudo revisar el destino'))));
  if (st === null) return;
  if (!st.isFile()) throw falla('el destino no es un archivo regular');
  if ((await leer('El archivo ya existe. ¿Reemplazarlo? (s/N): ', { oculto: false })) !== RESPUESTA_SI) throw falla('cancelado');
}

async function pedirCredenciales(leer) {
  const usuario = await leer('Usuario: ', { oculto: false });
  if (!ACCESO.usuario.test(usuario)) throw falla('usuario inválido: use a-z, 0-9, punto, guion o guion bajo, de 3 a 32');
  const clave = await leer('Clave: ', { oculto: true });
  if (clave.length > ACCESO.claveDadaMax) throw falla(`la clave no puede pasar de ${ACCESO.claveDadaMax} caracteres`);
  if ([...clave].length < ACCESO.claveMin) throw falla(`la clave debe tener ${ACCESO.claveMin} caracteres o más`);
  if (clave !== await leer('Repita la clave: ', { oculto: true })) throw falla('las claves no coinciden');
  return { usuario, clave };
}

/** Escribe con temporal en la misma carpeta, fsync, rename y modo 600. */
async function escribirAtomico(ruta, texto) {
  const carpeta = dirname(ruta);
  await mkdir(carpeta, { recursive: true, mode: MODO_CARPETA });
  const temporal = join(carpeta, `.acceso.tmp-${process.pid}-${randomBytes(BYTES_SUFIJO).toString('hex')}`);
  const fh = await open(temporal, 'wx', MODO_ARCHIVO);
  try {
    await fh.writeFile(texto);
    await fh.chmod(MODO_ARCHIVO);
    await fh.sync();
  } catch (error) {
    await fh.close();
    await rm(temporal, { force: true });
    throw error;
  }
  await fh.close();
  try {
    await rename(temporal, ruta);
  } catch (error) {
    await rm(temporal, { force: true });
    throw error;
  }
}

/**
 * @param {{ruta: string, leer: (pregunta: string, opciones: {oculto: boolean}) => Promise<string>,
 *   escribir: (texto: string) => void, parametros?: {N: number, r: number, p: number}}} entrada
 */
export async function crearAcceso({ ruta, leer, escribir, parametros = ACCESO.porOmision }) {
  if (typeof ruta !== 'string' || !isAbsolute(ruta)) throw falla('la ruta debe ser absoluta');
  await confirmarDestino(ruta, leer);
  const { usuario, clave } = await pedirCredenciales(leer);
  await escribirAtomico(ruta, `${await formatearAcceso(usuario, clave, parametros)}\n`);
  escribir('acceso creado\n');
}

/** Lee una línea de la TTY en modo crudo; si es oculta no hace eco de nada. */
export function leerDeTerminal(entrada, salida) {
  return (pregunta, { oculto }) => new Promise((resolver, rechazar) => {
    let texto = '';
    const terminar = (accion) => {
      entrada.off('data', alDato);
      entrada.setRawMode(false);
      entrada.pause();
      salida.write('\n');
      accion();
    };
    function alDato(trozo) {
      if (trozo.startsWith(TECLAS.escape)) return undefined;
      for (const tecla of trozo) {
        if (TECLAS.intro.has(tecla)) return terminar(() => resolver(texto));
        if (tecla === TECLAS.cancelar) return terminar(() => rechazar(falla('cancelado')));
        if (TECLAS.borrar.has(tecla)) texto = [...texto].slice(0, -1).join('');
        else if (tecla >= ' ') {
          texto += tecla;
          if (!oculto) salida.write(tecla);
        }
      }
      return undefined;
    }
    salida.write(pregunta);
    entrada.setEncoding('utf8');
    entrada.setRawMode(true);
    entrada.resume();
    entrada.on('data', alDato);
  });
}

function leerRuta(argv) {
  const [opcion, ruta] = argv;
  return argv.length === 2 && opcion === '--acceso' && isAbsolute(ruta) ? ruta : null;
}

async function principal() {
  const ruta = leerRuta(process.argv.slice(2));
  if (ruta === null || !process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write('uso: node servidor/crear-acceso.mjs --acceso <ruta absoluta> (en una terminal)\n');
    process.exit(2);
  }
  try {
    await crearAcceso({ ruta, leer: leerDeTerminal(process.stdin, process.stdout), escribir: (t) => process.stdout.write(t) });
  } catch (error) {
    process.stderr.write(`${error.code === undefined ? error.message : 'no se pudo crear el acceso'}\n`);
    process.exit(1);
  }
}

function esProgramaPrincipal() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esProgramaPrincipal()) await principal();
