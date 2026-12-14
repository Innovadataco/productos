// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarCiclo, INTERVALO_LECTURA_MS, INTERVALO_RELOJ_MS, LIMITE_LECTURA_MS, PARPADEO_MS } from '../../sitio/app/ciclo.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO_FOTO = readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8');
const AHORA = Date.UTC(2026, 11, 17, 15, 22, 0);
const MARCA = 'MARCA-ZZ9-NO-DEBE-SALIR';

/** Respuesta real de la plataforma con ese cuerpo. @param {string} cuerpo @param {number} [status] */
const resp = (cuerpo, status = 200) => new Response(cuerpo, { status });
/** Validador que solo parsea (la segunda revisión es de la vista). @param {string} t */
const validar = (t) => { try { return { ok: true, foto: JSON.parse(t) }; } catch { return { ok: false, codigo: 'JSON' }; } };

/** Programador falso: guarda las funciones para dispararlas a mano. */
function programadorFalso() {
  /** @type {{fn: () => void, ms: number, activo: boolean}[]} */
  const tareas = [];
  return {
    tareas,
    programar: (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
      const tarea = { fn, ms, activo: true };
      tareas.push(tarea);
      return () => { tarea.activo = false; };
    },
  };
}

/** Temporizador de una sola vez falso (el límite de cada lectura): se dispara a mano. */
function unaVezFalso() {
  /** @type {{fn: () => void, ms: number, activo: boolean}[]} */
  const timers = [];
  return {
    timers,
    unaVez: (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
      const t = { fn, ms, activo: true };
      timers.push(t);
      return () => { t.activo = false; };
    },
  };
}

/**
 * @param {{respuestas?: (() => Promise<Response>)[], ahora?: () => number, irALogin?: () => void}} [o]
 */
function montar({ respuestas = [async () => resp(TEXTO_FOTO)], ahora = () => AHORA, irALogin = () => {} } = {}) {
  const dom = crearDocFalso();
  const prog = programadorFalso();
  let n = 0;
  const llamadas = /** @type {string[]} */ ([]);
  const senales = /** @type {AbortSignal[]} */ ([]);
  const limite = unaVezFalso();
  const pedir = async (/** @type {string} */ url, /** @type {any} */ opciones) => {
    llamadas.push(url);
    if (opciones?.signal) senales.push(opciones.signal);
    return respuestas[Math.min(n++, respuestas.length - 1)]();
  };
  const ciclo = iniciarCiclo({ doc: dom.doc, pedir, validar, ahora, irALogin, programar: prog.programar, unaVez: limite.unaVez });
  return { ...dom, prog, llamadas, ciclo, senales, limite };
}
/** Cede el turno al bucle de eventos una vez (sin reloj). */
const ceder = () => new Promise((ok) => { setImmediate(ok); });
/** Tope de turnos que se espera un efecto: acota la espera sin medir tiempo. */
const TURNOS_MAXIMOS = 200;
/**
 * Espera el efecto, no un tiempo: cede turnos hasta que ninguna lectura tenga su límite activo
 * (la lectura terminó y ya pintó) o se agotan los turnos (lectura colgada a propósito).
 * @param {{limite: {timers: {ms: number, activo: boolean}[]}}} m
 */
async function asentar(m) {
  for (let turno = 0; turno < TURNOS_MAXIMOS; turno += 1) {
    await ceder();
    if (!m.limite.timers.some((t) => t.ms === LIMITE_LECTURA_MS && t.activo)) break;
  }
  await ceder();
}

test('al iniciar: pinta «cargando», el reloj y pide la foto una vez', async () => {
  const m = montar({ respuestas: [() => new Promise(() => {})] });
  assert.deepEqual([...m.doc.body.clases], ['estado-cargando']);
  assert.equal(m.elementos.get('cab-estado-texto').textContent, 'SIN DATOS');
  assert.equal(m.elementos.get('reloj').textContent, '10:22:00');
  assert.deepEqual(m.llamadas, ['foto.json']);
  assert.equal(m.creados.filter((e) => e.etiqueta === 'g').length, 19, 'el grafo se dibuja al iniciar: 19 cajas');
  assert.equal(m.creados.filter((e) => e.clases.has('linea')).length, 22, 'y 22 líneas fijas');
});

