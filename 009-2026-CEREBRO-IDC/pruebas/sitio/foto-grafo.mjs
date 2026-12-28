// @ts-check
/**
 * Foto ficticia del grafo (datos inventados, textos largos y todos los tipos de evento) para las pruebas y las
 * capturas. Aparte de las fotos ficticias del esquema: esas no se tocan.
 * Reloj de las pruebas: 17-12-2026 10:22 en Bogotá; la foto se generó a las 10:20.
 */

export const GENERADA = '2026-12-17T10:20-05:00';
/** 17-12-2026 10:22:00 en Bogotá (UTC-5). */
export const AHORA_MS = Date.UTC(2026, 11, 17, 15, 22, 0);

/** @param {Record<string, unknown>} parcial @returns {Record<string, any>} */
export const evento = (parcial) => ({
  hora: '10:00', tipo: 'SESION', de: null, para: null, repo: null, producto: null, cantidad: null,
  texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null, ...parcial,
});

const LARGO = 'una acción de ejemplo con un texto muy largo para probar el recorte de la línea dos de la caja y que el panel muestre todo';
const rol = (estado, hora, texto, deducido = false) => ({ estado, ultima_hora: hora, ultima_texto: texto, rol_deducido: deducido });
const uso = (estado, hora, texto) => ({ estado, ultima_hora: hora, ultima_texto: texto });

