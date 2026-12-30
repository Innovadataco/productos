// La corrida REAL (recolectar + dependenciasReales, fuentes inventadas en un temporal) con un plist `com.idc.cerebro-recolector.plist` de verdad
// (XML; leido con un `plutil` inyectado que responde igual en Mac y en Linux, nunca con el del sistema) en la carpeta que llega por `--launchd`: la etapa de [009] usa la carpeta ACTIVA del plist y no la mas nueva.
// Las horas de las carpetas se inyectan (`estadisticas`, solo un argumento de `dependenciasReales`, nunca de la linea de comandos).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { NOMBRE_PLIST_RECOLECTOR } from '../../recolector/despliegues.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import './apoyo/sin-rss.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const SHA_ACTIVA = '3c9e7a1d5b42';
const SHA_NUEVA = '8d0f2b6e91a7';
const HACE_ACTIVA = 3 * 24 * 60 + 11;
const HACE_NUEVA = 37;
const HACE_COMMIT_ENTRE = 17 * 60 + 23;
const CARPETA_009 = '009-2026-CEREBRO-IDC';
const t = (min) => AHORA - min * MINUTO_MS;

/** El objeto JSON que `plutil -convert json` daria para cada plist inventado, por ruta. Un archivo que existe pero NO esta aqui es un plist corrupto. */
const plistsInventados = new Map();

/**
 * `execFile` de la corrida, igual en Mac y en Linux: `plutil` responde con el JSON del plist inventado y falla (como el real) con un plist ausente o corrupto;
 * `launchctl` no existe (las programadas quedan sin estados; no se toca el launchd de nadie); cualquier otro comando falla. Nunca llega al sistema.
 */
const execFileDePrueba = (cmd, args, opciones, cb) => {
  if (String(cmd).endsWith('launchctl')) return cb(new Error('sin launchctl'), '', '');
  if (String(cmd).endsWith('plutil')) {
    const ruta = args[args.length - 1];
    if (fs.existsSync(ruta) && plistsInventados.has(ruta)) return cb(null, JSON.stringify(plistsInventados.get(ruta)), '');
    return cb(new Error('plutil: plist ausente o corrupto'), '', '');
  }
  return cb(new Error('comando no permitido en la prueba'), '', '');
};


