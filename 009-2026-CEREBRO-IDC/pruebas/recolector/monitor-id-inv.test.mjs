// @ts-check
/**
 * Una fila de INV del TABLERO sale SOLO con su id `v<n>` y sin codigo: un `[ddd]` en esa fila no se publica como id
 * (security delta, B-1). Datos inventados.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { congelar } from '../../recolector/resultado.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const LEIDOS = congelar({ bandeja: [], historial: [], commits: { commits: [] }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } });
const derivar = (tablero) => derivarMonitor({ leidos: LEIDOS, tablero, marcaDecide: null, ahoraMs: AHORA }).monitor;

test('una fila INV con codigo [ddd] sale con id v<n> y sin codigo; el [ddd] no llega a monitor.json', () => {
  const m = derivar([
    { codigo: '[321]', titulo: 'Ahorro inventado', area: 'INV', estado: 'EN_PAUSA', fecha: null },
    { codigo: '', titulo: 'Otro ahorro inventado', area: 'INV', estado: 'EN_CURSO', fecha: null },
  ]);
  const inv = m.proyectos.filter((p) => p.area === 'INV');
  assert.equal(inv.length, 2);
  for (const p of inv) {
    assert.match(p.id, /^v[0-9]{1,3}$/, p.id);
    assert.equal(p.codigo, '');
  }
  assert.equal(JSON.stringify(m).includes('321'), false, 'el numero de la fila INV no sale');
  assert.equal(validarMonitor(JSON.stringify(m)).ok, true);
});

test('una fila de otra area con [ddd] sigue saliendo con su numero como id (solo INV lo pierde)', () => {
  const m = derivar([{ codigo: '[777]', titulo: 'Negocio inventado', area: 'CGR', estado: 'EN_CURSO', fecha: null }]);
  assert.equal(m.proyectos.some((p) => p.area === 'CGR' && p.id === '777'), true);
});