/** @returns {Record<string, any>[]} */
function eventosBase() {
  return [
    evento({ hora: '10:20', tipo: 'SESION', de: 'desarrollo_cerebro', texto: `Edit · pinta el grafo del flujo, ${LARGO}` }),
    evento({ hora: '10:19', tipo: 'SESION_MSG', de: 'lider', para: 'fabrica_cerebro', para_nombre: 'Fábrica Cerebro' }),
    evento({ hora: '10:18', tipo: 'INTEGRACION', de: 'desarrollo_inv', para: 'vps', herramienta: 'Bash', objetivo: 'ssh servidor-ficticio', detalle: 'ssh servidor-ficticio uptime' }),
    evento({ hora: '10:17', tipo: 'COMMIT', de: 'desarrollo_cerebro', para: 'github', repo: 'codigo', producto: 'cerebro', cantidad: 2, texto: 'feat: caja de estado de ejemplo con textContent', detalle: 'feat: caja de estado de ejemplo con textContent\nfix: recorte de la línea dos con puntos suspensivos' }),
    evento({ hora: '10:16', tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', texto: 'Marca DECIDE de ejemplo en la BANDEJA', detalle: 'Se agrega la marca a los ítems de ejemplo.\nDos ítems abiertos con la marca.' }),
    evento({ hora: '10:15', tipo: 'INTEGRACION', de: 'lider', para: 'cloudflare', herramienta: 'Bash', objetivo: 'consulta el estado del túnel ficticio' }),
    evento({ hora: '10:14', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github' }),
    evento({ hora: '10:12', tipo: 'DESPLIEGUE', repo: 'cerebro', producto: 'cerebro', texto: '4c1d7a90b2e3 · EN PRODUCCIÓN' }),
    evento({ hora: '10:10', tipo: 'CIERRE', de: 'ceo_idc', para: 'lider', texto: 'Título del ítem cerrado de ejemplo' }),
    evento({ hora: '10:05', tipo: 'SESION_MSG', de: 'desarrollo_pi', para: 'fabrica_cerebro', para_nombre: 'Fábrica Cerebro' }),
    evento({ hora: '09:40', tipo: 'RECUPERA', para: 'produccion', producto: 'bi' }),
  ];
}

/** Eventos de relleno, todos distintos, para pasar de 20 filas. @param {number} n */
export function relleno(n) {
  return Array.from({ length: n }, (_, i) => evento({
    hora: `09:${String(39 - i).padStart(2, '0')}`, tipo: 'SESION', de: 'lider', texto: `Relleno de ejemplo número ${i + 1}`,
  }));
}

/**
 * La foto, con cambios opcionales aplicados sobre una copia.
 * @param {(foto: Record<string, any>) => void} [cambio]
 * @returns {Record<string, any>}
 */
export function fotoGrafo(cambio) {
  const foto = {
    esquema: 'cerebro-2',
    generada: GENERADA,
    cabecera: { estado_general: 'NOMINAL', bandeja_abiertos: 4, odin_sincronizado: true, odin_pendientes: '0', odin_ultima_sync: '10:14' },
    nodos: {
      ceo_idc: rol('ESPERANDO', null, null),
      lider: rol('TRABAJANDO', '10:19', 'SendMessage → Fábrica Cerebro · el grafo vertical con textos largos'),
      fabrica_pi: rol('EN_PAUSA', null, null),
      desarrollo_pi: rol('ESPERANDO', '10:05', 'espera el VB de Cerebro para montar la imagen de prueba ficticia'),
      fabrica_inv: rol('ACTIVO', '09:30', 'Respondió: todo listo para la revisión de ejemplo.', true),
      desarrollo_inv: rol('TRABAJANDO', '10:18', 'Bash · ssh servidor-ficticio'),
      fabrica_cerebro: rol('ACTIVO', '10:02', 'Respondió con «comillas» y <etiquetas> de ejemplo.'),
      desarrollo_cerebro: rol('TRABAJANDO', '10:20', `Edit · pinta el grafo del flujo, ${LARGO}`),
      auditoria: rol('EN_PAUSA', null, null),
      parte_diario: rol('ACTIVO', '07:00', 'Escribió el parte diario de ejemplo.'),
      github: { commits_hoy: 12, estado: 'USADA', ultima_hora: '10:16', ultima_texto: 'gh pr create · PR ficticio 12' },
      google_mcp: uso('SIN_USO', null, null),
      vps: uso('USADA', '10:18', 'ssh · servidor-ficticio'),
      cloudflare: uso('USADA', '10:15', 'Bash · consulta el estado del túnel ficticio'),
      telegram: uso('SIN_USO', null, null),
      produccion: { estado: 'SANO', arriba: 4, total: 4 },
    },
    bandeja: [
      { de: 'lider', para: 'ceo_idc', fecha: '15-12 06:20', titulo: 'Alcance de la fase dos del panel · DECIDE DIRECCION', cuerpo: 'Qué entra en la fase dos y qué queda para después.\nPide una decisión de Dirección.' },
      { de: 'fabrica_inv', para: 'ceo_idc', fecha: '17-12 05:20', titulo: 'Proveedor de respaldos del trimestre · DECIDE PROVEEDOR', cuerpo: 'Hay dos propuestas de ejemplo.' },
      { de: 'ceo_idc', para: 'lider', fecha: '17-12 10:16', titulo: 'Marca DECIDE de ejemplo en la BANDEJA', cuerpo: '' },
      { de: 'lider', para: 'ceo_idc', fecha: '17-12 09:00', titulo: 'Resumen de ejemplo, decide después', cuerpo: '' },
    ],
    eventos: eventosBase(),
  };
  if (cambio !== undefined) cambio(foto);
  return foto;
}

/** Deja en `null` todo el texto de sesión de la foto (lo que viaja desde la privacidad); el sha de un DESPLIEGUE se conserva. @param {Record<string, any>} foto */
export function sinTexto(foto) {
  for (const n of Object.values(foto.nodos)) if ('ultima_texto' in /** @type {object} */ (n)) /** @type {any} */ (n).ultima_texto = null;
  for (const b of foto.bandeja) { b.titulo = null; b.cuerpo = null; }
  for (const e of foto.eventos) { if (e.tipo !== 'DESPLIEGUE') e.texto = null; e.detalle = null; e.objetivo = null; }
}

/** La foto como texto, lista para el servidor de pruebas (con el validador real): sin texto de sesión, como viaja de verdad. @param {(foto: Record<string, any>) => void} [cambio] */
export const fotoGrafoTexto = (cambio) => JSON.stringify(fotoGrafo((f) => { cambio?.(f); sinTexto(f); herramientasValidas(f); }));

/** Herramienta que el validador real admite para cada integración (la foto de arriba usa «Bash» para el unitario). @param {Record<string, any>} foto */
function herramientasValidas(foto) {
  const POR_DESTINO = { vps: 'ssh', cloudflare: 'wrangler', github: 'gh pr', google_mcp: 'mcp__google', telegram: 'curl' };
  for (const e of foto.eventos) if (e.tipo === 'INTEGRACION' && e.herramienta === 'Bash') e.herramienta = /** @type {Record<string, string>} */ (POR_DESTINO)[e.para] ?? e.herramienta;
}
