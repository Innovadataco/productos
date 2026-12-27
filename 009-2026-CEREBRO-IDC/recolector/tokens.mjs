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
import { leerHistoria, agregarDias } from './historia-tokens.mjs';
import { leerHoras, agregarHoras, podarHoras } from './historia-hora.mjs';
import { claveHora, textoHora } from './tokens-alertas.mjs';
import { crearRolDe, crearEsTarea, filasDeHoras, HORAS_HISTORIA } from './tokens-comun.mjs';
import { SIN_HISTORIA, UMBRAL_POR_OMISION } from './tokens-por-rol.mjs';
import { recuperarHuecos, huecosDeMesesAnteriores } from './recuperar-huecos.mjs';
import { congelar } from './resultado.mjs';

/** La forma de `tokens` mientras corre la primera pasada del mes. */
export const TOKENS_CALCULANDO = congelar({ fuente: 'claude-code-mac', calculando: true });

const PRESUPUESTO_PASADA_BYTES = 32 * 1024 * 1024;
/** Cada cuanto se reintenta una recuperacion de huecos que no pudo leer todo (archivos sin leer o corte por memoria): leer un mes entero es caro. */
const REINTENTO_RECUPERAR_MS = 10 * 60 * 1000;
const PRESUPUESTO_SEGUIMIENTO_BYTES = 64 * 1024 * 1024;
const AVISO_TOKENS = 'aviso: tokens no disponibles';
const AVISO_HISTORIA = 'aviso: tokens historia ilegible';
const AVISO_HISTORIA_HORA = 'aviso: tokens historia por hora ilegible';
const AVISO_CORTADA = 'aviso: tokens pasada cortada por memoria';

/**
 * Los dias CERRADOS del mes de `t` desde `completo_desde` que la historia aun no tiene (hasta `hastaFecha`). Un dia sin consumo no es dato: no lleva fila.
 * El origen es `recolector` si este contador ya habia hecho una lectura completa DURANTE ese dia (`vista`: la fecha de su lectura completa anterior) y
 * `recuperado` si no (el residente estaba caido y lo completa despues).
 */
const filasCerradas = (t, historia, hastaFecha, vista) => t.por_rol.dias
  .filter((d) => d.fecha <= hastaFecha && d.fecha.startsWith(t.mes.mes) && d.fecha >= historia.completoDesde && !historia.dias.has(d.fecha) && Object.keys(d.roles).length > 0)
  .map((d) => ({ fecha: d.fecha, roles: d.roles, origen: d.fecha === vista ? 'recolector' : 'recuperado' }));

/** La clave de la primera hora del mes siguiente al del agregado. */
const inicioMesSiguiente = ({ anio, mes }) => claveHora(mes === 12 ? anio + 1 : anio, mes === 12 ? 1 : mes + 1, 1, 0);

/** El ultimo instante (ms) del mes del agregado, en Bogota. */
const finDeMes = ({ anio, mes }) => instanteBogota({ anio: mes === 12 ? anio + 1 : anio, mes: mes === 12 ? 1 : mes + 1, dia: 1, hora: 0, minuto: 0 }) - 1;

const claveMes = (ms) => { const p = paredBogota(ms); return `${p.anio}-${p.mes}`; };

