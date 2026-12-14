// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planear, puntoEn, animarLote, DURACION_MIN_MS, MS_POR_UNIDAD } from '../../sitio/app/grafo-animar.mjs';
import { armarFlujo } from '../../sitio/app/grafo-eventos.mjs';
import { evento } from './foto-grafo.mjs';

const GEN = Date.UTC(2026, 11, 17, 15, 20);

/** Línea falsa: recta horizontal de longitud L que empieza en (x0, 0). */
const linea = (L, x0 = 0) => ({ getTotalLength: () => L, getPointAtLength: (/** @type {number} */ d) => ({ x: x0 + d, y: 0 }) });
/** Svg falso que guarda lo que se le agrega y lo que se le quita. */
function svgFalso() {
  const hijos = /** @type {any[]} */ ([]);
  return { hijos, appendChild: (/** @type {any} */ h) => { hijos.push(h); return h; } };
}
/** Documento falso mínimo: crea círculos con atributos y clases. */
function docFalso() {
  return {
    createElementNS: (/** @type {string} */ _ns, /** @type {string} */ tag) => {
      const el = { tag, atributos: /** @type {Record<string, string>} */ ({}), clases: /** @type {string[]} */ ([]), quitado: false,
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.atributos[k] = v; }, classList: { add: (/** @type {string[]} */ ...c) => el.clases.push(...c) },
        remove() { el.quitado = true; } };
      return el;
    },
  };
}
/** raf falso: los fotogramas se disparan a mano, con tiempo creciente. */
function rafFalso() {
  /** @type {Array<(t: number) => void>} */ let cola = [];
  return { raf: (/** @type {(t: number) => void} */ f) => { cola.push(f); }, avanzar(/** @type {number} */ t) { const c = cola; cola = []; for (const f of c) f(t); }, pendientes: () => cola.length };
}

const mensaje = (extra = {}) => armarFlujo([evento({ hora: '10:19', tipo: 'COMMIT', de: 'desarrollo_cerebro', para: 'github', repo: 'codigo', cantidad: 1, texto: 'a', ...extra })], GEN)[0];
const caminos = (L = 50) => () => linea(L);

test('planear: un tramo por línea de la ruta, con su largo y una duración mínima', () => {
  const p = planear(mensaje(), caminos(10));
  assert.equal(p.length, 3);
  assert.ok(p.every((t) => t.dur === DURACION_MIN_MS && t.L === 10));
  assert.equal(planear(mensaje(), caminos(100))[0].dur, 100 * MS_POR_UNIDAD);
  assert.deepEqual(planear(mensaje(), caminos(10)).map((t) => t.sentido), /** @type {any} */ (mensaje().ruta).tramos.map((/** @type {any} */ t) => t.sentido));
});

test('puntoEn: recorre los tramos en cadena y termina en null', () => {
  const plan = [{ id: 'a', sentido: /** @type {1} */ (1), L: 10, dur: 500 }, { id: 'b', sentido: /** @type {1} */ (1), L: 10, dur: 500 }];
  assert.deepEqual(puntoEn(plan, 0), { i: 0, k: 0 });
  assert.deepEqual(puntoEn(plan, 250), { i: 0, k: 0.5 });
  assert.deepEqual(puntoEn(plan, 500), { i: 1, k: 0 });
  assert.deepEqual(puntoEn(plan, 999), { i: 1, k: 0.998 });
  assert.equal(puntoEn(plan, 1000), null);
  assert.equal(puntoEn(plan, -1), null);
  assert.equal(puntoEn([], 0), null);
});

test('animarLote: un punto por mensaje que recorre la ruta una vez y se quita al terminar', () => {
  const svg = svgFalso();
  const r = rafFalso();
  const n = animarLote({ doc: docFalso(), svg, lote: [mensaje()], camino: caminos(50), reducir: false, raf: r.raf });
  assert.equal(n, 1);
  assert.equal(svg.hijos.length, 1);
  const punto = svg.hijos[0];
  assert.equal(punto.tag, 'circle');
  assert.ok(punto.clases.includes('punto-msg'));
  r.avanzar(1000);
  r.avanzar(1000 + 250);
  assert.equal(punto.atributos.cx, '25', 'a mitad del primer tramo, getPointAtLength a la mitad (el sentido -1 parte del final: 50 - 25)');
  const PASO_MS = 250;
  const TOPE_MS = 6 * 1000;
  for (let t = 6 * PASO_MS; t < TOPE_MS && r.pendientes() > 0; t += PASO_MS) r.avanzar(t);
  assert.equal(r.pendientes(), 0, 'termina: no pide más fotogramas');
  assert.equal(punto.quitado, true);
});

test('animarLote: el color del punto sale del mensaje (ámbar hacia integraciones, violeta hacia Dirección)', () => {
  const svg = svgFalso();
  const r = rafFalso();
  const int = armarFlujo([evento({ hora: '10:18', tipo: 'INTEGRACION', de: 'desarrollo_inv', para: 'vps', herramienta: 'Bash', objetivo: 'x' })], GEN)[0];
  const dec = { ...mensaje(), color: /** @type {'dec'} */ ('dec') };
  animarLote({ doc: docFalso(), svg, lote: [mensaje(), int, dec], camino: caminos(), reducir: false, raf: r.raf });
  assert.deepEqual(svg.hijos.map((h) => h.clases.filter((c) => c !== 'punto-msg')), [[], ['int'], ['dec']]);
});

test('con movimiento reducido no hay punto ni fotogramas', () => {
  const svg = svgFalso();
  const r = rafFalso();
  assert.equal(animarLote({ doc: docFalso(), svg, lote: [mensaje()], camino: caminos(), reducir: true, raf: r.raf }), 0);
  assert.equal(svg.hijos.length, 0);
  assert.equal(r.pendientes(), 0);
});

test('lote vacío, o sin requestAnimationFrame: no hay punto', () => {
  const svg = svgFalso();
  assert.equal(animarLote({ doc: docFalso(), svg, lote: [], camino: caminos(), reducir: false, raf: rafFalso().raf }), 0);
  assert.equal(animarLote({ doc: docFalso(), svg, lote: [mensaje()], camino: caminos(), reducir: false, raf: undefined }), 0);
  assert.equal(svg.hijos.length, 0);
});

test('varios mensajes del lote salen escalonados: el segundo espera su turno y no se ve antes', () => {
  const svg = svgFalso();
  const r = rafFalso();
  animarLote({ doc: docFalso(), svg, lote: [mensaje(), mensaje({ texto: 'b' })], camino: caminos(), reducir: false, raf: r.raf });
  r.avanzar(0);
  const [a, b] = svg.hijos;
  assert.equal(a.atributos.cx, '50');
  assert.equal(b.atributos.visibility, 'hidden');
  r.avanzar(100);
  assert.equal(b.atributos.visibility, 'hidden');
  r.avanzar(1500);
  assert.equal(b.atributos.visibility, 'visible');
});
