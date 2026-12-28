// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarGrafo, cajasSinLinea2 } from '../../sitio/app/grafo-modelo.mjs';
import { cajaRol } from '../../sitio/app/grafo-cajas.mjs';
import { TAREAS_MONITOR } from '../../sitio/app/tareas-monitor.mjs';
import { MARCA_DECIDE } from '../../sitio/app/grafo-bandeja.mjs';
import { CAJAS } from '../../sitio/app/grafo-tabla.mjs';
import { leerGenerada } from '../../sitio/app/hora.mjs';
import { fotoGrafo, AHORA_MS, evento } from './foto-grafo.mjs';

/**
 * @param {(f: Record<string, any>) => void} [cambio]
 * @param {number} [ahoraMs]
 * @param {boolean} [apagado]
 */
function grafo(cambio, ahoraMs = AHORA_MS, apagado = false) {
  const foto = fotoGrafo(cambio);
  const gen = /** @type {any} */ (leerGenerada(foto.generada));
  return armarGrafo({ foto, ahoraMs, generadaMs: gen.epocaMs, apagado });
}
/** @param {ReturnType<typeof grafo>} g @param {string} id */
const caja = (g, id) => /** @type {any} */ (g.cajas.find((c) => c.id === id));

test('las 19 cajas salen en el orden de la tabla, cada una con su estado y su línea 2', () => {
  const g = grafo();
  assert.deepEqual(g.cajas.map((c) => c.id), CAJAS.map((c) => c.id));
  assert.deepEqual(cajasSinLinea2(g.cajas), []);
  for (const c of g.cajas) {
    assert.ok(c.estado.texto.length > 0, c.id);
    assert.ok(c.linea2.length > 0, c.id);
  }
});

test('DEFECTO: una caja sin su línea 2 real hace fallar la prueba (la mutación se detecta)', () => {
  const g = grafo();
  assert.deepEqual(cajasSinLinea2(g.cajas.map((c) => (c.id === 'vps' ? { ...c, linea2: '' } : c))), ['vps']);
  assert.deepEqual(cajasSinLinea2(g.cajas.map((c) => (c.id === 'lider' ? { ...c, linea2: '   ' } : c))), ['lider']);
  assert.deepEqual(cajasSinLinea2(g.cajas.filter((c) => c.id !== 'github')), ['github']);
});

test('con la foto sin acciones ni eventos, ninguna caja se queda sin línea 2 (cada caso tiene su texto)', () => {
  const g = grafo((f) => {
    f.eventos = [];
    f.bandeja = [];
    f.cabecera.bandeja_abiertos = 0;
    for (const n of Object.values(f.nodos)) if ('ultima_hora' in n) { n.ultima_hora = null; n.ultima_texto = null; }
  });
  assert.deepEqual(cajasSinLinea2(g.cajas), []);
});

test('«desde hace» con reloj fijo: último ítem del CEO IDC, acción de un rol y de una integración', () => {
  const g = grafo();
  assert.equal(caja(g, 'ceo_idc').linea2, 'último ítem en BANDEJA: Marca DECIDE de ejemplo en la BANDEJA · desde hace 6 min');
  assert.match(caja(g, 'desarrollo_cerebro').linea2, /^pinta el grafo del flujo, .* · desde hace 2 min$/);
  assert.equal(caja(g, 'vps').linea2, 'ssh · servidor-ficticio · desde hace 4 min');
  assert.equal(caja(g, 'parte_diario').linea2, 'sin dato', 'sin `programadas` del monitor la tarea no inventa una corrida con la hora de la foto');
  const mas = grafo(undefined, AHORA_MS + 3 * 3600000);
  assert.match(caja(mas, 'lider').linea2, /desde hace 3 h$/);
});

test('CEO IDC sin ítems propios en la BANDEJA: lo dice, sin fingir una acción', () => {
  const g = grafo((f) => { f.bandeja = f.bandeja.filter((i) => i.de !== 'ceo_idc'); f.cabecera.bandeja_abiertos = 3; });
  assert.equal(caja(g, 'ceo_idc').linea2, 'sin ítems del CEO IDC en la BANDEJA');
});

