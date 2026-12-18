// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { iniciarServidor, leerEncabezados } from './servidor.mjs';
import { abrirPagina } from './e2e/navegador.mjs';

const RAIZ_REAL = new URL('../../sitio/', import.meta.url);
const ENCABEZADOS = readFileSync(new URL('../../sitio/_headers', import.meta.url), 'utf8');
const NOMBRES = [...leerEncabezados(ENCABEZADOS).keys()];

/**
 * Petición cruda: el camino sale tal cual, sin normalizar (fetch resolvería los `..`).
 * @param {{puerto: number}} s
 * @param {string} path
 * @param {{method?: string, host?: string}} [o]
 * @returns {Promise<{status: number, headers: http.IncomingHttpHeaders, cuerpo: string, ms: number}>}
 */
function pedir(s, path, { method = 'GET', host } = {}) {
  const t0 = Date.now();
  return new Promise((ok, mal) => {
    const req = http.request(
      { host: '127.0.0.1', port: s.puerto, path, method, headers: host ? { host } : {}, agent: false },
      (res) => {
        const trozos = [];
        res.on('data', (t) => trozos.push(t));
        res.on('end', () => ok({
          status: /** @type {number} */ (res.statusCode), headers: res.headers,
          cuerpo: Buffer.concat(trozos).toString('utf8'), ms: Date.now() - t0,
        }));
      },
    );
    req.on('error', mal);
    req.end();
  });
}

/**
 * Raíz temporal con un sitio mínimo y un secreto fuera de la raíz.
 * @param {(ctx: {tmp: string, raiz: string}) => Promise<void>} fn
 */
async function conRaizTemporal(fn) {
  const tmp = mkdtempSync(join(tmpdir(), 'cerebro-servidor-'));
  try {
    const raiz = join(tmp, 'sitio');
    mkdirSync(join(raiz, 'app'), { recursive: true });
    writeFileSync(join(raiz, '_headers'), ENCABEZADOS);
    writeFileSync(join(raiz, 'index.html'), '<!doctype html><title>x</title>');
    writeFileSync(join(raiz, 'app', 'a.mjs'), 'export const a = 1;\n');
    writeFileSync(join(raiz, 'estilo.css'), 'body{}\n');
    writeFileSync(join(tmp, 'secreto.json'), '{"secreto":"FUERA-DE-LA-RAIZ"}');
    writeFileSync(join(tmp, 'secreto.mjs'), 'export const s = "FUERA-DE-LA-RAIZ";');
    await fn({ tmp, raiz });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * @param {object | undefined} opciones
 * @param {(s: {url: string, puerto: number, cerrar: () => Promise<void>}) => Promise<void>} fn
 */
async function conServidor(opciones, fn) {
  const s = await iniciarServidor(opciones);
  try { await fn(s); } finally { await s.cerrar(); }
}

test('escucha solo en 127.0.0.1, con puerto elegido por el sistema, y cierra', async () => {
  const s = await iniciarServidor();
  assert.ok(s.puerto > 0);
  assert.equal(s.url, `http://127.0.0.1:${s.puerto}`);
  const alcanzable = () => new Promise((ok) => {
    const c = net.connect({ host: '127.0.0.1', port: s.puerto }, () => { c.destroy(); ok(true); });
    c.on('error', () => ok(false));
  });
  assert.equal(await alcanzable(), true);
  await s.cerrar();
  assert.equal(await alcanzable(), false);
});

test('sirve el sitio real: /app/hora.mjs como text/javascript', async () => {
  await conServidor(undefined, async (s) => {
    const r = await pedir(s, '/app/hora.mjs');
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-type'], 'text/javascript; charset=utf-8');
    assert.ok(r.cuerpo.includes('horaBogota'));
    assert.equal(r.headers['cache-control'], 'no-store');
  });
});

test('MIME de lista cerrada: html, mjs y css; "/" es index.html', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    await conServidor({ raiz }, async (s) => {
      assert.equal((await pedir(s, '/')).headers['content-type'], 'text/html; charset=utf-8');
      assert.equal((await pedir(s, '/index.html')).status, 200);
      assert.equal((await pedir(s, '/app/a.mjs')).headers['content-type'], 'text/javascript; charset=utf-8');
      assert.equal((await pedir(s, '/estilo.css')).headers['content-type'], 'text/css; charset=utf-8');
    });
  });
});

