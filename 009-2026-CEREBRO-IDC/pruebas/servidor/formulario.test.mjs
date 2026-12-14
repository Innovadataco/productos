// Formulario de /login: sin scripts, un solo <style> con su hash en la CSP, campos accesibles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cspLogin, htmlFormulario } from '../../servidor/formulario.mjs';
import { TEXTO_FALLO, TEXTO_BLOQUEO } from '../../servidor/constantes.mjs';

const variantes = [['sin mensaje', null], ['fallo', TEXTO_FALLO], ['bloqueo', TEXTO_BLOQUEO]];

test('el HTML no tiene <script>, atributos style, manejadores on*, hojas ni recursos externos', () => {
  for (const [nombre, mensaje] of variantes) {
    const html = htmlFormulario(mensaje);
    assert.ok(!/<script/i.test(html), nombre);
    assert.ok(!/\sstyle\s*=/i.test(html), nombre);
    assert.ok(!/\son[a-z]+\s*=/i.test(html), nombre);
    assert.ok(!/<link|<img|<iframe|<object|<embed|https?:|src\s*=/i.test(html), nombre);
    assert.equal((html.match(/<style>/g) ?? []).length, 1, nombre);
  }
});

test('el hash sha256 de la CSP coincide con el contenido del único <style>; falla si dejan de coincidir', () => {
  const html = htmlFormulario(null);
  const bloque = /<style>([\s\S]*?)<\/style>/.exec(html)[1];
  const hash = createHash('sha256').update(bloque, 'utf8').digest('base64');
  assert.equal(cspLogin(), `default-src 'none'; style-src 'sha256-${hash}'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`);
  const alterado = html.replace(bloque, `${bloque} `);
  const otro = createHash('sha256').update(/<style>([\s\S]*?)<\/style>/.exec(alterado)[1], 'utf8').digest('base64');
  assert.notEqual(otro, hash);
  for (const [, mensaje] of variantes) {
    assert.equal(createHash('sha256').update(/<style>([\s\S]*?)<\/style>/.exec(htmlFormulario(mensaje))[1], 'utf8').digest('base64'), hash, 'el estilo no cambia con el mensaje');
  }
});

test('campos con autocomplete, labels, lang="es" y envío por POST a /login', () => {
  const html = htmlFormulario(null);
  assert.ok(html.includes('<html lang="es">'));
  assert.ok(html.includes('<form method="post" action="/login">'));
  assert.match(html, /<label for="usuario">[^<]+<\/label>\s*<input[^>]*id="usuario"[^>]*name="usuario"[^>]*autocomplete="username"/);
  assert.match(html, /<label for="clave">[^<]+<\/label>\s*<input[^>]*id="clave"[^>]*name="clave"[^>]*type="password"[^>]*autocomplete="current-password"|<input[^>]*type="password"[^>]*autocomplete="current-password"/);
  assert.ok(html.includes('<meta name="viewport"'));
});

test('el mensaje solo es uno de los textos fijos', () => {
  assert.equal(TEXTO_FALLO, 'Usuario o clave incorrectos');
  assert.ok(htmlFormulario(TEXTO_FALLO).includes(TEXTO_FALLO));
  assert.ok(!htmlFormulario(null).includes(TEXTO_FALLO));
  assert.ok(!htmlFormulario(TEXTO_BLOQUEO).includes(TEXTO_FALLO));
});