test('la fecha de la BANDEJA sin año cruza el año: 31-12 leído el 01-01 es de ayer', () => {
  const g = grafo((f) => {
    f.generada = '2027-01-01T00:30-05:00';
    f.bandeja = [{ de: 'ceo_idc', para: 'lider', fecha: '31-12 23:50', titulo: 'Ítem de fin de año', cuerpo: '' }];
    f.cabecera.bandeja_abiertos = 1;
    f.eventos = [];
  }, Date.UTC(2027, 0, 1, 5, 30));
  assert.equal(caja(g, 'ceo_idc').linea2, 'último ítem en BANDEJA: Ítem de fin de año · desde hace 40 min');
});

test('Auditoría y Parte diario: con `programadas`, «OK · última hh:mm»; sin corrida o sin monitor, «sin dato» (la foto cerebro-2 no cuenta)', () => {
  const foto = fotoGrafo((f) => { f.nodos.auditoria = { estado: 'ACTIVO', ultima_hora: '06:45', ultima_texto: 'Revisó el repo de ejemplo.', rol_deducido: false }; });
  const gen = /** @type {any} */ (leerGenerada(foto.generada));
  const armar = (/** @type {any} */ programadas) => armarGrafo({ foto, ahoraMs: AHORA_MS, generadaMs: gen.epocaMs, programadas });
  const fila = { nombre: TAREAS_MONITOR.auditoria[0], cron: '45 6 * * *', activa: true, ultima: '2026-12-17T06:45:00-05:00', proxima: '2026-12-18T06:45:00-05:00', estado: 'OK' };
  assert.equal(caja(armar([fila]), 'auditoria').linea2, 'OK · última 06:45');
  assert.equal(caja(armar([{ ...fila, ultima: '' }]), 'auditoria').linea2, 'sin dato');
  assert.equal(caja(armar(null), 'auditoria').linea2, 'sin dato');
  assert.equal(caja(armar([fila]), 'parte_diario').linea2, 'sin dato', 'la otra tarea no tiene fila');
});

/** @param {string} id @param {string} texto @param {Record<string, unknown>} [extra] */
const conTexto = (id, texto, extra = {}, ultimo = null) => grafo((f) => {
  f.nodos[id] = { estado: 'ACTIVO', ultima_hora: '10:18', ultima_texto: texto, rol_deducido: false, ...extra };
  f.eventos = [...(ultimo === null ? [] : [evento({ hora: '10:18', de: id, ...ultimo })]), ...f.eventos.filter((/** @type {any} */ e) => e.de !== id)];
});
const filaDe = (/** @type {any} */ c, /** @type {string} */ k) => c.panel.filas.find((/** @type {string[]} */ x) => x[0] === k)?.[1];

test('línea 2 de la rama y los Desarrollo, con objetivo: se muestra el objetivo y la herramienta pasa al panel', () => {
  const c = caja(conTexto('desarrollo_pi', 'Bash · corre las pruebas del importador'), 'desarrollo_pi');
  assert.equal(c.linea2, 'corre las pruebas del importador · desde hace 4 min');
  assert.equal(c.corta, '4m · corre las pruebas del importador');
  assert.equal(filaDe(c, 'Herramienta'), 'Bash');
  assert.equal(filaDe(c, 'Ahora'), 'Bash · corre las pruebas del importador', 'el panel conserva todo');
  const f = caja(conTexto('fabrica_inv', 'Edit · pinta el grafo'), 'fabrica_inv');
  assert.equal(f.corta, '4m · pinta el grafo');
});

test('línea 2, último evento SESION_MSG (SendMessage): se muestra tal cual, con su destino, y no hay fila de herramienta', () => {
  const msg = { tipo: 'SESION_MSG', para: 'desarrollo_cerebro', texto: 'revisa el plan de ejemplo' };
  const c = caja(conTexto('fabrica_cerebro', 'SendMessage → Desarrollo Cerebro · revisa el plan de ejemplo', {}, msg), 'fabrica_cerebro');
  assert.equal(c.corta, '4m · SendMessage → Desarrollo Cerebro · revisa el plan de ejemplo');
  assert.equal(filaDe(c, 'Herramienta'), undefined);
});

