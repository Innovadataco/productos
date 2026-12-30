// @ts-check
/**
 * Contenido del panel lateral: filtro por proyecto, detalle, Historial de 24 h con su tira, Tareas y Programadas.
 * Solo títulos y estados. Cada lista se vuelve a armar solo si su contenido cambió (no se mueve el foco ni el scroll).
 */
import { elemento } from './dom.mjs';
import { ESTADOS_PROYECTO, ETAPAS, alturaPulso, aBogota, faseConEtapa, faseSinEtapa, haceTexto, historial, tira24h } from './monitor-modelo.mjs';
import { nuevo, atributoMv, grupo, limpiar, llenarDl, marcar, ddmm } from './monitor-dom.mjs';

const RAYA = '—';
/** `programadas` null: la fuente no se leyó. No es lo mismo que «Sin tareas programadas.» (leída y vacía). */
const VACIO_PROGRAMADAS_SIN_DATO = 'Tareas programadas: sin dato.';
/** Filas que se dibujan por lista: el resto se resume en una línea. */
const TOPE_FILAS = 60;
const TIPOS_TAREA = Object.freeze(['TAREA', 'DECISION']);
const CLASE_PROGRAMADA = new Map([['OK', 'mv-ok'], ['FALLO', 'mv-fallo']]);

/** @type {WeakMap<object, Map<string, string>>} */
const FIRMAS = new WeakMap();

/** Arma `contenedor` solo si la firma cambió. @param {any} doc @param {string} clave @param {string} firma @returns {boolean} true si hay que armar */
function cambio(doc, clave, firma) {
  let m = FIRMAS.get(doc);
  if (m === undefined) { m = new Map(); FIRMAS.set(doc, m); }
  if (m.get(clave) === firma) return false;
  m.set(clave, firma);
  return true;
}

/** `MM-DD HH:MM` en Bogotá; sin zona o inválido, «—». @param {string} iso @returns {string} */
const cortoIso = (iso) => { const b = aBogota(iso); return b === null ? RAYA : `${b.dia} ${b.hora}`; };

/** @param {any} doc @param {any} lista @param {{texto: string, hace: string, tipo: string, clase?: string | null}[]} filas @param {string} vacio */
function llenarLista(doc, lista, filas, vacio) {
  limpiar(lista);
  if (filas.length === 0) lista.appendChild(nuevo(doc, 'li', ['mv-vacio'], {}, vacio));
  for (const f of filas.slice(0, TOPE_FILAS)) {
    const li = nuevo(doc, 'li', ['mv-item']);
    li.appendChild(nuevo(doc, 'span', ['mv-tipo', ...(f.clase ? [f.clase] : [])], {}, f.tipo));
    li.appendChild(nuevo(doc, 'span', ['mv-item-t'], {}, f.texto));
    li.appendChild(nuevo(doc, 'span', ['mv-item-h'], {}, f.hace));
    lista.appendChild(li);
  }
  if (filas.length > TOPE_FILAS) lista.appendChild(nuevo(doc, 'li', ['mv-vacio'], {}, `y ${filas.length - TOPE_FILAS} más`));
}

/** @param {any} doc @param {any} m */
function pintarFiltro(doc, m, filtro) {
  const select = elemento(doc, 'mv-filtro');
  const opciones = [...m.proyectos.filter((/** @type {any} */ p) => p.codigo !== ''), ...m.proyectos.filter((/** @type {any} */ p) => p.codigo === '')];
  const firma = JSON.stringify(opciones.map((p) => [p.id, p.codigo, p.titulo]));
  if (cambio(doc, 'filtro', firma)) {
    while (select.children.length > 1) select.removeChild(select.lastElementChild);
    for (const p of opciones) select.appendChild(nuevo(doc, 'option', [], { value: p.id }, `${p.codigo} ${p.titulo || p.id}`.trim()));
  }
  select.value = filtro ?? '';
}

