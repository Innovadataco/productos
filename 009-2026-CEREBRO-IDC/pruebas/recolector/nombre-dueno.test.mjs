// Limpieza del nombre del dueno en lo servido: modulo puro `recolector/nombre-dueno.mjs`. El nombre es INVENTADO
// (Zeltrion): el real no existe en el repo, que es publico. Cada punto duro del modulo tiene una prueba que lo exige.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REEMPLAZO,
  REEMPLAZO_MAYUS,
  AVISO_SIN_NOMBRE,
  PROFUNDIDAD_MAX,
  nombreDuenoValido,
  crearLimpiaNombre,
  chocaConListas,
  limpiarTodo,
} from '../../recolector/nombre-dueno.mjs';
import { MARCA_DECIDE } from '../../sitio/esquema/marcas.mjs';
import { LISTAS } from '../../sitio/esquema/esquema.mjs';
import { LISTAS_MONITOR } from '../../sitio/esquema/monitor-esquema.mjs';

const NOMBRE = 'Zeltrion';
const FUENTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../recolector/nombre-dueno.mjs');
const SEGUNDO = 10 ** 3;
const DOS_MILLONES = 2 ** 21;
const limpia = () => crearLimpiaNombre(NOMBRE);
const limpiar = (texto, tope) => limpia().limpiar(texto, tope);

// Letras de ancho completo y negrita matematica: se arman por codigo (sin literales raros en el fuente de la prueba).
const ancho = (s) => [...s].map((c) => String.fromCodePoint(c.codePointAt(0) + 0xfee0)).join('');
const negrita = (s) => [...s].map((c) => {
  const cp = c.codePointAt(0);
  return String.fromCodePoint(cp >= 97 ? cp - 97 + 0x1d41a : cp - 65 + 0x1d400);
}).join('');

// Pliegue PROPIO de la prueba (no el del modulo): lo que un lector humano vería como el nombre.
const plegarPrueba = (t) => t.normalize('NFKC').toLowerCase().normalize('NFD').replace(/[\p{M}\p{Cf}]/gu, '');
const llevaElNombre = (t) => plegarPrueba(t).includes('zeltrion');

test('constantes: el reemplazo y el aviso son los acordados', () => {
  assert.equal(REEMPLAZO, 'Direcci\u00f3n');
  assert.equal(REEMPLAZO_MAYUS, 'DIRECCI\u00d3N');
  assert.equal(AVISO_SIN_NOMBRE, 'aviso: sin --nombre-dueno: el nombre del due\u00f1o no se limpia');
});

// ---------- validacion del literal ----------

test('nombreDuenoValido: acepta una palabra de 4 a 64 letras (con tilde en NFC, 4 letras justas, 64 justas)', () => {
  for (const bueno of [NOMBRE, 'zeltrion', 'ZELTRION', 'Z\u00e9ltrion', 'Zelt', 'Z'.repeat(64), '\u00d1and\u00fa']) {
    assert.equal(nombreDuenoValido(bueno), true, JSON.stringify(bueno));
  }
});

test('nombreDuenoValido: rechaza lo que no es texto', () => {
  for (const malo of [null, undefined, 5, {}, [], [NOMBRE], true]) assert.equal(nombreDuenoValido(malo), false, JSON.stringify(malo));
});

test('nombreDuenoValido: rechaza largos fuera de 4 a 64 unidades UTF-16', () => {
  for (const malo of ['', 'Zel', 'Z'.repeat(65), 'Z'.repeat(DOS_MILLONES)]) assert.equal(nombreDuenoValido(malo), false, String(malo.length));
});

test('nombreDuenoValido: rechaza mas de una palabra, cifras, signos y espacios al borde', () => {
  for (const malo of ['Zel trion', 'Zeltrion1', '1Zeltrion', '--Zeltrion', 'Zel-trion', 'Zel.trion', ' Zeltrion', 'Zeltrion ', 'Zeltrion\n', 'Zel_trion']) {
    assert.equal(nombreDuenoValido(malo), false, JSON.stringify(malo));
  }
});

test('nombreDuenoValido: rechaza cero-ancho, guion suave, uso privado (U+E000), U+FFFD y controles', () => {
  for (const malo of ['Zel\u200btrion', 'Zel\u00adtrion', '\u200bZeltrion', 'Zeltrion\u200b', 'Zeltrion\ue000', 'Zel\ue000trion', 'Zeltrion\ufffd', '\ufffdZeltrion', 'Zel\u0000trion']) {
    assert.equal(nombreDuenoValido(malo), false, JSON.stringify(malo));
  }
});