test('registra una lectura cada 60 s y un reloj cada 1 s, y nada más', () => {
  const m = montar();
  assert.deepEqual(m.prog.tareas.map((t) => t.ms).sort((a, b) => a - b), [INTERVALO_RELOJ_MS, INTERVALO_LECTURA_MS]);
});

test('foto buena: estado-viva con los valores de la foto', async () => {
  const m = montar();
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-viva']);
  assert.equal(m.elementos.get('cab-bandeja').textContent, '2 abiertos');
  const fila = m.elementos.get('filas').hijos[1];
  assert.equal(fila.hijos[0].hijos[2].textContent, '2 commits nuevos en el repo de código · Cerebro IDC');
});

test('cada 60 s vuelve a pedir la foto y cada 1 s repinta el reloj con la hora nueva', async () => {
  let ahora = AHORA;
  const m = montar({ ahora: () => ahora });
  await asentar(m);
  const lectura = m.prog.tareas.find((t) => t.ms === INTERVALO_LECTURA_MS);
  const reloj = m.prog.tareas.find((t) => t.ms === INTERVALO_RELOJ_MS);
  ahora += INTERVALO_RELOJ_MS;
  reloj?.fn();
  assert.equal(m.elementos.get('reloj').textContent, '10:22:01');
  lectura?.fn();
  await asentar(m);
  assert.equal(m.llamadas.length, 2);
});

test('lectura que falla (404, validador falso o red caída): estado-error y sin valores', async () => {
  for (const respuesta of [async () => resp('', 404), async () => resp('no es json'), async () => { throw new TypeError('red'); }]) {
    const m = montar({ respuestas: [respuesta] });
    await asentar(m);
    assert.deepEqual([...m.doc.body.clases], ['estado-error']);
    assert.equal(m.elementos.get('cab-bandeja').textContent, '');
    assert.equal(m.elementos.get('cab-estado-texto').textContent, 'SIN DATOS');
  }
});

test('401 de la foto: va a /login y NO pinta «No se pudo leer la foto» (la página no cambia a estado-error)', async () => {
  let destinos = 0;
  const m = montar({ respuestas: [async () => resp('No autorizado', 401)], irALogin: () => { destinos += 1; } });
  await asentar(m);
  assert.equal(destinos, 1);
  assert.ok(!m.doc.body.clases.has('estado-error'), [...m.doc.body.clases].join(' '));
  assert.ok(m.doc.body.clases.has('estado-cargando'), 'sigue como estaba, sin pintar error');
});

test('E2: foto buena y luego mala vacía los valores; al recuperarse vuelve', async () => {
  const m = montar({ respuestas: [async () => resp(TEXTO_FOTO), async () => resp('', 500), async () => resp(TEXTO_FOTO)] });
  const lectura = () => m.prog.tareas.find((t) => t.ms === INTERVALO_LECTURA_MS)?.fn();
  await asentar(m);
  assert.equal(m.doc.body.clases.has('estado-viva'), true);
  lectura(); await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
  assert.equal(m.elementos.get('cab-bandeja').textContent, '', 'la cabecera queda vacía');
  assert.equal(m.elementos.get('hoja').clases.has('abierta'), false);
  lectura(); await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-viva']);
  assert.equal(m.llamadas.length, 3);
});

test('valor fuera de tabla: estado-error y el valor no se escribe en ningún elemento', async () => {
  const f = JSON.parse(TEXTO_FOTO);
  f.cabecera.estado_general = MARCA;
  const m = montar({ respuestas: [async () => resp(JSON.stringify(f))] });
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
  assert.equal(m.escrituras.some((e) => e.includes(MARCA)), false);
});

test('foto de más de 15 min: estado-vieja', async () => {
  const m = montar({ ahora: () => AHORA + 3600000 });
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-vieja']);
});

test('una lectura lenta que llega después de una más nueva no pisa el resultado', async () => {
  /** @type {(r: Response) => void} */
  let soltarLenta = () => {};
  const lenta = () => new Promise((ok) => { soltarLenta = ok; });
  const m = montar({ respuestas: [/** @type {any} */ (lenta), async () => resp('', 500)] });
  m.prog.tareas.find((t) => t.ms === INTERVALO_LECTURA_MS)?.fn();
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
  soltarLenta(resp(TEXTO_FOTO));
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
});

