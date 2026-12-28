// S9: mutación automática. Cada defensa se apaga en una copia temporal (por su línea ancla,
// que debe aparecer exactamente una vez) y su caso debe dejar de ser rechazado con ese código.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fotoTexto, fotoObjeto, conCambios, conCrudo, rellenarA, produccion } from './apoyo.mjs';

const ORIGEN = new URL('../../sitio/esquema/', import.meta.url);
const NADA = 'void 0;';
const pendientes = new Set();

const A = {
  campo: "if (!Object.hasOwn(descripcion.campos, clave)) rechazar('CAMPO');",
  lista: "if (descripcion.lista !== undefined && !CONJUNTOS.get(descripcion.lista).has(valor)) rechazar('LISTA');",
  condicion: "if (!admitido) rechazar('CONDICION');",
  rango: "return valor >= minimo && valor <= maximo ? valor : rechazar('RANGO');",
  duplicada: "if (vistas.has(clave.nodo.valor)) falla('DUPLICADA');",
  tamanoCorte: "if (texto.length > TAMANO_MAX_BYTES) return 'TAMANO';",
  tamanoBytes: "return new TextEncoder().encode(texto).length > TAMANO_MAX_BYTES ? 'TAMANO' : null;",
  largoTexto: "if (descripcion.max !== undefined && valor.length > descripcion.max) rechazar('RANGO');",
  sustituto: "if (RE_SUSTITUTO_SUELTO.test(valor)) falla('JSON');",
  escapeInvalido: "if (c !== 0x75) return falla('JSON');",
  textoRequerido: "if (regla === 'requerido' && valor === null) rechazar('CONDICION');",
  textoNo: "if (regla === 'no' && valor !== null) rechazar('CONDICION');",
  soloNulo: "if (descripcion.soloNulo === true && nodo.tipo !== 'nulo') rechazar('CONDICION');",
  herramienta: "if (herramienta !== null && !esHerramientaPublica(herramienta)) rechazar('CONDICION');",
  objetivo: "if (objetivo !== null && !esNumeroPublico(objetivo)) rechazar('CONDICION');",
  nombre: "if (nombre !== null && !NOMBRES_ROL.includes(nombre)) rechazar('CONDICION');",
  autoComprobacion: "if (h.k === 'texto' && h.lista === undefined && h.formato === undefined && !(h.max > 0)) throw new Error('texto: libre sin largo máximo');",
  esquema: "if (par[1].valor !== ESQUEMA_VERSION) rechazar('ESQUEMA');",
  lexema: "if (/[.eE]/.test(lexema)) rechazar('TIPO');",
  signo: "if (lexema.startsWith('-')) rechazar('RANGO');",
  formato: "if (descripcion.formato !== undefined && !FORMATOS[descripcion.formato](valor)) rechazar('FORMATO');",
  horaRe: 'const RE_HORA = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;',
  calendario: 'return dia >= 1 && dia <= tope;',
  tope: "if (nodo.items.length > descripcion.max) rechazar('RANGO');",
  profundidad: "if (prof >= PROFUNDIDAD_MAX) falla('JSON');",
  coherencia: "if (produccion.estado !== estadoEsperado(produccion)) rechazar('COHERENCIA');",
};

/** La foto ficticia con `texto` en la fecha de la bandeja (el único texto libre que queda). */
const conFecha = (texto) => fotoTexto().replace('"fecha": "17-12 09:58"', `"fecha": "17-12 ${texto}"`);

const V = 'validar.mjs';
const J = 'json-estricto.mjs';
const E = 'esquema.mjs';