test('línea 2, último evento INTEGRACION: se muestra el destino (VPS, GitHub, Cloudflare, Google, Telegram) con el objetivo, y la herramienta pasa al panel', () => {
  const casos = [['vps', 'VPS', 'ssh servidor-ficticio'], ['github', 'GitHub · CI', 'pr create del repo de ejemplo'], ['cloudflare', 'Cloudflare', 'consulta el túnel ficticio'], ['google_mcp', 'Gmail · Drive · MCP', 'lee la carpeta de ejemplo'], ['telegram', 'Telegram', 'envía un aviso de ejemplo']];
  for (const [para, nombre, objetivo] of casos) {
    const c = caja(conTexto('desarrollo_inv', `Bash · ${objetivo}`, {}, { tipo: 'INTEGRACION', para, herramienta: 'Bash', objetivo }), 'desarrollo_inv');
    assert.equal(c.corta, `4m · ${nombre} · ${objetivo}`, para);
    assert.equal(filaDe(c, 'Herramienta'), 'Bash', para);
  }
});

test('línea 2, un Bash con curl que NO es una integración (último evento SESION): se muestra el objetivo, sin lista de herramientas', () => {
  const c = caja(conTexto('desarrollo_inv', 'Bash · curl al servidor local de ejemplo', {}, { tipo: 'SESION', texto: 'Bash · curl al servidor local de ejemplo' }), 'desarrollo_inv');
  assert.equal(c.corta, '4m · curl al servidor local de ejemplo');
  assert.equal(filaDe(c, 'Herramienta'), 'Bash');
  const sinEvento = caja(conTexto('desarrollo_inv', 'ssh · algo'), 'desarrollo_inv');
  assert.equal(sinEvento.corta, '4m · algo', 'sin evento de integración, ni ssh cuenta como tal');
});

test('en sitio/app no hay listas de nombres de herramientas (la regla de integración vive en la tabla del recolector)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../../sitio/app/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const t = readFileSync(new URL(f, dir), 'utf8');
    assert.equal(/LLAMADAS_A_INTEGRACION|\bssh\|scp|\bwrangler\b|mcp__/.test(t), false, f);
  }
});

test('línea 2, sin objetivo: la herramienta sola o la última frase', () => {
  assert.equal(caja(conTexto('desarrollo_cerebro', 'Edit'), 'desarrollo_cerebro').corta, '4m · Edit');
  assert.equal(caja(conTexto('fabrica_pi', 'Respondió con una frase de ejemplo.'), 'fabrica_pi').corta, '4m · Respondió con una frase de ejemplo.');
  assert.equal(filaDe(caja(conTexto('desarrollo_cerebro', 'Edit'), 'desarrollo_cerebro'), 'Herramienta'), undefined);
});

test('las demás cajas con sesión (Líder) no cambian su línea 2', () => {
  assert.equal(caja(conTexto('lider', 'Edit · algo del Líder'), 'lider').corta, '4m · Edit · algo del Líder');
});

test('CEO IDC con sesión viva: muestra su última acción y hora como la caja del Líder, con textContent y sin desbordar', () => {
  const t = '<b>x</b> & "y" Edit · algo del CEO';
  const ceo = caja(conTexto('ceo_idc', t, { estado: 'TRABAJANDO' }), 'ceo_idc');
  const lider = caja(conTexto('lider', t, { estado: 'TRABAJANDO' }), 'lider');
  assert.equal(ceo.estado.texto, 'TRABAJANDO');
  assert.equal(ceo.linea2, `${t} · desde hace 4 min`);
  assert.equal(ceo.corta, `4m · ${t}`);
  assert.equal(ceo.corta, lider.corta);
  assert.equal(filaDe(ceo, 'Ahora'), t);
  assert.match(ceo.aria, /desde hace 4 min/);
  assert.equal(ceo.linea2.includes('BANDEJA'), false);
});

test('CEO IDC sin sesión: SIN DATO y la línea del último ítem en BANDEJA, sin inferir estado', () => {
  const c = caja(grafo((f) => { f.nodos.ceo_idc = { estado: 'SIN_DATO', ultima_hora: null, ultima_texto: null, rol_deducido: false }; }), 'ceo_idc');
  assert.equal(c.estado.texto, 'SIN DATO');
  assert.match(c.linea2, /^último ítem en BANDEJA: /);
  assert.match(c.corta, /^6m · último ítem en BANDEJA: /);
});

