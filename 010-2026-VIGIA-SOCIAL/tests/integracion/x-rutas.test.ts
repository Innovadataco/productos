/**
 * Las rutas de X y la condición 5 con la base de verdad: la sesión se valida dentro de la transacción que guarda, el
 * estado no la renueva y cada quien toca solo lo suyo. X siempre simulado; claves y datos inventados.
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { POST as confirmar } from "@/app/api/x/confirmar/route";
import { POST as empezar } from "@/app/api/x/empezar/route";
import { GET as estado } from "@/app/api/x/estado/route";
import { POST as rechazar } from "@/app/api/x/rechazar/route";
import { POST as retirar } from "@/app/api/x/retirar/route";
import { GET as retorno } from "@/app/api/x/retorno/route";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import { crearAlmacenAgenteBase } from "@/conexion-x/almacen-agente-base";
import { crearAlmacenWebBase } from "@/conexion-x/almacen-web-base";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { conClienteDeAgente } from "@/db/con-cliente";
import { elegirCliente, sigueEnLaSesion } from "@/db/sesion";
import { nuevoTokenConHuella } from "@/sesion/token";
import { COOKIE_DE_SESION, ORIGEN, ponerEntorno } from "../apoyo/recorrido-de-acceso";
import { CUENTA, huellas, intento, permiso, uuid } from "../unit/conexion-x/apoyo/escenario";
import { respuestaToken } from "../unit/x/apoyo/oauth-simulado";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, sembrarConexion, volcar } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";
import { sembrarSesion } from "./apoyo/sesiones";
import { conCliente } from "./apoyo/web";

const [A, B] = CLIENTES;
const [YO, OTRO] = A.usuarios;
const MAESTRA = randomBytes(32);
const CODIGO = "senuelo-codigo-77aa";

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;
vi.mock("@/db/prisma", async (original) => ({ ...(await original<object>()), baseDe: async () => app }));

let peticiones: string[];
let durante: null | (() => Promise<unknown>);

async function fetchDeX(entrada: string | URL | Request): Promise<Response> {
  const ruta = new URL(String(entrada)).pathname.split("/").at(-1)!;
  peticiones.push(ruta);
  if (ruta === "revoke") return new Response(JSON.stringify({ revoked: true }));
  await durante?.();
  return new Response(JSON.stringify(respuestaToken()));
}

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 4);
  agente = conectar("AGENTE", 1);
});

beforeEach(async () => {
  peticiones = [];
  durante = null;
  ponerEntorno();
  vi.stubEnv("VIGIA_X_ID_CLIENTE", "app-inventada");
  vi.stubEnv("VIGIA_X_SECRETO_CLIENTE", "secreto-inventado");
  vi.stubEnv("VIGIA_CLAVE_MAESTRA_ACTIVA", "v1");
  vi.stubEnv("VIGIA_CLAVE_MAESTRA_V1", MAESTRA.toString("base64"));
  vi.stubEnv("VIGIA_CICLO_X_DIA", "7");
  vi.stubGlobal("fetch", fetchDeX);
  await sembrarConexion(arranque);
  const llavero = { activa: "v1", claves: new Map([["v1", MAESTRA]]) };
  for (const { id } of CLIENTES) {
    const { sobre } = generarLlaveCliente(id, 1, llavero);
    await arranque.$executeRaw`INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
      VALUES (${id}::text::uuid, 1, ${JSON.stringify(sobre)}::text::jsonb, 'v1')`;
  }
  // El primero también es de B: puede cambiar de cliente.
  await arranque.$executeRawUnsafe(
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${B.id}', '${YO}', 'ejecutivo')`,
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente].map((db) => db?.$disconnect()));
});

async function entrar(usuario: string = YO, cliente: string = A.id) {
  const { token, huella } = nuevoTokenConHuella();
  await sembrarSesion(migrador, { usuario, cliente, huella });
  return {
    token,
    cookie: `${COOKIE_DE_SESION}=${token}`,
    cerrar: () => arranque.$executeRaw`UPDATE sesion SET cerrada_en = now() WHERE huella = ${huella}`,
    usoHace: (minutos: number) => arranque.$transaction([
      arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      arranque.$executeRaw`UPDATE sesion SET ultimo_uso = ultimo_uso - make_interval(mins => ${minutos}::int)
        WHERE huella = ${huella}`,
    ]),
    ultimoUso: async () => {
      const [f] = await arranque.$queryRaw<Array<{ uso: Date }>>`
        SELECT ultimo_uso AS uso FROM sesion WHERE huella = ${huella}`;
      return f!.uso.getTime();
    },
  };
}

const post = async (ruta: (r: Request) => Promise<Response>, cookie: string, cuerpo: unknown) => {
  const r = await ruta(new Request(`${ORIGEN}/api/x`, {
    method: "POST",
    headers: { cookie, origin: ORIGEN, "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  }));
  return (await r.json()) as { estado: string; url?: string };
};
const ver = async (cookie: string) =>
  (await estado(new Request(`${ORIGEN}/api/x/estado`, { headers: { cookie } }))).json() as Promise<unknown>;
const volver = async (cookie: string, consulta: string) =>
  (await retorno(new Request(`${ORIGEN}/api/x/retorno${consulta}`, { headers: { cookie } }))).headers.get("location");

async function empezado(cookie: string): Promise<string> {
  const r = await post(empezar, cookie, {});
  expect(r.estado).toBe("listo");
  return `?state=${new URL(r.url!).searchParams.get("state")}&code=${CODIGO}`;
}

/** Lo que haría el agente: dice qué cuenta entró. */
async function identificar(): Promise<string> {
  const cola = crearAlmacenAgenteBase({
    clienteId: A.id, ahora: () => new Date(), ajustes: AJUSTES_CONEXION,
    enTransaccion: (fn) => conClienteDeAgente(A.id, fn, agente),
  });
  const fila = await cola.tomarIdentificacion(uuid(70));
  expect(await cola.guardarCuenta(uuid(70), CUENTA)).toBe("por_confirmar");
  return fila!.id;
}
const laFila = async () => {
  const filas = await volcar(arranque, A.id);
  expect(filas).toHaveLength(1);
  return filas[0]!;
};