test('nombreDuenoValido: exige NFC (la forma NFD con la tilde suelta no pasa)', () => {
  assert.equal(nombreDuenoValido('Z\u00e9ltrion'), true);
  assert.equal(nombreDuenoValido('Ze\u0301ltrion'), false);
});

test('nombreDuenoValido: exige al menos 4 letras (marcas sueltas no cuentan como letras)', () => {
  assert.equal(nombreDuenoValido('Zel\u0301\u0302'), false);
  assert.equal(nombreDuenoValido('Zelt\u0301'), true);
});

test('nombreDuenoValido: rechaza el nombre que el reemplazo «Direccion» podria crear (Direc, Ionela, Recto, Dirk)', () => {
  for (const malo of ['Direc', 'Direccion', 'DIRECCI\u00d3N', 'Ionela', 'Recto', 'Dirk', 'Cione', 'Eccox']) {
    assert.equal(nombreDuenoValido(malo), false, malo);
  }
  for (const bueno of ['Zeltrion', 'Cesar', 'Dario', 'Rubio']) assert.equal(nombreDuenoValido(bueno), true, bueno);
});

test('crearLimpiaNombre: literal nulo o invalido da null; uno valido da un objeto congelado con limpiar()', () => {
  for (const malo of [null, undefined, '', 'Zel', 'Zel trion', 5, {}]) assert.equal(crearLimpiaNombre(malo), null, JSON.stringify(malo));
  const l = limpia();
  assert.equal(typeof l.limpiar, 'function');
  assert.ok(Object.isFrozen(l));
  assert.deepEqual(Object.keys(l), ['limpiar'], 'el literal no queda como propiedad');
});

// ---------- limpiar: lo que se sustituye ----------

test('limpiar: lo que no es texto vuelve tal cual', () => {
  const objeto = { a: NOMBRE };
  for (const x of [null, undefined, 5, true, objeto, [NOMBRE]]) assert.equal(limpiar(x), x);
});

test('limpiar: sustituye el nombre en sus variantes de mayuscula, tilde, forma Unicode y ancho', () => {
  const casos = [
    [NOMBRE, REEMPLAZO],
    ['zeltrion', REEMPLAZO],
    ['ZELTRION', REEMPLAZO_MAYUS],
    ['Z\u00e9ltrion', REEMPLAZO],
    ['Ze\u0301ltrion', REEMPLAZO],
    ['ZE\u0301LTRION', REEMPLAZO_MAYUS],
    [ancho('Zeltrion'), REEMPLAZO],
    [ancho('ZELTRION'), REEMPLAZO_MAYUS],
    [negrita('Zeltrion'), REEMPLAZO],
    [negrita('ZELTRION'), REEMPLAZO_MAYUS],
  ];
  for (const [entra, sale] of casos) assert.equal(limpiar(entra), sale, JSON.stringify(entra));
});

test('limpiar: sustituye con cero-ancho o guion suave dentro del nombre', () => {
  for (const entra of ['Zel\u200btrion', 'Zel\u00adtrion', 'Z\u200be\u200bl\u200bt\u200br\u200bi\u200bo\u200bn', '\u200bZeltrion', 'Zeltrion\u200b']) {
    assert.equal(limpiar(entra), REEMPLAZO, JSON.stringify(entra));
  }
});

test('limpiar: sustituye la PALABRA completa, no solo el trozo (diminutivos, pegado a otra palabra)', () => {
  assert.equal(limpiar('Zeltrioncito'), REEMPLAZO);
  assert.equal(limpiar('decideZeltrion'), REEMPLAZO);
  assert.equal(limpiar('DECIDEZELTRION'), REEMPLAZO_MAYUS);
  assert.equal(limpiar('Zeltrion\u00e9s'), REEMPLAZO);
  assert.equal(limpiar('el supraZeltriones de hoy'), `el ${REEMPLAZO} de hoy`);
});

test('limpiar: respeta los signos y el resto del texto alrededor', () => {
  assert.equal(limpiar('Zeltrion.'), `${REEMPLAZO}.`);
  assert.equal(limpiar('(Zeltrion)'), `(${REEMPLAZO})`);
  assert.equal(limpiar('\u00b7 DECIDE ZELTRION: aprobar'), `\u00b7 DECIDE ${REEMPLAZO_MAYUS}: aprobar`);
  assert.equal(limpiar('hola Zeltrion, adios zeltrion y ZELTRION'), `hola ${REEMPLAZO}, adios ${REEMPLAZO} y ${REEMPLAZO_MAYUS}`);
  assert.equal(limpiar("Zeltrion's"), `${REEMPLAZO}'s`);
  assert.equal(limpiar('a\nZeltrion\nb'), `a\n${REEMPLAZO}\nb`);
});

