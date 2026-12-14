// Formulario de /login: HTML sin scripts, un único <style> y su CSP con el hash calculado aquí.
import { createHash } from 'node:crypto';

const ESTILO = [
  'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0f17;color:#d7e0ea;font:16px/1.4 system-ui,sans-serif}',
  'form{width:min(92vw,340px);display:grid;gap:12px;padding:24px;background:#0f1520;border:1px solid #243044;border-radius:8px}',
  'h1{margin:0;font-size:18px}',
  'label{font-size:14px}',
  'input{box-sizing:border-box;width:100%;min-height:44px;padding:8px;color:#d7e0ea;background:#0b0f17;border:1px solid #243044;border-radius:6px;font:inherit}',
  'button{min-height:44px;color:#0b0f17;background:#d7e0ea;border:0;border-radius:6px;font:inherit;font-weight:700;cursor:pointer}',
  'input:focus-visible,button:focus-visible{outline:2px solid #5fb4ff;outline-offset:2px}',
  '[role=alert]{margin:0;color:#ff8a80}',
].join('\n');

const HASH_ESTILO = createHash('sha256').update(ESTILO, 'utf8').digest('base64');

/** CSP propia de /login: sin scripts ni recursos externos; solo su único <style>, por hash. */
export const cspLogin = () => `default-src 'none'; style-src 'sha256-${HASH_ESTILO}'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;

/**
 * @param {string | null} mensaje uno de los textos fijos del servidor (nunca texto del usuario), o null
 */
export function htmlFormulario(mensaje) {
  const aviso = mensaje === null ? '' : `<p role="alert">${mensaje}</p>\n`;
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Cerebro IDC · Entrar</title>
<style>${ESTILO}</style>
</head>
<body>
<form method="post" action="/login">
<h1>Cerebro IDC</h1>
${aviso}<label for="usuario">Usuario</label>
<input id="usuario" name="usuario" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="256">
<label for="clave">Clave</label>
<input id="clave" name="clave" type="password" autocomplete="current-password" required maxlength="1024">
<button type="submit">Entrar</button>
</form>
</body>
</html>
`;
}
