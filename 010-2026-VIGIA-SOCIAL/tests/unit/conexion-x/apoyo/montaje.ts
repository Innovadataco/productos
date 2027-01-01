/** Un cliente inventado con el almacén en memoria, el cifrado de verdad y el OAuth de X simulado. */
import { randomBytes, randomUUID } from "node:crypto";
import { expect } from "vitest";
import type { AlmacenAgente, AlmacenWeb } from "@/conexion-x/almacen";
import { abrirCifradorDePermiso } from "@/conexion-x/cifrar-permiso";
import type { DepsIdentificar, DepsRetiro, DepsWeb } from "@/conexion-x/deps";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import type { ContadorCiclo } from "@/gasto/ciclo";
import { crearRegistro } from "@/registro/log";
import { Secreto } from "@/x/secreto";
import { crearContadorMemoria } from "../../gasto/apoyo/contador-memoria";
import { respuestaToken } from "../../x/apoyo/oauth-simulado";
import { crearXSimulado, dependencias, type Paso, type Peticion } from "../../x/apoyo/x-simulado";
import { crearEscenarioMemoria } from "./almacen-memoria";
import { A, CUENTA, huellas, INICIO, uuid } from "./escenario";

export const ACCESO = "senuelo-acceso-7f3a";
export const RENOVACION = "senuelo-renovacion-91bc";
export const CODIGO = "senuelo-codigo-c4d2";
export const TOKEN_SESION = "senuelo-sesion-55aa";
export const HORAS_2 = 7_200_000;
export const APP = Object.freeze({
  idCliente: "app-inventada",
  secreto: new Secreto("secreto-inventado"),
  urlRetorno: "https://vigia.example/api/x/retorno",
});

export const revocado: Paso = { cuerpo: { revoked: true } };
/** `users/me` con un acceso que ya no sirve. */
export const caido: Paso = { estado: 401 };
export const tokenNuevo = (n: number, cambios: Record<string, unknown> = {}): Paso => ({
  cuerpo: respuestaToken({ access_token: `${ACCESO}-${n}`, refresh_token: `${RENOVACION}-${n}`, ...cambios }),
});

export interface OpcionesMontaje {
  readonly guion?: readonly Paso[];
  readonly topeMicroUsd?: number;
  /** Se ejecuta mientras la petición número `n` (desde 1) está «en el aire». */
  readonly durante?: (n: number) => Promise<void> | void;
}

type Llamada = Pick<Peticion, "url" | "cabeceras" | "cuerpo">;

export function montar(o: OpcionesMontaje = {}) {
  let reloj = INICIO;
  const ahora = () => reloj;
  const avanzar = (ms: number) => void (reloj = new Date(reloj.getTime() + ms));
  const e = crearEscenarioMemoria({ ahora, ajustes: A });
  const [a, b] = e.clientes;
  const llavero: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
  const { sobre } = generarLlaveCliente(a.id, 1, llavero);
  const cifrador = abrirCifradorDePermiso({ clienteId: a.id, version: 1, sobre, llavero });
  const guionado = crearXSimulado(o.guion ?? []);
  // Todas las llamadas, también las que se salen del guion: un «cero peticiones» no puede callarlas.
  const llamadas: Llamada[] = [];
  const simulado = { peticiones: llamadas };
  const fetch = (async (entrada: string | URL | Request, opciones: RequestInit = {}) => {
    llamadas.push({
      url: new URL(String(entrada)),
      cabeceras: new Headers(opciones.headers),
      cuerpo: opciones.body === undefined ? null : new URLSearchParams(String(opciones.body)),
    });
    const respuesta = guionado.fetch(entrada, opciones);
    respuesta.catch(() => {});
    await o.durante?.(llamadas.length);
    return respuesta;
  }) as typeof globalThis.fetch;
  const { d: x, esperas } = dependencias(fetch, { ahora });
  const lineas: string[] = [];
  const registro = crearRegistro({ nivel: "debug", escribir: (l) => lineas.push(l) });
  const gasto = crearContadorMemoria({
    ahora,
    topeMicroUsd: o.topeMicroUsd ?? 22_000_000,
    limiteDudosoMicroUsd: 500_000,
    diaDeCiclo: () => 7,
  });
  const comunes = { cifrador, x, nuevoId: randomUUID, registro };
  const wa = e.web(a.id, a.usuarios[0]);
  const ag = e.agente(a.id);

  const depsAgente = (almacen: AlmacenAgente = ag): DepsRetiro => ({
    ...comunes, almacen, app: APP, ajustes: A, contador: { clienteId: a.id, ...gasto.contador },
  });
  const depsIdentificar = (contador: ContadorCiclo = gasto.contador): DepsIdentificar => ({
    ...depsAgente(),
    contador: { clienteId: a.id, ...contador },
    diaDeCiclo: 7,
  });
  const sesion = { clienteId: a.id, token: new Secreto(TOKEN_SESION), sigue: async () => true };
  const depsWeb = (almacen: AlmacenWeb = wa): DepsWeb => ({ ...comunes, almacen, app: APP, diaDeCiclo: 7, sesion });

  const rutas = () => simulado.peticiones.map((p) => p.url.pathname.split("/").at(-1));
  const enviados = (ruta: "token" | "revoke") => simulado.peticiones.filter((p) => p.url.pathname.endsWith(ruta));
  const retirados = () => enviados("revoke").map((p) => p.cuerpo?.get("token"));
  const fila = async () => (await e.volcar(a.id)).at(-1)!;
  const tokens = async () => {
    const t = cifrador.abrirPermiso((await fila()).id, (await fila()).permisoSobre);
    return [t.acceso.revelar(), t.renovacion.revelar()];
  };

  /** Deja una autorización hasta `identificando`, con el permiso cifrado de verdad. */
  const identificando = async (n = 1, venceEn = new Date(reloj.getTime() + HORAS_2)) => {
    await wa.guardarIntento({ id: uuid(n), huellas: huellas(n), verificadorSobre: sobre, llaveVersion: 1 });
    await wa.tomarIntento(huellas(n), true);
    const permiso = {
      sobre: cifrador.cifrarPermiso(uuid(n), { acceso: new Secreto(ACCESO), renovacion: new Secreto(RENOVACION) }),
      llaveVersion: 1,
      accesoVenceEn: venceEn,
      permisos: ["tweet.read", "users.read", "offline.access"] as const,
    };
    expect(await wa.guardarCanje(uuid(n), permiso)).toBe(true);
    return uuid(n);
  };
  const conectada = async (n = 1, venceEn?: Date) => {
    const id = await identificando(n, venceEn);
    await ag.tomarIdentificacion(uuid(9000 + n));
    await ag.guardarCuenta(uuid(9000 + n), CUENTA);
    expect(await wa.confirmar(id)).toBe(true);
    return id;
  };

  return {
    e, a, b, wa, ag, cifrador, x, esperas, lineas, gasto, sesion, simulado, ahora, avanzar,
    depsAgente, depsIdentificar, depsWeb, rutas, enviados, retirados, fila, tokens, identificando, conectada,
  };
}
export type Montaje = ReturnType<typeof montar>;