describe("la sesión se valida dentro de la transacción que guarda", () => {
  const web = (token: string, cliente = A.id) =>
    crearAlmacenWebBase({
      clienteId: cliente, ahora: () => new Date(), ajustes: AJUSTES_CONEXION,
      // Sin la puerta de la ruta: así se mide solo la comprobación de dentro.
      enTransaccion: (fn) => conCliente(cliente, YO, fn, app),
      sesionViva: (tx) => sigueEnLaSesion(tx, token, { usuarioId: YO, clienteId: cliente }),
    });
  async function canjeando(token: string): Promise<string> {
    const almacen = web(token);
    expect(await almacen.guardarIntento(intento(1))).toBe("guardado");
    await almacen.tomarIntento(huellas(1), true);
    return uuid(1);
  }

  test("viva: guarda, y de paso la renueva", async () => {
    const yo = await entrar();
    const id = await canjeando(yo.token);
    await yo.usoHace(5);
    const antes = await yo.ultimoUso();

    expect(await web(yo.token).guardarCanje(id, permiso("p", new Date(Date.now() + 3_600_000)))).toBe(true);
    expect(await yo.ultimoUso()).toBeGreaterThan(antes);
  });

  test.each(["cerrada", "en otro cliente"])("%s: no guarda", async (caso) => {
    const yo = await entrar();
    const id = await canjeando(yo.token);
    if (caso === "cerrada") await yo.cerrar();
    else await elegirCliente(yo.token, B.id, app);

    expect(await web(yo.token).guardarCanje(id, permiso("p", new Date(Date.now() + 3_600_000)))).toBe(false);
    expect(await laFila()).toMatchObject({ estado: "canjeando", permisoSobre: null });
  });
});

