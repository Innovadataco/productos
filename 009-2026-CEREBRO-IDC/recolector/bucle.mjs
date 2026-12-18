/**
 * Planificador del residente: PURO, con el reloj y los temporizadores inyectados (ningun timer real aqui).
 * Decide CUANDO corre `recolectar` y si la foto se escribe; no sabe de archivos ni de la vigilancia.
 *
 * Reglas:
 * - Una corrida a la vez. Lo que llega durante una corrida deja UNA pendiente (no una por evento).
 * - Antirrebote: el primer cambio agenda la corrida `ANTIRREBOTE_MS` despues; los que llegan con la
 *   corrida ya agendada no la mueven (una rafaga es una corrida y no hay hambruna).
 * - `INTERVALO_MINIMO_MS` entre el FIN de una corrida y el INICIO de la siguiente.
 * - Latido: `LATIDO_FOTO_MS` despues de la ultima entrega corre sola, marca todas las fuentes sucias
 *   (`marcarSucias()`) y fuerza la escritura. Tras una corrida fallida el latido cuenta desde su fin.
 * - El reloj de pared puede retroceder: `ahora < entregaMs` cuenta como latido vencido y el latido se agenda
 *   a `LATIDO_FOTO_MS` como mucho. Un timer que dispara `TOLERANCIA_LATIDO_MS` antes tambien cuenta como vencido.
 * - Entregar o no: la huella de la foto sin `generada` (`contenido.mjs`); igual y sin latido, no escribe.
 * - Fuente ausente o ilegible no tumba: avisa `aviso: foto no entregada · paso N · CODIGO` (tabla
 *   `DESTINO` de `config.mjs`), solo si cambia el aviso o ya pasaron `AVISO_REPETIR_MS`. Nunca un valor.
 */
import { huellaDeFoto } from './contenido.mjs';
import { DESTINO } from './config.mjs';
import { ANTIRREBOTE_MS, INTERVALO_MINIMO_MS, LATIDO_FOTO_MS, AVISO_REPETIR_MS, TOLERANCIA_LATIDO_MS } from './constantes.mjs';
import { ok } from './resultado.mjs';

/** Lo desconocido (o una excepcion) es `paso 0 · CAIDA`, como en `config.mjs`. */
const DESTINO_DESCONOCIDO = Object.freeze({ paso: 0, codigo: 'CAIDA' });

/** @param {unknown} r resultado de `recolectar` @returns {string} la linea fija, sin ningun valor */
function lineaDeAviso(r) {
  const salida = r !== null && typeof r === 'object' ? r.salida : undefined;
  const { paso, codigo } = Number.isInteger(salida) && Object.hasOwn(DESTINO, salida) ? DESTINO[salida] : DESTINO_DESCONOCIDO;
  return `aviso: foto no entregada · paso ${paso} · ${codigo}`;
}

/**
 * Escritura por contenido: envuelve la entrega real. Devuelve `entregar(bytes)` y `estado()`.
 * Omitida (contenido igual y sin latido) devuelve `{ok:true, valor:false}`; escrita, lo que devuelva la real.
 */
export function crearEntregaPorContenido({ entregar, reloj }) {
  let huella = null;
  let entregaMs = null;
  let escribio = false;
  return {
    comenzarCorrida() { escribio = false; },
    huboEscritura: () => escribio,
    ultimaEntregaMs: () => entregaMs,
    async entregar(bytes) {
      const ahora = reloj();
      const h = huellaDeFoto(bytes);
      const igual = h.ok && h.valor === huella;
      // Vencida: nunca entregada, el reloj de pared retrocedio, o paso el latido (con la tolerancia de un timer adelantado).
      const vencida = entregaMs === null || ahora < entregaMs || ahora - entregaMs >= LATIDO_FOTO_MS - TOLERANCIA_LATIDO_MS;
      if (igual && !vencida) return ok(false);
      const r = await entregar(bytes);
      if (r?.ok === true) {
        huella = h.ok ? h.valor : null;
        entregaMs = ahora;
        escribio = true;
      }
      return r;
    },
  };
}

/**
 * @typedef {Object} DependenciasBucle
 * @property {(corrida: {ahoraMs: number, entregar: (bytes: Buffer) => Promise<object>, escribio: () => boolean}) => Promise<object>} recolectar
 *   UNA corrida completa. Debe pasar `entregar` a las `deps` de `recolectar` y puede preguntar `escribio()` (la foto de
 *   esta corrida si se escribio) para persistir `sesiones.json`. Devuelve el resultado de `recolectar`.
 * @property {(bytes: Buffer) => Promise<object>} entregar la entrega real (`entrega.mjs`)
 * @property {() => number} reloj milisegundos (epoch)
 * @property {(fn: () => void, ms: number) => (() => void)} programar agenda `fn` y devuelve la funcion que lo cancela
 * @property {(linea: string) => void} avisar recibe la linea fija completa (el residente la escribe en stderr)
 * @property {() => void} marcarSucias en el latido: marcar TODAS las fuentes sucias (`memoria.marcarTodas()`)
 */

