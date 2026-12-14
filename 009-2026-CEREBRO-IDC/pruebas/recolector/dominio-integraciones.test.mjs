// curl/wget hacia el dominio propio (cloudflare) y conectores MCP de Google con UUID como servidor (fase 3).
// Todo inventado: el dominio y el UUID no existen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clasificarLlamada, accionDeLlamada } from '../../recolector/integraciones.mjs';

const DOMINIO = 'org-inventada.example';
const UUID = '12345678-1234-4123-8123-123456789abc';
const bash = (command) => ({ nombre: 'Bash', entrada: { command } });
const con = (command, dominio = DOMINIO, detalle = false) => clasificarLlamada(bash(command), { detalle, dominio });

// ---------- curl / wget ----------

test('dominio: curl al dominio propio o a un subdominio es cloudflare, sin objetivo', () => {
  for (const cmd of [
    `curl https://panel.${DOMINIO}/x`, `curl -s -o /dev/null https://${DOMINIO}/`, `curl http://a.b.${DOMINIO}/x?y=1`,
    `curl https://PANEL.Org-Inventada.EXAMPLE/x`, `curl https://${DOMINIO}:8443/x`, `curl -H "X-A: b" "https://panel.${DOMINIO}/x"`,
  ]) {
    const r = con(cmd);
    assert.deepEqual([r?.para, r?.herramienta, r?.objetivo], ['cloudflare', 'curl', null], cmd);
  }
  const w = con(`wget -q https://panel.${DOMINIO}/x`);
  assert.deepEqual([w?.para, w?.herramienta, w?.objetivo], ['cloudflare', 'wget', null]);
});

test('dominio: sin la opcion, ningun curl o wget es integracion', () => {
  for (const dominio of [null]) {
    assert.equal(con(`curl https://panel.${DOMINIO}/x`, dominio), null);
    assert.equal(con(`wget https://${DOMINIO}/`, dominio), null);
  }
  assert.equal(clasificarLlamada(bash(`curl https://panel.${DOMINIO}/x`), { detalle: false }), null, 'sin la clave dominio');
});

test('dominio (negativos): otros hosts y el dominio en otro lugar no cuentan', () => {
  for (const cmd of [
    `curl https://evil-${DOMINIO}/`, `curl https://${DOMINIO}.evil.com/`, `curl https://otro.example/?u=${DOMINIO}`, `curl https://otro.example/${DOMINIO}`,
    `curl -H "Referer: https://${DOMINIO}/" https://otro.example/`, `curl ${DOMINIO}/x`, `curl panel.${DOMINIO}`, `curl https://${DOMINIO}@evil.com/`,
    `curl https://evil.com#@${DOMINIO}/`, `curl ftp://${DOMINIO}/x`, 'curl https://', 'curl https://[::1', `echo https://${DOMINIO}/`,
  ]) assert.equal(con(cmd), null, cmd);
});

test('dominio: telegram sigue siendo telegram y gh sigue siendo github con la opcion puesta', () => {
  assert.equal(con('curl https://api.telegram.org/botX/sendMessage')?.para, 'telegram');
  assert.equal(con('gh pr view 12')?.para, 'github');
});

test('dominio: el dominio no sale en la clasificacion ni en la accion, tampoco con el detalle en si', () => {
  const r = con(`curl -H "Authorization: Bearer ZZ" https://panel.${DOMINIO}/x`, DOMINIO, true);
  assert.equal(r.para, 'cloudflare');
  assert.equal(JSON.stringify(r).toLowerCase().includes(DOMINIO), false, JSON.stringify(r));
  assert.equal(r.detalle.includes('Bearer ZZ'), true, 'el resto del comando se conserva');
  assert.equal(accionDeLlamada(bash(`curl https://panel.${DOMINIO}/x`)).includes(DOMINIO), false);
});

// ---------- google_mcp con servidor UUID ----------

