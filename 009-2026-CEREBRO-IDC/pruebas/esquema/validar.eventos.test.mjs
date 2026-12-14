// S6: CONDICION por tipo de evento (tabla de ESPECIFICACION §4.2) y tope de 200 eventos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { LISTAS, CONDICIONAL } from '../../sitio/esquema/esquema.mjs';
import { conCambio, conCambios, fotoObjeto } from './apoyo.mjs';

const BASE = {
  hora: '10:00', tipo: 'MENSAJE', de: null, para: 'lider', repo: null, producto: null, cantidad: null,
  texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null,
};
const ev = (cambios) => ({ ...BASE, ...cambios });
const conEventos = (lista) => conCambio((f) => { f.eventos = lista; });
const veredicto = (evento) => validarFoto(conEventos([evento]));
const pasa = (evento, etiqueta) => assert.equal(veredicto(evento).ok, true, etiqueta ?? JSON.stringify(evento));
const falla = (evento, etiqueta) =>
  assert.deepEqual(veredicto(evento), { ok: false, codigo: 'CONDICION' }, etiqueta ?? JSON.stringify(evento));

const ROLES = [...LISTAS.rol];
const DEV = ['desarrollo_pi', 'desarrollo_inv', 'desarrollo_cerebro'];

test('condicion: MENSAJE y CIERRE pasan con de null, de = para y cualquier rol', () => {
  for (const tipo of ['MENSAJE', 'CIERRE']) {
    pasa(ev({ tipo, de: null, para: 'lider' }));
    for (const rol of ROLES) {
      pasa(ev({ tipo, de: rol, para: rol }), `${tipo} ${rol}->${rol}`);
      pasa(ev({ tipo, de: 'ceo_idc', para: rol }), `${tipo} ceo_idc->${rol}`);
    }
  }
});

test('condicion: MENSAJE y CIERRE fallan con de o para que no son rol, o con campos de más', () => {
  for (const tipo of ['MENSAJE', 'CIERRE']) {
    for (const de of ['github', 'bandeja', 'direccion', 'produccion']) falla(ev({ tipo, de }), `${tipo} de=${de}`);
    for (const para of [null, 'github', 'produccion', 'direccion', 'bandeja']) falla(ev({ tipo, para }), `${tipo} para=${para}`);
    falla(ev({ tipo, repo: 'codigo' }));
    falla(ev({ tipo, producto: 'pi' }));
    falla(ev({ tipo, cantidad: 1 }));
  }
});

test('condicion: COMMIT pasa con cada Desarrollo o null, repo y cantidad, y producto o null', () => {
  const commit = (cambios) => ev({ tipo: 'COMMIT', de: 'desarrollo_pi', para: 'github', repo: 'codigo', producto: 'pi', cantidad: 1, ...cambios });
  for (const de of [...DEV, null]) pasa(commit({ de, producto: null }), `de=${de}`);
  for (const repo of CONDICIONAL.COMMIT.repo.valores) pasa(commit({ repo }), repo);
  for (const producto of [...LISTAS.producto, null]) pasa(commit({ producto }), String(producto));
  for (const cantidad of [1, 50, 99]) pasa(commit({ cantidad }));
});

test('condicion: COMMIT con repo «cerebro» (solo de DESPLIEGUE) es CONDICION', () => {
  falla(ev({ tipo: 'COMMIT', de: 'desarrollo_pi', para: 'github', repo: 'cerebro', producto: 'pi', cantidad: 1 }), 'repo cerebro');
});

test('condicion: COMMIT falla con otro origen, otro destino, repo o cantidad null', () => {
  const commit = (cambios) => ev({ tipo: 'COMMIT', de: 'desarrollo_pi', para: 'github', repo: 'codigo', producto: 'pi', cantidad: 1, ...cambios });
  for (const de of ['lider', 'fabrica_pi', 'github', 'ceo_idc', 'bandeja', 'fabrica_cerebro']) falla(commit({ de }), `de=${de}`);
  for (const para of [null, 'lider', 'produccion', 'bandeja', 'direccion']) falla(commit({ para }), `para=${para}`);
  falla(commit({ repo: null }));
  falla(commit({ cantidad: null }));
});

test('condicion: ODIN_SYNC solo pasa de bandeja a github, sin repo, producto ni cantidad', () => {
  const sync = (cambios) => ev({ tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', ...cambios });
  pasa(sync({}));
  for (const de of [null, 'lider', 'github', 'desarrollo_cerebro']) falla(sync({ de }), `de=${de}`);
  for (const para of [null, 'lider', 'bandeja', 'produccion']) falla(sync({ para }), `para=${para}`);
  falla(sync({ repo: 'odin' }));
  falla(sync({ producto: 'pi' }));
  falla(sync({ cantidad: 1 }));
});

test('condicion: CAIDA y RECUPERA pasan de null a produccion con cada producto', () => {
  for (const tipo of ['CAIDA', 'RECUPERA']) {
    for (const producto of LISTAS.producto) pasa(ev({ tipo, de: null, para: 'produccion', producto }), `${tipo} ${producto}`);
  }
});

test('condicion: CAIDA y RECUPERA fallan con origen, destino o campos que no corresponden', () => {
  for (const tipo of ['CAIDA', 'RECUPERA']) {
    const c = (cambios) => ev({ tipo, de: null, para: 'produccion', producto: 'bi', ...cambios });
    for (const de of ['github', 'lider', 'produccion', 'bandeja']) falla(c({ de }), `${tipo} de=${de}`);
    for (const para of [null, 'github', 'lider']) falla(c({ para }), `${tipo} para=${para}`);
    falla(c({ producto: null }));
    falla(c({ repo: 'codigo' }));
    falla(c({ cantidad: 1 }));
  }
});

test('condicion: el error de campo del evento gana a CONDICION', () => {
  assert.deepEqual(veredicto(ev({ tipo: 'COMMIT', repo: 'productos' })), { ok: false, codigo: 'LISTA' });
  assert.deepEqual(veredicto(ev({ tipo: 'COMMIT', cantidad: '2' })), { ok: false, codigo: 'TIPO' });
  assert.deepEqual(veredicto(ev({ tipo: 'COMMIT', cantidad: 100 })), { ok: false, codigo: 'RANGO' });
});

test('condicion: se revisan todos los eventos, no solo el primero', () => {
  const bueno = fotoObjeto().eventos[3];
  assert.deepEqual(validarFoto(conEventos([bueno, bueno, ev({ tipo: 'ODIN_SYNC' })])), { ok: false, codigo: 'CONDICION' });
  assert.equal(validarFoto(conEventos([bueno, bueno])).ok, true);
});

test('condicion: la foto ficticia, con sus 7 eventos, cumple la tabla', () => {
  assert.equal(validarFoto(conCambios([])).ok, true);
});

test('tope: 0 y 200 eventos pasan; 201 y 400 -> RANGO', () => {
  const bueno = fotoObjeto().eventos[3];
  assert.equal(validarFoto(conEventos([])).ok, true);
  assert.equal(validarFoto(conEventos(Array(200).fill(bueno))).ok, true);
  assert.deepEqual(validarFoto(conEventos(Array(201).fill(bueno))), { ok: false, codigo: 'RANGO' });
  assert.deepEqual(validarFoto(conEventos(Array(400).fill(bueno))), { ok: false, codigo: 'RANGO' });
});

test('tope: 201 eventos con tipos mal puestos siguen dando RANGO (se cuenta antes)', () => {
  assert.deepEqual(validarFoto(conEventos(Array(201).fill(null))), { ok: false, codigo: 'RANGO' });
});