describe("las rutas", () => {
  test.each(["se cierra la sesión", "se cambia de cliente"])(
    "si mientras X contesta %s: no se guarda y se retira en X",
    async (caso) => {
      const yo = await entrar();
      const consulta = await empezado(yo.cookie);
      durante = () => (caso === "se cierra la sesión" ? yo.cerrar() : elegirCliente(yo.token, B.id, app));

      expect(await volver(yo.cookie, consulta)).toBe(`${ORIGEN}/conectar-x?aviso=sin_sesion`);
      expect(peticiones).toEqual(["token", "revoke", "revoke"]);
      expect(await laFila()).toMatchObject({ estado: "canjeando", permisoSobre: null });
      expect(await volcar(arranque, B.id)).toEqual([]);
    },
  );

  test("el state no vale desde otra sesión ni desde otro cliente, y sirve una vez", async () => {
    const yo = await entrar();
    const consulta = await empezado(yo.cookie);
    const noVale = `${ORIGEN}/conectar-x?aviso=no_vale`;
    for (const ajeno of [await entrar(), await entrar(B.usuarios[0], B.id)]) {
      expect(await volver(ajeno.cookie, consulta)).toBe(noVale);
    }
    expect(await volver(yo.cookie, consulta)).toBe(`${ORIGEN}/conectar-x`);
    expect(await volver(yo.cookie, consulta)).toBe(noVale);
    expect(peticiones).toEqual(["token"]);
  });

  test("quién confirma, rechaza y desconecta", async () => {
    const yo = await entrar();
    await volver(yo.cookie, await empezado(yo.cookie));
    const id = await identificar();
    const [otro, ajeno] = [await entrar(OTRO), await entrar(B.usuarios[0], B.id)];

    for (const quien of [otro, ajeno]) {
      for (const ruta of [confirmar, rechazar, retirar]) {
        expect(await post(ruta, quien.cookie, { id })).toEqual({ estado: "no_vale" });
      }
    }
    expect(await post(confirmar, yo.cookie, { id })).toEqual({ estado: "conectada" });
    expect(await post(rechazar, yo.cookie, { id })).toEqual({ estado: "no_vale" });
    // Con la configuración dañada se tiene que poder desconectar.
    vi.stubEnv("VIGIA_CLAVE_MAESTRA_V1", "roto");
    expect(await ver(otro.cookie)).toMatchObject({ conexion: { situacion: "conectada" } });
    expect(await post(retirar, otro.cookie, { id })).toEqual({ estado: "retirando" });
    expect(await laFila()).toMatchObject({ estado: "por_retirar", motivo: "pedido" });
    // La web no puede escribir en la auditoría: lo hace un disparador, a nombre de quien tiene la sesión.
    const lineas = await arranque.$queryRaw`SELECT accion, actor_id::text AS actor FROM auditoria
      WHERE cliente_id = ${A.id}::text::uuid AND accion LIKE 'X\\_%' ORDER BY en, accion`;
    expect(lineas).toEqual([{ accion: "X_CONECTADA", actor: YO }, { accion: "X_RETIRO_PEDIDO", actor: OTRO }]);
  });

  test("el estado no renueva la sesión ni entrega permiso, turno ni id de la cuenta", async () => {
    const yo = await entrar();
    await volver(yo.cookie, await empezado(yo.cookie));
    await identificar();
    await yo.usoHace(5);
    const antes = await yo.ultimoUso();

    const visto = await ver(yo.cookie);
    expect(visto).toMatchObject({ estado: "conexion", conexion: { situacion: "por_confirmar", puedeConfirmar: true } });
    for (const oculto of [CUENTA.id, "permiso", "sobre", "turno"]) expect(JSON.stringify(visto)).not.toContain(oculto);
    expect(await yo.ultimoUso()).toBe(antes);
    const ajeno = await entrar(B.usuarios[0], B.id);
    expect(await ver(ajeno.cookie)).toEqual({ estado: "conexion", conexion: { situacion: "sin_conectar" } });
  });
});
