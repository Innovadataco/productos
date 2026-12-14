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
  asciiValidar: "return RE_FUERA_DE_ASCII.test(texto) ? 'NO_ASCII' : null;",
  asciiAnalizador: "return c > 0x7f ? falla('NO_ASCII') : c;",
  escape: "return valor > 0x7f ? falla('NO_ASCII') : falla('JSON');",
  tamanoCorte: "if (texto.length > TAMANO_MAX_BYTES) return 'TAMANO';",
  tamanoBytes: "if (new TextEncoder().encode(texto).length > TAMANO_MAX_BYTES) return 'TAMANO';",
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

const V = 'validar.mjs';
const J = 'json-estricto.mjs';
const E = 'esquema.mjs';

const MUTANTES = [
  { nombre: 'CAMPO', cambios: [[V, A.campo, NADA]], esperado: 'CAMPO',
    texto: () => conCambios([[['cabecera', 'extra'], 1]]) },
  { nombre: 'LISTA', cambios: [[V, A.lista, NADA]], esperado: 'LISTA',
    texto: () => conCambios([[['cabecera', 'estado_general'], 'OK']]) },
  { nombre: 'CONDICION', cambios: [[V, A.condicion, NADA]], esperado: 'CONDICION',
    texto: () => conCambios([[['eventos', 0, 'repo'], null]]) },
  { nombre: 'RANGO', cambios: [[V, A.rango, 'return valor;']], esperado: 'RANGO',
    texto: () => conCrudo(['cabecera', 'bandeja_abiertos'], '100') },
  { nombre: 'DUPLICADA', cambios: [[J, A.duplicada, NADA]], esperado: 'DUPLICADA',
    texto: () => fotoTexto().replace('{\n', '{\n  "esquema": "cerebro-1",\n') },
  { nombre: 'NO_ASCII (crudo)', cambios: [[V, A.asciiValidar, 'return null;'], [J, A.asciiAnalizador, 'return c;']],
    esperado: 'NO_ASCII', texto: () => fotoTexto().replace('"10:15"', '"１０:１５"') },
  { nombre: 'NO_ASCII (escape)', cambios: [[J, A.escape, "return falla('JSON');"]], esperado: 'NO_ASCII',
    texto: () => fotoTexto().replace('"10:15"', '"\\uff11\\uff10:15"') },
  { nombre: 'TAMANO (caracteres)', cambios: [[V, A.tamanoCorte, NADA], [V, A.tamanoBytes, NADA]], esperado: 'TAMANO',
    texto: () => rellenarA(fotoTexto(), 65537) },
  { nombre: 'TAMANO (bytes)', cambios: [[V, A.tamanoBytes, NADA]], esperado: 'TAMANO',
    texto: () => `"${'é'.repeat(33000)}"` },
  { nombre: 'ESQUEMA', cambios: [[V, A.esquema, NADA]], esperado: 'ESQUEMA',
    texto: () => conCambios([[['esquema'], 'cerebro-2']]) },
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
  { nombre: 'RANGO (tope de 50 eventos)', cambios: [[V, A.tope, NADA]], esperado: 'RANGO',
    texto: () => conCambios([[['eventos'], Array(51).fill(fotoObjeto().eventos[0])]]) },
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