test('rol_deducido: la caja no lleva «~» ni «deducido» en estado ni en aria; el panel sí lo dice con texto', () => {
  const g = grafo();
  const inv = caja(g, 'fabrica_inv');
  assert.equal(inv.estado.texto, 'ACTIVO');
  assert.match(inv.aria, /^Fábrica Inv\. Estado: ACTIVO\. /);
  assert.equal(inv.aria.includes('~'), false, 'el aria no lleva «~»');
  assert.equal(inv.aria.includes('deducido'), false, 'el aria no dice «deducido»');
  assert.equal(inv.linea2.includes('rol deducido'), false);
  assert.match(filaDe(inv, 'Rol deducido') ?? '', /deduj/);
  assert.equal((filaDe(inv, 'Rol deducido') ?? '').includes('~'), false, 'la explicación no menciona el símbolo');
  const normal = caja(g, 'fabrica_cerebro');
  assert.equal(normal.estado.texto, 'ACTIVO');
  assert.equal(normal.aria.includes('rol deducido'), false);
  assert.equal(filaDe(normal, 'Rol deducido'), undefined);
  assert.equal(caja(grafo((f) => { f.nodos.fabrica_pi.rol_deducido = true; }), 'fabrica_pi').estado.texto, 'EN PAUSA');
});

test('marca DECIDE: seguida de una palabra en mayúsculas, con cualquier palabra', () => {
  for (const si of ['x · DECIDE DIRECCION', 'x · DECIDE ALCANCE', 'x ·DECIDE  PROVEEDOR', 'x · DECIDE ÓPTIMO', 'x · DECIDE ÁREA']) assert.match(si, MARCA_DECIDE, si);
  for (const no of ['x DECIDE ALCANCE', 'x · DECIDE', 'x · DECIDE alcance', 'x · decide ALCANCE', 'x · DECIDE Alcance', 'x · DECIDE 12', 'DECIDE ALCANCE', 'x · DECIDEN ALCANCE']) assert.doesNotMatch(no, MARCA_DECIDE, no);
});

test('MISIÓN: con dos marcas, el título lleva 2, a la vista el más viejo y el resto en el panel', () => {
  const g = grafo();
  const m = caja(g, 'mision');
  assert.equal(m.titulo, 'MISIÓN · ESPERAN A DIRECCIÓN · 2');
  assert.deepEqual([m.estado.texto, m.estado.color], ['DECIDE', 'c-violeta']);
  assert.equal(m.linea2, 'Alcance de la fase dos del panel · DECIDE DIRECCION · desde hace 2 d 4 h');
  assert.deepEqual(m.panel.items.map((i) => i.titulo), [
    'Alcance de la fase dos del panel · DECIDE DIRECCION', 'Proveedor de respaldos del trimestre · DECIDE PROVEEDOR']);
  assert.equal(m.panel.items[0].sub, 'Líder de Fábrica → CEO IDC · hace 2 d 4 h');
});

test('MISIÓN: sin marcas, «Nada espera a Dirección.»; DECIDE sin palabra o en minúscula no cuenta', () => {
  const g = grafo((f) => {
    f.bandeja = [
      { de: null, para: 'lider', fecha: '17-12', titulo: 'Pendiente · DECIDE', cuerpo: '' },
      { de: null, para: 'lider', fecha: '17-12', titulo: 'Otro · decide alcance', cuerpo: '' },
    ];
    f.cabecera.bandeja_abiertos = 2;
  });
  const m = caja(g, 'mision');
  assert.equal(m.linea2, 'Nada espera a Dirección.');
  assert.deepEqual([m.estado.texto, m.estado.color], ['AL DÍA', 'c-verde']);
  assert.equal(m.titulo, 'MISIÓN · ESPERAN A DIRECCIÓN');
  assert.equal(m.panel.items.length, 0);
});