/** Escribe el plist del recolector en la carpeta de launchd; `sha` null = un plist sin ruta de ejecutable. */
function escribirPlist(launchd, sha) {
  const destino = sha === null ? '/inventado/principal.mjs' : `/inventado/ejecutable/${sha}/recolector/principal.mjs`;
  const ruta = path.join(launchd, NOMBRE_PLIST_RECOLECTOR);
  plistsInventados.set(ruta, { Label: 'com.idc.cerebro-recolector', ProgramArguments: ['/usr/bin/node', destino] });
  fs.writeFileSync(ruta, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>com.idc.cerebro-recolector</string><key>ProgramArguments</key><array><string>/usr/bin/node</string><string>${destino}</string></array></dict></plist>\n`);
}

/** Corre la corrida real; devuelve el monitor entregado. `plist`: 'activa' | 'nueva' | 'sin-sha' | 'ausente' | 'corrupto'; `launchd: false` no pasa la opcion. */
async function correr(d, { plist, conCommit = true, conLaunchd = true, conEjecutables = true }) {
  const esc = await montarEscenario(d, {
    ahoraMs: AHORA, despliegues: [SHA_ACTIVA, SHA_NUEVA],
    commitsCodigo: conCommit ? [{ archivos: { [`${CARPETA_009}/x.txt`]: 'x' }, ms: t(HACE_COMMIT_ENTRE), mensaje: 'cambio inventado' }] : [],
  });
  const launchd = path.join(d, 'LaunchAgents');
  fs.mkdirSync(launchd);
  if (plist === 'activa') escribirPlist(launchd, SHA_ACTIVA);
  if (plist === 'nueva') escribirPlist(launchd, SHA_NUEVA);
  if (plist === 'sin-sha') escribirPlist(launchd, null);
  if (plist === 'corrupto') fs.writeFileSync(path.join(launchd, NOMBRE_PLIST_RECOLECTOR), 'esto no es un plist');
  const horas = { [SHA_ACTIVA]: t(HACE_ACTIVA), [SHA_NUEVA]: t(HACE_NUEVA) };
  // La hora se inyecta, pero la carpeta es la real: una que no existe falla como con el lstat de verdad.
  const estadisticas = async (ruta) => { const st = await fs.promises.lstat(ruta); return { birthtimeMs: horas[path.basename(ruta)] ?? 0, mtimeMs: 0, isDirectory: () => st.isDirectory() }; };
  const config = { ...esc.config, ...(conLaunchd ? { launchd } : {}), ...(conEjecutables ? {} : { ejecutables: path.join(d, 'no-hay') }) };
  const base = dependenciasReales({ config, validarFoto, git, registrar: () => {}, execFile: execFileDePrueba, rutaLaunchctl: '/no/hay/launchctl', estadisticas });
  const r = await recolectar({ config, ahoraMs: AHORA, deps: base });
  assert.equal(r.ok, true, JSON.stringify(r));
  const texto = fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8');
  assert.equal(validarMonitor(texto).ok, true, 'el validador real acepta lo publicado');
  return JSON.parse(texto);
}
const etapa009 = (m) => m.proyectos.find((p) => p.id === '009').etapa;
const SIN_ETAPA = { valor: null, origen: 'sin_dato', hace_min: null };

test('PRUEBA CLAVE de la corrida: el plist apunta a la carpeta vieja y hay otra mas nueva: un commit entre las dos da INTEGRA', async () => {
  await conTemporal(async (d) => {
    const m = await correr(d, { plist: 'activa' });
    assert.deepEqual(etapa009(m), { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_ENTRE });
  });
});

test('la corrida con el plist en la vieja y SIN commit: DESPLIEGUE con la antiguedad de la vieja; con el plist en la nueva: la de la nueva', async () => {
  await conTemporal(async (d) => {
    assert.deepEqual(etapa009(await correr(d, { plist: 'activa', conCommit: false })), { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_ACTIVA });
  });
  await conTemporal(async (d) => {
    assert.deepEqual(etapa009(await correr(d, { plist: 'nueva', conCommit: false })), { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_NUEVA });
  });
});

test('con el plist en la nueva, el commit anterior a ella ya esta desplegado: DESPLIEGUE de la nueva', async () => {
  await conTemporal(async (d) => {
    assert.deepEqual(etapa009(await correr(d, { plist: 'nueva' })), { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_NUEVA });
  });
});

test('plist ausente, corrupto o sin ruta de ejecutable: SIN dato de despliegue aunque haya carpetas (sin commit SIN_DATO, y con commit tambien SIN_DATO: no INTEGRA)', async () => {
  for (const plist of ['ausente', 'corrupto', 'sin-sha']) {
    await conTemporal(async (d) => {
      assert.deepEqual(etapa009(await correr(d, { plist, conCommit: false })), SIN_ETAPA, plist);
    });
    await conTemporal(async (d) => {
      assert.deepEqual(etapa009(await correr(d, { plist })), SIN_ETAPA, `${plist} con commit`);
    });
  }
});

test('sin la opcion --launchd: sin dato de despliegue (no hay plist que leer); el resto de la corrida sigue igual', async () => {
  await conTemporal(async (d) => {
    assert.deepEqual(etapa009(await correr(d, { plist: 'activa', conCommit: false, conLaunchd: false })), SIN_ETAPA);
  });
});

test('con la carpeta de ejecutables ilegible: sin dato de despliegue', async () => {
  await conTemporal(async (d) => {
    assert.deepEqual(etapa009(await correr(d, { plist: 'activa', conCommit: false, conEjecutables: false })), SIN_ETAPA);
  });
});

test('la lista de despliegues de la foto y los eventos siguen siendo los de siempre: las dos carpetas, la mas nueva primero', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: AHORA, despliegues: [SHA_ACTIVA, SHA_NUEVA] });
    const launchd = path.join(d, 'LaunchAgents');
    fs.mkdirSync(launchd);
    escribirPlist(launchd, SHA_ACTIVA);
    const config = { ...esc.config, launchd };
    const base = dependenciasReales({ config, validarFoto, git, registrar: () => {}, execFile: execFileDePrueba, rutaLaunchctl: '/no/hay/launchctl' });
    const lista = await base.leerDespliegues();
    assert.deepEqual(lista.valor.map((e) => e.texto).sort(), [SHA_ACTIVA, SHA_NUEVA].sort(), 'los eventos traen las dos, sin marca (sin --plist-web legible)');
    assert.equal(typeof base.leerDespliegueActivo, 'function');
    const activo = await base.leerDespliegueActivo(AHORA);
    assert.equal(activo.valor.sha12, SHA_ACTIVA);
    assert.ok(activo.valor.ms <= AHORA + HORA_MS);
  });
});
