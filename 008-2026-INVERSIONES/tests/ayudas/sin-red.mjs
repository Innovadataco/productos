// Bloqueo de red SOLO para las pruebas del exportador de historia (E2b-Y). Nada compartido con otras pruebas.
// Cubre fetch, net (todo host:puerto), tls y dns. Cada intento escribe RED_PROHIBIDA_EN_PRUEBAS en stderr (con el host, nunca
// con rutas ni contenido) ANTES de fallar: así se ve aunque el exportador se trague el error y lo vuelva un código.
// Deja pasar los sockets de ruta local (IPC: el que usa tsx para hablar con su proceso padre); eso no es una red.
import dns from "node:dns";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import tls from "node:tls";

export const TEXTO_RED_PROHIBIDA = "RED_PROHIBIDA_EN_PRUEBAS";

function avisar(destino) {
  process.stderr.write(`${TEXTO_RED_PROHIBIDA} ${destino}\n`);
}

function error(destino) {
  const e = new Error(`${TEXTO_RED_PROHIBIDA} ${destino}`);
  e.code = TEXTO_RED_PROHIBIDA;
  return e;
}

/** Solo el host (y el puerto): nunca la ruta ni la consulta de una URL. */
function hostDeUrl(entrada) {
  try {
    const u = new URL(typeof entrada === "object" && entrada !== null && "url" in entrada ? entrada.url : String(entrada));
    return u.host || "sin-host";
  } catch {
    return "sin-host";
  }
}

const esPuerto = (v) => typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)));

/** ¿Es una conexión TCP (host:puerto)? Una ruta de socket local (string no numérico u opción `path`) no lo es. */
function destinoTcp(args) {
  // net.connect() llama a socket.connect([opciones, cb]) con las opciones ya normalizadas dentro de un arreglo.
  const [a, b] = Array.isArray(args[0]) ? args[0] : args;
  if (esPuerto(a)) return `${typeof b === "string" ? b : "localhost"}:${Number(a)}`;
  if (typeof a === "object" && a !== null && a.path === undefined && (a.port !== undefined || a.host !== undefined)) return `${a.host ?? "localhost"}:${a.port ?? "?"}`;
  return null;
}

const nombreDe = (v) => (typeof v === "string" ? v : "sin-host");

/** Instala el bloqueo en este proceso y devuelve quien lo deshace. */
export function bloquearRed() {
  const original = {
    fetch: globalThis.fetch,
    conectar: net.Socket.prototype.connect,
    tls: tls.connect,
    dns: { ...dns },
    promesas: { ...dns.promises },
  };

  globalThis.fetch = async (entrada) => {
    const destino = hostDeUrl(entrada);
    avisar(destino);
    throw new TypeError(`${TEXTO_RED_PROHIBIDA} ${destino}`);
  };

  net.Socket.prototype.connect = function conectar(...args) {
    const destino = destinoTcp(args);
    if (destino === null) return original.conectar.apply(this, args);
    avisar(destino);
    process.nextTick(() => this.destroy(error(destino)));
    return this;
  };

  tls.connect = (...args) => {
    const o = args.find((x) => typeof x === "object" && x !== null) ?? {};
    const destino = `${o.host ?? o.servername ?? "localhost"}:${o.port ?? (esPuerto(args[0]) ? Number(args[0]) : "?")}`;
    avisar(destino);
    const socket = new net.Socket();
    process.nextTick(() => socket.destroy(error(destino)));
    return socket;
  };

  const bloquearDns = (modulo, nombre, conCallback) => {
    modulo[nombre] = (...args) => {
      const destino = nombreDe(args[0]);
      avisar(destino);
      if (!conCallback) return Promise.reject(error(destino));
      const cb = args.find((x) => typeof x === "function");
      process.nextTick(() => cb?.(error(destino)));
      return undefined;
    };
  };
  for (const n of ["lookup", "lookupService", "resolve", "resolve4", "resolve6", "resolveAny", "resolveCname", "resolveMx", "resolveNs", "resolveSrv", "resolveTxt", "resolvePtr", "resolveNaptr", "resolveSoa", "resolveCaa", "reverse"]) {
    bloquearDns(dns, n, true);
    bloquearDns(dns.promises, n, false);
  }

  syncBuiltinESMExports();
  return () => {
    globalThis.fetch = original.fetch;
    net.Socket.prototype.connect = original.conectar;
    tls.connect = original.tls;
    for (const [n, f] of Object.entries(original.dns)) if (typeof f === "function") dns[n] = f;
    Object.assign(dns.promises, original.promesas);
    syncBuiltinESMExports();
  };
}
