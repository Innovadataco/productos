/**
 * Lo común de las pruebas de las rutas de X: una base falsa con sesiones, el almacén en memoria en lugar del de
 * PostgreSQL y un X simulado detrás del `fetch` global. Las puertas (`conSesion`, la sesión, el cupo) son las reales.
 */
import { createHash, randomBytes } from "node:crypto";
import { vi } from "vitest";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import type { DepsAlmacenWeb } from "@/conexion-x/almacen-web-base";
import type { Transaccion } from "@/db/con-cliente";
import { nuevoToken } from "@/sesion/token";
import { COOKIE_DE_SESION, ORIGEN, ponerEntorno } from "../../apoyo/recorrido-de-acceso";
import { crearAlmacenWebMemoria } from "../conexion-x/apoyo/almacen-web-memoria";
import { crearBase, type BaseMemoria } from "../conexion-x/apoyo/base-memoria";
import { uuid } from "../conexion-x/apoyo/escenario";
import { respuestaToken } from "../x/apoyo/oauth-simulado";

export const CLIENTE = uuid(501);
export const OTRO_CLIENTE = uuid(502);
export const USUARIO = uuid(601);
export const OTRO_USUARIO = uuid(701);
export const CODIGO = "senuelo-codigo-77aa";
export const ACCESO = "senuelo-acceso-31bd";

interface Quien {
  readonly usuario: string;
  readonly cliente: string | null;
}

type Tx = Transaccion & { usuario: string; cliente: string };

const huellaDe = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

function crearMundo() {
  const sesiones = new Map<string, Quien>();
  const sql: string[] = [];
  const maestra = randomBytes(32);
  const llavero = { activa: "v1", claves: new Map([["v1", maestra]]) };
  const llaves = new Map([CLIENTE, OTRO_CLIENTE].map((c) => [c, generarLlaveCliente(c, 1, llavero).sobre]));
  const estado = { caida: null as Error | null, atasco: null as Promise<void> | null };

  const filaDeSesion = (huella: Buffer) => {
    const s = sesiones.get(huella.toString("hex"));
    return s ? [{ motivo: null, usuario: s.usuario, cliente: s.cliente, vence: new Date(Date.now() + 3_600_000) }] : [];
  };
  const consultar = async (partes: TemplateStringsArray, ...valores: unknown[]) => {
    const texto = partes.join("?");
    sql.push(texto);
    await estado.atasco;
    if (estado.caida) throw estado.caida;
    return filaDeSesion(valores[0] as Buffer);
  };
  const transaccion = (): Tx => {
    const tx = {
      usuario: "",
      cliente: "",
      $executeRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
        const texto = partes.join("?");
        sql.push(texto);
        if (texto.includes("app.cliente_id")) tx.cliente = valores[0] as string;
        if (texto.includes("app.usuario_id")) tx.usuario = valores[0] as string;
        return 1;
      },
      $queryRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
        if (!partes.join("?").includes("llave_cliente")) return consultar(partes, ...valores);
        return [{ version: 1, sobre: llaves.get(tx.cliente) }];
      },
    };
    return tx as unknown as Tx;
  };
  const prisma = {
    $queryRaw: consultar,
    $transaction: async (fn: (tx: Tx) => Promise<unknown>) => fn(transaccion()),
  };
  return { sesiones, sql, maestra, estado, prisma };
}

export let mundo = crearMundo();
export let memoria: BaseMemoria;

/**
 * El almacén en memoria detrás de la misma puerta que el real: cada operación corre dentro de su transacción y la
 * sesión se valida sobre esa misma, ya abierta.
 */
