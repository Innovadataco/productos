// Canal de eventos (SSE): lleva la foto vigente a los clientes conectados a GET /eventos.
// Un solo estado por proceso: la última foto válida y un id entero. Cada cambio real se arma UNA vez
// (delta, o foto si el delta no es más corto) y se escribe a todos. Avisos: línea fija con un código de
// lista cerrada; nunca el contenido de la foto, ni la cookie.
import { diferencia, esVacio } from '../sitio/esquema/delta.mjs';
import { CODIGOS } from '../sitio/esquema/validar.mjs';
import { ESTADOS, PING_MS, PLAZO_VACIADO_MS, TOPE_CLIENTES_EVENTOS } from './constantes.mjs';
import { ID_MAX, PING, escribir, mensajeDelta, mensajeFoto } from './flujo.mjs';
import { armarEncabezadosFlujo, responderError } from './respuesta.mjs';

const CODIGOS_AVISO = new Set([...CODIGOS, 'AUSENTE', 'LECTURA', 'INTERNO']);
const DECODIFICADOR = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const bytes = (texto) => Buffer.byteLength(texto);

/** La línea de aviso del log: fija, con el código si es de la lista cerrada y `DESCONOCIDO` si no. */
export const lineaAviso = (codigo) => `aviso: foto no válida (${CODIGOS_AVISO.has(codigo) ? codigo : 'DESCONOCIDO'})\n`;

/**
 * @param {{
 *   contexto: {encabezados: object}, leer: () => Promise<Buffer | null>, validar: (texto: string) => {ok: boolean, foto?: object, codigo?: string},
 *   sesiones: {existe: (valor: string | null) => boolean}, abierto?: boolean, tope?: number, pingMs?: number,
 *   programar?: (f: () => void, ms: number) => unknown, plazoVaciadoMs?: number, aviso?: (codigo: string) => void, idInicial?: number
 * }} opciones
 */
export function crearCanal({
  contexto, leer, validar, sesiones, abierto = false, tope = TOPE_CLIENTES_EVENTOS, pingMs = PING_MS,
  programar = (...a) => setInterval(...a), plazoVaciadoMs = PLAZO_VACIADO_MS,
  aviso = (codigo) => process.stderr.write(lineaAviso(codigo)), idInicial = 0,
}) {
  const clientes = new Set();
  let actual = null;
  let id = idInicial;
  let detenido = false;
  let ultimoAviso = null;
  let enCurso = null;
  let repetir = false;

  function soltar(cliente) {
    clientes.delete(cliente);
    clearTimeout(cliente.plazo);
    cliente.plazo = null;
  }

  function cortar(cliente) {
    soltar(cliente);
    cliente.res.end();
  }

  /** Escribe a un cliente; uno que aún no vació lo anterior, o que no vacía en el plazo, se corta. */
  function enviar(cliente, buffer) {
    const { res } = cliente;
    if (res.destroyed || res.writableEnded) return soltar(cliente);
    if (res.writableNeedDrain) return res.destroy();
    if (!escribir(res, buffer) && cliente.plazo === null) cliente.plazo = setTimeout(() => res.destroy(), plazoVaciadoMs);
    return undefined;
  }

  function conectar(req, res, valorCookie) {
    if (detenido || actual === null || clientes.size >= tope) return responderError(res, contexto, ESTADOS.NO_DISPONIBLE, false);
    const cliente = { res, valor: valorCookie, plazo: null };
    clientes.add(cliente);
    res.on('error', () => {});
    res.on('drain', () => { clearTimeout(cliente.plazo); cliente.plazo = null; });
    res.once('close', () => soltar(cliente));
    req.socket?.setNoDelay(true);
    res.writeHead(ESTADOS.OK, armarEncabezadosFlujo(contexto));
    return enviar(cliente, mensajeFoto(id, actual.json));
  }

  /** Publica una foto válida: la primera fija el id; las siguientes, solo si cambian algo, suman uno. */
  function publicar(foto) {
    const json = JSON.stringify(foto);
    if (actual === null) {
      actual = { foto, json };
      id = idInicial;
      return;
    }
    const delta = diferencia(actual.foto, foto);
    if (esVacio(delta)) return;
    const siguiente = id >= ID_MAX ? 0 : id + 1;
    const jsonDelta = JSON.stringify(delta);
    const completa = siguiente === 0 || bytes(jsonDelta) >= bytes(json);
    id = siguiente;
    actual = { foto, json };
    const buffer = completa ? mensajeFoto(id, json) : mensajeDelta(id, jsonDelta);
    for (const cliente of [...clientes]) enviar(cliente, buffer);
  }

  /** Un aviso por cambio de código: una foto mala que se queda no llena el log. */
  function avisar(codigo) {
    if (codigo === ultimoAviso) return;
    ultimoAviso = codigo;
    aviso(CODIGOS_AVISO.has(codigo) ? codigo : 'DESCONOCIDO');
  }

  function decodificar(crudo) {
    try {
      return DECODIFICADOR.decode(crudo);
    } catch {
      return null;
    }
  }

  async function una() {
    if (detenido) return;
    let crudo;
    try {
      crudo = await leer();
    } catch {
      return avisar('LECTURA');
    }
    if (crudo === null) return avisar('AUSENTE');
    const texto = decodificar(crudo);
    const resultado = texto === null ? { ok: false, codigo: 'JSON' } : validar(texto);
    if (!resultado.ok) return avisar(resultado.codigo);
    ultimoAviso = null;
    return publicar(resultado.foto);
  }

  async function ciclo() {
    do {
      repetir = false;
      try {
        await una();
      } catch {
        avisar('INTERNO');
      }
    } while (repetir && !detenido);
  }

  /** Lee, valida y difunde. Idempotente: una foto igual no cuenta. Si ya hay una revisión en curso, pide otra al terminar. */
  function revisar() {
    if (enCurso !== null) {
      repetir = true;
      return enCurso;
    }
    enCurso = ciclo().finally(() => { enCurso = null; });
    return enCurso;
  }

  /** En cada tic: quien ya no tiene sesión se corta; el resto recibe el ping. */
  function alPing() {
    for (const cliente of [...clientes]) {
      if (!abierto && !sesiones.existe(cliente.valor)) cortar(cliente);
      else enviar(cliente, PING);
    }
  }

  const reloj = programar(alPing, pingMs);

  return Object.freeze({
    conectar,
    revisar,
    /** Corta al instante los flujos de esa cookie (logout). */
    cerrarSesion(valor) {
      if (typeof valor !== 'string') return;
      for (const cliente of [...clientes]) if (cliente.valor === valor) cortar(cliente);
    },
    detener() {
      if (detenido) return;
      detenido = true;
      clearInterval(reloj);
      for (const cliente of [...clientes]) cortar(cliente);
    },
    cuantos: () => clientes.size,
  });
}
