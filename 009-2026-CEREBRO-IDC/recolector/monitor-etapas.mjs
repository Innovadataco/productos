/**
 * Etapas del «Monitor de trabajo» (FORMA §9c) y senales de las sesiones. Puro: sin disco ni reloj.
 *
 * La ETAPA de un proyecto (`etapaDe`) sale solo de DATOS (regla del Lider, igual para 008 y 009):
 * - Solo `PROYECTOS_CON_ETAPA` (008, 009 y 010) tienen etapa; 002, 006 y 007 son SIEMPRE SIN_DATO (no hay fuente de sus despliegues).
 * - INTEGRA: un commit en main (repo de codigo, que toca la carpeta del proyecto en `CARPETA_PROYECTO_MONITOR` —cualquiera de las que toca: `proyectosDeCommit`—, sin auto-sync, no futuro) POSTERIOR al ultimo
 *   despliegue del proyecto; su edad es la del commit mas reciente. Solo [010], que no tiene despliegue, da INTEGRA con cualquier commit.
 * - DESPLIEGUE: sin ese commit, el ultimo despliegue del proyecto: el ACTIVO de [009] (plist del recolector) y el de la salud de [008]. Un despliegue con hora futura no cuenta.
 * - SIN_DATO: [008] y [009] sin despliegue conocido en esa corrida (con o sin commit), y [010] sin commit.
 * PLAN, CONSTRUYE y REVISION YA NO SALEN como etapa: el recolector no tiene fuente de PRs abiertos ni de ramas. Siguen en la lista
 * cerrada del contrato (`monitor-6`), pero nunca se emiten. Las SENALES de sesion (planner, tdd-guide, Edit/Write, git commit, los
 * revisores, gh pr; `senalesDeLlamada` y los `etapas` de los registros) ya no mueven la etapa: alimentan «ahora», `agentes`, el estado
 * y los eventos. El contador `en_revision` conserva su calculo de siempre (`enRevisionVigente`, aparte de la etapa): proyectos cuya senal mas
 * reciente (sesiones, commits y despliegues) es REVISION y tiene a lo sumo 60 min.
 * La actividad de un rol sin proyecto propio (`desarrollo_pi`, `fabrica_pi`, `lider`, `ceo_idc`) SIN una ruta NNN-AAAA-* no se atribuye a nadie.
 * Ni la ruta ni el comando salen de aqui: solo la etapa, el proyecto, el nombre de la herramienta y el subagente.
 */
import { familiaMcp, PROYECTOS_CON_ETAPA } from '../sitio/esquema/monitor-esquema.mjs';
import { accionDeLlamada, clasificarLlamada, subagenteDeLlamada, herramientasDeBash } from './integraciones.mjs';
import { CARPETA_PROYECTO_MONITOR } from './constantes.mjs';
import { crearResolvedor } from './roles.mjs';
import { cortar } from './texto.mjs';
import { congelar } from './resultado.mjs';

/**
 * Producto de la foto -> numero de proyecto (lista cerrada). Solo para los DESPLIEGUES (`proyectoDeDespliegue`): [010] Vigia Social no tiene producto en la foto ni despliegue y NO entra aqui.
 * Los commits (etapa, eventos del monitor) se atribuyen por CARPETA con `proyectosDeCommit` (que usa `proyectoDeCarpeta` sobre `CARPETA_PROYECTO_MONITOR`), que si trae a [010].
 */
export const PROYECTO_DE_PRODUCTO = congelar({ pi: '002', bi: '006', piweb: '007', inversiones: '008', cerebro: '009' });

/**
 * @param {unknown} carpeta una carpeta que toca un commit de `productos` (la primera de las de proyecto, o cada una de `carpetas`)
 * @returns {string|null} el proyecto del monitor de esa carpeta (`CARPETA_PROYECTO_MONITOR`: los cinco de la foto y [010] Vigia Social, que no tiene producto en la foto); `null` si no es de la lista
 */