test('MISIÓN: con otra palabra después de DECIDE también cuenta', () => {
  const g = grafo((f) => { f.bandeja = [{ de: 'lider', para: 'ceo_idc', fecha: '17-12 09:00', titulo: 'Tema · DECIDE ZONA', cuerpo: 'c' }]; f.cabecera.bandeja_abiertos = 1; });
  assert.equal(caja(g, 'mision').titulo, 'MISIÓN · ESPERAN A DIRECCIÓN · 1');
  assert.equal(caja(g, 'mision').linea2, 'Tema · DECIDE ZONA · desde hace 1 h');
});

test('Dirección: «DECIDE n» o «AL DÍA»', () => {
  assert.equal(caja(grafo(), 'direccion').estado.texto, 'DECIDE 2');
  const al = caja(grafo((f) => { f.bandeja = []; f.cabecera.bandeja_abiertos = 0; }), 'direccion');
  assert.deepEqual([al.estado.texto, al.estado.color], ['AL DÍA', 'c-verde']);
});

test('ODIN · BANDEJA: abiertos, y el último ítem con su origen y destino', () => {
  const b = caja(grafo(), 'bandeja');
  assert.equal(b.estado.texto, '4 ABIERTOS');
  assert.equal(b.linea2, 'Marca DECIDE de ejemplo en la BANDEJA · CEO IDC → Líder de Fábrica · desde hace 6 min');
});

test('GitHub · CI: commits de hoy y el último commit (asunto, repo, hora); sin checks', () => {
  const c = caja(grafo(), 'github');
  assert.equal(c.estado.texto, '12 COMMITS HOY');
  assert.equal(c.linea2, 'feat: caja de estado de ejemplo con textContent · el repo de código · desde hace 5 min');
  assert.equal(/check|CI verde|pasan/i.test(c.linea2), false);
});

test('SHIP: el último despliegue y «Despliegues de Inversiones: sin fuente confiable.» en el panel', () => {
  const p = caja(grafo(), 'produccion');
  assert.equal(p.estado.texto, 'SANO · 4/4');
  assert.equal(p.linea2, '4c1d7a90b2e3 · EN PRODUCCIÓN · desde hace 10 min');
  assert.ok(p.panel.filas.some(([, v]) => v === 'Despliegues de Inversiones: sin fuente confiable.'));
  const sin = caja(grafo((f) => { f.eventos = f.eventos.filter((e) => e.tipo !== 'DESPLIEGUE'); }), 'produccion');
  assert.equal(sin.linea2, 'sin despliegue en las últimas 24 h');
  const d = caja(grafo((f) => { f.nodos.produccion = { estado: 'DEGRADADO', arriba: 3, total: 4 }; }), 'produccion');
  assert.equal(d.estado.texto, 'DEGRADADO');
  assert.equal(caja(grafo((f) => { f.nodos.produccion = { estado: 'CAIDO', arriba: 0, total: 4 }; }), 'produccion').estado.texto, 'CAÍDO');
});

test('encendido: una caja con actividad en los 5 min está activa; sin actividad, apagada; foto vieja, todas apagadas', () => {
  const g = grafo();
  assert.equal(caja(g, 'desarrollo_cerebro').activa, true);
  assert.equal(caja(g, 'fabrica_pi').activa, false);
  assert.equal(caja(g, 'fabrica_cerebro').activa, true, 'extremo de un mensaje de hace 3 min');
  const apagada = grafo(undefined, AHORA_MS, true);
  assert.equal(apagada.cajas.some((c) => c.activa), false);
  assert.equal(apagada.lineas.length, 0);
});

test('líneas encendidas: cada una con su aria y sus eventos; el brillo no se duplica por tramo compartido', () => {
  const g = grafo();
  const ids = g.lineas.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('lider-fabrica_cerebro'));
  const l = g.lineas.find((x) => x.id === 'lider-fabrica_cerebro');
  assert.match(String(l?.aria), /^Línea encendida: Líder de Fábrica → Fábrica Cerebro, 10:19\. Abrir mensaje\.$/);
  assert.match(String(l?.panel.titulo), /^Líder de Fábrica → Fábrica Cerebro · 10:19 · SESIÓN$/);
});

test('aria de cada caja: nombre, estado, línea 2 y actividad', () => {
  const c = caja(grafo(), 'desarrollo_cerebro');
  assert.match(c.aria, /^Desarrollo Cerebro\. Estado: TRABAJANDO\. pinta el grafo/);
  assert.match(c.aria, /Con actividad en los últimos 5 minutos\. Abrir detalle\.$/);
  assert.match(caja(grafo(), 'fabrica_pi').aria, /sin acción registrada\. Abrir detalle\.$/);
});