test('limpiar: respeta mayusculas (todas las letras en mayuscula y al menos 2 = DIRECCION; si no, Direccion)', () => {
  assert.equal(limpiar('ZELTRION'), REEMPLAZO_MAYUS);
  assert.equal(limpiar('Zeltrion'), REEMPLAZO);
  assert.equal(limpiar('ZELTRIONn'), REEMPLAZO);
  assert.equal(limpiar('zELTRION'), REEMPLAZO);
  assert.equal(limpiar('ZELTRION2'), REEMPLAZO_MAYUS, 'las cifras no cuentan como letras minusculas');
});

test('limpiar: lo que NO se sustituye queda igual (limites documentados: nombre partido, leet)', () => {
  for (const igual of ['Zel-trion', 'Zel trion', 'Zel.trion', 'Zeltr1on', 'Z e l t r i o n', 'Zeltri on', 'Zelrion']) {
    assert.equal(limpiar(igual), igual, JSON.stringify(igual));
  }
});

test('limpiar: un texto sin el nombre vuelve identico (vacio, tildes, emojis, saltos, etiquetas)', () => {
  for (const t of ['', ' ', 'Hola mundo', 'L\u00ednea <b>1</b>\n"dos" \u00f1 \ud83d\ude42', '\u00b7 DECIDE JUNTA: tema', 'Direcci\u00f3n', 'DIRECCI\u00d3N', 'a\ud800b']) {
    assert.equal(limpiar(t), t, JSON.stringify(t));
  }
});

// ---------- fragmento final (cortes previos) ----------

test('limpiar: un fragmento del nombre al final (corte previo) se sustituye SOLO si la cola del texto es exactamente «…»', () => {
  assert.equal(limpiar('texto Zeltr\u2026'), `texto ${REEMPLAZO}\u2026`);
  assert.equal(limpiar('texto Zel\u2026'), `texto ${REEMPLAZO}\u2026`);
  assert.equal(limpiar('texto ZELTRI\u2026'), `texto ${REEMPLAZO_MAYUS}\u2026`);
  assert.equal(limpiar('texto Zeltrio\u2026'), `texto ${REEMPLAZO}\u2026`);
  assert.equal(limpiar('texto Z\u00e9lt\u2026'), `texto ${REEMPLAZO}\u2026`);
});

test('limpiar: sin «…» detras, una ultima palabra que es prefijo del nombre NO se toca (no la corto el recolector)', () => {
  for (const igual of ['texto Zeltr', 'texto Zel', 'texto Zeltrio', 'texto ZELTRI', 'Zelt', 'texto Zeltr\u2026\u2026', 'texto Zeltr\u2026 ', 'texto Zeltr\u2026.']) {
    assert.equal(limpiar(igual), igual, JSON.stringify(igual));
  }
});

// M1: con nombres INVENTADOS cuyo prefijo de 3 letras cierra una palabra ordinaria o un valor de lista cerrada, esas palabras ya no cambian.
test('limpiar: palabras finales ordinarias que terminan en un prefijo del nombre ya no cambian («feat: verificar», «telegram»)', () => {
  const carvelo = crearLimpiaNombre('Carvelo'); // «verifiCAR»
  const gramedon = crearLimpiaNombre('Gramedon'); // «teleGRAM»
  const veritas = crearLimpiaNombre('Veritas');
  for (const [l, texto] of [[carvelo, 'feat: verificar'], [carvelo, 'Sin identificar'], [gramedon, 'telegram'], [gramedon, 'integracion telegram'], [veritas, 'feat: verificar'], [veritas, 'Browser']]) {
    assert.equal(l.limpiar(texto), texto, texto);
    assert.equal(l.limpiar(texto, 5), texto, `${texto} con tope`);
  }
  assert.equal(carvelo.limpiar('feat: verificar Carvelo'), `feat: verificar ${REEMPLAZO}`, 'la regla de palabra completa sigue');
  assert.equal(carvelo.limpiar('texto Car\u2026'), `texto ${REEMPLAZO}\u2026`, 'y el fragmento con «…» tambien');
  assert.equal(gramedon.limpiar('telegram Gramedon'), `telegram ${REEMPLAZO}`);
});

test('limpiar: el fragmento solo cuenta al final: dos letras no bastan, y en medio del texto no se toca', () => {
  assert.equal(limpiar('texto Ze\u2026'), 'texto Ze\u2026');
  assert.equal(limpiar('texto Ze'), 'texto Ze');
  assert.equal(limpiar('Zelt otro texto'), 'Zelt otro texto');
  assert.equal(limpiar('texto Zeltr. mas'), 'texto Zeltr. mas');
  assert.equal(limpiar('texto Zeltr.'), 'texto Zeltr.');
  assert.equal(limpiar('texto Zeltr\u2026 mas'), 'texto Zeltr\u2026 mas');
});

