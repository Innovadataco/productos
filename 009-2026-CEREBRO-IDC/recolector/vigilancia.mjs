/**
 * Vigilancia del residente: `fs.watch` (recursivo donde hace falta) que traduce cada cambio en el disco a
 * «esta fuente esta sucia» (`memoria.marcarSucia`) y «corre» (`bucle.disparar`). `observar` es INYECTABLE
 * (las pruebas no usan FSEvents). Se vigilan BANDEJA (por su carpeta), ODIN con su `.git` (sin `objects/`),
 * `sesiones.log`, las transcripciones (`*.jsonl`, recursivo) y el vigia. `commits` y `despliegues` NO se
 * vigilan: quedan en el latido. Los eventos que vienen de la carpeta de estado o de la de entrega se
 * ignoran (la propia corrida los produce).
 *
 * Un `fs.watch` que lanza (o que da error despues) deja esa fuente «sin vigilancia» con la linea fija
 * `aviso: vigilancia no disponible (FUENTE)` (una vez por racha), y se reintenta en cada latido
 * (`reintentar`). Nunca lleva la ruta ni el texto del error. `detener` cierra todos los vigilantes.
 */
import fs from 'node:fs';
import path from 'node:path';

/** @param {string} fuente nombre de la lista cerrada de fuentes @returns {string} la linea fija */
export const avisoSinVigilancia = (fuente) => `aviso: vigilancia no disponible (${fuente})`;

const GIT = '.git';
const OBJETOS = 'objects';
const TRANSCRIPCION = '.jsonl';

/** Fuentes que marca un evento de ODIN: dentro de `.git` tambien el historial; `.git/objects` no cuenta. */
function fuentesDeOdin(rel) {
  if (rel === null) return ['odin', 'historial'];
  const [primero, segundo] = rel.split(path.sep);
  if (primero !== GIT) return ['odin'];
  return segundo === OBJETOS ? [] : ['odin', 'historial'];
}

const soloNombre = (nombre, fuente) => (rel) => (rel === null || rel === nombre ? [fuente] : []);

/**
 * El TABLERO opcional (`--tablero`): solo hace falta vigilar su carpeta si no cuelga de ODIN, que ya se vigila entero.
 * Se relee en cada corrida (no tiene memoria): un cambio solo dispara la corrida.
 */
function vigilanciaTablero(config) {
  if (typeof config.tablero !== 'string' || config.tablero.startsWith(`${config.odin}${path.sep}`)) return [];
  return [{ id: 'tablero', ruta: path.dirname(config.tablero), recursivo: false, fuentes: soloNombre(path.basename(config.tablero), 'tablero'), aviso: 'tablero' }];
}

/** @returns {Array<{id: string, ruta: string, recursivo: boolean, fuentes: (rel: string|null) => string[], aviso: string}>} */
function vigilanciasDe(config) {
  return [
    { id: 'bandeja', ruta: path.dirname(config.bandeja), recursivo: false, fuentes: soloNombre(path.basename(config.bandeja), 'bandeja'), aviso: 'bandeja' },
    { id: 'odin', ruta: config.odin, recursivo: true, fuentes: fuentesDeOdin, aviso: 'odin' },
    { id: 'sesiones-log', ruta: path.dirname(config.sesionesLog), recursivo: false, fuentes: soloNombre(path.basename(config.sesionesLog), 'sesiones'), aviso: 'sesiones' },
    { id: 'proyectos', ruta: config.proyectos, recursivo: true, fuentes: (rel) => (rel === null || rel.endsWith(TRANSCRIPCION) ? ['sesiones'] : []), aviso: 'sesiones' },
    { id: 'vigia', ruta: config.vigia, recursivo: false, fuentes: () => ['vigia'], aviso: 'vigia' },
    ...vigilanciaTablero(config),
  ];
}

const intentar = (fn) => { try { fn(); } catch { /* un evento nunca tumba al residente */ } };

/**
 * @param {{
 *   config: Record<string, string>,
 *   memoria: {marcarSucia: (nombre: string) => unknown},
 *   bucle: {disparar: () => void},
 *   observar?: (ruta: string, opciones: {recursive: boolean}, escuchar: (tipo: string, nombre: unknown) => void) => {close: () => void, on?: Function},
 *   avisar?: (linea: string) => void
 * }} datos
 */
export function crearVigilancia({ config, memoria, bucle, observar = fs.watch, avisar = () => {} }) {
  const entradas = vigilanciasDe(config).map((spec) => ({ spec, vigilante: null, avisado: false }));
  const fuera = [config.estado, config.entrega];
  const vida = { iniciada: false, detenida: false };

  const ignorado = (absoluta) => fuera.some((f) => absoluta === f || absoluta.startsWith(`${f}${path.sep}`));

  function marcar(fuentes) {
    for (const fuente of fuentes) intentar(() => memoria.marcarSucia(fuente));
    if (fuentes.length > 0) intentar(() => bucle.disparar());
  }

  function alEvento({ spec }, nombre) {
    if (vida.detenida) return;
    const rel = typeof nombre === 'string' ? nombre : null;
    if (rel !== null && ignorado(path.join(spec.ruta, rel))) return;
    intentar(() => marcar(spec.fuentes(rel)));
  }

  function avisarUna(entrada) {
    if (entrada.avisado) return;
    entrada.avisado = true;
    intentar(() => avisar(avisoSinVigilancia(entrada.spec.aviso)));
  }

  function cerrar(entrada) {
    const { vigilante } = entrada;
    entrada.vigilante = null;
    if (vigilante !== null) intentar(() => vigilante.close());
  }

  /** Un error del vigilante: se cierra, queda sin vigilancia y, como no se sabe que se perdio, se relee lo suyo. */
  function alFallar(entrada) {
    if (vida.detenida || entrada.vigilante === null) return;
    cerrar(entrada);
    avisarUna(entrada);
    marcar(entrada.spec.fuentes(null));
  }

  function abrir(entrada) {
    const { spec } = entrada;
    try {
      const vigilante = observar(spec.ruta, { recursive: spec.recursivo }, (_tipo, nombre) => alEvento(entrada, nombre));
      vigilante.on?.('error', () => alFallar(entrada));
      entrada.vigilante = vigilante;
      entrada.avisado = false;
    } catch {
      entrada.vigilante = null;
      avisarUna(entrada);
    }
  }

  return Object.freeze({
    iniciar() {
      if (vida.iniciada || vida.detenida) return;
      vida.iniciada = true;
      entradas.forEach(abrir);
    },
    /** En cada latido: abre de nuevo las que estan sin vigilancia. */
    reintentar() {
      if (!vida.iniciada || vida.detenida) return;
      for (const entrada of entradas) if (entrada.vigilante === null) abrir(entrada);
    },
    detener() {
      vida.detenida = true;
      entradas.forEach(cerrar);
    },
    estado: () => Object.freeze({
      activas: entradas.filter((e) => e.vigilante !== null).map((e) => e.spec.id),
      sinVigilancia: entradas.filter((e) => e.vigilante === null).map((e) => e.spec.id),
    }),
  });
}
