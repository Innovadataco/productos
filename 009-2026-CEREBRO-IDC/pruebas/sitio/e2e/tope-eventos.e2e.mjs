// @ts-check
/**
 * e2e del defecto del tope de eventos: la foto de EVENTOS_MAX eventos (inventada) debe pintarse normal.
 * Sin skip: si falta la herramienta, falla.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { iniciarServidor } from '../servidor.mjs';
import { fotoGrafoTexto, evento } from '../foto-grafo.mjs';
import { EVENTOS_MAX } from '../../../sitio/esquema/esquema.mjs';
import { abrirNavegador, abrirPagina, reposo, texto, clasesBody, crearProveedor } from './navegador.mjs';

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/** @param {number} n */
const cuerpo = (n) => fotoGrafoTexto((f) => {
  f.eventos = Array.from({ length: n }, (_, i) => {
    const m = 10 * 60 + 19 - i;
    return evento({ hora: `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, tipo: 'SESION', de: 'lider', texto: `Evento inventado número ${i + 1}` });
  });
});

test('tope de eventos · foto inventada de EVENTOS_MAX eventos: estado normal y todas las filas de la consola', async () => {
  const ctl = crearProveedor(cuerpo(EVENTOS_MAX));
  const servidor = await iniciarServidor({ foto: ctl.proveedor });
  const p = await abrirPagina(navegador, servidor, {});
  try {
    await p.ir();
    await reposo(p.page);
    assert.deepEqual(await clasesBody(p.page), ['estado-viva']);
    assert.notEqual(await texto(p.page, '#cab-estado-texto'), 'SIN DATOS');
    assert.equal(await p.page.locator('.fila-consola').count(), EVENTOS_MAX);
  } finally {
    await p.contexto.close();
    await servidor.cerrar();
  }
});
