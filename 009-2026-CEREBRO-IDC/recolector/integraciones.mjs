/**
 * Integraciones: la tabla CERRADA que decide si una llamada de herramienta de un agente es una
 * INTEGRACION y con que nodo (`gh` -> github, `ssh` -> vps, `cloudflared`/`wrangler`/`cloudflare` ->
 * cloudflare, MCP de gmail/drive/calendar -> google_mcp, telegram -> telegram; todo lo demas no lo
 * es). Es el unico lugar donde vive esa tabla y el del interruptor `--integracion-detalle`.
 *
 * Sale de una llamada solo: `herramienta` (nombre o comando con su subcomando, SIN argumentos),
 * `objetivo` (el blanco legible: numero de PR o issue, host, destinatario o id de documento; nunca el
 * resto de los argumentos) y `detalle` (el comando completo, solo con el interruptor en `si`).
 * Todo valor que sale se arma con un patron estricto o de una lista; lo que no cuadra es `null`.
 * Limite declarado: solo reconoce las formas de esta tabla.
 */
import { congelar } from './resultado.mjs';
import { cortar } from './texto.mjs';

export const INTEGRACIONES = congelar(['github', 'google_mcp', 'vps', 'cloudflare', 'telegram']);

/** Valor por omision de `--integracion-detalle`. */
export const DETALLE_OMISION = 'no';

const TOPE_HERRAMIENTA = 80;
const TOPE_OBJETIVO = 300;
const TOPE_DETALLE = 4000;

/**
 * @param {unknown} valor texto de `--integracion-detalle`
 * @returns {boolean|null} `true` con `si`, `false` con `no`, `null` si es otra cosa
 */
export function leerDetalle(valor) {
  if (valor === 'si') return true;
  return valor === 'no' ? false : null;
}

// ---------- una linea de comando, sin shell ----------

const SEPARADORES = new Set([';', '|', '&', '\n', '(', ')']);

/** Parte un comando en tramos de palabras; respeta comillas simples y dobles y la barra invertida. */
function tramos(comando) {
  const salida = [];
  let tramo = [];
  let palabra = '';
  let hay = false;
  let comilla = null;
  const cerrarPalabra = () => { if (hay) tramo.push(palabra); palabra = ''; hay = false; };
  const cerrarTramo = () => { cerrarPalabra(); if (tramo.length > 0) salida.push(tramo); tramo = []; };
  for (let i = 0; i < comando.length; i += 1) {
    const c = comando[i];
    if (comilla !== null) {
      if (c === comilla) comilla = null;
      else if (c === '\\' && comilla === '"' && i + 1 < comando.length) { palabra += comando[i + 1]; i += 1; } else palabra += c;
    } else if (c === '"' || c === "'") { comilla = c; hay = true; } else if (c === '\\' && i + 1 < comando.length) { palabra += comando[i + 1]; hay = true; i += 1; } else if (SEPARADORES.has(c)) cerrarTramo();
    else if (/\s/.test(c)) cerrarPalabra();
    else { palabra += c; hay = true; }
  }
  cerrarTramo();
  return salida;
}

const PREFIJOS = new Set(['sudo', 'env', 'time', 'nohup', 'command', 'exec', 'npx', 'bunx', 'nice', 'timeout', 'xargs']);
const RE_ASIGNACION = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** El ejecutable del tramo (sin ruta) y lo que le sigue. */
function ejecutableDe(tramo) {
  let i = 0;
  while (i < tramo.length) {
    const t = tramo[i];
    const nombre = t.split('/').at(-1);
    if (RE_ASIGNACION.test(t)) i += 1;
    else if (PREFIJOS.has(nombre)) {
      i += 1;
      while (i < tramo.length && tramo[i].startsWith('-')) i += 1;
    } else return { nombre, resto: tramo.slice(i + 1) };
  }
  return null;
}

// ---------- subcomandos y blancos, solo de listas y patrones ----------

