/**
 * Etapas del «Monitor de trabajo» (FORMA §9c; GATE 1 de Fabrica Cerebro): de las senales de las sesiones y de los
 * commits a la etapa de cada proyecto (`PLAN`, `CONSTRUYE`, `REVISION`, `INTEGRA`, `DESPLIEGUE` o `SIN_DATO`).
 * Puro: sin disco ni reloj. Manda la senal MAS RECIENTE, de cualquier antiguedad (monitor-5: ya no se
 * descarta la de mas de 60 minutos, se devuelve con su edad) y, con la misma hora, la etapa mas avanzada.
 *
 * - INFERIDAS (de lo que hace una sesion): PLAN (planner, architect, code-architect), CONSTRUYE (tdd-guide,
 *   build-error-resolver, Edit/Write en la carpeta del proyecto, git commit y git push), REVISION (los revisores,
 *   e2e-runner, verification-loop, gh pr create|checks|view).
 * - DATO: INTEGRA (un commit en origin/main del repo de codigo que toca la carpeta del proyecto) y DESPLIEGUE (el de un despliegue se atribuye por su `producto`; sin `producto` es de 009).
 * - SIN_DATO: todo lo demas (CI y PR abiertos sin llamada gh, 002/006/007/008 sin senal). La actividad de un rol sin
 *   proyecto propio (`desarrollo_pi`, `fabrica_pi`, `lider`, `ceo_idc`) SIN una ruta NNN-AAAA-* no se atribuye a nadie.
 * Ni la ruta ni el comando salen de aqui: solo la etapa, el proyecto, el nombre de la herramienta y el subagente.
 */
import { familiaMcp } from '../sitio/esquema/monitor-esquema.mjs';
import { accionDeLlamada, clasificarLlamada, subagenteDeLlamada, herramientasDeBash } from './integraciones.mjs';
import { productoDeCarpeta } from './derivar.mjs';
import { crearResolvedor } from './roles.mjs';
import { cortar } from './texto.mjs';
import { congelar } from './resultado.mjs';

/** Las etapas en el orden del recorrido (la mas avanzada va despues). */
export const ETAPAS = congelar(['PLAN', 'CONSTRUYE', 'REVISION', 'INTEGRA', 'DESPLIEGUE']);

/** Carpeta de producto -> numero de proyecto (lista cerrada). */
export const PROYECTO_DE_PRODUCTO = congelar({ pi: '002', bi: '006', piweb: '007', inversiones: '008', cerebro: '009' });

/** Los roles que pertenecen a un solo proyecto. El resto de los roles solo se atribuye por una ruta. */
export const PROYECTO_DE_ROL = congelar({
  fabrica_cerebro: '009', desarrollo_cerebro: '009', fabrica_inv: '008', desarrollo_inv: '008',
});

