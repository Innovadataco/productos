/**
 * Compuerta de la foto, en dos pasos (ESPECIFICACION v0.19: los chequeos de 008 salieron
 * del flujo): derivar y validar la FORMA con `validarFoto`, y luego la entrega atomica y el
 * guardado del estado. Con todas las dependencias inyectadas. Nunca lanza: devuelve
 * `{ok:true, valor:{foto, siguiente, bytes}}` o `{ok:false, paso, codigo, salida}`. Una
 * excepcion no clasificada es `CAIDA` del paso donde ocurrio, sin su texto.
 * Los pasos conservan su numero (1 fuentes y derivar, 2 esquema, 4 entrega): el 3 ya no existe.
 */
import {
  estadosRoles, transicionesVigia, produccion, eventosCommit, commitsHoy, mezclarEventos, eventosSesion,
} from './derivar.mjs';
import { siguienteEstado } from './estado.mjs';
import { armarFoto, serializar } from './foto.mjs';
import { inicioDiaBogota } from './tiempo.mjs';
import { SALIDAS, salidaCaida } from './config.mjs';
import { congelar } from './resultado.mjs';
import { limpiarTodo } from './nombre-dueno.mjs';
import { TOPES } from '../sitio/esquema/esquema.mjs';

const PASO_DERIVAR = 1;
const PASO_ESQUEMA = 2;
const PASO_ENTREGA = 4;

const fallaDe = (paso, codigo, salida) => Object.freeze({ ok: false, paso, codigo, salida });

/** Tope de la foto (esquema) de cada clave de texto libre. Toda otra clave (listas cerradas, horas) no lleva tope. */
const TOPE_POR_CLAVE = Object.freeze({
  texto: TOPES.titulo, titulo: TOPES.titulo, objetivo: TOPES.titulo, ultima_texto: TOPES.titulo,
  detalle: TOPES.texto, cuerpo: TOPES.texto,
  fecha: TOPES.fecha,
  herramienta: TOPES.nombre, para_nombre: TOPES.nombre,
});
const topeDe = (clave) => (Object.hasOwn(TOPE_POR_CLAVE, clave) ? TOPE_POR_CLAVE[clave] : undefined);

/**
 * `--nombre-dueno` ausente (`deps.avisoSinNombre === true`, que solo fija `dependenciasReales`): una foto NOMINAL pasa a
 * ATENCION; FALLA y ATENCION no se tocan. Copia nueva: la foto derivada va congelada.
 */
function conAvisoSinNombre(foto, deps) {
  if (deps.avisoSinNombre !== true || foto.cabecera.estado_general !== 'NOMINAL') return foto;
  return { ...foto, cabecera: { ...foto.cabecera, estado_general: 'ATENCION' } };
}

/** La foto que sale: con el aviso de «sin nombre» y todos sus textos sin el nombre del dueno (`deps.limpiaNombre`, o ninguna). Puede lanzar: es CAIDA. */
const prepararFoto = (derivada, deps) => limpiarTodo(conAvisoSinNombre(derivada, deps), deps.limpiaNombre ?? null, topeDe);

/**
 * Deriva la foto y el estado de la proxima corrida desde lo que devolvio `leerFuentes`.
 * @param {Record<string, any>} f valores por fuente
 * @returns {{foto: object, siguiente: object}}
 */
