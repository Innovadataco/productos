/** Programas falsos (detectores, avisos, node) que las pruebas generan en temporales. */
import fs from 'node:fs/promises';

/**
 * Escribe un script ejecutable (modo 755).
 * @param {string} ruta
 * @param {string} contenido
 * @returns {Promise<void>}
 */
export async function escribirEjecutable(ruta, contenido) {
  await fs.writeFile(ruta, contenido, { mode: 0o755 });
  await fs.chmod(ruta, 0o755);
}

/**
 * Detector falso (script de shell). Guarda lo que recibe por la entrada
 * estandar en `recibido-<nombre>.bin` y responde lo indicado.
 * @param {{dir: string, nombre: string, salida?: string, codigo?: number, stderr?: string, dormir?: boolean}} datos
 * @returns {Promise<string>} ruta del script
 */
export async function detectorFalso({ dir, nombre, salida = '', codigo = 0, stderr = '', dormir = false }) {
  await fs.writeFile(`${dir}/${nombre}.salida`, salida);
  await fs.writeFile(`${dir}/${nombre}.stderr`, stderr);
  const cuerpo = [
    '#!/bin/sh',
    'aqui="$(dirname "$0")"',
    `cat > "$aqui/recibido-${nombre}.bin"`,
    dormir ? 'exec sleep 9' : '',
    `cat "$aqui/${nombre}.stderr" >&2`,
    `cat "$aqui/${nombre}.salida"`,
    `exit ${codigo}`,
    '',
  ].join('\n');
  const ruta = `${dir}/${nombre}.sh`;
  await escribirEjecutable(ruta, cuerpo);
  return ruta;
}

/**
 * "python" falso: registra sus argumentos (uno por linea, en `args.txt`) y corre
 * el script con `/bin/sh`, sin el `-I`. Evita depender de un python instalado.
 * @param {string} dir
 * @returns {Promise<string>} ruta del ejecutable
 */
export async function pythonFalso(dir) {
  const ruta = `${dir}/python-falso`;
  await escribirEjecutable(ruta, '#!/bin/sh\nprintf \'%s\\n\' "$@" >> "$(dirname "$0")/args.txt"\nshift\nexec /bin/sh "$@"\n');
  return ruta;
}