const ayerDe = (fecha) => new Date(Date.parse(`${fecha}T00:00:00Z`) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Cede el turno al resto del proceso entre dos trozos de la primera pasada. */
const cederTurno = () => new Promise((resolver) => { setImmediate(resolver); });

/**
 * @param {{proyectos?: string|null, reloj?: () => number, pausar?: () => Promise<void>, registrar?: (linea: string) => void}} datos
 *   `proyectos`: la carpeta de transcripciones (`--proyectos`); `reloj`: la hora de la primera pasada; `pausar`: lo que se espera entre trozos;
 *   `presupuestoSeguimiento`: los bytes que lee cada lectura de seguimiento (las pruebas lo bajan); `historia` y `historiaHora`: las rutas de la historia por dia (`--historia-tokens`) y por hora (`--historia-hora`), o `null`; `umbral`: el N de las alertas (`--alerta-veces`); `rss`: la sonda de memoria (las pruebas)
 */
export function crearContadorTokens({ proyectos = null, reloj = Date.now, pausar = cederTurno, registrar = () => {}, historia = null, historiaHora = null, umbral = UMBRAL_POR_OMISION, rss, presupuestoSeguimiento = PRESUPUESTO_SEGUIMIENTO_BYTES } = {}) {
  const e = { sinLeer: 0, agregado: null, lector: null, terminado: false, listado: true, pasada: null, activa: false, detenido: false, cortada: false, previo: null, huecoPendiente: false, podadoEn: null, vista: null, recuperadoMes: null, intentoRecuperarMs: null, ultimoContexto: {}, cola: Promise.resolve() };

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
    if (!h.ok) registrar(AVISO_HISTORIA); // la pagina pasa a «sin datos completos»: que no sea en silencio
    const base = h.ok ? h.valor : SIN_HISTORIA;
    const horasLeidas = historiaHora === null ? null : await leerHoras(historiaHora);
    if (horasLeidas !== null && !horasLeidas.ok) registrar(AVISO_HISTORIA_HORA); // sin la historia por hora no hay alertas: que no sea en silencio
    const rolDe = crearRolDe(contexto, e.lector.indicios);
    const t = e.agregado.instantanea(ahoraMs, { sinLeer: e.sinLeer, rolDe, esTarea: crearEsTarea(e.lector.indicios), historia: base, umbral, historiaHora: horasLeidas?.ok === true ? horasLeidas.valor : null });
    const completa = t !== null && !e.cortada && e.sinLeer === 0;
    if (completa) {
      const previo = e.previo;
      e.previo = null;
      const dias = h.ok && historia !== null && base.completoDesde !== null ? base : null;
      const horas = horasLeidas?.ok === true ? horasLeidas.valor : null;
      // Con `previo` (el residente vio el cambio de mes) el mes anterior se cierra de memoria, pero un hueco que no se pudo escribir antes sigue pendiente.
      const desdeMemoria = previo !== null && !e.huecoPendiente;
      if (desdeMemoria) e.recuperadoMes = claveMes(ahoraMs);
      // Con un hueco de meses anteriores que NO se pudo escribir, no se cierra nada del mes en curso: la ultima fila de la historia pasaria a ser del mes
      // nuevo y el hueco quedaria oculto para siempre. Se reintenta cada `REINTENTO_RECUPERAR_MS`.
      const alDia = desdeMemoria || (await recuperar(ahoraMs, contexto, { dias, horas }));
      const vista = e.vista;
      e.vista = t.hoy.fecha;
      if (alDia && dias !== null) await cerrarDias(t, dias, previo, vista);
      if (alDia && horas !== null) await cerrarHoras(ahoraMs, rolDe, previo);
    }
    return t;
  }

  /** Agrega las horas cerradas que falten (las del mes en curso, de 15 dias) a la historia por hora y la poda una vez al dia. Una falla no corta los tokens. */
  async function cerrarHoras(ahoraMs, rolDe, previo) {
    const p = paredBogota(ahoraMs);
    const ahoraClave = claveHora(p.anio, p.mes, p.dia, p.hora);
    const rango = { desdeClave: ahoraClave - HORAS_HISTORIA, hastaClave: ahoraClave };
    const filas = filasDeHoras(e.agregado.horas(ahoraMs, rolDe), rango);
    if (previo !== null) filas.push(...filasDeHoras(previo.agregado.horas(finDeMes(previo.agregado), crearRolDe(previo.contexto, previo.indicios)), { ...rango, hastaClave: inicioMesSiguiente(previo.agregado) }));
    if (filas.length > 0 && !(await agregarHoras(historiaHora, filas)).ok) registrar(AVISO_TOKENS);
    const hoy = `${p.anio}-${p.mes}-${p.dia}`;
    if (e.podadoEn !== hoy) {
      e.podadoEn = hoy;
      if (!(await podarHoras(historiaHora, textoHora(ahoraClave - HORAS_HISTORIA))).ok) registrar(AVISO_TOKENS);
    }
  }

  /**
   * Una vez por mes y por arranque (con la pasada completa y sin el mes anterior en memoria): completa de las transcripciones lo que el residente no
   * vio en el cambio de mes (`recuperar-huecos.mjs`), ANTES de cerrar los dias del mes en curso para que las historias sigan en orden. Si la lectura
   * no fue completa, no escribe nada y se reintenta pasado `REINTENTO_RECUPERAR_MS`.
   * @returns {Promise<boolean>} `false` si hay un hueco que aun no se pudo escribir (el que llama no cierra dias ni horas del mes en curso); `true` si no hay hueco o ya se escribio
   */
  async function recuperar(ahoraMs, contexto, { dias, horas }) {
    if (e.recuperadoMes === claveMes(ahoraMs) || (dias === null && horas === null)) { e.huecoPendiente = false; return true; }
    const huecos = huecosDeMesesAnteriores({ ahoraMs, historiaDias: dias ?? SIN_HISTORIA, historiaHora: horas });
    if (huecos.dias === null && huecos.horas === null) { e.recuperadoMes = claveMes(ahoraMs); e.huecoPendiente = false; return true; }
    // Hay hueco: queda pendiente hasta escribirlo, aunque el mes cambie con el residente arriba. Vive solo en memoria: si el residente se reinicia, al
    // arrancar `huecosDeMesesAnteriores` lo recalcula comparando la ultima linea de cada historia con el ultimo dia y la ultima hora cerrados.
    e.huecoPendiente = true;
    if (e.intentoRecuperarMs !== null && ahoraMs - e.intentoRecuperarMs < REINTENTO_RECUPERAR_MS) return false;
    e.intentoRecuperarMs = ahoraMs;
    const falta = await recuperarHuecos({ proyectos, ahoraMs, contexto, historiaDias: dias ?? SIN_HISTORIA, historiaHora: horas, ...(rss === undefined ? {} : { rss }) });
    if (falta === null) { registrar(AVISO_TOKENS); return false; }
    const escrito = (dias !== null && falta.dias.length > 0 ? await agregarDias(historia, falta.dias) : { ok: true }).ok
      && (horas !== null && falta.horas.length > 0 ? await agregarHoras(historiaHora, falta.horas) : { ok: true }).ok;
    if (!escrito) { registrar(AVISO_TOKENS); return false; }
    e.recuperadoMes = claveMes(ahoraMs);
    e.huecoPendiente = false;
    return true;
  }

  /** Agrega los dias cerrados del mes (y, si acaba de cambiar el mes, el ultimo del anterior). Una falla de escritura no corta los tokens. */
  async function cerrarDias(t, base, previo, vista) {
    const filas = filasCerradas(t, base, ayerDe(t.hoy.fecha), vista);
    if (previo !== null) filas.push(...filasDelMesAnterior(previo, base, vista));
    if (filas.length > 0 && !(await agregarDias(historia, filas)).ok) registrar(AVISO_TOKENS);
  }

  /** El ultimo dia del mes anterior, que ya cerro: sale del agregado de ese mes, que sigue en memoria. */
  function filasDelMesAnterior({ agregado, indicios, contexto }, base, vista) {
    const t = agregado.instantanea(finDeMes(agregado), { rolDe: crearRolDe(contexto, indicios), historia: base, umbral });
    return t === null ? [] : filasCerradas(t, base, t.hoy.fecha, vista);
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
        const r = await paso(presupuestoSeguimiento);
        e.cortada = r.cortada === true;
        if (e.cortada) registrar(AVISO_CORTADA);
        else if (r.sinLeer > 0 || !r.listado) registrar(AVISO_TOKENS);
        if (!r.listado) return null;
        // Sin `terminado` quedo atraso por leer (se gasto el presupuesto de bytes): la cifra es parcial y NO se escribe historia.
        e.sinLeer = r.sinLeer + (r.terminado ? 0 : 1);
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