test('si el pintado lanza, el ciclo no se rompe y cae al estado de error', async () => {
  const m = montar();
  m.elementos.get('cab-bandeja').classList.add = () => { throw new Error('boom'); };
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
  await assert.doesNotReject(m.ciclo.leer());
});

test('detener cancela la lectura y el reloj', () => {
  const m = montar();
  m.ciclo.detener();
  assert.deepEqual(m.prog.tareas.map((t) => t.activo), [false, false]);
});

/** Temporizadores del límite de lectura (no los del parpadeo). @param {any} m */
const delLimite = (m) => m.limite.timers.filter((/** @type {any} */ t) => t.ms === LIMITE_LECTURA_MS);
/** Temporizadores del parpadeo. @param {any} m */
const delParpadeo = (m) => m.limite.timers.filter((/** @type {any} */ t) => t.ms === PARPADEO_MS);

/** Respuesta que no llega nunca (ignora la señal: el límite debe cortar igual). */
const colgada = /** @type {any} */ (() => new Promise(() => {}));

test('límite: cada lectura arma un temporizador de INTERVALO_LECTURA_MS / 2 y le pasa su señal a pedir', async () => {
  const m = montar();
  await asentar(m);
  assert.deepEqual(delLimite(m).map((t) => t.ms), [LIMITE_LECTURA_MS]);
  assert.equal(m.senales.length, 1);
  assert.equal(m.senales[0].aborted, false);
});

test('límite: una lectura colgada se aborta en el límite y la página cae a error', async () => {
  const m = montar({ respuestas: [colgada] });
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-cargando']);
  delLimite(m)[0].fn();
  await asentar(m);
  assert.equal(m.senales[0].aborted, true);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
  assert.equal(m.elementos.get('cab-estado-texto').textContent, 'SIN DATOS');
});

test('límite: si la lectura termina a tiempo, el temporizador se cancela y la señal no se aborta', async () => {
  const m = montar();
  await asentar(m);
  assert.equal(delLimite(m)[0].activo, false);
  assert.equal(m.senales[0].aborted, false);
});

test('límite: tras una lectura abortada, la siguiente se recupera', async () => {
  const m = montar({ respuestas: [colgada, async () => resp(TEXTO_FOTO)] });
  await asentar(m);
  delLimite(m)[0].fn();
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
  m.prog.tareas.find((t) => t.ms === INTERVALO_LECTURA_MS)?.fn();
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-viva']);
  assert.equal(delLimite(m).length, 2);
});

test('orden: una lectura vieja que llega antes que una nueva todavía pendiente sí se pinta', async () => {
  /** @type {(r: Response) => void} */
  let soltarVieja = () => {};
  const vieja = /** @type {any} */ (() => new Promise((ok) => { soltarVieja = ok; }));
  const m = montar({ respuestas: [vieja, colgada] });
  m.prog.tareas.find((t) => t.ms === INTERVALO_LECTURA_MS)?.fn();
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-cargando']);
  soltarVieja(resp(TEXTO_FOTO));
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-viva']);
  assert.equal(m.elementos.get('cab-bandeja').textContent, '2 abiertos');
});

test('orden: una lectura vieja que llega después de una nueva ya aplicada se descarta', async () => {
  /** @type {(r: Response) => void} */
  let soltarVieja = () => {};
  const vieja = /** @type {any} */ (() => new Promise((ok) => { soltarVieja = ok; }));
  const m = montar({ respuestas: [vieja, async () => resp('', 500)] });
  m.prog.tareas.find((t) => t.ms === INTERVALO_LECTURA_MS)?.fn();
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
  soltarVieja(resp(TEXTO_FOTO));
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
  assert.equal(m.elementos.get('cab-bandeja').textContent, '');
});