test('limpiar: el nombre completo al final con «…» tras el se sustituye una sola vez', () => {
  assert.equal(limpiar('texto Zeltrion\u2026'), `texto ${REEMPLAZO}\u2026`);
});

// ---------- tope ----------

test('limpiar: texto de largo = tope con el nombre al final queda <= tope y sin prefijo suelto al final', () => {
  const tope = 30;
  const texto = `${'x'.repeat(tope - NOMBRE.length - 1)} ${NOMBRE}`;
  assert.equal(texto.length, tope);
  const r = limpiar(texto, tope);
  assert.ok(r.length <= tope, `largo ${r.length}`);
  assert.equal(llevaElNombre(r), false);
  assert.equal(r.at(-1), '\u2026');
});

test('limpiar: el corte por tope que deja un prefijo del nombre al final lo quita (Zel…)', () => {
  const texto = `${NOMBRE} Zelmo`;
  assert.equal(limpiar(texto), `${REEMPLAZO} Zelmo`);
  const sinTope = limpiar(texto);
  const tope = `${REEMPLAZO} Zel`.length + 1;
  assert.equal(sinTope.length > tope, true);
  assert.equal(limpiar(texto, tope), `${REEMPLAZO}\u2026`);
});

test('limpiar: quita varios fragmentos seguidos al final tras el corte, solo si los separa un espacio', () => {
  const texto = `${NOMBRE} Zel Zel Zelmo`;
  const tope = `${REEMPLAZO} Zel Zel Zel`.length + 1;
  assert.equal(limpiar(texto, tope), `${REEMPLAZO}\u2026`);
  const conSigno = `${NOMBRE} Zel, Zelmo`;
  const topeSigno = `${REEMPLAZO} Zel, Zel`.length + 1;
  assert.equal(limpiar(conSigno, topeSigno), `${REEMPLAZO} Zel,\u2026`, 'un signo de por medio corta la cadena de fragmentos');
});

test('limpiar: con tope, si no cambia nada el texto vuelve identico aunque pase el tope (no corta lo que no tiene el nombre)', () => {
  const largo = 'a'.repeat(50);
  assert.equal(limpiar(largo, 10), largo);
});

test('limpiar: con tope, si el texto cabe despues de limpiar no se corta', () => {
  assert.equal(limpiar(`hola ${NOMBRE}`, 50), `hola ${REEMPLAZO}`);
});

test('limpiar: un tope no valido (0, negativo, no entero, texto) se ignora', () => {
  for (const tope of [0, -1, 1.5, NaN, '3', null, undefined]) {
    assert.equal(limpiar(`hola ${NOMBRE}`, tope), `hola ${REEMPLAZO}`, String(tope));
  }
});

test('limpiar: nunca devuelve mas largo que el tope cuando cambia algo (barrido de topes)', () => {
  const texto = `Aviso de ${NOMBRE}: ${NOMBRE.toUpperCase()} y mas ${NOMBRE}`;
  for (let tope = 1; tope <= texto.length + REEMPLAZO.length; tope += 1) {
    const r = limpiar(texto, tope);
    assert.ok(r.length <= tope, `tope ${tope}: ${r.length}`);
    assert.equal(llevaElNombre(r), false, `tope ${tope}`);
  }
});

test('limpiar: un corte por tope no parte un par sustituto', () => {
  const texto = `${NOMBRE} \ud83d\ude42\ud83d\ude42\ud83d\ude42`;
  for (let tope = 1; tope <= 16; tope += 1) assert.equal(limpiar(texto, tope).isWellFormed(), true, `tope ${tope}`);
});

// ---------- idempotencia ----------

test('limpiar: es idempotente en las variantes y en los fragmentos', () => {
  const muestras = [
    NOMBRE, 'ZELTRION', 'texto Zeltr\u2026', 'texto Zel', ancho('Zeltrion'), 'Zel\u200btrion', 'hola Zeltrion y Zeltrion', 'Zeltr1on',
    `${NOMBRE} Zel Zel Zelmo`, 'Direcci\u00f3n', '\u2026', '', 'Zeltrion\u2026\u2026',
  ];
  for (const m of muestras) for (const tope of [undefined, 5, 12, 20]) {
    const una = limpiar(m, tope);
    assert.equal(limpiar(una, tope), una, `${JSON.stringify(m)} tope ${tope}`);
  }
});

