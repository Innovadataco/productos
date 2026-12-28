// Listas CERRADAS de nombres de herramienta que pueden salir en foto.json y monitor.json (se sirven sin login):
// nombres de comando conocidos, familias MCP, herramientas de Claude Code y agentes de ECC. Una sola copia: el recolector
// (`integraciones.mjs`, `monitor.mjs`, `foto.mjs`) y los validadores la comparten. Portable: sin node:, sin estado de modulo.
const congelar = (valor) => Object.freeze(valor);
const conjunto = (...t) => congelar(new Set(t));

export const GH_GRUPOS = congelar(new Set(['pr', 'issue', 'repo', 'run', 'release', 'workflow', 'api', 'auth', 'gist', 'search', 'status', 'browse', 'label', 'project', 'secret', 'variable', 'cache']));
export const GH_ACCIONES = congelar(new Set(['list', 'view', 'create', 'merge', 'checkout', 'comment', 'close', 'diff', 'edit', 'ready', 'review', 'status', 'checks', 'reopen', 'watch', 'rerun', 'cancel', 'clone', 'fork', 'download', 'token', 'login', 'refresh', 'prs', 'issues', 'repos', 'code', 'commits']));
export const NUBE_SUBS = congelar(new Set(['pages', 'deploy', 'dev', 'publish', 'whoami', 'login', 'logout', 'tunnel', 'run', 'list', 'create', 'delete', 'route', 'ip', 'dns', 'access', 'kv', 'secret', 'd1', 'r2', 'queues', 'tail', 'versions', 'info', 'status', 'version']));
export const COMANDOS_GENERICOS = congelar(new Set(['git', 'npm', 'pnpm', 'yarn', 'docker', 'kubectl', 'systemctl', 'brew', 'cargo', 'go', 'make', 'launchctl']));

