/**
 * Lineas de transcripcion INVENTADAS (formato JSONL de las sesiones que lee el recolector) y contenido de un
 * archivo grande a partir de un bloque que se repite. Todo determinista y sin datos reales: textos de relleno de
 * una lista corta, herramientas y rutas inventadas.
 */
import { SEGUNDO_MS, MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';

const KIB = 1024;
const BLOQUE_MAXIMO_BYTES = 256 * KIB;
const LINEA_MAXIMA_BYTES = 12 * KIB;
const LINEA_MINIMA_BYTES = 300;
const SOBRECOSTO_LINEA = 220;
const FRACCION_LINEA_MAXIMA = 8;
const VENTANA_BLOQUE_MS = 23 * HORA_MS;
const PALABRAS = ['alfa', 'beta', 'gama', 'delta', 'sigma', 'omega', 'lambda', 'kappa', 'tau', 'rho', 'zeta', 'eta', 'iota', 'nu', 'xi', 'pi'];
const ROTACION = ['usuario', 'asistente', 'bash', 'resultado', 'asistente', 'lectura', 'resultado', 'asistente', 'usuario', 'resultado'];
const PASO_MAXIMO_MS = 7 * SEGUNDO_MS;
const CADA_MENSAJE = 40;
const CADA_INTEGRACION = 50;

/** Congruencial lineal pequeno: la misma semilla da siempre el mismo relleno. */
function azar(semilla) {
  let s = semilla >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** @returns {string} texto de relleno de `largo` caracteres (palabras de la lista) */
function relleno(largo, siguiente) {
  const palabras = [];
  let total = 0;
  while (total < largo) {
    const p = PALABRAS[Math.floor(siguiente() * PALABRAS.length)];
    palabras.push(p);
    total += p.length + 1;
  }
  return palabras.join(' ').slice(0, largo);
}

const base = (id, ms, tipo) => ({ type: tipo, sessionId: id, timestamp: new Date(ms).toISOString() });
const asistente = (id, ms, bloques) => ({ ...base(id, ms, 'assistant'), message: { role: 'assistant', content: bloques } });
const herramienta = (name, input) => ({ type: 'tool_use', id: 'toolu_inventado', name, input });

/** Una linea (objeto) suelta: la usan el bloque y el script de cambios. */
export function lineaDeTexto({ id, ms, texto }) {
  return JSON.stringify(asistente(id, ms, [{ type: 'text', text: texto }]));
}

/**
 * La linea de la marca de la medicion punta a punta: un `SendMessage` saliente, una llamada `gh pr view <texto>` y la frase
 * del agente `texto`. El texto de un SendMessage ya no sale del recolector (privacidad), y la frase del agente la pisan los
 * cambios de fondo en la misma transcripcion; la llamada deja su marca (un numero de PR) en un evento INTEGRACION que se
 * queda en la foto. Con un `texto` que no es un numero, la llamada sale sin objetivo.
 */
export function lineaDeMensaje({ id, ms, texto }) {
  return JSON.stringify(asistente(id, ms, [
    herramienta('SendMessage', { to: 'Líder de Fábrica', message: texto, summary: 'resumen inventado' }),
    herramienta('Bash', { command: `gh pr view ${texto} --json state` }),
    { type: 'text', text: texto },
  ]));
}

/** Objeto de la linea `i` del bloque, sin hora todavia; `largo` es el tamano de su relleno. */
function lineaDelBloque(id, i, largo, siguiente) {
  const tipo = ROTACION[i % ROTACION.length];
  const texto = relleno(largo, siguiente);
  if (i > 0 && i % CADA_MENSAJE === 0) return (ms) => asistente(id, ms, [herramienta('SendMessage', { to: 'Líder de Fábrica', message: `Mensaje inventado ${i} ${texto.slice(0, 80)}`, summary: 'resumen inventado' })]);
  if (i > 0 && i % CADA_INTEGRACION === 0) return (ms) => asistente(id, ms, [herramienta('Bash', { command: `gh pr view ${i} --json state` })]);
  if (tipo === 'usuario') return (ms) => ({ ...base(id, ms, 'user'), message: { role: 'user', content: texto } });
  if (tipo === 'asistente') return (ms) => asistente(id, ms, [{ type: 'text', text: texto }]);
  if (tipo === 'bash') return (ms) => asistente(id, ms, [herramienta('Bash', { command: `ls ${texto.slice(0, 30)}` })]);
  if (tipo === 'lectura') return (ms) => asistente(id, ms, [herramienta('Read', { file_path: `/inventado/${texto.slice(0, 20).replaceAll(' ', '-')}.txt` })]);
  return (ms) => ({ ...base(id, ms, 'user'), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_inventado', content: texto }] } });
}

/**
 * Bloque de lineas validas de una sesion, de unos `bytes` (hasta `BLOQUE_MAXIMO_BYTES`), con horas crecientes
 * que terminan en `hastaMs` y empiezan dentro de las 23 h anteriores.
 * @returns {Buffer}
 */
export function bloqueDeSesion({ id, semilla, hastaMs, bytes, maximoLinea }) {
  const siguiente = azar(semilla);
  const objetivo = Math.min(bytes, BLOQUE_MAXIMO_BYTES);
  const fabricas = [];
  let total = 0;
  while (total < objetivo) {
    const largo = Math.max(LINEA_MINIMA_BYTES, Math.floor(siguiente() * maximoLinea));
    fabricas.push(lineaDelBloque(id, fabricas.length, largo, siguiente));
    total += largo + SOBRECOSTO_LINEA;
  }
  const paso = Math.min(PASO_MAXIMO_MS, Math.floor(VENTANA_BLOQUE_MS / fabricas.length));
  const lineas = fabricas.map((f, i) => JSON.stringify(f(hastaMs - MINUTO_MS - (fabricas.length - 1 - i) * paso)));
  return Buffer.from(`${lineas.join('\n')}\n`);
}

/**
 * Contenido de una transcripcion de a lo sumo `bytes`, hecho de repetir un bloque propio de la sesion y cortado en
 * la ultima linea completa.
 * @returns {Buffer}
 */
export function contenidoDeTranscripcion({ id, semilla, hastaMs, bytes }) {
  const maximoLinea = Math.max(LINEA_MINIMA_BYTES, Math.min(LINEA_MAXIMA_BYTES, Math.floor(bytes / FRACCION_LINEA_MAXIMA) - SOBRECOSTO_LINEA));
  const bloque = bloqueDeSesion({ id, semilla, hastaMs, bytes, maximoLinea });
  const salida = Buffer.allocUnsafe(bytes);
  for (let desde = 0; desde < bytes; desde += bloque.length) bloque.copy(salida, desde, 0, Math.min(bloque.length, bytes - desde));
  const ultimo = salida.lastIndexOf(0x0a);
  return salida.subarray(0, ultimo + 1);
}
