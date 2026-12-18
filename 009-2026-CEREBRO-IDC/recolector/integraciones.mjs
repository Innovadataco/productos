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
import { esDireccionOSesion, quitarUuid } from './direcciones.mjs';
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

const RE_ASIGNACION = /^[A-Za-z_][A-Za-z0-9_]*=/;
const RE_DURACION = /^[0-9]+(\.[0-9]+)?[smhd]?$/;
const conjunto = (...t) => new Set(t);

/**
 * Prefijos que se saltan SOLO por su forma conocida (lista permitida): sus opciones con valor, sus opciones
 * sin valor y, si aplica, asignaciones `VAR=valor` o una duracion. Una opcion que no esta en la lista, o un
 * valor que falta, es forma desconocida: la accion queda en el nombre del prefijo y nada mas.
 */
const PREFIJOS = congelar({
  sudo: { valor: conjunto('-u', '-g', '-C', '-h', '-p', '-r', '-t', '-U', '-D', '-R'), bool: conjunto('-E', '-H', '-n', '-S', '-s', '-i', '-b', '-k', '-K', '-P', '-A', '-B', '-v'), asignaciones: true },
  timeout: { valor: conjunto('-s', '-k'), bool: conjunto('--foreground', '--preserve-status', '-v', '--verbose'), duracion: true },
  xargs: { valor: conjunto('-I', '-n', '-P', '-L', '-d', '-E', '-s', '-a'), bool: conjunto('-0', '-r', '-t', '-p', '-x') },
  nice: { valor: conjunto('-n'), bool: conjunto() },
  env: { valor: conjunto('-u', '-C'), bool: conjunto('-i', '-0', '-v'), asignaciones: true },
  nohup: { valor: conjunto(), bool: conjunto() },
  time: { valor: conjunto(), bool: conjunto('-p', '-l') },
  command: { valor: conjunto(), bool: conjunto('-v', '-V', '-p') },
  exec: { valor: conjunto(), bool: conjunto('-c', '-l') },
  npx: { valor: conjunto(), bool: conjunto('-y', '--yes', '--no-install', '-q', '--quiet') },
  bunx: { valor: conjunto(), bool: conjunto('-y', '--yes') },
});

/** @returns {number} el indice del primer token tras las opciones del prefijo, o -1 si la forma no se reconoce */
function saltarPrefijo(tramo, desde, def) {
  let i = desde;
  while (i < tramo.length) {
    const t = tramo[i];
    if (def.asignaciones === true && RE_ASIGNACION.test(t)) i += 1;
    else if (!t.startsWith('-')) break;
    else if (t === '--') { i += 1; break; } else if (def.valor.has(t)) {
      if (i + 1 >= tramo.length) return -1;
      i += 2;
    } else if (t.length > 2 && !t.startsWith('--') && def.valor.has(t.slice(0, 2))) i += 1;
    else if (def.bool.has(t)) i += 1;
    else return -1;
  }
  if (def.duracion === true) {
    if (i >= tramo.length || !RE_DURACION.test(tramo[i])) return -1;
    i += 1;
  }
  return i;
}