test('cada respuesta lleva los encabezados de _headers: 200, 404, 405 y 421', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    await conServidor({ raiz, foto: () => ({ estado: 200, cuerpo: '{}' }) }, async (s) => {
      const respuestas = [
        await pedir(s, '/'), await pedir(s, '/app/a.mjs'), await pedir(s, '/foto.json'),
        await pedir(s, '/no-existe.html'), await pedir(s, '/', { method: 'POST' }),
        await pedir(s, '/', { host: 'evil.example' }),
      ];
      assert.deepEqual(respuestas.map((r) => r.status), [200, 200, 200, 404, 405, 421]);
      const esperado = Object.fromEntries(leerEncabezados(ENCABEZADOS));
      for (const r of respuestas) {
        for (const nombre of NOMBRES) assert.equal(r.headers[nombre.toLowerCase()], esperado[nombre], `${r.status} ${nombre}`);
      }
    });
  });
});

test('.. y %2e%2e no salen de la raíz: 404 y sin el contenido de afuera', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    await conServidor({ raiz }, async (s) => {
      const caminos = [
        '/../secreto.mjs', '/%2e%2e/secreto.mjs', '/%2E%2E/secreto.mjs', '/app/../../secreto.mjs',
        '/app/%2e%2e/%2e%2e/secreto.mjs', '/..%2fsecreto.mjs', '/app/..%2f..%2fsecreto.mjs',
        '/..%5csecreto.mjs', '/..\\secreto.mjs', '/%2e/index.html', '/app/./a.mjs', '/%00.mjs', '/app/%zz.mjs',
        '/%c0%ae%c0%ae/secreto.mjs', '//secreto.mjs', '/app//a.mjs', '/app%2fa.mjs',
      ];
      for (const camino of caminos) {
        const r = await pedir(s, camino);
        assert.equal(r.status, 404, camino);
        assert.equal(r.cuerpo.includes('FUERA-DE-LA-RAIZ'), false, camino);
      }
    });
  });
});

test('un enlace simbólico dentro de la raíz que apunta afuera da 404', async () => {
  await conRaizTemporal(async ({ tmp, raiz }) => {
    symlinkSync(join(tmp, 'secreto.mjs'), join(raiz, 'enlace.mjs'));
    await conServidor({ raiz }, async (s) => {
      const r = await pedir(s, '/enlace.mjs');
      assert.equal(r.status, 404);
      assert.equal(r.cuerpo.includes('FUERA-DE-LA-RAIZ'), false);
    });
  });
});

test('solo GET y HEAD: lo demás da 405 con Allow; HEAD no trae cuerpo', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    await conServidor({ raiz }, async (s) => {
      for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
        const r = await pedir(s, '/', { method });
        assert.equal(r.status, 405, method);
        assert.equal(r.headers.allow, 'GET, HEAD', method);
      }
      const h = await pedir(s, '/app/a.mjs', { method: 'HEAD' });
      assert.equal(h.status, 200);
      assert.equal(h.cuerpo, '');
      assert.equal(h.headers['content-length'], String('export const a = 1;\n'.length));
    });
  });
});

test('extensión fuera de la lista, sin extensión, _headers, directorios y .json de disco: 404', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    for (const nombre of ['a.txt', 'b.png', 'c.svg', 'd.map', 'e.ico', 'sinextension', 'foto.json', 'f.MJS.bak']) {
      writeFileSync(join(raiz, nombre), 'FUERA-DE-LA-RAIZ-no-debe-salir');
    }
    await conServidor({ raiz }, async (s) => {
      const caminos = ['/a.txt', '/b.png', '/c.svg', '/d.map', '/e.ico', '/sinextension', '/_headers', '/foto.json', '/f.MJS.bak', '/app', '/app/', '/..', '/.'];
      for (const camino of caminos) {
        const r = await pedir(s, camino);
        assert.equal(r.status, 404, camino);
        assert.equal(r.cuerpo.includes('no-debe-salir'), false, camino);
      }
    });
  });
});

test('/foto.json sale del proveedor de la prueba: estado, cuerpo y demora; nunca del disco', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    writeFileSync(join(raiz, 'foto.json'), 'DEL-DISCO');
    const respuestas = [
      { estado: 200, cuerpo: '{"cuerpo":"proveedor"}' },
      { estado: 500, cuerpo: 'roto' },
      { estado: 404, cuerpo: '' },
      { estado: 200, cuerpo: '{}', demoraMs: 80 },
    ];
    let i = 0;
    await conServidor({ raiz, foto: () => respuestas[i++] }, async (s) => {
      const a = await pedir(s, '/foto.json');
      assert.deepEqual([a.status, a.cuerpo, a.headers['content-type'], a.headers['cache-control']],
        [200, '{"cuerpo":"proveedor"}', 'application/json; charset=utf-8', 'no-store']);
      assert.deepEqual([(await pedir(s, '/foto.json')).status], [500]);
      assert.deepEqual([(await pedir(s, '/foto.json')).status], [404]);
      const d = await pedir(s, '/foto.json');
      assert.equal(d.status, 200);
      assert.ok(d.ms >= 70, `demora ${d.ms} ms`);
    });
  });
});