test('limpiar: barrido pseudoaleatorio de mezclas: sin el nombre, idempotente y <= tope cuando cambia', () => {
  const piezas = [NOMBRE, 'ZELTRION', 'zel', 'Zeltr', 'Zeltri', '\u2026', ' ', '-', '. ', 'DECIDE', 'ab', '\u200b', '\u00e9', '1', 'ion', 'trion', 'Zelmo', ',', ancho('Zeltrion'), '\ud83d\ude42'];
  let semilla = 7;
  const siguiente = (n) => {
    semilla = (semilla * 0xbc8f) % 0x7fffffff;
    return semilla % n;
  };
  for (let i = 0; i < 400; i += 1) {
    let t = '';
    for (let k = siguiente(14); k >= 0; k -= 1) t += piezas[siguiente(piezas.length)];
    const tope = [undefined, 6, 9, 15, 25, 40][siguiente(6)];
    const r = limpiar(t, tope);
    assert.equal(llevaElNombre(r), false, JSON.stringify(t));
    assert.equal(limpiar(r, tope), r, `idempotencia ${JSON.stringify(t)} tope ${tope}`);
    if (tope !== undefined && r !== t) assert.ok(r.length <= tope, `${JSON.stringify(t)} tope ${tope}: ${r.length}`);
  }
});

// ---------- B1: invisibles Default_Ignorable (rellenos Hangul y similares) ----------

test('limpiar: sustituye con rellenos Hangul U+115F, U+1160, U+3164 y U+FFA0 (y otros Default_Ignorable) dentro del nombre', () => {
  // Los ultimos cuatro son Default_Ignorable SIN asignar (Cn): solo `PALABRA` con la propiedad los une a la palabra.
  for (const relleno of ['\u115f', '\u1160', '\u3164', '\uffa0', '\u034f', '\u17b4', '\u180e', '\u2060', '\ufe0f', '\ud834\udd73', '\u2065', '\ufff0', '\ufff8', '\udb40\udc00']) {
    assert.equal(limpiar(`Zel${relleno}trion`), REEMPLAZO, JSON.stringify(relleno));
    assert.equal(limpiar(`hola Zeltri${relleno}on y ${relleno}Zeltrion${relleno}`), `hola ${REEMPLAZO} y ${REEMPLAZO}`, JSON.stringify(relleno));
  }
  assert.equal(limpiar('ZEL\u3164TRION'), REEMPLAZO_MAYUS);
});

test('limpiar: lo que NO entra en la palabra sigue igual (controles Cc parten la palabra; los emojis no se comen)', () => {
  for (const igual of ['Zel\u0000trion', 'Zel\ntrion', 'Zel\ttrion', `Zel${String.fromCodePoint(0x28 << 8)}trion`, 'Zel\ud83d\ude42trion']) {
    assert.equal(limpiar(igual), igual, JSON.stringify(igual));
  }
  assert.equal(limpiar('\ud83d\ude42 Zeltrion \ud83d\ude42'), `\ud83d\ude42 ${REEMPLAZO} \ud83d\ude42`);
});

test('nombreDuenoValido: un literal con relleno Hangul o Default_Ignorable no es valido', () => {
  for (const malo of ['Zel\u3164trion', 'Zel\u115ftrion', 'Zel\uffa0trion', 'Zeltrion\u034f']) assert.equal(nombreDuenoValido(malo), false, JSON.stringify(malo));
});

// ---------- B2: el pliegue de la prueba es el de siempre; marcas combinantes desordenadas en tiempo acotado ----------

