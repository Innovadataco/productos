// Monitor 5 · límites de `version-008.mjs` (revisión de seguridad, B-4): un `desde_ms` guardado en el futuro no se acepta (línea base nueva) y, si
// el guardado falla, la hora de despliegue no se vuelve a sellar en cada corrida: se conserva en memoria mientras la versión no cambie.
// Datos inventados; la consulta es una `salud` falsa; la carpeta de solo lectura es temporal.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearVersion008, ARCHIVO_VERSION_008, FORMATO_VERSION_008, AVISO_VERSION_008 } from '../../recolector/version-008.mjs';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { AHORA } from './apoyo/escenario.mjs';

const V1 = 'a1b2c3d4e5f6';
const V2 = '0f9e8d7c6b5a';
const V3 = '5a6b7c8d9e0f';
const T1 = AHORA;
const T2 = AHORA + 7 * MINUTO_MS;
const T3 = AHORA + 2 * HORA_MS;
const SOLO_LECTURA = 0o500;
const NORMAL = 0o700;
const buena = (version) => ({ ok: true, valor: { version } });
const saludCon = (...respuestas) => {
  let i = 0;
  return { leer: async () => { const r = respuestas[Math.min(i, respuestas.length - 1)]; i += 1; return r; } };
};
const archivo = (dir) => path.join(dir, ARCHIVO_VERSION_008);
const leerArchivo = (dir) => JSON.parse(fs.readFileSync(archivo(dir), 'utf8'));
const escribir = (dir, version, desde) => fs.writeFileSync(archivo(dir), `${JSON.stringify({ formato: FORMATO_VERSION_008, version, desde_ms: desde })}\n`, { mode: 0o600 });

test('un desde_ms guardado en el futuro no se acepta: línea base nueva (desplegadoMs null) y el archivo se reescribe sin la hora futura', async () => {
  await conTemporal(async (dir) => {
    escribir(dir, V1, T3);
    const r = await crearVersion008({ dir, salud: saludCon(buena(V1)) }).leer(T1);
    assert.deepEqual({ ...r }, { version: V1, desplegadoMs: null });
    assert.deepEqual(leerArchivo(dir), { formato: FORMATO_VERSION_008, version: V1, desde_ms: null });
  });
});

test('un desde_ms igual a la hora de la corrida sí se acepta (el borde es inclusivo); uno pasado, también', async () => {
  await conTemporal(async (dir) => {
    escribir(dir, V1, T1);
    assert.deepEqual({ ...(await crearVersion008({ dir, salud: saludCon(buena(V1)) }).leer(T1)) }, { version: V1, desplegadoMs: T1 });
    escribir(dir, V1, T1);
    assert.deepEqual({ ...(await crearVersion008({ dir, salud: saludCon(buena(V1)) }).leer(T2)) }, { version: V1, desplegadoMs: T1 });
  });
});

test('si el guardado falla de forma persistente, la hora del cambio no se vuelve a sellar en cada corrida y queda la primera', async () => {
  await conTemporal(async (dir) => {
    escribir(dir, V1, null);
    fs.chmodSync(dir, SOLO_LECTURA);
    try {
      const avisos = [];
      const v = crearVersion008({ dir, salud: saludCon(buena(V2)), registrar: (l) => avisos.push(l) });
      assert.deepEqual({ ...(await v.leer(T1)) }, { version: V2, desplegadoMs: T1 });
      assert.deepEqual({ ...(await v.leer(T2)) }, { version: V2, desplegadoMs: T1 }, 'la segunda corrida conserva la hora vista');
      assert.deepEqual({ ...(await v.leer(T3)) }, { version: V2, desplegadoMs: T1 }, 'y la tercera');
      assert.deepEqual(avisos, [AVISO_VERSION_008, AVISO_VERSION_008, AVISO_VERSION_008], 'cada intento fallido deja el aviso fijo');
      assert.deepEqual(leerArchivo(dir), { formato: FORMATO_VERSION_008, version: V1, desde_ms: null }, 'lo guardado sigue intacto');
    } finally {
      fs.chmodSync(dir, NORMAL);
    }
  });
});

test('al volver a poder guardar, la corrida siguiente reintenta y guarda la hora conservada (no la de ese reintento)', async () => {
  await conTemporal(async (dir) => {
    escribir(dir, V1, null);
    const v = crearVersion008({ dir, salud: saludCon(buena(V2)) });
    fs.chmodSync(dir, SOLO_LECTURA);
    try {
      await v.leer(T1);
    } finally {
      fs.chmodSync(dir, NORMAL);
    }
    assert.deepEqual({ ...(await v.leer(T2)) }, { version: V2, desplegadoMs: T1 });
    assert.deepEqual(leerArchivo(dir), { formato: FORMATO_VERSION_008, version: V2, desde_ms: T1 });
  });
});

test('con el guardado fallando, un cambio de versión nuevo sí fija una hora nueva (la memoria no tapa los cambios reales)', async () => {
  await conTemporal(async (dir) => {
    escribir(dir, V1, null);
    fs.chmodSync(dir, SOLO_LECTURA);
    try {
      const v = crearVersion008({ dir, salud: saludCon(buena(V2), buena(V2), buena(V3)) });
      await v.leer(T1);
      assert.deepEqual({ ...(await v.leer(T2)) }, { version: V2, desplegadoMs: T1 });
      assert.deepEqual({ ...(await v.leer(T3)) }, { version: V3, desplegadoMs: T3 });
    } finally {
      fs.chmodSync(dir, NORMAL);
    }
  });
});

test('B-D4: si el guardado falla y el reloj retrocede, la hora conservada en memoria no queda en el futuro (vuelve a línea base)', async () => {
  await conTemporal(async (dir) => {
    escribir(dir, V1, null);
    fs.chmodSync(dir, SOLO_LECTURA);
    try {
      const v = crearVersion008({ dir, salud: saludCon(buena(V2)) });
      assert.deepEqual({ ...(await v.leer(T3)) }, { version: V2, desplegadoMs: T3 });
      const atras = await v.leer(T1);
      assert.equal(atras?.version, V2);
      assert.ok(atras?.desplegadoMs === null || atras.desplegadoMs <= T1, 'una hora de despliegue no puede ser posterior a la corrida');
    } finally {
      fs.chmodSync(dir, NORMAL);
    }
  });
});