export function almacenFalso(d: DepsAlmacenWeb) {
  const correr = (nombre: string, args: unknown[]) =>
    d.enTransaccion(async (tx) => {
      const { usuario, cliente } = tx as Tx;
      const sesionViva = async () => {
        x.antesDeValidar?.();
        return d.sesionViva(tx);
      };
      const almacen = crearAlmacenWebMemoria(memoria, cliente, usuario, sesionViva);
      return (almacen[nombre as keyof typeof almacen] as (...a: unknown[]) => Promise<unknown>)(...args);
    });
  const nombres = [
    "guardarIntento", "tomarIntento", "guardarCanje", "cerrarCanje", "confirmar", "rechazar", "pedirRetiro", "estadoDe",
  ];
  const metodos = nombres.map((nombre) => [nombre, async (...args: unknown[]) => {
    if (nombre === "tomarIntento") x.antesDeTomar?.();
    return correr(nombre, args);
  }]);
  return { clienteId: d.clienteId, ...Object.fromEntries(metodos) };
}

export const mostradaFalsa = (tx: Transaccion) =>
  crearAlmacenWebMemoria(memoria, (tx as Tx).cliente, (tx as Tx).usuario).ultima();

export const x = {
  peticiones: [] as { ruta: string; cuerpo: URLSearchParams }[],
  /** Se espera mientras el canje está «en el aire». */
  durante: null as null | (() => Promise<void> | void),
  /** Corre dentro de la transacción que guarda, justo antes de validar la sesión. */
  antesDeValidar: null as null | (() => void),
  antesDeTomar: null as null | (() => void),
  estado: 200,
};

async function fetchDeX(entrada: string | URL | Request, opciones: RequestInit = {}): Promise<Response> {
  const ruta = new URL(String(entrada)).pathname.split("/").at(-1)!;
  x.peticiones.push({ ruta, cuerpo: new URLSearchParams(String(opciones.body)) });
  if (ruta === "revoke") return new Response(JSON.stringify({ revoked: true }));
  await x.durante?.();
  const cuerpo = x.estado === 200 ? respuestaToken({ access_token: ACCESO }) : { error: "invalid_request" };
  return new Response(JSON.stringify(cuerpo), { status: x.estado });
}

/** Una sesión nueva; `token` para la cookie. */
export function entrar(usuario: string = USUARIO, cliente: string | null = CLIENTE) {
  const token = nuevoToken();
  mundo.sesiones.set(huellaDe(token), { usuario, cliente });
  return {
    token,
    cookie: `${COOKIE_DE_SESION}=${token}`,
    cerrar: () => void mundo.sesiones.delete(huellaDe(token)),
    cambiarCliente: (otro: string) => void mundo.sesiones.set(huellaDe(token), { usuario, cliente: otro }),
  };
}

export function preparar(): void {
  mundo = crearMundo();
  memoria = crearBase(() => new Date(), AJUSTES_CONEXION);
  x.peticiones = [];
  x.durante = null;
  x.antesDeValidar = null;
  x.antesDeTomar = null;
  x.estado = 200;
  ponerEntorno();
  vi.stubEnv("VIGIA_X_ID_CLIENTE", "app-inventada");
  vi.stubEnv("VIGIA_X_SECRETO_CLIENTE", "secreto-inventado");
  vi.stubEnv("VIGIA_CLAVE_MAESTRA_ACTIVA", "v1");
  vi.stubEnv("VIGIA_CLAVE_MAESTRA_V1", mundo.maestra.toString("base64"));
  vi.stubEnv("VIGIA_CICLO_X_DIA", "7");
  vi.stubGlobal("fetch", fetchDeX);
}

export const pedirPost = (ruta: string, cookie: string | null, cuerpo: unknown, origen: string | null = ORIGEN) =>
  new Request(`https://otro.example/api/x/${ruta}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(origen === null ? {} : { origin: origen }),
      ...(cookie === null ? {} : { cookie }),
    },
    body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
  });

export const pedirGet = (ruta: string, cookie: string | null, consulta = "") =>
  new Request(`https://otro.example/api/x/${ruta}${consulta}`, { headers: cookie === null ? {} : { cookie } });