const MUTANTES = [
  { nombre: 'CAMPO', cambios: [[V, A.campo, NADA]], esperado: 'CAMPO',
    texto: () => conCambios([[['cabecera', 'extra'], 1]]) },
  { nombre: 'LISTA', cambios: [[V, A.lista, NADA]], esperado: 'LISTA',
    texto: () => conCambios([[['cabecera', 'estado_general'], 'OK']]) },
  { nombre: 'CONDICION', cambios: [[V, A.condicion, NADA]], esperado: 'CONDICION',
    texto: () => conCambios([[['eventos', 1, 'repo'], null]]) },
  { nombre: 'RANGO', cambios: [[V, A.rango, 'return valor;']], esperado: 'RANGO',
    texto: () => conCrudo(['cabecera', 'bandeja_abiertos'], '100') },
  { nombre: 'DUPLICADA', cambios: [[J, A.duplicada, NADA]], esperado: 'DUPLICADA',
    texto: () => fotoTexto().replace('{\n', '{\n  "esquema": "cerebro-2",\n') },
  { nombre: 'TAMANO (caracteres)', cambios: [[V, A.tamanoCorte, NADA], [V, A.tamanoBytes, "return null;"]], esperado: 'TAMANO',
    texto: () => rellenarA(fotoTexto(), 1048577) },
  { nombre: 'TAMANO (bytes)', cambios: [[V, A.tamanoBytes, "return null;"]], esperado: 'TAMANO',
    texto: () => `"${'é'.repeat(600000)}"` },
  { nombre: 'RANGO (largo del texto libre)', cambios: [[V, A.largoTexto, NADA]], esperado: 'RANGO',
    texto: () => conCambios([[['eventos', 2, 'para_nombre'], 'p'.repeat(81)]]) },
  { nombre: 'JSON (sustituto suelto)', cambios: [[J, A.sustituto, NADA]], esperado: 'JSON',
    texto: () => conFecha('Revisar \\ud800 el plan') },
  { nombre: 'JSON (escape inválido)', cambios: [[J, A.escapeInvalido, 'if (c !== 0x75) return { texto: "?", largo: 2 };']], esperado: 'JSON',
    texto: () => conFecha('Revisar \\x el plan') },
  { nombre: 'CONDICION (texto requerido)', cambios: [[V, A.textoRequerido, NADA]], esperado: 'CONDICION',
    texto: () => conCambios([[['eventos', 7, 'herramienta'], null]]) },
  { nombre: 'CONDICION (texto donde no va)', cambios: [[V, A.textoNo, NADA]], esperado: 'CONDICION',
    texto: () => conCambios([[['eventos', 3, 'texto'], 'algo']]) },
  { nombre: 'CONDICION (texto de sesión en un campo solo-null)', cambios: [[V, A.soloNulo, NADA]], esperado: 'CONDICION',
    texto: () => conCambios([[['bandeja', 0, 'titulo'], 'texto de sesion inventado']]) },
  { nombre: 'CONDICION (herramienta fuera de la lista)', cambios: [[V, A.herramienta, NADA]], esperado: 'CONDICION',
    texto: () => conCambios([[['eventos', 7, 'herramienta'], 'comando-libre']]) },
  { nombre: 'CONDICION (objetivo que no es un número)', cambios: [[V, A.objetivo, NADA]], esperado: 'CONDICION',
    texto: () => conCambios([[['eventos', 7, 'objetivo'], 'host-inventado.example']]) },
  { nombre: 'CONDICION (para_nombre que no es un rol)', cambios: [[V, A.nombre, NADA]], esperado: 'CONDICION',
    texto: () => conCambios([[['eventos', 2, 'para_nombre'], 'Nombre libre']]) },
  { nombre: 'ESQUEMA', cambios: [[V, A.esquema, NADA]], esperado: 'ESQUEMA',
    texto: () => conCambios([[['esquema'], 'cerebro-1']]) },
  { nombre: 'TIPO (entero por lexema)', cambios: [[V, A.lexema, NADA]], esperado: 'TIPO',
    texto: () => conCrudo(['cabecera', 'bandeja_abiertos'], '3.0') },
  { nombre: 'RANGO (signo del entero)', cambios: [[V, A.signo, NADA]],
    esperado: 'RANGO', texto: () => conCrudo(['cabecera', 'bandeja_abiertos'], '-0') },
  { nombre: 'FORMATO (comprobación)', cambios: [[V, A.formato, NADA]], esperado: 'FORMATO',
    texto: () => conCambios([[['eventos', 0, 'hora'], '9:40']]) },
  { nombre: 'FORMATO (hora)', cambios: [[E, A.horaRe, 'const RE_HORA = /^[0-9:]+$/;']], esperado: 'FORMATO',
    texto: () => conCambios([[['cabecera', 'odin_ultima_sync'], '24:00']]) },
  { nombre: 'FORMATO (calendario de generada)', cambios: [[E, A.calendario, 'return true;']], esperado: 'FORMATO',
    texto: () => conCambios([[['generada'], '2027-02-29T10:20-05:00']]) },
  { nombre: 'RANGO (tope de 200 eventos)', cambios: [[V, A.tope, NADA]], esperado: 'RANGO',
    texto: () => conCambios([[['eventos'], Array(201).fill(fotoObjeto().eventos[0])]]) },
  { nombre: 'JSON (profundidad máxima)', cambios: [[J, A.profundidad, NADA]], esperado: 'JSON',
    texto: () => '['.repeat(9) + ']'.repeat(9) },
  { nombre: 'COHERENCIA', cambios: [[V, A.coherencia, NADA]], esperado: 'COHERENCIA',
    texto: () => conCambios(produccion('SANO', 3, 4)) },
];

