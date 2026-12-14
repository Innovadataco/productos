/**
 * Escenario completo con fuentes inventadas, todo dentro de un temporal: repos
 * de ODIN, codigo y gestion; BANDEJA; `sesiones.log` y transcripciones; estado
 * del vigia; carpetas de estado y de entrega; (sin detectores: salieron del flujo).
 */
import fs from 'node:fs';
import path from 'node:path';
import { crearRepo, confirmar, fijarRefRemoto, revParse } from './repo-git.mjs';
import { MINUTO_MS, HORA_MS, DIA_MS } from '../../../recolector/constantes.mjs';

export const AHORA = Date.parse('2027-01-15T15:00:00Z');
const BASE_BANDEJA = '# BANDEJA\n\n';

/**
 * @param {string} repo
 * @param {Array<{archivos: Record<string, string>, ms: number, mensaje?: string}>} commits
 * @param {{origen: boolean}} opciones
 */
function poblarRepo(repo, commits, { origen, ahora }) {
  confirmar(repo, { archivos: { 'base.txt': 'b' }, mensaje: 'base', ms: ahora - 4 * DIA_MS });
  for (const c of commits) confirmar(repo, { archivos: c.archivos, mensaje: c.mensaje ?? 'cambio', ms: c.ms });
  if (origen) fijarRefRemoto(repo, 'origin/main', revParse(repo, 'HEAD'));
}

/**
 * @param {string} d carpeta temporal del escenario
 * @param {number} [op.ahoraMs] instante del escenario (por omision AHORA); las fechas internas se miden desde ese instante
 * @param {object} [op]
 * @param {Array<{texto: string, ms: number}>} [op.historial] versiones sucesivas de BANDEJA.md
 * @param {Record<string, string>} [op.vigia] contenido de PI, BI, piweb, Inversiones
 * @param {string[]} [op.sesionesLog]
 * @param {Array<{id: string, lineas: string[], edadMin?: number}>} [op.transcripciones]
 * @param {Array<{archivos: Record<string, string>, ms: number, mensaje?: string}>} [op.commitsCodigo]
 * @param {Array<{archivos: Record<string, string>, ms: number, mensaje?: string}>} [op.commitsGestion]
 * @param {Array<{archivos: Record<string, string>, ms: number, mensaje?: string}>} [op.commitsOdin]
 * @param {string[]} [op.despliegues] nombres (12 hex) de las carpetas de despliegue que se crean en `ejecutables`
 * @param {string|null} [op.shaProduccion] sha12 que el plist inventado de la web pone en ProgramArguments
 */
export async function montarEscenario(d, op = {}) {
  const ahora = op.ahoraMs ?? AHORA;
  const ruta = (...p) => path.join(d, ...p);
  const odin = crearRepo(ruta('odin'));
  confirmar(odin, { archivos: { 'BANDEJA.md': BASE_BANDEJA }, mensaje: 'base', ms: ahora - 30 * HORA_MS });
  for (const h of op.historial ?? []) confirmar(odin, { archivos: { 'BANDEJA.md': h.texto }, mensaje: 'bandeja', ms: h.ms });
  for (const c of op.commitsOdin ?? []) confirmar(odin, { archivos: c.archivos, mensaje: c.mensaje ?? 'auto-sync', ms: c.ms });
  fijarRefRemoto(odin, 'origin/main', revParse(odin, 'HEAD'));
  const codigo = crearRepo(ruta('codigo'));
  poblarRepo(codigo, op.commitsCodigo ?? [], { origen: true, ahora });
  const gestion = crearRepo(ruta('gestion'));
  poblarRepo(gestion, op.commitsGestion ?? [], { origen: true, ahora });

  const sesionesLog = ruta('sesiones.log');
  fs.writeFileSync(sesionesLog, `${(op.sesionesLog ?? []).join('\n')}\n`);
  const proyectos = ruta('proyectos');
  fs.mkdirSync(path.join(proyectos, 'p1'), { recursive: true });
  for (const t of op.transcripciones ?? []) {
    const archivo = path.join(proyectos, 'p1', `${t.id}.jsonl`);
    fs.writeFileSync(archivo, `${t.lineas.join('\n')}\n`);
    const fecha = new Date(ahora - (t.edadMin ?? 1) * MINUTO_MS);
    fs.utimesSync(archivo, fecha, fecha);
  }
  const vigia = ruta('vigia');
  fs.mkdirSync(vigia);
  const valores = { PI: '0\n', BI: '0\n', piweb: '0\n', Inversiones: '0\n', ...op.vigia };
  for (const [n, v] of Object.entries(valores)) fs.writeFileSync(path.join(vigia, n), v);
  fs.writeFileSync(path.join(vigia, 'Pruebas-Inversiones'), 'no se lee\n');

  const estado = ruta('estado');
  fs.mkdirSync(estado, { mode: 0o700 });
  fs.chmodSync(estado, 0o700);
  const entrega = ruta('entrega');
  fs.mkdirSync(entrega, { mode: 0o750 });
  const ejecutables = ruta('ejecutables');
  fs.mkdirSync(ejecutables);
  for (const nombre of op.despliegues ?? []) fs.mkdirSync(path.join(ejecutables, nombre));
  const plistWeb = ruta('web.plist');
  const destino = op.shaProduccion ? `/inventado/ejecutable/${op.shaProduccion}/servidor.mjs` : '/inventado/servidor.mjs';
  fs.writeFileSync(plistWeb, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>com.inventado.web</string><key>ProgramArguments</key><array><string>/usr/bin/node</string><string>${destino}</string></array></dict></plist>\n`);
  const config = {
    odin, bandeja: path.join(odin, 'BANDEJA.md'), sesionesLog, proyectos, vigia, repoCodigo: codigo,
    repoGestion: gestion, estado, entrega, ejecutables, plistWeb,
  };
  return { config, rutas: { odin, codigo, gestion, sesionesLog, proyectos, vigia, estado, entrega, ejecutables, plistWeb }, ahoraMs: ahora };
}

/** @param {string} dir @returns {string[]} */
export const listar = (dir) => fs.readdirSync(dir).sort();