const GMAIL = ['apply_sensitive_message_label', 'apply_sensitive_thread_label', 'create_draft', 'create_label', 'delete_draft', 'delete_label', 'download_gmail_attachment', 'forward', 'get_draft', 'get_message', 'get_thread', 'label_message', 'label_thread', 'list_drafts', 'list_labels', 'mark_message_spam', 'mark_thread_spam', 'reply', 'search_threads', 'send_message', 'trash_message', 'trash_thread', 'unlabel_message', 'unlabel_thread', 'unmark_message_spam', 'unmark_thread_spam', 'untrash_message', 'untrash_thread', 'update_draft', 'update_label', 'update_message_labels'];
const CALENDAR = ['create_event', 'delete_event', 'get_event', 'list_calendars', 'list_events', 'respond_to_event', 'search_events', 'suggest_time', 'update_event'];
const DRIVE = ['copy_file', 'create_file', 'download_file_content', 'get_file_metadata', 'get_file_permissions', 'get_shared_drive_metadata', 'list_file_revisions', 'list_recent_files', 'list_shared_drives', 'read_file_content', 'request_access', 'search_files', 'share_file', 'trash_file', 'update_file'];
const mcp = (nombre, entrada = {}) => clasificarLlamada({ nombre, entrada }, { detalle: false });

test('uuid: cada herramienta de la lista cerrada de Gmail, Calendar y Drive es google_mcp con solo el nombre de la herramienta', () => {
  assert.equal(GMAIL.length + CALENDAR.length + DRIVE.length, 55);
  for (const t of [...GMAIL, ...CALENDAR, ...DRIVE]) {
    const r = mcp(`mcp__${UUID}__${t}`);
    assert.deepEqual([r?.para, r?.herramienta, r?.objetivo], ['google_mcp', t, null], t);
  }
});

test('uuid: el objetivo sigue la regla de forma de MCP (id corto o destinatario) y el UUID no sale', () => {
  const r = mcp(`mcp__${UUID}__get_file_metadata`, { fileId: 'abc123' });
  assert.equal(r.objetivo, 'abc123');
  assert.equal(JSON.stringify(r).includes(UUID), false);
  assert.equal(mcp(`mcp__${UUID}__send_message`, { to: ['persona@example.invalid'] }).objetivo, 'persona@example.invalid');
  assert.equal(mcp(`mcp__${UUID}__get_file_metadata`, { fileId: 'no vale: tiene espacios y signos !' }).objetivo, null);
});

test('uuid (negativos): otra herramienta, mayusculas o forma distinta de UUID no son integracion', () => {
  for (const t of ['batch', 'query', 'export', 'execute', 'search', 'drive_foo', 'gmail_algo', 'list_recent_files_x', 'LIST_RECENT_FILES', '']) {
    assert.equal(mcp(`mcp__${UUID}__${t}`), null, t);
  }
  assert.equal(mcp(`mcp__${UUID.toUpperCase()}__list_recent_files`), null, 'UUID en mayusculas');
  assert.equal(mcp('mcp__12345678-1234-4123-8123-123456789ABC__list_recent_files'), null, 'UUID con una mayuscula');
  assert.equal(mcp(`mcp__${UUID.slice(1)}__list_recent_files`), null, 'UUID corto');
  assert.equal(mcp(`mcp__x${UUID}__list_recent_files`), null);
  assert.equal(mcp(`mcp__${UUID}-x__list_recent_files`), null);
  assert.equal(mcp(`mcp__${UUID}`), null);
});

test('uuid: un servidor que no es UUID sigue rigiendose por nodoDeMcp, por nombre (lo que hace HOY)', () => {
  assert.equal(mcp('mcp__claude_ai_Gmail__send_message')?.para, 'google_mcp');
  assert.equal(mcp('mcp__claude_ai_Google_Drive__read_file_content')?.para, 'google_mcp');
  assert.equal(mcp('mcp__claude_ai_Google_Calendar__list_events')?.para, 'google_mcp');
  assert.equal(mcp('mcp__telegram__send')?.para, 'telegram');
  // Fijado, sin cambiarlo: el nombre `google` solo no contiene gmail, drive ni calendar, asi que HOY no cuenta.
  assert.equal(mcp('mcp__google__list_recent_files'), null);
});

test('uuid: la accion de una llamada MCP con UUID no lleva el UUID, sea o no integracion', () => {
  for (const t of ['list_recent_files', 'batch', 'drive_foo']) {
    const a = accionDeLlamada({ nombre: `mcp__${UUID}__${t}`, entrada: {} });
    assert.equal(typeof a, 'string');
    assert.equal(a.includes(UUID), false, `${t}: ${a}`);
    assert.equal(a.includes(t), true, `${t}: ${a}`);
  }
});
