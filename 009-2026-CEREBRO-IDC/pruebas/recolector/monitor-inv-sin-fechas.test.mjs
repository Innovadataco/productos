// @ts-check
/**
 * B-5 (security, decision de Fabrica Cerebro): una fila INV no publica `fecha` ni `hito` (son planes privados y el JSON se sirve sin login).
 * Armador y validador. Datos inventados.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { congelar } from '../../recolector/resultado.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const LEIDOS = congelar({ bandeja: [], historial: [], commits: { commits: [] }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } });
const derivar = (tablero) => derivarMonitor({ leidos: LEIDOS, tablero, marcaDecide: null, ahoraMs: AHORA }).monitor;
const FIXTURE = fs.readFileSync(new URL('../esquema/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');

test('armador: una fila INV con fecha y hito en el TABLERO sale con los dos en null; las de otras areas conservan su fecha', () => {
  const m = derivar([
    { codigo: '', titulo: 'Credito inventado', area: 'INV', estado: 'EN_CURSO', fecha: '2027-01-10', hito: '2027-01-20' },
    { codigo: '[777]', titulo: 'Negocio inventado', area: 'CGR', estado: 'EN_CURSO', fecha: '2027-01-10', hito: null },
  ]);
  const inv = m.proyectos.filter((p) => p.area === 'INV');
  assert.ok(inv.length > 0);
  for (const p of inv) {
    assert.equal(p.fecha, null);
    assert.equal(p.hito, null);
  }
  assert.equal(m.proyectos.find((p) => p.area === 'CGR')?.fecha, '2027-01-10');
});

test('validador: una fila INV con fecha o con hito da CONDICION; con los dos en null pasa', () => {
  const base = JSON.parse(FIXTURE);
  const i = base.proyectos.findIndex((p) => p.area === 'INV');
  assert.ok(i >= 0);
  assert.equal(validarMonitor(JSON.stringify(base)).ok, true, 'el fixture del contrato ya trae la fila INV sin fechas');
  for (const campo of ['fecha', 'hito']) {
    const m = JSON.parse(FIXTURE);
    m.proyectos[i][campo] = '2027-01-10';
    const r = validarMonitor(JSON.stringify(m));
    assert.equal(r.ok, false, campo);
    assert.equal(r.codigo, 'CONDICION', campo);
  }
});

test('armador: una fila INV con codigo de desarrollo ([009]) tampoco filtra su fecha ni su hito a la fila IDC del mismo codigo', () => {
  const m = derivar([{ codigo: '[009]', titulo: 'Ahorro inventado', area: 'INV', estado: 'EN_CURSO', fecha: '2027-01-10', hito: '2027-01-20' }]);
  const idc = m.proyectos.find((p) => p.id === '009');
  assert.ok(idc);
  assert.equal(idc.area, 'IDC');
  assert.equal(idc.fecha, null);
  assert.equal(idc.hito, null);
  assert.equal(validarMonitor(JSON.stringify(m)).ok, true);
});
