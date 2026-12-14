/** Líneas de transcripción inventadas (formato JSONL de las sesiones), solo para las pruebas. */

const base = (id, ms, tipo) => ({ type: tipo, sessionId: id, timestamp: new Date(ms).toISOString() });

/** @param {string} id @param {number} ms @param {Array<object>} bloques */
export const asistente = (id, ms, bloques) => JSON.stringify({
  ...base(id, ms, 'assistant'), message: { role: 'assistant', content: bloques },
});

export const texto = (t) => ({ type: 'text', text: t });
export const herramienta = (name, input) => ({ type: 'tool_use', id: 'toolu_inventado', name, input });
export const enviar = (to, message) => herramienta('SendMessage', { to, message, summary: 'resumen inventado' });

/** Mensaje de usuario con contenido de texto (cadena). */
export const usuario = (id, ms, contenido) => JSON.stringify({
  ...base(id, ms, 'user'), message: { role: 'user', content: contenido },
});

/** Mensaje entrante de otra sesión, con la etiqueta cross-session-message. */
export const entrante = (id, ms, cuerpo, de = 'Líder de Fábrica') => usuario(
  id, ms, `<cross-session-message from-name="${de}" from="inventado">${cuerpo}</cross-session-message>`,
);
