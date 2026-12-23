/**
 * El contador de tokens del residente: une el agregado del mes (`tokens-agregado.mjs`) y el lector por trozos
 * (`tokens-lector.mjs`), y da a `monitor.json` el campo `tokens` (contrato `monitor-4`).
 * - Sin persistencia: el agregado vive solo en memoria y se recalcula al arrancar leyendo el mes en curso, en segundo plano y por
 *   trozos, sin frenar las corridas. Mientras la primera pasada no termina, `tokens` es `{fuente, calculando: true}` y nada mas:
 *   la pagina dice «calculando…» y nunca ceros. Al terminar, cada lectura solo sigue lo nuevo.
 * - `null` («sin dato») si no hay carpeta de transcripciones configurada o no se puede listar: nunca 0 en su lugar.
 * - Al cambiar el mes de Bogota se empieza de cero otra vez (otro agregado, otro lector, otra pasada).
 * - `tokens.por_rol`: cada conversacion se resuelve a un rol (linea ROL de `sesiones.log`, `from-name`, titulo, carpeta; si nada cae, `otras`) con
 *   lo que el residente le pasa a `leer` (`{roles, estado}`) y los indicios que el lector guarda solo en memoria.
 * - Historia por dia (`--historia-tokens`): al terminar una pasada completa (`sin_leer == 0` y sin corte por memoria), agrega los dias CERRADOS
 *   del mes desde `completo_desde` (con la historia vacia no agrega nada: `completo_desde` lo fija la reconstruccion) y, al cambiar de mes,
 *   el ultimo dia del anterior. Es lo unico que este contador escribe, y solo ahi (`historia-tokens.mjs`).
 * Nada de lo leido sale de aqui salvo las sumas.
 */
import { crearAgregado } from './tokens-agregado.mjs';
import { crearLector } from './tokens-lector.mjs';
import { paredBogota, instanteBogota } from './tiempo.mjs';
import { deducirRol } from './roles.mjs';
import { ROLES } from './constantes.mjs';
import { leerHistoria, agregarDias } from './historia-tokens.mjs';
import { SIN_HISTORIA, UMBRAL_POR_OMISION } from './tokens-por-rol.mjs';
import { congelar } from './resultado.mjs';

/** La forma de `tokens` mientras corre la primera pasada del mes. */
export const TOKENS_CALCULANDO = congelar({ fuente: 'claude-code-mac', calculando: true });

const PRESUPUESTO_PASADA_BYTES = 32 * 1024 * 1024;
const PRESUPUESTO_SEGUIMIENTO_BYTES = 64 * 1024 * 1024;
const AVISO_TOKENS = 'aviso: tokens no disponibles';
const AVISO_CORTADA = 'aviso: tokens pasada cortada por memoria';
const ROL_SIN_PISTA = 'otras';

/**
 * El rol de cada conversacion: la linea ROL manda; si no, el nombre con que la anuncian, su titulo y su carpeta (`deducirRol`); si nada cae, `otras`.
 * Los datos del residente (`roles`, `estado`) y los indicios del lector viven solo en memoria.
 */
export function crearRolDe({ roles, estado }, indicios) {
  const memo = new Map();
  return (conv) => {
    if (!memo.has(conv)) {
      const delLog = roles?.get?.(conv);
      const sesion = estado?.sesiones?.[conv];
      const nombres = [indicios.nombres.get(conv) ?? estado?.nombres?.[conv], indicios.titulos.get(conv) ?? sesion?.titulo];
      const deducido = ROLES.includes(delLog) ? delLog : deducirRol({ carpeta: indicios.carpetas.get(conv) ?? sesion?.carpeta ?? null, nombres });
      memo.set(conv, deducido ?? ROL_SIN_PISTA);
    }
    return memo.get(conv);
  };
}

/** Los dias CERRADOS del mes de `t` desde `completo_desde` que la historia aun no tiene (hasta `hastaFecha`, sin incluirla si no es el cierre del mes). */
const filasCerradas = (t, historia, hastaFecha) => t.por_rol.dias
  .filter((d) => d.fecha <= hastaFecha && d.fecha.startsWith(t.mes.mes) && d.fecha >= historia.completoDesde && !historia.dias.has(d.fecha))
  .map((d) => ({ fecha: d.fecha, roles: d.roles, origen: 'recolector' }));