test('orden: dos respuestas que llegan en orden inverso dejan el resultado de la más nueva', async () => {
  /** @type {(r: Response) => void} */
  let soltarPrimera = () => {};
  /** @type {(r: Response) => void} */
  let soltarSegunda = () => {};
  const primera = /** @type {any} */ (() => new Promise((ok) => { soltarPrimera = ok; }));
  const segunda = /** @type {any} */ (() => new Promise((ok) => { soltarSegunda = ok; }));
  const m = montar({ respuestas: [primera, segunda] });
  m.prog.tareas.find((t) => t.ms === INTERVALO_LECTURA_MS)?.fn();
  await asentar(m);
  soltarSegunda(resp('', 500));
  await asentar(m);
  soltarPrimera(resp(TEXTO_FOTO));
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
});

/** @param {any} m */
const parpadea = (m) => m.elementos.get('cab-punto').clases.has('parpadea');

test('parpadeo: al cargar, el punto parpadea y pasados PARPADEO_MS queda fijo', async () => {
  const m = montar({ respuestas: [colgada] });
  await asentar(m);
  assert.equal(parpadea(m), true);
  assert.equal(delParpadeo(m).length, 1);
  delParpadeo(m)[0].fn();
  assert.equal(parpadea(m), false);
});

test('parpadeo: cada cambio de estado lo reinicia y cancela la cuenta anterior', async () => {
  const m = montar();
  await asentar(m);
  assert.equal(parpadea(m), true);
  assert.equal(delParpadeo(m).length, 2);
  assert.equal(delParpadeo(m)[0].activo, false);
  assert.equal(delParpadeo(m)[1].activo, true);
  delParpadeo(m)[1].fn();
  assert.equal(parpadea(m), false);
});

test('parpadeo: una lectura que no cambia el estado no lo vuelve a encender', async () => {
  const m = montar();
  await asentar(m);
  delParpadeo(m).at(-1).fn();
  const antes = delParpadeo(m).length;
  m.prog.tareas.find((t) => t.ms === INTERVALO_LECTURA_MS)?.fn();
  await asentar(m);
  assert.equal(parpadea(m), false);
  assert.equal(delParpadeo(m).length, antes);
});

test('parpadeo: pasar de NOMINAL a FALLA lo enciende otra vez', async () => {
  const falla = JSON.parse(TEXTO_FOTO);
  falla.cabecera.estado_general = 'FALLA';
  const m = montar({ respuestas: [async () => resp(TEXTO_FOTO), async () => resp(JSON.stringify(falla))] });
  await asentar(m);
  delParpadeo(m).at(-1).fn();
  assert.equal(parpadea(m), false);
  m.prog.tareas.find((t) => t.ms === INTERVALO_LECTURA_MS)?.fn();
  await asentar(m);
  assert.equal(m.elementos.get('cab-estado-texto').textContent, 'FALLA');
  assert.equal(parpadea(m), true);
});

test('parpadeo: detener cancela la cuenta pendiente', async () => {
  const m = montar();
  await asentar(m);
  m.ciclo.detener();
  assert.equal(delParpadeo(m).at(-1).activo, false);
});

test('foto adelantada más del máximo: estado-error', async () => {
  const m = montar({ ahora: () => AHORA - 3600000 });
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
});

/** @param {any} m @returns {boolean} true si queda algún temporizador activo (periódico o de una vez) */
const hayActivos = (m) => m.prog.tareas.some((/** @type {any} */ t) => t.activo) || m.limite.timers.some((/** @type {any} */ t) => t.activo);

/** Registra rechazos de promesas sin captura mientras corre `fn`. @param {() => Promise<void>} fn @returns {Promise<unknown[]>} */
async function sinCaptura(fn) {
  /** @type {unknown[]} */ const vistos = [];
  const oyente = (/** @type {unknown} */ razon) => { vistos.push(razon); };
  process.on('unhandledRejection', oyente);
  try {
    await fn();
    await ceder();
    await ceder();
  } finally {
    process.off('unhandledRejection', oyente);
  }
  return vistos;
}

