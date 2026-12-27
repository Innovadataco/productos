/** Líneas de transcripción inventadas (formato JSONL de las sesiones), solo para las pruebas. */

const base = (id, ms, tipo) => ({ type: tipo, sessionId: id, timestamp: new Date(ms).toISOString() });

/** @param {string} id @param {number} ms @param {Array<object>} bloques */
export const asistente = (id, ms, bloques) => JSON.stringify({
  ...base(id, ms, 'assistant'), message: { role: 'assistant', content: bloques },
});

export const texto = (t) => ({ type: 'text', text: t });
export const herramienta = (name, input, id = 'toolu_inventado') => ({ type: 'tool_use', id, name, input });
export const enviar = (to, message) => herramienta('SendMessage', { to, message, summary: 'resumen inventado' });

/** Mensaje de usuario con contenido de texto (cadena). */
export const usuario = (id, ms, contenido) => JSON.stringify({
  ...base(id, ms, 'user'), message: { role: 'user', content: contenido },
});

/** Mensaje entrante de otra sesión, con la etiqueta cross-session-message. */
export const entrante = (id, ms, cuerpo, de = 'Líder de Fábrica') => usuario(
  id, ms, `<cross-session-message from-name="${de}" from="inventado">${cuerpo}</cross-session-message>`,
);

/** Mensaje entrante con atributos a la medida: `{from, 'from-session', 'from-name'}`; los que falten no se escriben. */
export const entranteCon = (id, ms, cuerpo, atributos) => usuario(
  id, ms, `<cross-session-message ${Object.entries(atributos).map(([k, v]) => `${k}="${v}"`).join(' ')}>${cuerpo}</cross-session-message>`,
);

/** Mensaje de usuario de una corrida de tarea programada (nombre inventado): empieza con la etiqueta `<scheduled-task`. */
export const tareaProgramada = (id, ms, nombre) => usuario(id, ms, `<scheduled-task name="${nombre}" file="/ruta/inventada/tarea.md">\nHaz algo inventado.\n</scheduled-task>`);

/** Linea de nombre de la sesion, sin actividad. */
export const conNombre = (id, nombre) => JSON.stringify({ type: 'custom-title', customTitle: nombre, sessionId: id });
