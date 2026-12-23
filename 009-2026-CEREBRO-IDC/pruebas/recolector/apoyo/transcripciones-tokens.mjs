// Apoyo de las pruebas de tokens por rol: transcripciones INVENTADAS (líneas `assistant` con `usage`, títulos y mensajes entrantes)
// escritas en carpetas temporales. Nada del disco real.
import fs from 'node:fs';
import path from 'node:path';
import { instanteBogota } from '../../../recolector/tiempo.mjs';

export const instante = (dia, hora, minuto = 0, mes = 12, anio = 2026) => instanteBogota({ anio, mes, dia, hora, minuto });
export const AHORA = instante(17, 23, 59);

/** Una línea `assistant` con su `usage`; `uso` en el orden salida, entrada, caché escrita, caché leída. */
export function linea({ ms, id = 'msg_a', req = 'req_a', uso = [20, 10, 30, 40], sesion = 'conv-inventada-1', extra = {} }) {
  const [salida, entrada, escrita, leida] = uso;
  return JSON.stringify({
    type: 'assistant', sessionId: sesion, uuid: `u-${id}-${ms}`, requestId: req, timestamp: new Date(ms).toISOString(),
    message: { id, model: 'modelo-inventado', usage: { input_tokens: entrada, output_tokens: salida, cache_creation_input_tokens: escrita, cache_read_input_tokens: leida } },
    ...extra,
  });
}

/** La línea sin actividad con el título que se puso la conversación. */
export const lineaTitulo = (sesion, titulo) => JSON.stringify({ type: 'custom-title', customTitle: titulo, sessionId: sesion });

/** Un mensaje entrante: la conversación `sesion` recibe un aviso de `deSesion`, que se llama `deNombre`. */
export function lineaEntrante({ ms, sesion, deNombre, deSesion }) {
  return JSON.stringify({
    type: 'user', sessionId: sesion, timestamp: new Date(ms).toISOString(), uuid: `e-${sesion}-${ms}`,
    message: { role: 'user', content: `<cross-session-message from-name="${deNombre}" from-session="${deSesion}">hola inventado</cross-session-message>` },
  });
}

/**
 * Escribe conversaciones inventadas bajo `raiz/<carpeta>/<conv>.jsonl` y, si traen `sub`, bajo `<conv>/subagents/<x>.jsonl`.
 * @param {string} raiz
 * @param {Array<{carpeta?: string, conv: string, lineas?: string[], sub?: Record<string, string[]>}>} conversaciones
 * @param {number} [mtimeMs] la hora de modificación de todos (por omisión, la de `AHORA`)
 */
export function montar(raiz, conversaciones, mtimeMs = AHORA) {
  const hora = new Date(mtimeMs);
  for (const { carpeta = 'proyecto-inventado-uno', conv, lineas = [], sub = {} } of conversaciones) {
    const dir = path.join(raiz, carpeta);
    fs.mkdirSync(path.join(dir, conv, 'subagents'), { recursive: true });
    const archivos = [[path.join(dir, `${conv}.jsonl`), lineas], ...Object.entries(sub).map(([n, l]) => [path.join(dir, conv, 'subagents', `${n}.jsonl`), l])];
    for (const [ruta, texto] of archivos) {
      fs.writeFileSync(ruta, texto.length === 0 ? '' : `${texto.join('\n')}\n`);
      fs.utimesSync(ruta, hora, hora);
    }
  }
}