test('panel de una caja: estado, ahora, desde, actividad y sus últimos mensajes (hasta 5)', () => {
  const p = caja(grafo(), 'lider').panel;
  assert.equal(p.titulo, 'LÍDER DE FÁBRICA');
  assert.deepEqual(p.filas.map(([k]) => k), ['Estado', 'Ahora', 'Desde', 'Actividad']);
  assert.ok(p.mensajes.length >= 1 && p.mensajes.length <= 5);
  assert.match(p.mensajes[0], /^10:19 → Fábrica Cerebro · /);
  assert.equal(caja(grafo((f) => { f.eventos = []; }), 'lider').panel.mensajes.length, 0);
});

test('texto con etiquetas y comillas pasa tal cual al modelo (se pinta con textContent)', () => {
  const t = '<b>x</b> & "y" \'z\'';
  const g = grafo((f) => { f.nodos.lider = { estado: 'ACTIVO', ultima_hora: '10:20', ultima_texto: t, rol_deducido: false }; f.eventos.push(evento({ hora: '09:00', tipo: 'SESION', de: 'lider', texto: t })); });
  assert.ok(caja(g, 'lider').linea2.startsWith(t));
});

test('cada caja con antigüedad trae su línea 2 corta con la edad abreviada al principio; el nombre accesible conserva «desde hace»', () => {
  const g = grafo();
  assert.equal(caja(g, 'desarrollo_inv').corta, '4m · VPS · ssh servidor-ficticio');
  assert.match(caja(g, 'desarrollo_inv').aria, /desde hace 4 min/);
  assert.match(caja(g, 'ceo_idc').corta, /^6m · último ítem en BANDEJA: /);
  assert.match(caja(g, 'mision').corta, /^2d · /);
  assert.equal(caja(g, 'fabrica_pi').corta, 'sin acción registrada', 'sin antigüedad no se inventa una');
  for (const c of g.cajas) assert.ok(c.corta.length > 0, c.id);
});

test('N5: el panel de una caja de rol deducido muestra «Estado» sin «~»; la explicación queda en «Rol deducido»', () => {
  const inv = caja(grafo(), 'fabrica_inv');
  assert.equal(inv.estado.texto, 'ACTIVO', 'la caja no lleva el «~»');
  const estado = inv.panel.filas.find(([k]) => k === 'Estado');
  assert.deepEqual(estado, ['Estado', 'ACTIVO']);
  assert.ok(inv.panel.filas.every(([, v]) => !/[~]$/.test(v)), 'ninguna fila termina en «~»');
  assert.ok(inv.panel.filas.some(([k]) => k === 'Rol deducido'));
});

test('rol deducido: el valor de la fila «Rol deducido» no empieza con «Sí» y dice «dedujo»', () => {
  const valor = filaDe(caja(grafo(), 'fabrica_inv'), 'Rol deducido') ?? '';
  assert.ok(valor.length > 0, 'la fila existe');
  assert.equal(valor.startsWith('Sí'), false, `no empieza con «Sí»: ${valor}`);
  assert.match(valor, /dedujo/);
});

test('modelo de caja (núcleo de rol): ni el rol deducido ni el no deducido llevan la clave muerta «deducido»', () => {
  const foto = fotoGrafo();
  const c = { foto, generadaMs: AHORA_MS, ahoraMs: AHORA_MS, flujo: [], items: [] };
  const sinTexto = fotoGrafo();
  sinTexto.nodos.fabrica_inv.ultima_texto = null;
  const c2 = { ...c, foto: sinTexto };
  assert.equal(foto.nodos.fabrica_inv.rol_deducido, true, 'la foto de prueba tiene un rol deducido');
  assert.equal(foto.nodos.fabrica_cerebro.rol_deducido, false);
  for (const [id, ctx] of [['fabrica_inv', c], ['fabrica_cerebro', c], ['fabrica_inv', c2]]) {
    assert.equal(Object.hasOwn(cajaRol(id, ctx), 'deducido'), false, id);
  }
});
