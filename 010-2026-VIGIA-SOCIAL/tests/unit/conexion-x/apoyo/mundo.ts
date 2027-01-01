/**
 * Conexión y lectura juntas, en memoria y con un solo reloj: `leerCliente` de verdad, el X de cronologías para
 * leer y un OAuth simulado que entrega tokens numerados (con señuelo) y confirma los retiros.
 */
import { identificar } from "@/conexion-x/identificar";
import { crearPiezaPermiso } from "@/conexion-x/pieza-permiso";
import { retirarPendientes } from "@/conexion-x/retirar-pendientes";
import type { DepsAgente, DepsIdentificar, DepsWeb } from "@/conexion-x/deps";
import { leerCliente } from "@/lectura/leer-cliente";
import { montarCliente } from "../../lectura/apoyo/montaje-cliente";
import { respuestaToken } from "../../x/apoyo/oauth-simulado";
import { dependencias, faltaLaClase } from "../../x/apoyo/x-simulado";
import { crearEscenarioMemoria } from "./almacen-memoria";
import { A } from "./escenario";
import { ACCESO, APP, montar, RENOVACION } from "./montaje";

export function crearMundo() {
  const lectura = montarCliente();
  const ahora = lectura.ciclo.ahora;
  const base = montar();
  const e = crearEscenarioMemoria({ ahora, ajustes: A });
  const [a] = e.clientes;
  const oauth: { ruta: string; cuerpo: URLSearchParams }[] = [];
  const usados: string[] = [];
  const retirados = new Set<string>();
  let emitidos = 0;
  const fetch = (async (entrada: string | URL | Request, opciones: RequestInit = {}) => {
    const url = new URL(String(entrada));
    if (!url.pathname.startsWith("/2/oauth2/")) {
      const autorizacion = new Headers(opciones.headers).get("authorization") ?? "";
      usados.push(autorizacion);
      if (retirados.has(autorizacion.replace("Bearer ", ""))) return new Response("{}", { status: 401 });
      return lectura.x.fetch(entrada, opciones);
    }
    const ruta = url.pathname.split("/").at(-1)!;
    const pedido = new URLSearchParams(String(opciones.body));
    oauth.push({ ruta, cuerpo: pedido });
    if (ruta === "revoke") {
      const rechazo = faltaLaClase(url, pedido);
      if (!rechazo) retirados.add(pedido.get("token") ?? "");
      return rechazo ?? new Response(JSON.stringify({ revoked: true }));
    }
    const n = (emitidos += 1);
    const cuerpo = respuestaToken({ access_token: `${ACCESO}-${n}`, refresh_token: `${RENOVACION}-${n}` });
    return new Response(JSON.stringify(cuerpo));
  }) as typeof globalThis.fetch;
  const { d: x } = dependencias(fetch, { ahora, bytesAleatorios: base.x.bytesAleatorios });
  const registro = lectura.deps().ciclo.registro as DepsAgente["registro"];
  const comunes = { cifrador: base.cifrador, x, nuevoId: lectura.deps().nuevoId, registro };
  const agente: DepsIdentificar = {
    ...comunes, almacen: e.agente(a.id), app: APP, ajustes: A, contador: { ...lectura.ciclo.contador, clienteId: a.id }, diaDeCiclo: 7,
  };
  const web: DepsWeb = {
    ...comunes, almacen: e.web(a.id, a.usuarios[0]), app: APP, diaDeCiclo: 7, sesion: base.sesion,
  };
  /** La lectura exige que sus piezas declaren un mismo cliente: el de la conexión. */
  const leer = () => {
    const d = lectura.deps();
    return leerCliente({
      ...d,
      almacen: { ...d.almacen, clienteId: a.id },
      cifrador: { ...d.cifrador, clienteId: a.id },
      ciclo: { ...d.ciclo, contador: { ...d.ciclo.contador, clienteId: a.id } },
      permiso: crearPiezaPermiso(agente),
      x: { dependencias: x },
    });
  };
  return {
    lectura, e, a, web, agente, oauth, usados, leer,
    identificar: () => identificar(agente),
    retirar: () => retirarPendientes(agente),
    avanzar: (ms: number) => lectura.ciclo.avanzar(ms / 60_000),
    filas: () => e.volcar(a.id),
  };
}