export const proyectoDeCarpeta = (carpeta) => (typeof carpeta === 'string' && Object.hasOwn(CARPETA_PROYECTO_MONITOR, carpeta) ? CARPETA_PROYECTO_MONITOR[carpeta] : null);

/**
 * Los proyectos del monitor que toca un commit, sin repetidos y en el orden de la ENTRADA (el de `c.carpetas`; este ayudante no impone uno propio): `c.carpetas` (todas las carpetas de proyecto que toca; puede ser `[]`)
 * si es una lista y, si no, `[c.carpeta]` (un commit con la forma vieja, de antes del lector que trae `carpetas`). Lo que no es carpeta del monitor se ignora.
 * Es el punto del MONITOR que decide a que proyectos pertenece un commit: la etapa, el estado de respaldo y los eventos lo usan. La foto (`derivar.mjs`) no lo usa: cuenta el commit una vez,
 * por `commit.carpeta` (la primera carpeta de proyecto que toca).
 * @param {{carpetas?: unknown, carpeta?: unknown}|null|undefined} c un commit del lector
 * @returns {string[]} una lista nueva en cada llamada
 */
export function proyectosDeCommit(c) {
  const carpetas = Array.isArray(c?.carpetas) ? c.carpetas : [c?.carpeta];
  return [...new Set(carpetas.map(proyectoDeCarpeta).filter((proyecto) => proyecto !== null))];
}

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

const SIN_ETAPA = congelar({ etapa: 'SIN_DATO', origen: 'sin_dato', edadMs: null });

/**
 * Los proyectos que PUEDEN tener etapa: aquellos cuyo despliegue se puede conocer ([008] por la salud y [009] por el plist del recolector) o de los que se sabe que no
 * tienen ninguno ([010] Vigia Social). [002], [006] y [007] salen SIEMPRE SIN_DATO: el recolector no tiene fuente de despliegues de esos tres (estan en produccion segun el
 * TABLERO), asi que un commit en main no dice si ya se desplego (cambio de Fabrica Cerebro; lista cerrada y explicita, no se deduce).
 */
// La lista es del esquema (`monitor-esquema.mjs`): el validador impone el mismo alcance (monitor-6), asi que hay una sola copia.
export { PROYECTOS_CON_ETAPA };
/** De ellos, los que tienen una fuente de despliegue: sin su dato en esa corrida (plist ilegible, salud caida sin valor guardado) la etapa es SIN_DATO, no INTEGRA. [010] no tiene despliegue. */
export const PROYECTOS_CON_DESPLIEGUE_CONOCIBLE = congelar(['008', '009']);

/** Las etapas en el orden del recorrido (la mas avanzada va despues): solo desempata el contador `en_revision`; la etapa publicada no las usa. */
const ORDEN_DEL_CONTADOR = congelar(['PLAN', 'CONSTRUYE', 'REVISION', 'INTEGRA', 'DESPLIEGUE']);

/** Las senales del proyecto que miraba la etapa de la base (#1176): `{etapa, ms}` de las sesiones, los commits en main (todo commit que TOCA al proyecto, `proyectosDeCommit`) y los despliegues. */
function senalesDelContador({ proyecto, registros, commits, despliegues, ahoraMs }) {
  const deSesion = registros.filter((r) => r.proyecto === proyecto).flatMap((r) => Object.entries(r.etapas).map(([etapa, ms]) => ({ etapa, ms })));
  const integra = commits
    .filter((c) => c.repo === 'codigo' && c.autoSync !== true && c.ms <= ahoraMs && proyectosDeCommit(c).includes(proyecto))
    .map((c) => ({ etapa: 'INTEGRA', ms: c.ms }));
  const despliegue = despliegues
    .filter((d) => proyectoDeDespliegue(d) === proyecto)
    .map((d) => ({ etapa: 'DESPLIEGUE', ms: d.ms }));
  return [...deSesion, ...integra, ...despliegue];
}

