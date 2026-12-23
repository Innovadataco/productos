/**
 * Medicion de los tokens por rol (fase 5): `node scripts/medicion/medir-tokens.mjs --salida <carpeta absoluta> [--conversaciones N] [--lineas N] [--tmp <carpeta>]`.
 * Genera transcripciones ficticias en una carpeta temporal (que se borra siempre), mide la pasada de cada minuto y la reconstruccion
 * (`fase-tokens.mjs`), imprime UNA linea con las cifras (`informe.mjs`) y escribe `fase5-tokens.json` en `--salida`. Sale 0 si termino y 2 por parametros.
 */
import fs from 'node:fs';
import path from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearContexto } from './contexto.mjs';
import { faseTokens, CONVERSACIONES_POR_OMISION, LINEAS_POR_OMISION } from './fase-tokens.mjs';
import { lineaDeFase } from './informe.mjs';

const RE_ENTERO = /^[0-9]{1,6}$/;
const rutaLimpia = (v) => typeof v === 'string' && path.isAbsolute(v) && path.normalize(v) === v && !v.includes('..');

/** @returns {{ok: true, valor: object}|{ok: false}} */
export function leerArgumentos(argv) {
  const valor = { salida: null, tmp: null, conversaciones: CONVERSACIONES_POR_OMISION, lineas: LINEAS_POR_OMISION };
  if (!Array.isArray(argv) || argv.length % 2 !== 0) return { ok: false };
  const vistas = new Set();
  for (let i = 0; i < argv.length; i += 2) {
    const [opcion, texto] = [argv[i], argv[i + 1]];
    if (vistas.has(opcion)) return { ok: false };
    vistas.add(opcion);
    if (opcion === '--salida' && rutaLimpia(texto)) valor.salida = texto;
    else if (opcion === '--tmp' && rutaLimpia(texto)) valor.tmp = texto;
    else if ((opcion === '--conversaciones' || opcion === '--lineas') && RE_ENTERO.test(texto) && Number(texto) > 0) valor[opcion.slice(2)] = Number(texto);
    else return { ok: false };
  }
  return valor.salida === null ? { ok: false } : { ok: true, valor };
}

/** Mide y limpia siempre. @returns {Promise<object>} el resultado de la fase 5 */
export async function medirTokens(valor, { escribir = (l) => { process.stdout.write(`${l}\n`); } } = {}) {
  const ctx = crearContexto({ ...valor }, { escribir });
  try {
    const resultado = await faseTokens(ctx, { conversaciones: valor.conversaciones, lineas: valor.lineas });
    fs.mkdirSync(valor.salida, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(valor.salida, 'fase5-tokens.json'), `${JSON.stringify(resultado, null, 2)}\n`, { mode: 0o600 });
    escribir(lineaDeFase(resultado));
    return resultado;
  } finally {
    await ctx.limpiar();
  }
}

function esElPrograma() {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esElPrograma()) {
  const r = leerArgumentos(process.argv.slice(2));
  if (!r.ok) { process.stderr.write('parametros invalidos\n'); process.exit(2); }
  medirTokens(r.valor).then(() => process.exit(0), () => { process.stderr.write('la medicion fallo\n'); process.exit(1); });
}
