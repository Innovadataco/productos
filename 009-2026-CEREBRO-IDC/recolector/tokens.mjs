/**
 * El contador de tokens del residente: une el agregado del mes (`tokens-agregado.mjs`) y el lector por trozos
 * (`tokens-lector.mjs`), y da a `monitor.json` el campo `tokens` (contrato `monitor-3`).
 * - Sin persistencia: el agregado vive solo en memoria y se recalcula al arrancar leyendo el mes en curso, en segundo plano y por
 *   trozos, sin frenar las corridas. Mientras la primera pasada no termina, `tokens` es `{fuente, calculando: true}` y nada mas:
 *   la pagina dice «calculando…» y nunca ceros. Al terminar, cada lectura solo sigue lo nuevo.
 * - `null` («sin dato») si no hay carpeta de transcripciones configurada o no se puede listar: nunca 0 en su lugar.
 * - Al cambiar el mes de Bogota se empieza de cero otra vez (otro agregado, otro lector, otra pasada).
 * Nada de lo leido sale de aqui salvo las sumas; el contador no escribe en disco.
 */
import { crearAgregado } from './tokens-agregado.mjs';
import { crearLector } from './tokens-lector.mjs';
import { paredBogota } from './tiempo.mjs';
import { congelar } from './resultado.mjs';

/** La forma de `tokens` mientras corre la primera pasada del mes. */
export const TOKENS_CALCULANDO = congelar({ fuente: 'claude-code-mac', calculando: true });

const PRESUPUESTO_PASADA_BYTES = 32 * 1024 * 1024;
const PRESUPUESTO_SEGUIMIENTO_BYTES = 64 * 1024 * 1024;
const AVISO_TOKENS = 'aviso: tokens no disponibles';

/** Cede el turno al resto del proceso entre dos trozos de la primera pasada. */
const cederTurno = () => new Promise((resolver) => { setImmediate(resolver); });

/**
 * @param {{proyectos?: string|null, reloj?: () => number, pausar?: () => Promise<void>, registrar?: (linea: string) => void}} datos
 *   `proyectos`: la carpeta de transcripciones (`--proyectos`); `reloj`: la hora de la primera pasada; `pausar`: lo que se espera entre trozos
 */
export function crearContadorTokens({ proyectos = null, reloj = Date.now, pausar = cederTurno, registrar = () => {} } = {}) {
  const e = { sinLeer: 0, agregado: null, lector: null, terminado: false, listado: true, pasada: null, activa: false, detenido: false, cola: Promise.resolve() };

  const reiniciar = (ahoraMs) => {
    const { anio, mes } = paredBogota(ahoraMs);
    e.agregado = crearAgregado({ anio, mes });
    e.lector = crearLector({ proyectos, agregado: e.agregado });
    e.terminado = false;
    e.listado = true;
    e.pasada = null;
    e.activa = false;
    e.sinLeer = 0;
  };

  /** Un paso del lector, uno a la vez (la pasada de fondo y el seguimiento no se pisan). */
  const paso = (presupuestoBytes) => {
    const { lector } = e;
    const hecho = e.cola.then(() => lector.avanzar({ ahoraMs: reloj(), presupuestoBytes }));
    e.cola = hecho.catch(() => {});
    return hecho;
  };

  /** La primera pasada del mes, en segundo plano: trozo a trozo, cediendo el turno entre uno y otro. */
  async function pasadaInicial(lector) {
    try {
      for (;;) {
        await pausar();
        if (e.detenido || e.lector !== lector) return;
        const r = await paso(PRESUPUESTO_PASADA_BYTES);
        if (e.lector !== lector) return;
        e.listado = r.listado;
        if (!r.listado || r.sinLeer > 0) registrar(AVISO_TOKENS);
        if (r.terminado || !r.listado) { e.terminado = r.terminado; return; }
      }
    } catch {
      e.listado = false;
      registrar(AVISO_TOKENS);
    } finally {
      if (e.lector === lector) e.activa = false;
    }
  }

  /** Arranca la pasada si no hay una corriendo; una que fallo (carpeta ilegible) se reintenta en la lectura siguiente. */
  const iniciar = () => {
    if (!e.activa && !e.terminado && !e.detenido && typeof proyectos === 'string') {
      e.activa = true;
      e.pasada = pasadaInicial(e.lector);
    }
    return e.pasada ?? Promise.resolve();
  };

  return {
    /** La promesa de la primera pasada (para las pruebas y para esperarla al arrancar). */
    esperarPrimeraPasada: async () => {
      if (typeof proyectos !== 'string') return;
      if (e.agregado === null) reiniciar(reloj());
      await iniciar();
    },
    /**
     * El campo `tokens` para la corrida de `ahoraMs`.
     * @returns {Promise<object|null>} `null` sin dato; `TOKENS_CALCULANDO` mientras corre la primera pasada; si no, las cifras
     */
    async leer(ahoraMs) {
      if (typeof proyectos !== 'string') return null;
      const p = paredBogota(ahoraMs);
      if (e.agregado === null || e.agregado.anio !== p.anio || e.agregado.mes !== p.mes) reiniciar(ahoraMs);
      iniciar();
      if (!e.terminado) return e.listado ? TOKENS_CALCULANDO : null;
      try {
        const r = await paso(PRESUPUESTO_SEGUIMIENTO_BYTES);
        if (r.sinLeer > 0 || !r.listado) registrar(AVISO_TOKENS);
        if (!r.listado) return null;
        e.sinLeer = r.sinLeer;
      } catch {
        registrar(AVISO_TOKENS);
        return null;
      }
      return e.agregado.instantanea(ahoraMs, { sinLeer: e.sinLeer });
    },
    /** Termina la pasada de fondo (al cerrar el residente). */
    detener() { e.detenido = true; },
  };
}