test('sin proveedor de foto: /foto.json da 404 aunque haya un archivo', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    writeFileSync(join(raiz, 'foto.json'), 'DEL-DISCO');
    await conServidor({ raiz }, async (s) => {
      const r = await pedir(s, '/foto.json');
      assert.equal(r.status, 404);
      assert.equal(r.cuerpo.includes('DEL-DISCO'), false);
    });
  });
});

test('un proveedor que lanza da 500 sin su mensaje', async () => {
  await conServidor({ foto: () => { throw new Error('DETALLE-INTERNO'); } }, async (s) => {
    const r = await pedir(s, '/foto.json');
    assert.equal(r.status, 500);
    assert.equal(r.cuerpo.includes('DETALLE-INTERNO'), false);
  });
});

test('Host que no es 127.0.0.1 ni localhost: 421', async () => {
  await conServidor(undefined, async (s) => {
    for (const host of ['evil.example', `evil.example:${s.puerto}`, '10.0.0.1']) {
      assert.equal((await pedir(s, '/app/hora.mjs', { host })).status, 421, host);
    }
    assert.equal((await pedir(s, '/app/hora.mjs', { host: `localhost:${s.puerto}` })).status, 200);
  });
});

test('la query y el fragmento no cambian el archivo', async () => {
  await conServidor(undefined, async (s) => {
    assert.equal((await pedir(s, '/app/hora.mjs?v=1')).status, 200);
    assert.equal((await pedir(s, '/app/hora.mjs?../../x')).status, 200);
  });
});

test('/esquema/ sirve los 3 archivos reales de F2, byte a byte; la carpeta y el escape dan 404', async () => {
  await conServidor(undefined, async (s) => {
    for (const nombre of ['validar.mjs', 'esquema.mjs', 'json-estricto.mjs']) {
      const r = await pedir(s, `/esquema/${nombre}`);
      assert.equal(r.status, 200, nombre);
      assert.equal(r.headers['content-type'], 'text/javascript; charset=utf-8', nombre);
      assert.equal(r.cuerpo, readFileSync(new URL(`esquema/${nombre}`, RAIZ_REAL), 'utf8'), nombre);
    }
    for (const otro of ['/esquema/', '/esquema/../validar.mjs', '/esquema/no-existe.mjs']) {
      assert.equal((await pedir(s, otro)).status, 404, otro);
    }
  });
});

test('el servidor no tiene validador propio: en una raíz con su esquema/validar.mjs sirve ese archivo', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    mkdirSync(join(raiz, 'esquema'));
    writeFileSync(join(raiz, 'esquema', 'validar.mjs'), 'export const real = true;\n');
    const servidor = await iniciarServidor({ raiz });
    try {
      const r = await pedir(servidor, '/esquema/validar.mjs');
      assert.equal(r.status, 200);
      assert.equal(r.cuerpo, 'export const real = true;\n');
    } finally {
      await servidor.cerrar();
    }
  });
});

test('el sitio real trae el validador de F2 y no trae foto.json; el simulado ya no existe', () => {
  assert.throws(() => readFileSync(new URL('foto.json', RAIZ_REAL)), { code: 'ENOENT' });
  assert.ok(readFileSync(new URL('esquema/validar.mjs', RAIZ_REAL), 'utf8').includes('export function validarFoto'));
  assert.throws(() => readFileSync(new URL('./simulado/validar.simulado.mjs', import.meta.url)), { code: 'ENOENT' });
  assert.equal(/simulad/i.test(readFileSync(new URL('./servidor.mjs', import.meta.url), 'utf8')), false);
});

test('/eventos sin proveedor da 404 (el PR 1 sale sin SSE en el servidor), aunque haya un archivo', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    writeFileSync(join(raiz, 'eventos'), 'DEL-DISCO');
    await conServidor({ raiz }, async (s) => {
      const r = await pedir(s, '/eventos');
      assert.equal(r.status, 404);
      assert.equal(r.cuerpo.includes('DEL-DISCO'), false);
    });
  });
});

/** Lee el flujo de /eventos hasta tener los bytes pedidos y lo cierra. @param {{puerto: number}} s @param {number} minimo */
function leerFlujo(s, minimo) {
  return new Promise((ok, mal) => {
    const req = http.request({ host: '127.0.0.1', port: s.puerto, path: '/eventos', agent: false }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      const fin = () => { req.destroy(); ok({ status: res.statusCode, headers: res.headers, texto }); };
      res.on('data', (t) => { texto += t; if (texto.length >= minimo) fin(); });
      res.on('end', fin);
    });
    req.on('error', (e) => { if (/** @type {any} */ (e).code !== 'ECONNRESET') mal(e); });
    req.end();
  });
}