const SUBCOMANDOS = congelar({
  gh: new Set(['pr', 'issue', 'repo', 'run', 'release', 'workflow', 'api', 'auth', 'gist', 'search', 'status', 'browse', 'label', 'project', 'secret', 'variable', 'cache']),
  gh2: new Set(['list', 'view', 'create', 'merge', 'checkout', 'comment', 'close', 'diff', 'edit', 'ready', 'review', 'status', 'checks', 'reopen', 'watch', 'rerun', 'cancel', 'clone', 'fork', 'download', 'token', 'login', 'refresh', 'prs', 'issues', 'repos', 'code', 'commits']),
  nube: new Set(['pages', 'deploy', 'dev', 'publish', 'whoami', 'login', 'logout', 'tunnel', 'run', 'list', 'create', 'delete', 'route', 'ip', 'dns', 'access', 'kv', 'secret', 'd1', 'r2', 'queues', 'tail', 'versions', 'info', 'status', 'version']),
  generico: new Set(['git', 'npm', 'pnpm', 'yarn', 'docker', 'kubectl', 'systemctl', 'brew', 'cargo', 'go', 'make', 'launchctl']),
});
const RE_SUBCOMANDO = /^[a-z][a-z-]{0,20}$/;
const RE_NUMERO = /^#?([0-9]{1,9})$/;
const RE_URL_NUMERO = /^https?:\/\/[^\s?#]+\/(?:pull|issues)\/([0-9]{1,9})(?:[/?#].*)?$/;
const RE_REPO = /^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/;
const RE_ENDPOINT = /^[A-Za-z0-9._/{}:-]{1,300}$/;
const RE_HOST = /^[A-Za-z0-9]([A-Za-z0-9._-]{0,251}[A-Za-z0-9])?$/;
const OPCIONES_SSH_CON_VALOR = new Set(['-B', '-b', '-c', '-D', '-E', '-e', '-F', '-I', '-i', '-J', '-L', '-l', '-m', '-O', '-o', '-p', '-Q', '-R', '-S', '-W', '-w']);

const positivos = (resto) => resto.filter((t) => !t.startsWith('-'));

/** `gh <grupo> <accion> [blanco]` */
function describirGh(resto) {
  const [grupo, accion, ...mas] = positivos(resto);
  if (!SUBCOMANDOS.gh.has(grupo)) return { herramienta: 'gh', objetivo: null };
  if (grupo === 'api') {
    const endpoint = (accion ?? '').split('?')[0];
    return { herramienta: 'gh api', objetivo: RE_ENDPOINT.test(endpoint) ? endpoint : null };
  }
  if (!SUBCOMANDOS.gh2.has(accion)) return { herramienta: `gh ${grupo}`, objetivo: null };
  const blanco = mas[0] ?? '';
  const n = RE_NUMERO.exec(blanco) ?? RE_URL_NUMERO.exec(blanco);
  let objetivo = n === null ? null : n[1];
  if (objetivo === null && grupo === 'repo' && RE_REPO.test(blanco)) objetivo = blanco;
  return { herramienta: `gh ${grupo} ${accion}`, objetivo };
}

/** `ssh [opciones] [usuario@]host [comando]`: el objetivo es solo el host. */
function describirSsh(resto) {
  for (let i = 0; i < resto.length; i += 1) {
    if (OPCIONES_SSH_CON_VALOR.has(resto[i])) { i += 1; continue; }
    if (resto[i].startsWith('-')) continue;
    const host = resto[i].includes('@') ? resto[i].slice(resto[i].lastIndexOf('@') + 1) : resto[i];
    return { herramienta: 'ssh', objetivo: RE_HOST.test(host) ? host : null };
  }
  return { herramienta: 'ssh', objetivo: null };
}

/** `wrangler|cloudflared <subcomandos...>`: sin objetivo. */
function describirNube(nombre, resto) {
  const subs = [];
  for (const t of positivos(resto)) {
    if (subs.length >= 2 || !SUBCOMANDOS.nube.has(t)) break;
    subs.push(t);
  }
  return { herramienta: [nombre, ...subs].join(' '), objetivo: null };
}

/** El comando de un tramo, sin argumentos: ejecutable y, en unos pocos, su subcomando. */
function herramientaDeComando({ nombre, resto }) {
  const primero = positivos(resto)[0];
  const conSub = SUBCOMANDOS.generico.has(nombre) && RE_SUBCOMANDO.test(primero ?? '');
  return conSub ? `${nombre} ${primero}` : nombre;
}

/** @returns {{para: string, herramienta: string, objetivo: string|null}|null} la primera integracion de un comando */
function integracionDeComando(comando) {
  for (const tramo of tramos(comando)) {
    const e = ejecutableDe(tramo);
    if (e === null) continue;
    if (e.nombre === 'gh') return { para: 'github', ...describirGh(e.resto) };
    if (e.nombre === 'ssh') return { para: 'vps', ...describirSsh(e.resto) };
    if (e.nombre === 'wrangler' || e.nombre === 'cloudflared') return { para: 'cloudflare', ...describirNube(e.nombre, e.resto) };
    if (e.nombre.toLowerCase().includes('telegram')) return { para: 'telegram', herramienta: cortar(e.nombre, TOPE_HERRAMIENTA), objetivo: null };
    if ((e.nombre === 'curl' || e.nombre === 'wget') && e.resto.some((t) => t.toLowerCase().includes('api.telegram.org'))) {
      return { para: 'telegram', herramienta: e.nombre, objetivo: null };
    }
  }
  return null;
}

// ---------- herramientas MCP ----------

const CLAVES_DESTINATARIO = ['to', 'recipient', 'destinatario'];
const CLAVES_ID = ['fileId', 'file_id', 'documentId', 'document_id', 'spreadsheetId', 'eventId', 'messageId', 'threadId', 'chat_id', 'id'];
const RE_BLANCO_MCP = /^[A-Za-z0-9@._+-]{1,300}$/;

function nodoDeMcp(nombre) {
  const n = nombre.toLowerCase();
  if (/gmail|drive|calendar/.test(n)) return 'google_mcp';
  if (n.includes('telegram')) return 'telegram';
  return n.includes('cloudflare') ? 'cloudflare' : null;
}

/** El primer valor legible entre las claves dadas: texto o numero que cabe en el tope y cuadra con el patron. */
function blancoDeMcp(entrada) {
  for (const clave of [...CLAVES_DESTINATARIO, ...CLAVES_ID]) {
    let v = entrada[clave];
    if (Array.isArray(v)) [v] = v;
    if (typeof v === 'number' && Number.isSafeInteger(v)) v = String(v);
    if (typeof v === 'string' && RE_BLANCO_MCP.test(v)) return v;
  }
  return null;
}

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * @param {{nombre: unknown, entrada: unknown}|null|undefined} llamada un bloque `tool_use`
 * @param {{detalle: boolean}} opciones el interruptor `--integracion-detalle`
 * @returns {{para: string, herramienta: string, objetivo: string|null, detalle: string|null}|null} `null` si no es integracion
 */
export function clasificarLlamada(llamada, { detalle }) {
  if (!esObjeto(llamada) || typeof llamada.nombre !== 'string') return null;
  const entrada = esObjeto(llamada.entrada) ? llamada.entrada : {};
  let hallada = null;
  let completo = null;
  if (llamada.nombre === 'Bash' && typeof entrada.command === 'string') {
    hallada = integracionDeComando(entrada.command);
    completo = entrada.command;
  } else if (llamada.nombre.startsWith('mcp__')) {
    const para = nodoDeMcp(llamada.nombre);
    hallada = para === null ? null : { para, herramienta: llamada.nombre, objetivo: blancoDeMcp(entrada) };
    completo = JSON.stringify(entrada);
  }
  if (hallada === null) return null;
  return {
    para: hallada.para,
    herramienta: cortar(hallada.herramienta, TOPE_HERRAMIENTA),
    objetivo: hallada.objetivo === null || hallada.objetivo.length > TOPE_OBJETIVO ? null : hallada.objetivo,
    detalle: detalle === true ? cortar(completo, TOPE_DETALLE) : null,
  };
}

const CAMPOS_ARCHIVO = ['file_path', 'notebook_path'];
const RE_ARCHIVO = /^[^\x00-\x1f\x7f]{1,300}$/;
const RE_NOMBRE_DESTINO = /^[^\x00-\x1f\x7f]{1,80}$/;

/**
 * Lo que una llamada hizo, en una linea: la herramienta y su objetivo, nunca el resto de los argumentos.
 * @param {{nombre: unknown, entrada: unknown}|null|undefined} llamada
 * @returns {string|null}
 */
export function accionDeLlamada(llamada) {
  if (!esObjeto(llamada) || typeof llamada.nombre !== 'string' || llamada.nombre === '') return null;
  const entrada = esObjeto(llamada.entrada) ? llamada.entrada : {};
  const integracion = clasificarLlamada(llamada, { detalle: false });
  if (integracion !== null) return integracion.objetivo === null ? integracion.herramienta : `${integracion.herramienta} · ${integracion.objetivo}`;
  if (llamada.nombre === 'Bash' && typeof entrada.command === 'string') {
    const e = tramos(entrada.command).map(ejecutableDe).find((x) => x !== null);
    return e === undefined ? 'Bash' : cortar(herramientaDeComando(e), TOPE_HERRAMIENTA);
  }
  const campo = CAMPOS_ARCHIVO.find((c) => typeof entrada[c] === 'string' && RE_ARCHIVO.test(entrada[c]));
  if (campo !== undefined) return cortar(`${llamada.nombre} · ${entrada[campo]}`, TOPE_OBJETIVO);
  if (llamada.nombre === 'SendMessage' && typeof entrada.to === 'string' && RE_NOMBRE_DESTINO.test(entrada.to)) return `SendMessage · ${entrada.to}`;
  return cortar(llamada.nombre, TOPE_HERRAMIENTA);
}

/**
 * La llamada mas reciente de cada nodo de integracion.
 * @param {ReadonlyArray<{ms: number, para: string, herramienta: string, objetivo: string|null}>} llamadas
 * @returns {Record<string, {ms: number, texto: string}>}
 */
export function ultimaPorNodo(llamadas) {
  const ultimas = {};
  for (const l of llamadas) {
    if (l.ms > (ultimas[l.para]?.ms ?? 0)) ultimas[l.para] = { ms: l.ms, texto: l.objetivo === null ? l.herramienta : `${l.herramienta} · ${l.objetivo}` };
  }
  return ultimas;
}