const plegarReferencia = (t) => t.normalize('NFKC').toLowerCase().normalize('NFD').replace(/[\p{M}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '');
const PALABRA_REFERENCIA = /[\p{L}\p{N}\p{M}\p{Cf}\p{Default_Ignorable_Code_Point}]+/gu;
const cambiaSegunReferencia = (nombre, texto) => (texto.match(PALABRA_REFERENCIA) ?? []).some((p) => plegarReferencia(p).includes(plegarReferencia(nombre)));

test('limpiar: el pliegue (marcas fuera antes de NFKC) da el mismo veredicto que la implementacion de referencia en variantes conocidas', () => {
  const casos = [
    ['Zeltrion', [NOMBRE, 'ZELTRION', 'Z\u00e9ltrion', 'Ze\u0301ltrion', 'Z\u0301e\u0302l\u0303t\u0304r\u0305i\u0306o\u0307n\u0308', ancho('Zeltrion'), negrita('zeltrion'), 'Zel\u200btrion', 'Zel\u00adtrion', 'Zel\u3164trion', 'Zeltrion\u0301\u0301\u0301']],
    ['Adzion', ['A\u01c6ion', 'A\u01c5ion', 'a\u01c6ion', 'Adzion', 'A\u1e0b\u0301zion']],
    ['Istan', ['\u0130stan', 'ISTAN', 'I\u0307stan', 'i\u0307stan', '\u0131stan']],
    ['Cesar', ['C\u00e9sar', 'Ce\u0301sar', '\u24b8esar', 'Cesar\u0308']],
    ['Nunez', ['N\u00fa\u00f1ez', 'Nu\u0301n\u0303ez', 'N\u00fa\u00f1\u00e9z']],
  ];
  for (const [nombre, variantes] of casos) {
    const l = crearLimpiaNombre(nombre);
    assert.notEqual(l, null, nombre);
    for (const v of variantes) {
      const texto = `x ${v} y`;
      assert.equal(l.limpiar(texto) !== texto, cambiaSegunReferencia(nombre, texto), `${nombre} ~ ${JSON.stringify(v)}`);
    }
  }
});

test('limpiar: barrido pseudoaleatorio de variantes con marcas y formato: el veredicto es el de la referencia', () => {
  const piezas = ['z', 'Z', 'e', 'l', 't', 'r', 'i', 'o', 'n', '\u0301', '\u0316', '\u0323', '\u200b', '\u00ad', '\u3164', '\u0307', ' ', 'x', '\u00e9', '\u01c6'];
  let semilla = 11;
  const siguiente = (n) => {
    semilla = (semilla * 0xbc8f) % 0x7fffffff;
    return semilla % n;
  };
  const l = limpia();
  for (let i = 0; i < 600; i += 1) {
    let t = '';
    for (let k = siguiente(20) + 8; k >= 0; k -= 1) t += piezas[siguiente(piezas.length)];
    const resto = i % 4;
    if (resto === 0) t = `${t} zeltrion`; else if (resto === 1) t = `${t}z\u0301e\u0323ltrion`; else if (resto === 2) t = `${t} zel${piezas[siguiente(piezas.length)]}${piezas[siguiente(piezas.length)]}trion`;
    assert.equal(l.limpiar(t) !== t, cambiaSegunReferencia(NOMBRE, t), JSON.stringify(t));
  }
});

test('limpiar: una palabra de «a» con marcas combinantes de clase alterna (costo cuadratico de ICU) se limpia en tiempo acotado', () => {
  const marcas = ['\u0301', '\u0316'];
  let cola = '';
  for (let i = 0; i < 2 ** 18; i += 1) cola += marcas[i % 2];
  const casos = { 'solo marcas': `a${cola}`, 'a repetida y marcas': `${'a'.repeat(2 ** 17)}${cola}`, 'con el nombre al final': `${'a'.repeat(2 ** 17)}${cola} ${NOMBRE}` };
  for (const [nombre, texto] of Object.entries(casos)) {
    const t0 = performance.now();
    const r = limpiar(texto);
    const ms = performance.now() - t0;
    assert.ok(ms < 5 * SEGUNDO, `${nombre}: ${Math.round(ms)} ms`);
    assert.equal(typeof r, 'string');
  }
  assert.equal(limpiar(casos['con el nombre al final']).endsWith(REEMPLAZO), true);
});

// ---------- costo lineal ----------

test('limpiar: 2 millones de caracteres (una palabra, «Zeltr» repetido, cero-ancho repetido, palabras sueltas) en tiempo lineal', () => {
  const casos = {
    'una palabra': 'a'.repeat(DOS_MILLONES),
    'Zeltr repetido': 'Zeltr'.repeat(Math.ceil(DOS_MILLONES / 5)),
    'cero-ancho repetido': '\u200b'.repeat(DOS_MILLONES),
    'palabras sueltas': 'ab '.repeat(Math.ceil(DOS_MILLONES / 3)),
    'nombre repetido': `${NOMBRE} `.repeat(Math.ceil(DOS_MILLONES / 9)),
  };
  for (const [nombre, texto] of Object.entries(casos)) {
    const t0 = performance.now();
    const r = limpiar(texto);
    const ms = performance.now() - t0;
    assert.ok(ms < 5 * SEGUNDO, `${nombre}: ${Math.round(ms)} ms`);
    assert.equal(typeof r, 'string');
    assert.equal(llevaElNombre(r), false, nombre);
  }
});

test('limpiar: el costo con tope tambien es lineal (muchos fragmentos «Zel» seguidos tras el corte)', () => {
  const texto = `${NOMBRE} ${'Zel '.repeat(DOS_MILLONES / 4)}`;
  const t0 = performance.now();
  const r = limpiar(texto, DOS_MILLONES / 2);
  assert.ok(performance.now() - t0 < 5 * SEGUNDO);
  assert.ok(r.length <= DOS_MILLONES / 2);
});

test('el fuente: sin RegExp( dinamica, sin disco ni red ni reloj; solo importa texto.mjs y los dos esquemas (sin ciclos)', () => {
  const fuente = fs.readFileSync(FUENTE, 'utf8');
  assert.equal(/RegExp\s*\(/.test(fuente), false);
  assert.equal(/child_process|node:fs|\bfrom\s+['"]fs['"]|node:net|node:http|node:https|fetch\s*\(/.test(fuente), false);
  assert.equal(/Date\.now|new Date|performance\.now|process\./.test(fuente), false);
  const imports = [...fuente.matchAll(/^\s*import\b[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['./texto.mjs', '../sitio/esquema/esquema.mjs', '../sitio/esquema/monitor-esquema.mjs']);
});

// ---------- M1c: autoprueba contra las listas cerradas ----------

const VALORES_CERRADOS = [...Object.values(LISTAS), ...Object.values(LISTAS_MONITOR)].flat();
// Inventado a partir de un valor real de lista: un literal que es un trozo de «TRABAJANDO».
const CHOCA = 'TRABAJANDO'.slice(2);

test('chocaConListas: un literal que es parte de un valor de lista cerrada choca; Zeltrion y los invalidos no', () => {
  assert.ok(VALORES_CERRADOS.some((v) => v.toLowerCase().includes(CHOCA.toLowerCase())), 'el literal de la prueba esta en una lista');
  assert.equal(nombreDuenoValido(CHOCA), true);
  assert.equal(chocaConListas(CHOCA), true);
  assert.equal(chocaConListas(CHOCA.toLowerCase()), true);
  assert.equal(chocaConListas(NOMBRE), false);
  for (const invalido of [null, undefined, 5, '', 'Zel', 'Zel trion']) assert.equal(chocaConListas(invalido), false, JSON.stringify(invalido));
});

test('chocaConListas: ningun valor de ninguna lista cambia con Zeltrion, y cada trozo de 4 letras de un valor lo hace chocar', () => {
  assert.ok(VALORES_CERRADOS.length > 50);
  const l = limpia();
  for (const v of VALORES_CERRADOS) assert.equal(l.limpiar(v), v, v);
  let choques = 0;
  for (const v of VALORES_CERRADOS) {
    const palabra = v.split(/[^A-Za-z]+/).find((p) => p.length >= 6);
    if (palabra === undefined || !nombreDuenoValido(palabra.slice(1, 5))) continue;
    choques += 1;
    assert.equal(chocaConListas(palabra.slice(1, 5)), true, palabra);
  }
  assert.ok(choques > 10);
});

// ---------- limpiarTodo ----------

const topeDe = (clave) => (clave === 'corto' ? 20 : undefined);

test('limpiarTodo: sin limpia (null) devuelve el MISMO objeto, sin copiar', () => {
  const x = { a: NOMBRE, b: [NOMBRE] };
  assert.equal(limpiarTodo(x, null, topeDe), x);
  assert.equal(limpiarTodo(x, undefined, topeDe), x);
  assert.equal(x.a, NOMBRE);
});

test('limpiarTodo: limpia TODOS los strings de objetos y arreglos anidados, en copia nueva y congelada', () => {
  const x = { a: `hola ${NOMBRE}`, b: [NOMBRE, { c: 'ZELTRION', d: [[NOMBRE]] }], e: 5, f: true, g: null, h: undefined, i: 'sin nada' };
  const r = limpiarTodo(x, limpia(), topeDe);
  assert.notEqual(r, x);
  assert.deepEqual(r, { a: `hola ${REEMPLAZO}`, b: [REEMPLAZO, { c: REEMPLAZO_MAYUS, d: [[REEMPLAZO]] }], e: 5, f: true, g: null, h: undefined, i: 'sin nada' });
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.b) && Object.isFrozen(r.b[1]) && Object.isFrozen(r.b[1].d) && Object.isFrozen(r.b[1].d[0]));
  assert.equal(x.a, `hola ${NOMBRE}`, 'el original no se muta');
});

test('limpiarTodo: no muta una entrada congelada y la devuelve limpia', () => {
  const x = Object.freeze({ a: Object.freeze([NOMBRE, Object.freeze({ b: NOMBRE })]) });
  const r = limpiarTodo(x, limpia(), topeDe);
  assert.deepEqual(r, { a: [REEMPLAZO, { b: REEMPLAZO }] });
  assert.equal(x.a[0], NOMBRE);
});

test('limpiarTodo: no visita ni limpia las CLAVES', () => {
  const r = limpiarTodo({ [NOMBRE]: NOMBRE, anidado: { [NOMBRE.toUpperCase()]: 'x' } }, limpia(), topeDe);
  assert.deepEqual(Object.keys(r), [NOMBRE, 'anidado']);
  assert.deepEqual(Object.keys(r.anidado), [NOMBRE.toUpperCase()]);
  assert.equal(r[NOMBRE], REEMPLAZO);
});

test('limpiarTodo: una clave __proto__ de los datos no cambia el prototipo de la copia', () => {
  const entrada = JSON.parse(`{"__proto__": {"x": "${NOMBRE}"}, "y": "${NOMBRE}"}`);
  const r = limpiarTodo(entrada, limpia(), topeDe);
  assert.equal(Object.getPrototypeOf(r), Object.prototype);
  assert.deepEqual(Object.keys(r), ['__proto__', 'y']);
  assert.equal(Object.getOwnPropertyDescriptor(r, '__proto__').value.x, REEMPLAZO);
});

test('limpiarTodo: el tope sale de la clave del string (en arreglos, la de la propiedad que los contiene)', () => {
  const largo = `${'x'.repeat(10)} ${NOMBRE} y mas texto`;
  const r = limpiarTodo({ corto: largo, otro: largo, lista: { corto: [largo] } }, limpia(), topeDe);
  assert.ok(r.corto.length <= 20);
  assert.equal(r.otro, `${'x'.repeat(10)} ${REEMPLAZO} y mas texto`);
  assert.ok(r.lista.corto[0].length <= 20);
  assert.equal(limpiarTodo(largo, limpia(), (clave) => (clave === '' ? 12 : undefined)).length <= 12, true, 'la raiz tiene clave vacia');
});

test('limpiarTodo: sin topeDe (o con uno que no es funcion) no hay tope', () => {
  const largo = `${'x'.repeat(10)} ${NOMBRE}`;
  assert.equal(limpiarTodo({ a: largo }, limpia()).a, `${'x'.repeat(10)} ${REEMPLAZO}`);
  assert.equal(limpiarTodo({ a: largo }, limpia(), 5).a, `${'x'.repeat(10)} ${REEMPLAZO}`);
});

test('limpiarTodo: un string suelto, un numero o un arreglo vacio como raiz', () => {
  assert.equal(limpiarTodo(NOMBRE, limpia(), topeDe), REEMPLAZO);
  assert.equal(limpiarTodo(7, limpia(), topeDe), 7);
  assert.deepEqual(limpiarTodo([], limpia(), topeDe), []);
});

test('limpiarTodo: la profundidad esta acotada; una entrada hostil (cadena de 2^17 niveles o ciclo) falla cerrada sin desbordar la pila', () => {
  assert.equal(PROFUNDIDAD_MAX, 32);
  let dentro = NOMBRE;
  for (let i = 0; i < PROFUNDIDAD_MAX; i += 1) dentro = { x: dentro };
  assert.doesNotThrow(() => limpiarTodo(dentro, limpia(), topeDe), 'justo en el limite pasa');
  assert.throws(() => limpiarTodo({ x: dentro }, limpia(), topeDe), RangeError);
  let hondo = NOMBRE;
  for (let i = 0; i < 2 ** 17; i += 1) hondo = [hondo];
  assert.throws(() => limpiarTodo(hondo, limpia(), topeDe), RangeError);
  const ciclo = { a: NOMBRE };
  ciclo.yo = ciclo;
  assert.throws(() => limpiarTodo(ciclo, limpia(), topeDe), RangeError);
});

test('limpiarTodo: un objeto que no es plano (Map, Date, clase) falla cerrado: no se sabe recorrer', () => {
  class Dueno { constructor() { this.n = NOMBRE; } }
  for (const raro of [new Map([['a', NOMBRE]]), new Date(0), new Dueno(), new Set([NOMBRE])]) {
    assert.throws(() => limpiarTodo({ raro }, limpia(), topeDe), TypeError, Object.prototype.toString.call(raro));
  }
  assert.deepEqual(limpiarTodo(Object.assign(Object.create(null), { a: NOMBRE }), limpia(), topeDe), { a: REEMPLAZO }, 'sin prototipo es plano');
});

// ---------- cruce con la consola ----------

test('MARCA_DECIDE reconoce «· DECIDE » + el reemplazo en mayusculas, y el reemplazo de una palabra con minusculas no', () => {
  assert.equal(MARCA_DECIDE.test(`\u00b7 DECIDE ${limpiar('ZELTRION')}`), true);
  assert.equal(MARCA_DECIDE.test(`\u00b7 DECIDE ${limpiar(NOMBRE)}`), false);
  assert.equal(MARCA_DECIDE.test(`\u00b7 DECIDE ${limpiar('Zeltrion')}`), false, 'es el limite conocido: solo la palabra en mayusculas conserva la marca');
});