/**
 * @param {DependenciasBucle} deps
 * @returns {Readonly<{
 *   iniciar: () => void, disparar: () => void, detener: () => Promise<void>,
 *   estado: () => Readonly<{enCurso: boolean, pendiente: boolean, corridas: number, ultimaEntregaMs: number|null, detenido: boolean}>
 * }>}
 */
export function crearBucle({ recolectar, entregar, reloj, programar, avisar, marcarSucias }) {
  const entrega = crearEntregaPorContenido({ entregar, reloj });
  const timers = { corrida: null, latido: null };
  const vida = { iniciado: false, detenido: false, enCurso: false, pendiente: false, corridas: 0 };
  const fin = { ms: null, ok: true };
  const aviso = { linea: null, ms: 0 };
  let vuelo = Promise.resolve();

  const cancelar = (nombre) => { timers[nombre]?.(); timers[nombre] = null; };

  function avisarFalla(r) {
    const linea = lineaDeAviso(r);
    const ahora = reloj();
    if (linea === aviso.linea && ahora - aviso.ms < AVISO_REPETIR_MS) return;
    aviso.linea = linea;
    aviso.ms = ahora;
    try {
      avisar(linea);
    } catch {
      // un aviso que falla no tumba el bucle
    }
  }

  async function ejecutar(latido) {
    if (latido) {
      try {
        marcarSucias();
      } catch {
        // marcar sucias no puede tumbar la corrida: se relee lo que toque
      }
    }
    entrega.comenzarCorrida();
    let r;
    try {
      r = await recolectar({ ahoraMs: reloj(), entregar: (b) => entrega.entregar(b), escribio: entrega.huboEscritura });
    } catch {
      r = null;
    }
    fin.ms = reloj();
    fin.ok = r?.ok === true;
    vida.corridas += 1;
    if (fin.ok) {
      aviso.linea = null;
    } else {
      avisarFalla(r);
    }
  }

  const espera = () => Math.max(ANTIRREBOTE_MS, fin.ms === null ? 0 : fin.ms + INTERVALO_MINIMO_MS - reloj());

  function agendar(ms, latido) {
    const nombre = latido ? 'latido' : 'corrida';
    cancelar(nombre);
    timers[nombre] = programar(() => { timers[nombre] = null; correr(latido); }, ms);
  }

  /** Latido: `LATIDO_FOTO_MS` despues de la ultima entrega (o del fin de la corrida si esta fallo). */
  function armarLatido() {
    const base = fin.ok ? (entrega.ultimaEntregaMs() ?? fin.ms) : fin.ms;
    const ahora = reloj();
    // Con el reloj de pared hacia atras la cuenta se dispara: el latido nunca se agenda mas alla de LATIDO_FOTO_MS.
    agendar(Math.min(LATIDO_FOTO_MS, Math.max(0, base + LATIDO_FOTO_MS - ahora, fin.ms + INTERVALO_MINIMO_MS - ahora)), true);
  }

  function correr(latido) {
    if (vida.enCurso || vida.detenido) return;
    cancelar('corrida');
    cancelar('latido');
    vida.enCurso = true;
    vida.pendiente = false;
    vuelo = ejecutar(latido).then(() => {
      vida.enCurso = false;
      if (vida.detenido) return;
      if (vida.pendiente) agendar(espera(), false);
      armarLatido();
    });
  }

  return Object.freeze({
    iniciar() {
      if (vida.iniciado || vida.detenido) return;
      vida.iniciado = true;
      agendar(0, false);
    },
    disparar() {
      if (!vida.iniciado || vida.detenido) return;
      if (vida.enCurso) {
        vida.pendiente = true;
        return;
      }
      if (timers.corrida === null) agendar(espera(), false);
    },
    detener() {
      vida.detenido = true;
      cancelar('corrida');
      cancelar('latido');
      return vuelo;
    },
    estado: () => Object.freeze({
      enCurso: vida.enCurso, pendiente: vida.pendiente, corridas: vida.corridas,
      ultimaEntregaMs: entrega.ultimaEntregaMs(), detenido: vida.detenido,
    }),
  });
}