/** El ejecutable del tramo (sin ruta) y lo que le sigue; si un prefijo no se reconoce, el ejecutable es el prefijo. */
function ejecutableDe(tramo) {
  let i = 0;
  let via;
  while (i < tramo.length) {
    const t = tramo[i];
    const nombre = t.split('/').at(-1);
    const def = Object.hasOwn(PREFIJOS, nombre) ? PREFIJOS[nombre] : null;
    if (RE_ASIGNACION.test(t)) i += 1;
    else if (def !== null) {
      const siguiente = saltarPrefijo(tramo, i + 1, def);
      if (siguiente === -1 || siguiente >= tramo.length) return { nombre, resto: [] };
      if (via === undefined && (nombre === 'npx' || nombre === 'bunx')) via = nombre;
      i = siguiente;
    } else return via === undefined ? { nombre, resto: tramo.slice(i + 1) } : { nombre, resto: tramo.slice(i + 1), via };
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

const SUBS_NPM = ['run', 'test', 'ci', 'install', 'start', 'build', 'lint', 'init', 'update', 'ls'];
/** Subcomandos que salen, por comando: lo que no esta en su lista cerrada no sale (solo el comando). `make` no lleva. */
const SUBS_DE = congelar({
  git: conjunto('status', 'diff', 'log', 'add', 'commit', 'push', 'pull', 'fetch', 'checkout', 'switch', 'branch', 'merge', 'rebase', 'show', 'stash', 'worktree', 'tag', 'remote', 'reset', 'restore', 'clone', 'init', 'rev-parse', 'ls-files', 'grep', 'blame', 'config', 'cherry-pick', 'revert', 'mv', 'rm', 'describe', 'reflog', 'apply', 'bisect', 'clean'),
  npm: conjunto(...SUBS_NPM),
  pnpm: conjunto(...SUBS_NPM),
  yarn: conjunto(...SUBS_NPM),
  docker: conjunto('ps', 'run', 'build', 'compose', 'images', 'logs', 'exec', 'stop', 'start', 'pull', 'push', 'inspect'),
  kubectl: conjunto('get', 'describe', 'apply', 'logs', 'delete', 'exec', 'rollout'),
  systemctl: conjunto('status', 'start', 'stop', 'restart', 'reload', 'enable', 'disable', 'is-active'),
  brew: conjunto('install', 'update', 'upgrade', 'list', 'info', 'services', 'search'),
  cargo: conjunto('build', 'test', 'run', 'check', 'clippy', 'fmt'),
  go: conjunto('build', 'test', 'run', 'vet', 'fmt', 'mod'),
  make: conjunto(),
  launchctl: conjunto('list', 'load', 'unload', 'print', 'bootstrap', 'bootout', 'kickstart'),
});
const RE_NUMERO = /^#?([0-9]{1,9})$/;
const RE_URL_NUMERO = /^https?:\/\/[^\s?#]+\/(?:pull|issues)\/([0-9]{1,9})(?:[/?#].*)?$/;
const RE_OWNER = /^[A-Za-z0-9-]{1,39}$/;
const RE_REPO_NOMBRE = /^[A-Za-z0-9._-]{1,100}$/;
const RE_REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const RE_SEGMENTO = /^[A-Za-z0-9._-]{1,40}$/;
const RE_PALABRA = /^[a-z]{1,20}$/;
const LITERALES_GH = new Set(['{owner}', '{repo}', ':owner', ':repo']);
const MAXIMO_SEGMENTOS = 8;
const RE_ETIQUETA = /^[a-z0-9-]{1,63}$/;
const RE_TLD = /^[a-z]{2,63}$/;
const RE_IPV4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$/;
const TOPE_HOST = 253;
/** Un alias de ~/.ssh/config: una etiqueta de hasta 24 caracteres, en minúsculas, que empieza por letra. */
const RE_ALIAS = /^[a-z][a-z0-9-]{0,23}$/;

const cuadra = (re, v) => LITERALES_GH.has(v) || re.test(v);

/** `repos/<owner>/<repo>(/seg)*`, `orgs/<org>(/seg)*`, `user(/seg)*` o `search/<palabra>`; si no, `false`. */
function endpointValido(endpoint) {
  const p = endpoint.split('/');
  if (p.length > MAXIMO_SEGMENTOS) return false;
  const resto = (desde) => p.slice(desde).every((x) => cuadra(RE_SEGMENTO, x));
  if (p[0] === 'repos') return p.length >= 3 && cuadra(RE_OWNER, p[1]) && cuadra(RE_REPO_NOMBRE, p[2]) && resto(3);
  if (p[0] === 'orgs') return p.length >= 2 && cuadra(RE_OWNER, p[1]) && resto(2);
  if (p[0] === 'user') return resto(1);
  return p[0] === 'search' && p.length === 2 && RE_PALABRA.test(p[1]);
}

/** Un dominio (etiquetas y TLD alfabetico, al menos un punto), una IPv4 o un alias corto de ssh. */
function hostValido(host) {
  if (host.length > TOPE_HOST) return false;
  if (RE_IPV4.test(host) || RE_ALIAS.test(host)) return true;
  const e = host.toLowerCase().split('.');
  return e.length >= 2 && e.slice(0, -1).every((x) => RE_ETIQUETA.test(x) && !x.startsWith('-') && !x.endsWith('-')) && RE_TLD.test(e.at(-1));
}
const OPCIONES_SSH_CON_VALOR = new Set(['-B', '-b', '-c', '-D', '-E', '-e', '-F', '-I', '-i', '-J', '-L', '-l', '-m', '-O', '-o', '-p', '-Q', '-R', '-S', '-W', '-w']);

const positivos = (resto) => resto.filter((t) => !t.startsWith('-'));

/** Opciones de gh que NO llevan valor; toda otra opcion `-x` o `--x` (sin `=`) consume el token que la sigue. */
const GH_SIN_VALOR = congelar(new Set([
  '--squash', '--merge', '--rebase', '--draft', '--log', '--log-failed', '--comments', '--admin', '--auto', '--delete-branch',
  '--paginate', '--silent', '--include', '-i', '--verbose', '--slurp', '--force', '--fill', '--no-maintainer-edit', '--yes', '-y',
  '--help', '-h', '--public', '--private', '--internal', '--exit-status', '--disable-auto', '--clobber', '--prerelease', '--latest',
]));

/** Los tokens posicionales de gh: sin opciones y sin los valores de las opciones (en forma separada, `--x=v` o `-xv`). */
function posicionalesGh(resto) {
  const salida = [];
  for (let i = 0; i < resto.length; i += 1) {
    const t = resto[i];
    if (t === '--') { salida.push(...resto.slice(i + 1)); break; }
    if (!t.startsWith('-') || t === '-') salida.push(t);
    else if (GH_SIN_VALOR.has(t) || t.includes('=') || (t.length > 2 && !t.startsWith('--'))) continue;
    else i += 1;
  }
  return salida;
}

/** `gh <grupo> <accion> [blanco]` */
function describirGh(resto) {
  const [grupo, accion, ...mas] = posicionalesGh(resto);
  if (!SUBCOMANDOS.gh.has(grupo)) return { herramienta: 'gh', objetivo: null };
  if (grupo === 'api') {
    const endpoint = (accion ?? '').split('?')[0];
    return { herramienta: 'gh api', objetivo: endpointValido(endpoint) ? endpoint : null };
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
    return { herramienta: 'ssh', objetivo: hostValido(host) ? host : null };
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

/** Lista permitida de comandos que pueden salir como accion; todo otro primer token es solo `Bash`. */
const COMANDOS_CONOCIDOS = congelar(new Set([
  'gh', 'git', 'ssh', 'scp', 'rsync', 'npm', 'npx', 'node', 'python3', 'curl', 'wget', 'docker', 'cloudflared', 'wrangler', 'launchctl', 'make',
  'ls', 'cat', 'grep', 'find', 'sed', 'awk', 'cd', 'echo', 'test', 'bash', 'sh', 'zsh', 'plutil', 'md5', 'shasum', 'tar',
  ...SUBCOMANDOS.generico, ...Object.keys(PREFIJOS),
]));

/** El comando de un tramo, sin argumentos: ejecutable y, en unos pocos, su subcomando. */
function herramientaDeComando({ nombre, resto, via }) {
  if (via !== undefined) return via;
  if (!COMANDOS_CONOCIDOS.has(nombre)) return 'Bash';
  const primero = resto[0];
  const conSub = Object.hasOwn(SUBS_DE, nombre) && SUBS_DE[nombre].has(primero);
  return conSub ? `${nombre} ${primero}` : nombre;
}

/** Telegram por Bash: nombres exactos de ejecutable, o curl/wget hacia su API. Otro nombre con «telegram» no cuenta. */
const EJECUTABLES_TELEGRAM = congelar(new Set(['telegram-send', 'telegram-cli']));
const RE_URL_TELEGRAM = /^https?:\/\/api\.telegram\.org(?:[/?#:]|$)/i;

/**
 * @returns {boolean} un argumento `http(s)://...` cuyo host es el dominio propio o uno de sus subdominios. Solo
 * mira el host que `new URL()` entiende: el dominio en la ruta, la consulta, una cabecera o el usuario no cuenta.
 */
function esUrlDelDominio(argumento, dominio) {
  if (dominio === null || !/^https?:\/\//i.test(argumento)) return false;
  let host;
  try {
    host = new URL(argumento).hostname.toLowerCase();
  } catch {
    return false;
  }
  return host === dominio || host.endsWith(`.${dominio}`);
}

/** @returns {{para: string, herramienta: string, objetivo: string|null}|null} la primera integracion de un comando */
function integracionDeComando(comando, dominio) {
  for (const tramo of tramos(comando)) {
    const e = ejecutableDe(tramo);
    if (e === null) continue;
    if (e.nombre === 'gh') return { para: 'github', ...describirGh(e.resto) };
    if (e.nombre === 'ssh') return { para: 'vps', ...describirSsh(e.resto) };
    if (e.nombre === 'wrangler' || e.nombre === 'cloudflared') return { para: 'cloudflare', ...describirNube(e.nombre, e.resto) };
    if (EJECUTABLES_TELEGRAM.has(e.nombre)) return { para: 'telegram', herramienta: 'telegram', objetivo: null };
    if ((e.nombre === 'curl' || e.nombre === 'wget') && e.resto.some((t) => RE_URL_TELEGRAM.test(t))) {
      return { para: 'telegram', herramienta: e.nombre, objetivo: null };
    }
    // Sin objetivo: el host del dominio propio no sale a ninguna parte.
    if ((e.nombre === 'curl' || e.nombre === 'wget') && e.resto.some((t) => esUrlDelDominio(t, dominio))) {
      return { para: 'cloudflare', herramienta: e.nombre, objetivo: null };
    }
  }
  return null;
}

// ---------- herramientas MCP ----------

const CLAVES_DESTINATARIO = ['to', 'recipient', 'destinatario'];
const CLAVES_ID = [
  'fileId', 'file_id', 'documentId', 'document_id', 'spreadsheetId', 'spreadsheet_id', 'eventId', 'event_id', 'messageId', 'message_id',
  'threadId', 'thread_id', 'chat_id', 'id',
];
const RE_CORREO = /^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,5}$/;
const RE_ID_CORTO = /^[A-Za-z0-9_-]{1,24}$/;
const TOPE_CORREO = 80;
const TOPE_ELEMENTOS = 50;
const esDestinatario = (v) => (v.length <= TOPE_CORREO && RE_CORREO.test(v)) || RE_ID_CORTO.test(v);

/** Un conector de Google llega con un UUID (en minusculas) como nombre de servidor: `mcp__<uuid>__<herramienta>`. */
const RE_MCP_UUID = /^mcp__[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}__/i;
/** Lista CERRADA de herramientas de los conectores de Gmail, Calendar y Drive; con UUID, solo estas cuentan. */
const HERRAMIENTAS_GOOGLE = congelar(new Set([
  'apply_sensitive_message_label', 'apply_sensitive_thread_label', 'create_draft', 'create_label', 'delete_draft', 'delete_label',
  'download_gmail_attachment', 'forward', 'get_draft', 'get_message', 'get_thread', 'label_message', 'label_thread', 'list_drafts',
  'list_labels', 'mark_message_spam', 'mark_thread_spam', 'reply', 'search_threads', 'send_message', 'trash_message', 'trash_thread',
  'unlabel_message', 'unlabel_thread', 'unmark_message_spam', 'unmark_thread_spam', 'untrash_message', 'untrash_thread', 'update_draft',
  'update_label', 'update_message_labels',
  'create_event', 'delete_event', 'get_event', 'list_calendars', 'list_events', 'respond_to_event', 'search_events', 'suggest_time', 'update_event',
  'copy_file', 'create_file', 'download_file_content', 'get_file_metadata', 'get_file_permissions', 'get_shared_drive_metadata',
  'list_file_revisions', 'list_recent_files', 'list_shared_drives', 'read_file_content', 'request_access', 'search_files', 'share_file',
  'trash_file', 'update_file',
]));

/** @returns {{para: string, herramienta: string}|null|undefined} con servidor UUID decide solo la lista; `undefined` si no es forma UUID */
function mcpConUuid(nombre) {
  const prefijo = RE_MCP_UUID.exec(nombre)?.[0];
  if (prefijo === undefined) return undefined;
  const herramienta = nombre.slice(prefijo.length);
  // Un UUID en mayusculas tiene la forma, pero no es el de un conector real: no cuenta.
  return prefijo === prefijo.toLowerCase() && HERRAMIENTAS_GOOGLE.has(herramienta) ? { para: 'google_mcp', herramienta } : null;
}

function nodoDeMcp(nombre) {
  const n = nombre.toLowerCase();
  if (/gmail|drive|calendar/.test(n)) return 'google_mcp';
  if (n.includes('telegram')) return 'telegram';
  return n.includes('cloudflare') ? 'cloudflare' : null;
}

/** El primer valor legible entre las claves dadas: texto o numero que cabe en el tope y cuadra con el patron. */
function blancoDeMcp(entrada) {
  for (const clave of [...CLAVES_DESTINATARIO, ...CLAVES_ID]) {
    const v = entrada[clave];
    const patron = CLAVES_DESTINATARIO.includes(clave) ? esDestinatario : (x) => RE_ID_CORTO.test(x);
    const elementos = (Array.isArray(v) ? v.slice(0, TOPE_ELEMENTOS + 1) : [v]).map((x) => (typeof x === 'number' && Number.isSafeInteger(x) ? String(x) : x));
    if (elementos.length > 0 && elementos.length <= TOPE_ELEMENTOS && elementos.every((x) => typeof x === 'string' && patron(x))) return elementos[0];
  }
  return null;
}

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** El comando completo sin el dominio propio (que no debe quedar en ningun archivo de estado). */
const enmascarar = (comando, dominio) => (dominio === null ? comando : comando.replaceAll(new RegExp(dominio.replaceAll('.', '\\.'), 'gi'), '[dominio]'));

/**
 * @param {{nombre: unknown, entrada: unknown}|null|undefined} llamada un bloque `tool_use`
 * @param {{detalle: boolean, dominio?: string|null}} opciones el interruptor `--integracion-detalle` y el dominio propio (de la config)
 * @returns {{para: string, herramienta: string, objetivo: string|null, detalle: string|null}|null} `null` si no es integracion
 */
export function clasificarLlamada(llamada, { detalle, dominio = null }) {
  if (!esObjeto(llamada) || typeof llamada.nombre !== 'string') return null;
  const entrada = esObjeto(llamada.entrada) ? llamada.entrada : {};
  let hallada = null;
  let completo = null;
  if (llamada.nombre === 'Bash' && typeof entrada.command === 'string') {
    hallada = integracionDeComando(entrada.command, dominio);
    completo = enmascarar(entrada.command, dominio);
  } else if (llamada.nombre.startsWith('mcp__')) {
    const conUuid = mcpConUuid(llamada.nombre);
    const limpio = quitarUuid(llamada.nombre);
    const para = conUuid === undefined ? nodoDeMcp(limpio) : conUuid?.para ?? null;
    // Con UUID la herramienta es solo su nombre: el UUID no sale a la foto ni al estado.
    hallada = para === null ? null : { para, herramienta: conUuid?.herramienta ?? limpio, objetivo: blancoDeMcp(entrada) };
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
export const RE_NOMBRE_DESTINO = /^[^\x00-\x1f\x7f]{1,80}$/;

/**
 * Lo que una llamada hizo, en una linea: la herramienta y su objetivo, nunca el resto de los argumentos.
 * @param {{nombre: unknown, entrada: unknown}|null|undefined} llamada
 * @returns {string|null}
 */
export function accionDeLlamada(llamada) {
  if (!esObjeto(llamada) || typeof llamada.nombre !== 'string' || llamada.nombre === '') return null;
  const entrada = esObjeto(llamada.entrada) ? llamada.entrada : {};
  const nombre = quitarUuid(llamada.nombre).trim() || 'MCP'; // ningun UUID, con o sin guiones, sale en la accion
  const integracion = clasificarLlamada(llamada, { detalle: false });
  if (integracion !== null) return integracion.objetivo === null ? integracion.herramienta : `${integracion.herramienta} · ${integracion.objetivo}`;
  if (llamada.nombre === 'Bash' && typeof entrada.command === 'string') {
    const e = tramos(entrada.command).map(ejecutableDe).find((x) => x !== null);
    return e === undefined ? 'Bash' : cortar(herramientaDeComando(e), TOPE_HERRAMIENTA);
  }
  const campo = CAMPOS_ARCHIVO.find((c) => typeof entrada[c] === 'string' && RE_ARCHIVO.test(entrada[c]));
  if (campo !== undefined) return cortar(`${nombre} · ${entrada[campo]}`, TOPE_OBJETIVO);
  if (nombre === 'SendMessage' && typeof entrada.to === 'string' && !esDireccionOSesion(entrada.to) && RE_NOMBRE_DESTINO.test(entrada.to)) return `SendMessage · ${entrada.to}`;
  return cortar(nombre, TOPE_HERRAMIENTA);
}

// ---------- Monitor de trabajo: subagente y comandos de un Bash (solo nombres de listas cerradas) ----------

/**
 * Lista CERRADA de los agentes de ECC (`.claude/AGENTS.md`). Un `subagent_type` que no esta aqui, con o sin el
 * prefijo `ecc:`, no sale: `general-purpose` o un nombre inventado dan `null`.
 */
export const AGENTES_ECC = congelar(new Set([
  'planner', 'architect', 'tdd-guide', 'code-reviewer', 'security-reviewer', 'spec-miner', 'build-error-resolver', 'e2e-runner',
  'refactor-cleaner', 'doc-updater', 'cpp-reviewer', 'cpp-build-resolver', 'fsharp-reviewer', 'docs-lookup', 'go-reviewer',
  'go-build-resolver', 'kotlin-reviewer', 'kotlin-build-resolver', 'database-reviewer', 'python-reviewer', 'django-reviewer',
  'django-build-resolver', 'java-reviewer', 'java-build-resolver', 'loop-operator', 'harness-optimizer', 'rust-reviewer',
  'rust-build-resolver', 'pytorch-build-resolver', 'mle-reviewer', 'rag-pipeline-reviewer', 'typescript-reviewer', 'react-reviewer',
  'react-build-resolver', 'vue-reviewer', 'swift-reviewer', 'swift-build-resolver', 'flutter-reviewer', 'dart-build-resolver',
  'csharp-reviewer', 'fastapi-reviewer', 'php-reviewer', 'harmonyos-app-resolver', 'healthcare-reviewer', 'a11y-architect',
  'code-architect', 'network-architect', 'homelab-architect', 'network-config-reviewer', 'network-troubleshooter',
  'performance-optimizer', 'silent-failure-hunter', 'type-design-analyzer', 'pr-test-analyzer', 'code-explorer', 'code-simplifier',
  'comment-analyzer', 'agent-evaluator', 'chief-of-staff', 'conversation-analyzer', 'marketing-agent', 'seo-specialist',
  'opensource-forker', 'opensource-sanitizer', 'opensource-packager', 'gan-planner', 'gan-generator', 'gan-evaluator',
]));

const PREFIJO_ECC = 'ecc:';

/**
 * @param {{nombre: unknown, entrada: unknown}|null|undefined} llamada un bloque `tool_use`
 * @returns {string|null} el `subagent_type` de una llamada `Agent` si es de la lista cerrada de ECC (sin el prefijo `ecc:`); si no, `null`
 */
export function subagenteDeLlamada(llamada) {
  if (!esObjeto(llamada) || llamada.nombre !== 'Agent' || !esObjeto(llamada.entrada)) return null;
  const valor = llamada.entrada.subagent_type;
  if (typeof valor !== 'string') return null;
  const nombre = valor.startsWith(PREFIJO_ECC) ? valor.slice(PREFIJO_ECC.length) : valor;
  return AGENTES_ECC.has(nombre) ? nombre : null;
}

/**
 * @param {unknown} comando el `command` de una llamada Bash
 * @returns {string[]} la herramienta de cada tramo del comando (`git commit`, `gh pr view`, `Bash`...), sin argumentos
 */
export function herramientasDeBash(comando) {
  if (typeof comando !== 'string') return [];
  return tramos(comando).map(ejecutableDe).filter((e) => e !== null)
    .map((e) => cortar(e.nombre === 'gh' ? describirGh(e.resto).herramienta : herramientaDeComando(e), TOPE_HERRAMIENTA));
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
