// Extractor de pasos de workflows de GitHub Actions, sin dependencias.
// Saca el bloque `run` de un paso por su `name:` exacto, para correrlo en local con bash:
// lo que se prueba es exactamente lo que está en el workflow, sin copiar su lógica.
// Falla si el paso no existe, si hay dos con ese nombre, si no tiene `run` (solo cuenta el `run:`
// al nivel de las claves de `name:`), si tiene dos, si el escalar no es `|`/`|-`/`|+` o texto plano
// de una línea, si el archivo trae CRLF o si el bloque trae `${{` (inyección).

const sangria = (linea) => linea.length - linea.trimStart().length;
const esBlanca = (linea) => linea.trim() === '';
const sinComillas = (v) => v.trim().replace(/^(["'])(.*)\1$/, '$2');

/** Líneas de cada paso cuyo `- name:` coincide exactamente con `nombre`. */
function pasosConNombre(lineas, nombre) {
  const pasos = [];
  lineas.forEach((linea, i) => {
    const m = /^(\s*)-\s+name:\s*(.*)$/.exec(linea);
    if (!m || sinComillas(m[2]) !== nombre) return;
    let fin = i + 1;
    while (fin < lineas.length && (esBlanca(lineas[fin]) || sangria(lineas[fin]) > m[1].length)) fin += 1;
    pasos.push(lineas.slice(i, fin));
  });
  return pasos;
}

/** Quita la sangría base (la de la primera línea con texto) y recorta las líneas en blanco finales; termina en «\n». */
function desindentar(lineas, nombre) {
  const base = sangria(lineas.find((l) => !esBlanca(l)));
  if (lineas.some((l) => !esBlanca(l) && sangria(l) < base)) {
    throw new Error(`el run del paso «${nombre}» tiene una línea con menos sangría que la primera del bloque`);
  }
  const cuerpo = lineas.map((l) => (esBlanca(l) ? '' : l.slice(base)));
  while (cuerpo.length > 0 && cuerpo[cuerpo.length - 1] === '') cuerpo.pop();
  return `${cuerpo.join('\n')}\n`;
}

/** Rechaza el estilo flujo (`- { ... }`, `- [ ... ]`, `steps: [ ... ]`): este lector no lo ve y dejaría pasar un `${{`. */
function rechazarEstiloFlujo(texto) {
  if (texto.includes('\r')) throw new Error('fin de línea CRLF no soportado: convierta el workflow a LF');
  if (/^\s*-\s*[{[]/m.test(texto) || /^\s*steps:\s*[{[]/m.test(texto)) {
    throw new Error('estilo flujo no soportado en la lista de pasos (`- {`, `- [` o `steps: [`): use el estilo de bloque');
  }
}

/** Sangría de las claves del paso: la columna donde empieza `name:` en `- name:`. */
function sangriaDeClaves(primera) {
  const m = /^(\s*-\s+)name:/.exec(primera);
  return m[1].length;
}

/** Valor del `run` de un paso: bloque `|`, `|-`, `|+` o un escalar plano de una línea. Lo demás se rechaza. */
function leerRun(paso, nombre) {
  const nivel = sangriaDeClaves(paso[0]);
  const indices = paso.flatMap((l, k) => (sangria(l) === nivel && /^run:/.test(l.trimStart()) ? [k] : []));
  if (indices.length === 0) throw new Error(`el paso «${nombre}» no tiene run`);
  if (indices.length > 1) throw new Error(`el paso «${nombre}» tiene más de un run`);
  const i = indices[0];
  const valor = paso[i].trimStart().replace(/^run:\s*/, '').trimEnd();
  const noSoportado = (que) => new Error(`escalar de run no soportado en el paso «${nombre}»: ${que} (use |, |- , |+ o un texto plano de una línea)`);
  if (/^\|[+-]?$/.test(valor)) {
    let fin = i + 1;
    while (fin < paso.length && (esBlanca(paso[fin]) || sangria(paso[fin]) > nivel)) fin += 1;
    const cuerpo = paso.slice(i + 1, fin);
    if (cuerpo.every(esBlanca)) throw new Error(`el run del paso «${nombre}» está vacío`);
    return desindentar(cuerpo, nombre);
  }
  if (valor === '') throw noSoportado('run sin valor en la misma línea');
  if (/^[|>]/.test(valor)) throw noSoportado(`«${valor}»`);
  if (/^["'`{\[&*!%@]/.test(valor)) throw noSoportado(`valor que empieza con «${valor[0]}»`);
  if (/\s#/.test(valor)) throw noSoportado('comentario « #» en el texto plano');
  const siguiente = paso.slice(i + 1).find((l) => !esBlanca(l));
  if (siguiente !== undefined && sangria(siguiente) > nivel) throw noSoportado('texto plano de varias líneas (continuación más sangrada)');
  return `${valor}\n`;
}

/**
 * Devuelve el bloque `run` del paso `nombre` (sin sangría, terminado en salto de línea).
 * @param {string} texto contenido del workflow
 * @param {string} nombre valor exacto del `name:` del paso
 */
export function extraerRun(texto, nombre) {
  rechazarEstiloFlujo(texto);
  const pasos = pasosConNombre(texto.split('\n'), nombre);
  if (pasos.length === 0) throw new Error(`no existe el paso «${nombre}»`);
  if (pasos.length > 1) throw new Error(`hay más de un paso llamado «${nombre}»`);
  const run = leerRun(pasos[0], nombre);
  if (run.includes('${{')) throw new Error(`el run del paso «${nombre}» trae \${{ }}: páselo por env:`);
  return run;
}

/** Cantidad de claves `run:` de paso: solo las de la sangría de las claves de cada elemento de lista (`- clave:`). */
export function cuentaRuns(texto) {
  const lineas = texto.split('\n');
  let total = 0;
  lineas.forEach((linea, i) => {
    const m = /^(\s*)(-\s+)([\w-]+):/.exec(linea);
    if (!m) return;
    const nivel = m[1].length + m[2].length;
    if (m[3] === 'run') total += 1;
    for (let k = i + 1; k < lineas.length && (esBlanca(lineas[k]) || sangria(lineas[k]) > m[1].length); k += 1) {
      if (sangria(lineas[k]) === nivel && /^run:/.test(lineas[k].trimStart())) total += 1;
    }
  });
  return total;
}

/** Nombres (en orden, con repetidos) de TODOS los pasos `- name:` que tienen un `run:` propio. */
export function nombresDePasosConRun(texto) {
  rechazarEstiloFlujo(texto);
  const lineas = texto.split('\n');
  const nombres = [];
  lineas.forEach((linea, i) => {
    const m = /^(\s*)-\s+name:\s*(.*)$/.exec(linea);
    if (!m) return;
    const paso = pasosConNombre(lineas.slice(i), sinComillas(m[2]))[0];
    const nivel = sangriaDeClaves(paso[0]);
    if (paso.some((l) => sangria(l) === nivel && /^run:/.test(l.trimStart()))) nombres.push(sinComillas(m[2]));
  });
  return nombres;
}
