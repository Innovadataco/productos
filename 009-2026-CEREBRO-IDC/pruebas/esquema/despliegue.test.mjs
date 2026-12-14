// cerebro-2: evento DESPLIEGUE. repo y producto en lista cerrada, de y para null, texto = sha de 12 hex
// con « · EN PRODUCCIÓN» opcional, sin detalle. Solo datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { LISTAS } from '../../sitio/esquema/esquema.mjs';
import { conCambio } from './apoyo.mjs';

const SHA = '0123456789ab';
const despliegue = (cambios = {}) => ({
  hora: '10:05', tipo: 'DESPLIEGUE', de: null, para: null, repo: 'cerebro', producto: 'cerebro', cantidad: null,
  texto: SHA, detalle: null, herramienta: null, objetivo: null, para_nombre: null, ...cambios,
});
const con = (ev) => conCambio((f) => { f.eventos.unshift(ev); });
const codigo = (ev) => validarFoto(con(ev));

test('DESPLIEGUE es un tipo de evento y «cerebro» un repo de la lista', () => {
  assert.ok(LISTAS.tipo_evento.includes('DESPLIEGUE'));
  assert.ok(LISTAS.repo.includes('cerebro'));
});

test('DESPLIEGUE válido: con sha, y con sha más « · EN PRODUCCIÓN»', () => {
  assert.equal(codigo(despliegue()).ok, true);
  assert.equal(codigo(despliegue({ texto: `${SHA} · EN PRODUCCIÓN` })).ok, true);
});

test('DESPLIEGUE: un sha que no es de 12 hex en minúscula es CONDICION', () => {
  for (const texto of ['0123456789a', '0123456789abc', '0123456789AB', '0123456789xz', `${SHA} · en produccion`, `${SHA} x`, ` ${SHA}`, `${SHA}\n`, '<script>']) {
    assert.deepEqual(codigo(despliegue({ texto })), { ok: false, codigo: 'CONDICION' }, JSON.stringify(texto));
  }
});

test('DESPLIEGUE: sin texto, con detalle, con de o para, otro repo, otro producto o con cantidad es CONDICION', () => {
  const malos = [{ texto: null }, { detalle: 'x' }, { de: 'lider' }, { para: 'github' }, { repo: 'gestion' }, { repo: null },
    { producto: 'pi' }, { producto: null }, { cantidad: 1 }];
  for (const m of malos) assert.deepEqual(codigo(despliegue(m)), { ok: false, codigo: 'CONDICION' }, JSON.stringify(m));
});

test('COMMIT sigue sin admitir el repo «cerebro»', () => {
  const commit = { hora: '10:05', tipo: 'COMMIT', de: null, para: 'github', repo: 'cerebro', producto: null, cantidad: 1, texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null };
  assert.deepEqual(codigo(commit), { ok: false, codigo: 'CONDICION' });
});