export function derivarFoto(f, ahoraMs) {
  const transiciones = transicionesVigia({ caidoPrevio: f.estado.caido, vigia: f.vigia, ahoraMs });
  const nuevos = [...eventosCommit({ commits: f.commits.commits, corteMs: f.estado.corteMs, ahoraMs }), ...transiciones.eventos];
  const siguiente = siguienteEstado({ previo: f.estado, ahoraMs, caido: transiciones.caido, eventosNuevos: nuevos, puntas: f.commits.puntas });
  const foto = armarFoto({
    ahoraMs,
    bandeja: f.bandeja,
    roles: estadosRoles({ actividad: f.sesiones.actividad, abiertos: f.bandeja, ahoraMs }),
    acciones: f.sesiones.acciones,
    deducidos: f.sesiones.deducidos,
    integraciones: f.sesiones.integraciones,
    tareas: f.sesiones.tareas,
    odin: f.odin,
    commitsHoy: commitsHoy({ commits: f.commits.commits, inicioDiaMs: inicioDiaBogota(ahoraMs) }),
    produccion: produccion(f.vigia),
    eventos: mezclarEventos({
      bandeja: f.historial,
      syncs: f.odin.syncs,
      estado: siguiente.eventos,
      // `sesiones` es la lista de eventos que se leen de nuevo en cada corrida y no viven en el estado:
      // los de sesion y los DESPLIEGUE.
      sesiones: [...eventosSesion({ mensajes: f.sesiones.mensajes, acciones: f.sesiones.acciones, llamadas: f.sesiones.llamadas }), ...f.despliegues],
      ahoraMs,
    }),
  });
  return { foto, siguiente };
}

/**
 * Paso 2: serializa y valida la forma de los mismos bytes que se entregaran.
 * @returns {Promise<{bytes: Buffer}|{salida: number}>}
 */
async function validar(foto, deps) {
  const bytes = serializar(foto);
  if (!bytes.ok) return { salida: SALIDAS.ESQUEMA_FALLA };
  let r;
  try {
    r = await deps.validarFoto(bytes.valor.toString('utf8'));
  } catch {
    return { salida: SALIDAS.ESQUEMA_FALLA };
  }
  if (r !== null && typeof r === 'object' && r.ok === true) return { bytes: bytes.valor };
  const rechazada = r !== null && typeof r === 'object' && r.ok === false;
  return { salida: rechazada ? SALIDAS.ESQUEMA_RECHAZA : SALIDAS.ESQUEMA_FALLA };
}

/**
 * Entrega los bytes, guarda el estado de las sesiones y luego el estado de la corrida, en ese orden.
 * @returns {Promise<{salida: number}|null>} `null` si todo salio bien
 */
async function entregarYGuardar(bytes, siguiente, sesiones, deps) {
  const e = await deps.entregar(bytes);
  if (e?.ok !== true) return { salida: SALIDAS.ENTREGA };
  if (typeof deps.guardarSesiones === 'function') {
    const s = await deps.guardarSesiones(sesiones);
    if (s?.ok !== true) return { salida: SALIDAS.ESTADO_GUARDAR };
  }
  const g = await deps.guardarEstado(siguiente);
  return g?.ok === true ? null : { salida: SALIDAS.ESTADO_GUARDAR };
}

/**
 * @param {{leidos: Record<string, any>, ahoraMs: number, deps: {validarFoto: Function, entregar: Function, guardarEstado: Function}}} datos
 * @returns {Promise<Readonly<{ok: true, valor: {foto: object, siguiente: object, bytes: Buffer}}|{ok: false, paso: number, codigo: string, salida: number}>>}
 */
export async function compuerta({ leidos, ahoraMs, deps }) {
  let paso = PASO_DERIVAR;
  try {
    const derivada = derivarFoto(leidos, ahoraMs);
    const { siguiente } = derivada;
    const foto = prepararFoto(derivada.foto, deps);
    paso = PASO_ESQUEMA;
    const v = await validar(foto, deps);
    if (v.salida) return fallaDe(PASO_ESQUEMA, 'ESQUEMA', v.salida);
    paso = PASO_ENTREGA;
    const f = await entregarYGuardar(v.bytes, siguiente, leidos.sesiones.estado, deps);
    if (f !== null) return fallaDe(PASO_ENTREGA, 'ENTREGA', f.salida);
    return Object.freeze({ ok: true, valor: congelar({ foto, siguiente, bytes: v.bytes }) });
  } catch {
    return fallaDe(paso, 'CAIDA', salidaCaida(paso));
  }
}