/** Copia los módulos a una carpeta temporal nueva y devuelve su ruta. */
function copiar() {
  const dir = mkdtempSync(join(tmpdir(), 'cerebro-mut-'));
  pendientes.add(dir);
  cpSync(ORIGEN, dir, { recursive: true });
  return dir;
}

/** Borra un temporal y lo da por cerrado. */
function borrar(dir) {
  rmSync(dir, { recursive: true, force: true });
  pendientes.delete(dir);
}

/** Corre `uso` con una copia temporal y la borra siempre, falle o no. */
async function conCopia(uso) {
  const dir = copiar();
  try {
    return await uso(dir);
  } finally {
    borrar(dir);
  }
}

after(() => {
  for (const dir of [...pendientes]) borrar(dir);
});

/** Aplica cada cambio a su archivo exigiendo que el ancla aparezca exactamente una vez. */
function aplicar(dir, cambios) {
  for (const [archivo, ancla, reemplazo] of cambios) {
    const ruta = join(dir, archivo);
    const contenido = readFileSync(ruta, 'utf8');
    const veces = contenido.split(ancla).length - 1;
    assert.equal(veces, 1, `ancla de ${archivo} aparece ${veces} veces: ${ancla}`);
    writeFileSync(ruta, contenido.replace(ancla, () => reemplazo));
  }
}

const cargar = async (dir) => (await import(pathToFileURL(join(dir, V)).href)).validarFoto;

test('mutación: control sin mutar, cada caso da su código esperado', () => conCopia(async (dir) => {
  const validar = await cargar(dir);
  for (const m of MUTANTES) {
    assert.deepEqual(validar(m.texto()), { ok: false, codigo: m.esperado }, m.nombre);
  }
  assert.equal(validar(fotoTexto()).ok, true);
}));

for (const m of MUTANTES) {
  test(`mutación: sin la defensa ${m.nombre}, su caso deja de dar ${m.esperado}`, () => conCopia(async (dir) => {
    aplicar(dir, m.cambios);
    const r = (await cargar(dir))(m.texto());
    assert.ok(r.ok || r.codigo !== m.esperado, `el mutante sobrevivió: ${JSON.stringify(r)}`);
  }));
}

test('mutación: cada ancla aparece exactamente una vez en el original', () => {
  const anclas = new Map(MUTANTES.flatMap((m) => m.cambios.map(([archivo, ancla]) => [`${archivo}|${ancla}`, [archivo, ancla]])));
  assert.ok(anclas.size >= MUTANTES.length);
  for (const [archivo, ancla] of anclas.values()) {
    const contenido = readFileSync(new URL(archivo, ORIGEN), 'utf8');
    assert.equal(contenido.split(ancla).length - 1, 1, `${archivo}: ${ancla}`);
  }
});

test('mutación: el temporal se borra aunque la prueba falle', async () => {
  let ruta;
  await assert.rejects(conCopia((dir) => {
    ruta = dir;
    assert.equal(existsSync(dir), true);
    throw new Error('falla a propósito');
  }), /falla a propósito/);
  assert.equal(existsSync(ruta), false);
  assert.equal(pendientes.size, 0);
});