const SIN_PROYECTO = '-';
const SEPARADOR = '|';
const RE_PROYECTO_RUTA = /(?:^|\/)(00[26789])-[0-9]{4}-[A-Z0-9-]+(?:\/|$)/;
const RE_CLAVE = /^(PLAN|CONSTRUYE|REVISION)\|(-|00[26789])$/;
const HERRAMIENTAS_DE_ARCHIVO = congelar(new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit']));
const CAMPOS_RUTA = congelar(['file_path', 'notebook_path']);
const SKILLS_REVISION = congelar(new Set(['verification-loop', 'ecc:verification-loop']));
const TOPE_HERRAMIENTA = 80;
const SEPARADOR_ACCION = ' · ';

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * @param {unknown} ruta
 * @returns {string|null} el proyecto (`002`, `006`, `007`, `008` o `009`) si la ruta pasa por su carpeta `NNN-AAAA-NOMBRE`; si no, `null`
 */
export function proyectoDeRuta(ruta) {
  const m = typeof ruta === 'string' ? RE_PROYECTO_RUTA.exec(ruta) : null;
  return m === null ? null : m[1];
}

/** La ruta de archivo de una llamada de edicion, o `null`. */
function rutaDeEntrada(entrada) {
  const campo = CAMPOS_RUTA.find((c) => typeof entrada[c] === 'string');
  return campo === undefined ? null : entrada[campo];
}

/** @returns {string|null} la etapa que da un subagente de ECC; `null` si no marca ninguna */
function etapaDeAgente(nombre) {
  if (nombre === 'planner' || nombre === 'architect' || nombre === 'code-architect') return 'PLAN';
  if (nombre === 'tdd-guide' || nombre === 'build-error-resolver') return 'CONSTRUYE';
  return nombre === 'e2e-runner' || nombre.endsWith('-reviewer') ? 'REVISION' : null;
}

/** @returns {string|null} la etapa de un comando (herramienta de un tramo de Bash) */
function etapaDeComando(herramienta) {
  if (herramienta === 'git commit' || herramienta === 'git push') return 'CONSTRUYE';
  return herramienta === 'gh pr create' || herramienta === 'gh pr checks' || herramienta === 'gh pr view' ? 'REVISION' : null;
}

/**
 * Las senales de etapa de una llamada de herramienta: `{etapa, proyecto}`, con `proyecto` `null` cuando la
 * llamada no trae una ruta de proyecto (el rol de la sesion decide despues).
 * @param {{nombre: unknown, entrada: unknown}|null|undefined} llamada
 * @returns {Array<{etapa: string, proyecto: string|null}>}
 */
export function senalesDeLlamada(llamada) {
  if (!esObjeto(llamada) || typeof llamada.nombre !== 'string') return [];
  const entrada = esObjeto(llamada.entrada) ? llamada.entrada : {};
  const hallazgos = [];
  const subagente = subagenteDeLlamada(llamada);
  if (subagente !== null) hallazgos.push([etapaDeAgente(subagente), null]);
  if (llamada.nombre === 'Skill' && SKILLS_REVISION.has(entrada.skill)) hallazgos.push(['REVISION', null]);
  if (HERRAMIENTAS_DE_ARCHIVO.has(llamada.nombre)) {
    const proyecto = proyectoDeRuta(rutaDeEntrada(entrada));
    if (proyecto !== null) hallazgos.push(['CONSTRUYE', proyecto]);
  }
  if (llamada.nombre === 'Bash') for (const h of herramientasDeBash(entrada.command)) hallazgos.push([etapaDeComando(h), null]);
  const vistos = new Set();
  return hallazgos.filter(([etapa, proyecto]) => {
    const clave = `${etapa}${SEPARADOR}${proyecto}`;
    if (etapa === null || vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  }).map(([etapa, proyecto]) => ({ etapa, proyecto }));
}

/**
 * La familia de una herramienta MCP (`mcp__<servidor>__<operacion>`): lista cerrada de servidores conocidos
 * (`familiaMcp`, compartida con el validador) y `MCP` para todo lo demas. La operacion nunca sale.
 * @returns {string|null} `null` si no es una herramienta MCP
 */
function familiaDeLlamada(nombre) {
  if (typeof nombre !== 'string' || !nombre.startsWith('mcp__')) return null;
  return familiaMcp(nombre.slice('mcp__'.length).split('__')[0]);
}

/**
 * Lo que una llamada hizo, para la linea «ahora»: el nombre de la herramienta (sin ruta ni argumentos) y un
 * objetivo cerrado (el subagente de ECC o el numero de PR de `gh`), mas el proyecto de la ruta si la trae.
 * @param {{nombre: unknown, entrada: unknown}|null|undefined} llamada
 * @returns {{herramienta: string, objetivo: string|null, proyecto: string|null}|null}
 */
export function ahoraDeLlamada(llamada) {
  const accion = accionDeLlamada(llamada);
  if (accion === null) return null;
  const familia = familiaDeLlamada(llamada.nombre);
  const entrada = esObjeto(llamada.entrada) ? llamada.entrada : {};
  const integracion = clasificarLlamada(llamada, { detalle: false });
  return {
    herramienta: familia ?? cortar(accion.split(SEPARADOR_ACCION)[0], TOPE_HERRAMIENTA),
    objetivo: subagenteDeLlamada(llamada) ?? integracion?.objetivo ?? null,
    proyecto: proyectoDeRuta(rutaDeEntrada(entrada)),
  };
}

/** @returns {Array<{etapa: string, proyecto: string|null, ms: number}>} las senales guardadas en una sesion (`etapa|proyecto` -> ms) */
function senalesGuardadas(sesion) {
  const guardadas = esObjeto(sesion.etapas) ? Object.entries(sesion.etapas) : [];
  return guardadas.flatMap(([clave, ms]) => {
    const m = RE_CLAVE.exec(clave);
    return m === null || typeof ms !== 'number' ? [] : [{ etapa: m[1], proyecto: m[2] === SIN_PROYECTO ? null : m[2], ms }];
  });
}

/** @returns {object|null} la ultima llamada guardada en una sesion, si tiene forma */
function ultimaGuardada(sesion) {
  const u = sesion.ultima;
  return esObjeto(u) && typeof u.ms === 'number' && typeof u.herramienta === 'string' ? u : null;
}

/** Un registro de un rol en un proyecto: su actividad, sus senales de etapa y su ultima llamada. */
function registroDe({ rol, proyecto, sesion, delRol, senales, ultima }) {
  const propias = senales.filter((s) => (s.proyecto ?? delRol) === proyecto);
  const ultimaPropia = ultima !== null && (ultima.proyecto ?? delRol) === proyecto ? ultima : null;
  const etapas = {};
  for (const s of propias) etapas[s.etapa] = Math.max(etapas[s.etapa] ?? 0, s.ms);
  const ms = Math.max(proyecto === delRol ? sesion.ms : 0, ultimaPropia?.ms ?? 0, ...Object.values(etapas));
  const ahora = ultimaPropia === null ? null : { ms: ultimaPropia.ms, herramienta: ultimaPropia.herramienta, objetivo: ultimaPropia.objetivo ?? null };
  return { rol, proyecto, ms, etapas, ahora };
}

/**
 * Un registro por (sesion con rol, proyecto atribuido): el rol de la sesion es el de las lineas ROL o el deducido;
 * el proyecto es el de la ruta de la senal o, sin ruta, el del rol (solo los roles de Cerebro y de Inversiones
 * tienen uno). Las tareas programadas y las sesiones sin rol o sin actividad no entran.
 * @param {{sesiones: Record<string, object>, nombres?: Record<string, string>}} estado el estado incremental de las sesiones
 * @param {{roles: Map<string, string>}} opciones `roles`: sesion -> rol de las lineas ROL
 * @returns {Array<{rol: string, proyecto: string, ms: number, etapas: Record<string, number>, ahora: {ms: number, herramienta: string, objetivo: string|null}|null}>}
 */
export function registrosDeSesiones(estado, { roles }) {
  const resolver = crearResolvedor(estado, roles);
  const registros = [];
  for (const [id, sesion] of Object.entries(estado.sesiones)) {
    const { rol } = resolver(id);
    if (sesion.tarea != null || rol === null || !(sesion.ms > 0)) continue;
    const delRol = PROYECTO_DE_ROL[rol] ?? null;
    const senales = senalesGuardadas(sesion);
    const ultima = ultimaGuardada(sesion);
    const proyectos = new Set([delRol, ...senales.map((s) => s.proyecto ?? delRol), ultima === null ? null : (ultima.proyecto ?? delRol)]);
    proyectos.delete(null);
    for (const proyecto of proyectos) registros.push(registroDe({ rol, proyecto, sesion, delRol, senales, ultima }));
  }
  return registros;
}

/** El producto de un despliegue: sin `producto` es de Cerebro (el unico que la fuente de despliegues da hoy). */
const PRODUCTO_POR_OMISION = 'cerebro';

/** @returns {string|null} el proyecto de un despliegue segun su `producto` (ausente = cerebro); `null` si el producto no es de la lista */
export function proyectoDeDespliegue(despliegue) {
  const producto = despliegue.producto ?? PRODUCTO_POR_OMISION;
  return typeof producto === 'string' && Object.hasOwn(PROYECTO_DE_PRODUCTO, producto) ? PROYECTO_DE_PRODUCTO[producto] : null;
}

/** Las senales del proyecto: `{etapa, ms}`, de las sesiones (inferidas) y de los commits y despliegues (dato), de cualquier antiguedad. */
function candidatas({ proyecto, registros, commits, despliegues, ahoraMs }) {
  const deSesion = registros.filter((r) => r.proyecto === proyecto).flatMap((r) => Object.entries(r.etapas).map(([etapa, ms]) => ({ etapa, ms })));
  const integra = commits
    .filter((c) => c.repo === 'codigo' && c.autoSync !== true && c.ms <= ahoraMs && PROYECTO_DE_PRODUCTO[productoDeCarpeta(c.carpeta)] === proyecto)
    .map((c) => ({ etapa: 'INTEGRA', ms: c.ms }));
  const despliegue = despliegues
    .filter((d) => proyectoDeDespliegue(d) === proyecto)
    .map((d) => ({ etapa: 'DESPLIEGUE', ms: d.ms }));
  return [...deSesion, ...integra, ...despliegue];
}

const SIN_ETAPA = congelar({ etapa: 'SIN_DATO', origen: 'sin_dato', edadMs: null });

/**
 * La etapa de un proyecto: la senal mas reciente (con la misma hora, la etapa mas avanzada), su origen y su edad.
 * @param {{proyecto: string, registros: ReadonlyArray<object>, commits: ReadonlyArray<object>, despliegues: ReadonlyArray<{ms: number, producto?: string}>, ahoraMs: number}} datos
 * @returns {{etapa: string, origen: 'dato'|'inferido'|'sin_dato', edadMs: number|null}} `edadMs` es null solo sin senal; nunca negativa
 */
export function etapaDe(datos) {
  const mejor = candidatas(datos).reduce((a, s) => {
    const gana = a === null || s.ms > a.ms || (s.ms === a.ms && ETAPAS.indexOf(s.etapa) > ETAPAS.indexOf(a.etapa));
    return gana ? s : a;
  }, null);
  if (mejor === null) return SIN_ETAPA;
  return {
    etapa: mejor.etapa,
    origen: mejor.etapa === 'INTEGRA' || mejor.etapa === 'DESPLIEGUE' ? 'dato' : 'inferido',
    edadMs: Math.max(0, datos.ahoraMs - mejor.ms),
  };
}