/** @param {any} doc @param {any} m @param {string | null} filtro */
function pintarDetalle(doc, m, filtro) {
  const p = typeof filtro === 'string' && filtro !== '' ? m.proyectos.find((/** @type {any} */ x) => x.id === filtro) : undefined;
  marcar(elemento(doc, 'mv-detalle-sec'), 'oculto', p === undefined);
  if (p === undefined) return;
  const etapaConValor = ETAPAS.find((e) => e.valor === p.etapa.valor)?.texto.toUpperCase();
  const fase = faseSinEtapa(p); // sin etapa y con fase: la fase en lugar de «SIN DATO»
  const etapa = etapaConValor ?? fase ?? 'SIN DATO';
  const estado = ESTADOS_PROYECTO.find((e) => e.valor === p.estado)?.texto ?? 'SIN DATO';
  const ahora = p.ahora === null ? RAYA : `${p.ahora.rol || RAYA} · ${p.ahora.herramienta || RAYA} · ${p.ahora.objetivo || RAYA}`;
  const hace = p.etapa.haceMin === null ? '' : ` · ${haceTexto(p.etapa.haceMin)}`;
  const filas = /** @type {const} */ ([
    ['Proyecto', `${p.codigo} ${p.titulo || p.id}`.trim()], ['Área', p.area || RAYA], ['Estado', estado],
    ...(ddmm(p.fecha) === RAYA ? [] : [['Actualizado', ddmm(p.fecha)]]), // sin fecha no hay fila «Actualizado —»
    ...(p.hito === null ? [] : [['Hito', ddmm(p.hito)]]), ...(p.version === null ? [] : [['Versión', p.version]]),
    ['Etapa', etapaConValor === undefined ? etapa : `${etapa}${p.etapa.origen === 'inferido' ? ' · inferido' : ''}${hace}`], ['Ahora', ahora], ['Agentes', String(p.agentes)],
    ...(faseConEtapa(p) === null ? [] : [['Fase', p.fase]]), ...(p.dueno === null ? [] : [['Dueño', p.dueno]]), ...(p.siguiente === null ? [] : [['Siguiente', p.siguiente]]),
  ]);
  if (cambio(doc, 'detalle', JSON.stringify(filas))) llenarDl(doc, elemento(doc, 'mv-detalle'), filas);
}

/** @param {any} doc @param {any} m @param {string | null} filtro */
function pintarTira(doc, m, filtro) {
  const tira = elemento(doc, 'mv-tira');
  const horas = tira24h(m.eventos, filtro);
  if (tira.children.length !== horas.length) { limpiar(tira); for (let i = 0; i < horas.length; i += 1) tira.appendChild(nuevo(doc, 'span', ['mv-barra'])); }
  const max = Math.max(0, ...horas);
  horas.forEach((v, i) => grupo(tira.children[i], 'mv-h-', `mv-h-${alturaPulso(v, max)}`));
  atributoMv(tira, 'aria-label', `Eventos por hora, últimas 24 h: ${horas.reduce((a, b) => a + b, 0)} en total`);
}

/** @param {any} doc @param {any} m @param {string | null} filtro */
function pintarListas(doc, m, filtro) {
  const hist = historial(m.eventos, filtro).map((h) => ({ texto: h.texto, hace: h.hace, tipo: h.tipo }));
  const tareas = hist.filter((h) => TIPOS_TAREA.includes(h.tipo));
  const programadas = (m.programadas ?? []).map((/** @type {any} */ p) => ({
    tipo: p.estado === 'SIN_DATO' ? 'SIN DATO' : p.estado,
    texto: `${p.nombre || RAYA}${p.activa ? '' : ' · inactiva'}`,
    hace: `próxima ${cortoIso(p.proxima)}`,
    clase: CLASE_PROGRAMADA.get(p.estado) ?? null,
  }));
  for (const [clave, id, filas, vacio] of /** @type {const} */ ([
    ['hist', 'mv-hist', hist, 'Sin eventos en las últimas 24 horas.'], ['tareas', 'mv-tareas', tareas, 'Sin tareas.'], ['prog', 'mv-prog', programadas, m.programadas === null ? VACIO_PROGRAMADAS_SIN_DATO : 'Sin tareas programadas.'],
  ])) {
    if (cambio(doc, clave, JSON.stringify([filas, vacio]))) llenarLista(doc, elemento(doc, id), /** @type {any} */ (filas), vacio);
  }
}

/**
 * @param {any} doc @param {any} m monitor normalizado @param {string | null} filtro id del proyecto elegido, o null
 */
export function pintarLateral(doc, m, filtro) {
  pintarFiltro(doc, m, filtro);
  pintarDetalle(doc, m, filtro);
  pintarTira(doc, m, filtro);
  pintarListas(doc, m, filtro);
}