const SUBS_NPM = ['run', 'test', 'ci', 'install', 'start', 'build', 'lint', 'init', 'update', 'ls'];
/** Subcomandos que salen, por comando: lo que no esta en su lista cerrada no sale (solo el comando). `make` no lleva. */
export const SUBS_DE = congelar({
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

/** Ejecutables que pueden salir solos como herramienta (el resto de los primeros tokens es solo `Bash`). */
export const COMANDOS_BASE = congelar([
  'gh', 'git', 'ssh', 'scp', 'rsync', 'npm', 'npx', 'node', 'python3', 'curl', 'wget', 'docker', 'cloudflared', 'wrangler', 'launchctl', 'make',
  'ls', 'cat', 'grep', 'find', 'sed', 'awk', 'cd', 'echo', 'test', 'bash', 'sh', 'zsh', 'plutil', 'md5', 'shasum', 'tar',
]);

/** Los prefijos que `integraciones.mjs` sabe saltar (una prueba y la carga del modulo comprueban que son los mismos). */
export const NOMBRES_PREFIJO = congelar(['sudo', 'timeout', 'xargs', 'nice', 'env', 'nohup', 'time', 'command', 'exec', 'npx', 'bunx']);

/** Lista CERRADA de herramientas de los conectores de Gmail, Calendar y Drive; con UUID, solo estas cuentan. */
export const HERRAMIENTAS_GOOGLE = congelar(new Set([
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

/** Nombre visible de cada rol (el de `NOMBRE_ROL` del recolector; una prueba los cruza). */
export const NOMBRES_ROL = congelar(['CEO IDC', 'Líder de Fábrica', 'Fábrica PI', 'Desarrollo PI', 'Fábrica Inv', 'Desarrollo Inv', 'Fábrica Cerebro', 'Desarrollo Cerebro']);

/** El nombre del grupo de roles sin nombre propio (consumo de «otras»): unico valor fuera de `NOMBRES_ROL` que admite un rol del monitor. */
export const ROL_OTRAS = 'Otras';

/** Nombres que puede llevar un campo de rol del monitor (`de`, `para`, `ahora.rol`): los de rol y `Otras` (alertas de consumo). */
export const NOMBRES_ROL_MONITOR = congelar([...NOMBRES_ROL, ROL_OTRAS]);

/**
 * Nombres de las tareas programadas que pueden salir en `monitor.json`: UNA sola lista, fija en el codigo (el `displayName` de una
 * tarea lo escribe una sesion). Cualquier otro nombre sale `tarea n` (n = posicion, desde 1).
 */
export const NOMBRES_PROGRAMADAS = congelar([
  'Auditoría IDC (software + ODIN)', 'Parte diario de fábrica', 'odin-sync',
]);

const RE_TAREA_N = /^tarea [1-9][0-9]{0,2}$/;
const RE_CADA = /^cada [1-9][0-9]{0,5} (?:s|min|h)$/;
const RE_NUMERO_CRON = /^[0-9]{1,2}$/;
/** Rango de cada uno de los cinco campos: minuto, hora, dia del mes, mes y dia de la semana (0 y 7 son domingo). */
const RANGOS_CRON = Object.freeze([[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]]);

/** ¿El texto es un numero cron (1 o 2 cifras) dentro de [min, max]? @param {string} t @param {number} min @param {number} max */
const enRango = (t, min, max) => RE_NUMERO_CRON.test(t) && Number(t) >= min && Number(t) <= max;

/** Un elemento de un campo cron: `*`, `n`, `a-b` o cualquiera de ellos con `/paso`, todo dentro del rango del campo. @param {string} item @param {readonly number[]} rango */
function esItemCron(item, [min, max]) {
  const [base, paso, ...resto] = item.split('/');
  if (resto.length > 0 || (paso !== undefined && !enRango(paso, 1, max))) return false;
  if (base === '*') return true;
  const [desde, hasta, ...mas] = base.split('-');
  if (mas.length > 0) return false;
  return hasta === undefined ? enRango(desde, min, max) : enRango(desde, min, max) && enRango(hasta, min, max) && Number(desde) <= Number(hasta);
}

/** Cinco campos separados por un espacio, cada uno una lista (con comas) de elementos validos. @param {string} texto */
function esCron5(texto) {
  const campos = texto.split(' ');
  return campos.length === RANGOS_CRON.length && campos.every((c, i) => c.split(',').every((item) => esItemCron(item, RANGOS_CRON[i])));
}

/** ¿Es el nombre de una programada que puede salir: uno de la lista fija o `tarea n`? @param {unknown} v @returns {boolean} */
export const esNombreProgramada = (v) => typeof v === 'string' && (NOMBRES_PROGRAMADAS.includes(v) || RE_TAREA_N.test(v));

/** ¿Es un cron que puede salir: 5 campos cron (uno o varios unidos con « · », como los calendarios de launchd, cada campo dentro de su rango) o «cada N s|min|h»? @param {unknown} v @returns {boolean} */
export const esCronPublico = (v) => typeof v === 'string' && (RE_CADA.test(v) || v.split(' · ').every(esCron5));

/** Herramientas de Claude Code (nombres fijos del producto). */
export const HERRAMIENTAS_CLAUDE = conjunto(
  'Bash', 'Read', 'Edit', 'Write', 'NotebookEdit', 'MultiEdit', 'Grep', 'Glob', 'Agent', 'Task', 'Skill', 'SendMessage', 'TodoWrite',
  'WebFetch', 'WebSearch', 'ToolSearch', 'AskUserQuestion', 'ExitPlanMode', 'EnterPlanMode', 'Monitor', 'TaskCreate', 'TaskUpdate',
  'TaskList', 'TaskGet', 'TaskOutput', 'TaskStop', 'BashOutput', 'KillShell', 'LS', 'SlashCommand',
);

/** Familias MCP conocidas de la linea «ahora» (las mismas de `familiaMcp`, `monitor-esquema.mjs`). */
const RE_HOSTINGER = /^hostinger-[a-z0-9-]{1,13}$/;

/** Marca de lo que no es de ninguna lista: la herramienta se dice «otra», sin su nombre. */
export const HERRAMIENTA_OTRA = 'otra';

const FIJAS = conjunto(HERRAMIENTA_OTRA, 'gh', 'gh api', 'ssh', 'telegram', 'curl', 'wget', 'telegram-send', 'telegram-cli');

/** ¿Es una herramienta de integracion de la lista cerrada (gh, ssh, wrangler/cloudflared, telegram, curl/wget, conectores de Google)? */
export function esHerramientaPublica(h) {
  if (typeof h !== 'string') return false;
  if (FIJAS.has(h) || HERRAMIENTAS_GOOGLE.has(h)) return true;
  const p = h.split(' ');
  if (p[0] === 'gh') return p.length <= 3 && p[1] !== 'api' && GH_GRUPOS.has(p[1]) && (p.length === 2 || GH_ACCIONES.has(p[2]));
  if (p[0] === 'wrangler' || p[0] === 'cloudflared') return p.length <= 3 && p.slice(1).every((s) => NUBE_SUBS.has(s));
  return false;
}

const esComando = (h) => {
  const p = h.split(' ');
  const base = p[0] === 'Bash' || COMANDOS_BASE.includes(p[0]) || COMANDOS_GENERICOS.has(p[0]) || NOMBRES_PREFIJO.includes(p[0]);
  if (!base || p.length > 2) return false;
  return p.length === 1 || (Object.hasOwn(SUBS_DE, p[0]) && SUBS_DE[p[0]].has(p[1]));
};

/** ¿Es la herramienta de la linea «ahora»: de Claude Code, una familia MCP (`MCP`, `hostinger-*` o las de `FAMILIAS_MCP`), un comando conocido o de integracion? */
export function esHerramientaAhora(h, familias) {
  if (typeof h !== 'string') return false;
  return h === HERRAMIENTA_OTRA || HERRAMIENTAS_CLAUDE.has(h) || familias.has(h) || RE_HOSTINGER.test(h) || esHerramientaPublica(h) || esComando(h);
}

/** El objetivo publico: un numero (PR o issue) o un subagente de ECC; todo lo demas no sale. */
export const esObjetivoPublico = (o) => typeof o === 'string' && (/^[0-9]{1,9}$/.test(o) || AGENTES_ECC.has(o));
export const esNumeroPublico = (o) => typeof o === 'string' && /^[0-9]{1,9}$/.test(o);
