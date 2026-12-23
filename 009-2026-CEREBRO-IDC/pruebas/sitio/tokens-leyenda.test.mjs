// @ts-check
/** (d) La leyenda de la fuente está en pantalla con la frase exacta y nunca depende de que haya datos. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const HTML = readFileSync(new URL('../../sitio/index.html', import.meta.url), 'utf8');
const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const FRASE = 'solo Claude Code de este Mac; no es el cupo del plan';
const LEYENDA = /<p class="tk-fuente" id="tk-fuente">([\s\S]*?)<\/p>/.exec(HTML)?.[1] ?? '';

test('leyenda: «Fuente: solo Claude Code de este Mac; no es el cupo del plan.» abre el texto, y dice qué no incluye (claude.ai y las sesiones en la nube)', () => {
  assert.ok(LEYENDA.startsWith(`Fuente: ${FRASE}.`), LEYENDA);
  assert.equal(HTML.split(FRASE).length - 1, 1, 'la frase aparece una sola vez');
  assert.match(LEYENDA, /No incluye claude\.ai ni las sesiones en la nube/);
  assert.match(LEYENDA, /cifras contadas, no estimadas/);
});

test('leyenda: está a la vista (sin `oculto` ni `hidden`, dentro del panel de tokens) y el JS nunca la reescribe, haya dato, «calculando» o error', async () => {
  const panel = /<section class="panel tk-panel" id="tokens"[\s\S]*?<\/section>/.exec(HTML)?.[0] ?? '';
  assert.ok(panel.includes('id="tk-fuente"'), 'va dentro del panel');
  assert.equal(/id="tk-fuente"[^>]*(?:oculto|hidden)|(?:oculto|hidden)[^>]*id="tk-fuente"/.test(HTML), false);
  for (const cuerpo of [TEXTO, JSON.stringify({ ...JSON.parse(TEXTO), tokens: { fuente: 'claude-code-mac', calculando: true } }), JSON.stringify({ ...JSON.parse(TEXTO), tokens: null }), 'no es json']) {
    const { doc, elementos } = crearDocFalso();
    const { ciclo } = iniciarTokens({ doc, pedir: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo }), unaVez: () => () => {} });
    await ciclo.espera();
    assert.equal(elementos.get('tk-fuente')?.textContent, '', 'el pintado no toca la leyenda: sigue la del HTML');
    assert.equal(elementos.get('tk-fuente')?.clases.has('oculto'), false);
  }
});
