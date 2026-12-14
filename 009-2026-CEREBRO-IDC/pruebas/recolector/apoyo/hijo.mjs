/**
 * Corre un fragmento de codigo en un proceso hijo de node con tiempo limite. Un
 * `open` bloqueado sobre un FIFO no lo corta ni `process.exit`: el hijo se mata
 * por su manejador (su PID) y nunca por nombre.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const LIMITE_HIJO_MS = 4 * 1000;

/**
 * @param {string} dir carpeta temporal donde se escribe el programa del hijo
 * @param {string} codigo cuerpo de un modulo ES (puede usar `await` y `process.argv`)
 * @param {string[]} [args]
 * @returns {Promise<{salida: string, colgado: boolean}>}
 */
export function correrEnHijo(dir, codigo, args = []) {
  const programa = path.join(dir, `hijo-${process.hrtime.bigint()}.mjs`);
  fs.writeFileSync(programa, codigo);
  return new Promise((resolver) => {
    const hijo = spawn(process.execPath, [programa, ...args], { stdio: ['ignore', 'pipe', 'ignore'] });
    let salida = '';
    let colgado = false;
    hijo.stdout.on('data', (t) => { salida += t; });
    const reloj = setTimeout(() => { colgado = true; hijo.kill('SIGKILL'); }, LIMITE_HIJO_MS);
    hijo.on('close', () => { clearTimeout(reloj); resolver({ salida, colgado }); });
  });
}