test('leer nunca rechaza: si marcarParpadeo lanza, cae a error y no queda ninguna promesa sin captura', async () => {
  const vistos = await sinCaptura(async () => {
    const dom = crearDocFalso();
    dom.elementos.get('cab-punto').classList.toggle = () => { throw new Error('boom parpadeo'); };
    const limite = unaVezFalso();
    const ciclo = iniciarCiclo({ doc: dom.doc, pedir: async () => resp(TEXTO_FOTO), validar, ahora: () => AHORA, programar: programadorFalso().programar, unaVez: limite.unaVez });
    await asentar({ limite });
    await assert.doesNotReject(ciclo.leer());
    assert.deepEqual([...dom.doc.body.clases], ['estado-error']);
  });
  assert.deepEqual(vistos, []);
});

test('leer nunca rechaza: si unaVez lanza al armar el parpadeo, cae a error sin rechazo', async () => {
  const vistos = await sinCaptura(async () => {
    const dom = crearDocFalso();
    const limite = unaVezFalso();
    const unaVez = (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
      if (ms === PARPADEO_MS) throw new Error('boom unaVez');
      return limite.unaVez(fn, ms);
    };
    const ciclo = iniciarCiclo({ doc: dom.doc, pedir: async () => resp(TEXTO_FOTO), validar, ahora: () => AHORA, programar: programadorFalso().programar, unaVez });
    await asentar({ limite });
    await assert.doesNotReject(ciclo.leer());
    assert.deepEqual([...dom.doc.body.clases], ['estado-error']);
  });
  assert.deepEqual(vistos, []);
});

test('iniciar no lanza aunque el parpadeo inicial falle: cae a error', () => {
  const dom = crearDocFalso();
  const unaVez = (/** @type {() => void} */ _fn, /** @type {number} */ ms) => {
    if (ms === PARPADEO_MS) throw new Error('boom inicial');
    return () => {};
  };
  assert.doesNotThrow(() => iniciarCiclo({ doc: dom.doc, pedir: () => new Promise(() => {}), validar, ahora: () => AHORA, programar: programadorFalso().programar, unaVez }));
  assert.deepEqual([...dom.doc.body.clases], ['estado-error']);
});

test('detener con una lectura en vuelo: la aborta, no pinta aunque luego llegue buena y no deja temporizadores', async () => {
  /** @type {(r: Response) => void} */
  let soltar = () => {};
  const m = montar({ respuestas: [/** @type {any} */ (() => new Promise((ok) => { soltar = ok; }))] });
  assert.equal(m.senales[0].aborted, false);
  m.ciclo.detener();
  assert.equal(m.senales[0].aborted, true);
  soltar(resp(TEXTO_FOTO));
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-cargando']);
  assert.equal(m.elementos.get('cab-bandeja').textContent, '');
  assert.equal(m.elementos.get('cab-punto').clases.has('parpadea'), false);
  assert.equal(hayActivos(m), false);
});

test('detener: una lectura que ya recibió el cuerpo tampoco pinta ni parpadea', async () => {
  const m = montar();
  m.ciclo.detener();
  await asentar(m);
  assert.deepEqual([...m.doc.body.clases], ['estado-cargando']);
  assert.equal(hayActivos(m), false);
  await assert.doesNotReject(m.ciclo.leer());
  assert.deepEqual([...m.doc.body.clases], ['estado-cargando']);
  assert.equal(hayActivos(m), false);
});

test('catch de leer: si unaVez lanza al armar el límite, no hay rechazo sin captura y la página queda en estado-error', async () => {
  const vistos = await sinCaptura(async () => {
    const dom = crearDocFalso();
    const limite = unaVezFalso();
    const unaVez = (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
      if (ms === LIMITE_LECTURA_MS) throw new Error('boom límite');
      return limite.unaVez(fn, ms);
    };
    let pedidos = 0;
    const pedir = async () => { pedidos += 1; return resp(TEXTO_FOTO); };
    const ciclo = iniciarCiclo({ doc: dom.doc, pedir, validar, ahora: () => AHORA, programar: programadorFalso().programar, unaVez });
    await ceder();
    await assert.doesNotReject(ciclo.leer());
    assert.deepEqual([...dom.doc.body.clases], ['estado-error']);
    assert.equal(dom.elementos.get('cab-estado-texto').textContent, 'SIN DATOS');
    assert.equal(dom.elementos.get('cab-bandeja').textContent, '');
    assert.equal(pedidos, 0);
  });
  assert.deepEqual(vistos, []);
});