test('/eventos con proveedor: flujo text/event-stream con sus trozos, sin caché y con los encabezados del sitio', async () => {
  const trozos = ['id: 1\nevent: foto\ndata: {"a":"ñ <b>"}\n\n', 'event: ping\ndata: 0\n\n'];
  await conServidor({ eventos: () => ({ estado: 200, trozos }) }, async (s) => {
    const r = /** @type {any} */ (await leerFlujo(s, trozos.join('').length));
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-type'], 'text/event-stream; charset=utf-8');
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.ok(NOMBRES.every((n) => r.headers[n.toLowerCase()] !== undefined), 'lleva los encabezados de _headers');
    assert.equal(r.texto, trozos.join(''));
  });
});

test('/eventos con un proveedor que da 404 o que lanza: 404 y 500 sin detalle', async () => {
  await conServidor({ eventos: () => ({ estado: 404 }) }, async (s) => { assert.equal((await pedir(s, '/eventos')).status, 404); });
  await conServidor({ eventos: () => { throw new Error('DETALLE-INTERNO'); } }, async (s) => {
    const r = await pedir(s, '/eventos');
    assert.equal(r.status, 500);
    assert.equal(r.cuerpo.includes('DETALLE-INTERNO'), false);
  });
});

test('opcion indice: por omision "/" es index.html; con indice:"home.html" "/" es el Home y index.html sigue por su ruta', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    writeFileSync(join(raiz, 'home.html'), '<!doctype html><title>home</title>');
    await conServidor({ raiz }, async (s) => {
      assert.match((await pedir(s, '/')).cuerpo, /<title>x<\/title>/);
    });
    await conServidor({ raiz, indice: 'home.html' }, async (s) => {
      const raizPedida = await pedir(s, '/');
      assert.equal(raizPedida.status, 200);
      assert.match(raizPedida.cuerpo, /<title>home<\/title>/);
      assert.equal(raizPedida.headers['content-type'], 'text/html; charset=utf-8');
      assert.match((await pedir(s, '/index.html')).cuerpo, /<title>x<\/title>/);
      assert.match((await pedir(s, '/home.html')).cuerpo, /<title>home<\/title>/);
      assert.equal((await pedir(s, '/', { method: 'HEAD' })).cuerpo, '');
      assert.equal((await pedir(s, '/%2e%2e/secreto.mjs')).status, 404);
    });
  });
});

test('opcion indice: sin ese archivo "/" da 404; un indice que no es un .html simple se rechaza al arrancar', async () => {
  await conRaizTemporal(async ({ raiz }) => {
    await conServidor({ raiz, indice: 'no-existe.html' }, async (s) => {
      assert.equal((await pedir(s, '/')).status, 404);
      assert.equal((await pedir(s, '/index.html')).status, 200);
    });
    for (const malo of ['', '../secreto.mjs', 'app/a.mjs', '/index.html', 'a\\b.html', 'index', '.html', 7, null]) {
      await assert.rejects(iniciarServidor({ raiz, indice: /** @type {any} */ (malo) }), /indice/, String(malo));
    }
  });
});

/** Pagina falsa: registra a donde navega `ir`. */
function paginaFalsa() {
  const visitas = [];
  const page = {
    on() {}, addInitScript: async () => {}, clock: { install: async () => {}, pauseAt: async () => {} },
    goto: async (/** @type {string} */ url) => { visitas.push(url); return null; },
  };
  const navegador = { newContext: async () => ({ newPage: async () => page }) };
  return { visitas, navegador };
}

test('arnés e2e: ir() sin ruta va a "/" como antes; ir(ruta) va a esa ruta; una ruta que no es del mismo origen se rechaza', async () => {
  const servidor = { url: 'http://127.0.0.1:9' };
  for (const sinJs of [false, true]) {
    const { visitas, navegador } = paginaFalsa();
    const p = await abrirPagina(navegador, servidor, { sinJs });
    await p.ir();
    await p.ir('/monitor.html');
    await p.ir('/index.html');
    assert.deepEqual(visitas, ['http://127.0.0.1:9/', 'http://127.0.0.1:9/monitor.html', 'http://127.0.0.1:9/index.html'], `sinJs=${sinJs}`);
    for (const mala of ['monitor.html', '//ajeno.example/', 'http://ajeno.example/', '']) await assert.rejects(async () => p.ir(mala), /ruta/, mala);
  }
});