const ayerDe = (fecha) => new Date(Date.parse(`${fecha}T00:00:00Z`) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Cede el turno al resto del proceso entre dos trozos de la primera pasada. */
const cederTurno = () => new Promise((resolver) => { setImmediate(resolver); });

/**
 * @param {{proyectos?: string|null, reloj?: () => number, pausar?: () => Promise<void>, registrar?: (linea: string) => void}} datos
 *   `proyectos`: la carpeta de transcripciones (`--proyectos`); `reloj`: la hora de la primera pasada; `pausar`: lo que se espera entre trozos;
 *   `historia`: la ruta de la historia por dia (`--historia-tokens`) o `null`; `umbral`: el N de las alertas (`--alerta-veces`); `rss`: la sonda de memoria (las pruebas)
 */
export function crearContadorTokens({ proyectos = null, reloj = Date.now, pausar = cederTurno, registrar = () => {}, historia = null, umbral = UMBRAL_POR_OMISION, rss } = {}) {
  const e = { sinLeer: 0, agregado: null, lector: null, terminado: false, listado: true, pasada: null, activa: false, detenido: false, cortada: false, previo: null, ultimoContexto: {}, cola: Promise.resolve() };

  const reiniciar = (ahoraMs) => {
    const { anio, mes } = paredBogota(ahoraMs);
    if (e.agregado !== null && e.terminado && !e.cortada && e.sinLeer === 0) e.previo = { agregado: e.agregado, indicios: e.lector.indicios, contexto: e.ultimoContexto };
    e.agregado = crearAgregado({ anio, mes });
    e.lector = crearLector({ proyectos, agregado: e.agregado, ...(rss === undefined ? {} : { rss }) });
    e.cortada = false;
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
        if (r.cortada) { e.cortada = true; registrar(AVISO_CORTADA); }
        else if (!r.listado || r.sinLeer > 0) registrar(AVISO_TOKENS);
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

  /** Las cifras del mes con los roles resueltos y la historia por dia; con la pasada completa, agrega a la historia los dias cerrados. */
  async function cifras(ahoraMs, contexto) {
    const h = await leerHistoria(historia);
    const base = h.ok ? h.valor : SIN_HISTORIA;
    const t = e.agregado.instantanea(ahoraMs, { sinLeer: e.sinLeer, rolDe: crearRolDe(contexto, e.lector.indicios), historia: base, umbral });
    if (t !== null && h.ok && historia !== null && base.completoDesde !== null && !e.cortada && e.sinLeer === 0) await cerrarDias(t, base);
    return t;
  }

  /** Agrega los dias cerrados del mes (y, si acaba de cambiar el mes, el ultimo del anterior). Una falla de escritura no corta los tokens. */
  async function cerrarDias(t, base) {
    const filas = filasCerradas(t, base, ayerDe(t.hoy.fecha));
    const previo = e.previo;
    e.previo = null;
    if (previo !== null) filas.push(...filasDelMesAnterior(previo, base));
    if (filas.length > 0 && !(await agregarDias(historia, filas)).ok) registrar(AVISO_TOKENS);
  }

  /** El ultimo dia del mes anterior, que ya cerro: sale del agregado de ese mes, que sigue en memoria. */
  function filasDelMesAnterior({ agregado, indicios, contexto }, base) {
    const finDeMes = instanteBogota({ anio: agregado.mes === 12 ? agregado.anio + 1 : agregado.anio, mes: agregado.mes === 12 ? 1 : agregado.mes + 1, dia: 1, hora: 0, minuto: 0 }) - 1;
    const t = agregado.instantanea(finDeMes, { rolDe: crearRolDe(contexto, indicios), historia: base, umbral });
    return t === null ? [] : filasCerradas(t, base, t.hoy.fecha);
  }

  return {
    /** La promesa de la primera pasada (para las pruebas y para esperarla al arrancar). */
    esperarPrimeraPasada: async () => {
      if (typeof proyectos !== 'string') return;
      if (e.agregado === null) reiniciar(reloj());
      await iniciar();
    },
    /**
     * El campo `tokens` para la corrida de `ahoraMs`.
     * @param {number} ahoraMs
     * @param {{roles?: Map<string, string>, estado?: object}} [contexto] lo del residente para resolver el rol: lineas ROL y estado de sesiones
     * @returns {Promise<object|null>} `null` sin dato; `TOKENS_CALCULANDO` mientras corre la primera pasada; si no, las cifras
     */
    async leer(ahoraMs, contexto = {}) {
      if (typeof proyectos !== 'string') return null;
      const p = paredBogota(ahoraMs);
      if (e.agregado === null || e.agregado.anio !== p.anio || e.agregado.mes !== p.mes) reiniciar(ahoraMs);
      iniciar();
      if (!e.terminado) return e.listado ? TOKENS_CALCULANDO : null;
      try {
        const r = await paso(PRESUPUESTO_SEGUIMIENTO_BYTES);
        e.cortada = r.cortada === true;
        if (e.cortada) registrar(AVISO_CORTADA);
        else if (r.sinLeer > 0 || !r.listado) registrar(AVISO_TOKENS);
        if (!r.listado) return null;
        e.sinLeer = r.sinLeer;
      } catch {
        registrar(AVISO_TOKENS);
        return null;
      }
      e.ultimoContexto = contexto;
      return cifras(ahoraMs, contexto);
    },
    /** Termina la pasada de fondo (al cerrar el residente). */
    detener() { e.detenido = true; },
  };
}