/**
 * CONTADOR `en_revision` (conducta de la base (#1176), SIN cambio y separada de la etapa publicada): el proyecto cuenta cuando la senal MAS RECIENTE
 * entre sus sesiones, sus commits en main y sus despliegues (con la misma hora, la etapa mas avanzada) es REVISION y tiene a lo sumo `vigenteMs`,
 * medida en ms. No toca `proyectos[].etapa`.
 * @param {{proyecto: string, registros: ReadonlyArray<object>, commits: ReadonlyArray<object>, despliegues: ReadonlyArray<{ms: number, producto?: string}>, ahoraMs: number}} datos
 * @param {number} vigenteMs
 * @returns {boolean}
 */
export function enRevisionVigente(datos, vigenteMs) {
  const mejor = senalesDelContador(datos).reduce((a, s) => {
    const gana = a === null || s.ms > a.ms || (s.ms === a.ms && ORDEN_DEL_CONTADOR.indexOf(s.etapa) > ORDEN_DEL_CONTADOR.indexOf(a.etapa));
    return gana ? s : a;
  }, null);
  return mejor !== null && mejor.etapa === 'REVISION' && Math.max(0, datos.ahoraMs - mejor.ms) <= vigenteMs;
}

/** Los commits de un proyecto: del repo de codigo, que tocan su carpeta (en cualquier lugar de la lista de carpetas), sin los auto-sync. */
export const commitsDeProyecto = (commits, proyecto) => commits.filter((c) => c.repo === 'codigo' && c.autoSync !== true
  && proyectosDeCommit(c).includes(proyecto));

/** @returns {number} la hora mas reciente de una lista (solo numeros finitos), o `-Infinity` si no hay ninguna */
const maxMs = (horas) => horas.filter(Number.isFinite).reduce((a, ms) => Math.max(a, ms), -Infinity);

/**
 * La etapa de un proyecto, solo de datos: INTEGRA si hay un commit en main posterior al ultimo despliegue (o cualquiera, sin despliegue),
 * si no DESPLIEGUE, si no SIN_DATO. `registros` (las sesiones) ya no cuenta: no mueve la etapa.
 * @param {{proyecto: string, registros?: ReadonlyArray<object>, commits: ReadonlyArray<object>, despliegues: ReadonlyArray<{ms: number, producto?: string}>, ahoraMs: number}} datos
 * @returns {{etapa: 'INTEGRA'|'DESPLIEGUE'|'SIN_DATO', origen: 'dato'|'sin_dato', edadMs: number|null}} `edadMs` es null solo sin dato; nunca negativa
 */
export function etapaDe({ proyecto, commits, despliegues, ahoraMs }) {
  if (!PROYECTOS_CON_ETAPA.includes(proyecto)) return SIN_ETAPA;
  // Un despliegue con hora futura (ms > ahoraMs) no cuenta, igual que un commit futuro (BAJO-2 de seguridad).
  const ultimoDespliegue = maxMs(despliegues.filter((d) => proyectoDeDespliegue(d) === proyecto).map((d) => d.ms).filter((ms) => ms <= ahoraMs));
  // Con fuente de despliegue ([008], [009]) pero sin su dato en esta corrida, no se sabe si el commit ya esta desplegado: sin dato, no INTEGRA.
  if (PROYECTOS_CON_DESPLIEGUE_CONOCIBLE.includes(proyecto) && !Number.isFinite(ultimoDespliegue)) return SIN_ETAPA;
  const ultimoCommit = maxMs(commitsDeProyecto(commits, proyecto).filter((c) => c.ms <= ahoraMs).map((c) => c.ms));
  const edad = (ms) => Math.max(0, ahoraMs - ms);
  if (ultimoCommit > ultimoDespliegue) return { etapa: 'INTEGRA', origen: 'dato', edadMs: edad(ultimoCommit) };
  if (Number.isFinite(ultimoDespliegue)) return { etapa: 'DESPLIEGUE', origen: 'dato', edadMs: edad(ultimoDespliegue) };
  return SIN_ETAPA;
}