test('parpadear es atómico: si unaVez lanza, el punto no queda encendido', async () => {
  const dom = crearDocFalso();
  const limite = unaVezFalso();
  const unaVez = (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
    if (ms === PARPADEO_MS) throw new Error('boom unaVez');
    return limite.unaVez(fn, ms);
  };
  const ciclo = iniciarCiclo({ doc: dom.doc, pedir: async () => resp(TEXTO_FOTO), validar, ahora: () => AHORA, programar: programadorFalso().programar, unaVez });
  await asentar({ limite });
  await ciclo.leer();
  assert.equal(dom.elementos.get('cab-punto').clases.has('parpadea'), false);
});

test('parpadear es atómico: si encender el punto lanza, el temporizador armado se cancela', async () => {
  const dom = crearDocFalso();
  dom.elementos.get('cab-punto').classList.toggle = () => { throw new Error('boom toggle'); };
  const limite = unaVezFalso();
  const ciclo = iniciarCiclo({ doc: dom.doc, pedir: async () => resp(TEXTO_FOTO), validar, ahora: () => AHORA, programar: programadorFalso().programar, unaVez: limite.unaVez });
  await asentar({ limite });
  await ciclo.leer();
  const delParpadeoActivos = limite.timers.filter((t) => t.ms === PARPADEO_MS && t.activo);
  assert.equal(delParpadeoActivos.length, 0);
});

test('detener protege cada paso: si cancelar la lectura lanza, igual se cancelan el reloj y el parpadeo y se aborta la lectura', async () => {
  const dom = crearDocFalso();
  const limite = unaVezFalso();
  /** @type {{ms: number, activo: boolean}[]} */ const tareas = [];
  const programar = (/** @type {() => void} */ _fn, /** @type {number} */ ms) => {
    const t = { ms, activo: true };
    tareas.push(t);
    return () => { t.activo = false; if (ms === INTERVALO_LECTURA_MS) throw new Error('boom cancelar'); };
  };
  /** @type {AbortSignal[]} */ const senales = [];
  const pedir = (/** @type {string} */ _u, /** @type {any} */ o) => { senales.push(o.signal); return new Promise(() => {}); };
  const ciclo = iniciarCiclo({ doc: dom.doc, pedir, validar, ahora: () => AHORA, programar, unaVez: limite.unaVez });
  assert.doesNotThrow(() => ciclo.detener());
  assert.equal(tareas.find((t) => t.ms === INTERVALO_RELOJ_MS)?.activo, false);
  assert.equal(limite.timers.filter((t) => t.ms === PARPADEO_MS).every((t) => !t.activo), true);
  assert.equal(senales[0].aborted, true);
  assert.equal(dom.elementos.get('cab-punto').clases.has('parpadea'), false);
});

test('tras caer a error por un fallo del parpadeo, se reintenta parpadear: el punto queda encendido en estado-error', async () => {
  const dom = crearDocFalso();
  const limite = unaVezFalso();
  const falla = JSON.parse(TEXTO_FOTO);
  falla.cabecera.estado_general = 'FALLA';
  let n = 0;
  const pedir = async () => resp(n++ === 0 ? TEXTO_FOTO : JSON.stringify(falla));
  const ciclo = iniciarCiclo({ doc: dom.doc, pedir, validar, ahora: () => AHORA, programar: programadorFalso().programar, unaVez: limite.unaVez });
  await asentar({ limite });
  limite.timers.filter((t) => t.ms === PARPADEO_MS && t.activo).at(-1)?.fn();
  const punto = dom.elementos.get('cab-punto');
  assert.equal(punto.clases.has('parpadea'), false);
  const original = punto.classList.toggle;
  let lanzo = false;
  punto.classList.toggle = (/** @type {string} */ c, /** @type {boolean} */ f) => {
    if (!lanzo) { lanzo = true; throw new Error('boom una vez'); }
    return original(c, f);
  };
  await ciclo.leer();
  assert.equal(lanzo, true);
  assert.deepEqual([...dom.doc.body.clases], ['estado-error']);
  assert.equal(punto.clases.has('parpadea'), true);
});
