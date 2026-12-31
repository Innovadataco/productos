/** F7: las siete rutas de la entrada, con las funciones del 1b y una base falsa. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as sesion from "@/acceso/sesion";
import { POST as cliente } from "@/app/api/acceso/cliente/route";
import * as rutaCliente from "@/app/api/acceso/cliente/route";
import * as enlace from "@/app/api/acceso/enlace/route";
import * as entradaEmpezar from "@/app/api/acceso/entrada/empezar/route";
import * as entradaTerminar from "@/app/api/acceso/entrada/terminar/route";
import * as registroEmpezar from "@/app/api/acceso/registro/empezar/route";
import * as registroTerminar from "@/app/api/acceso/registro/terminar/route";
import * as salir from "@/app/api/acceso/salir/route";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { crearBaseDeAcceso, type BaseDeAcceso } from "../../apoyo/base-de-acceso";
import { capturarRegistro, COOKIE_DE_SESION, ORIGEN, ponerEntorno } from "../../apoyo/recorrido-de-acceso";

let base: BaseDeAcceso;
vi.mock("@/db/prisma", () => ({ baseDe: async () => base.db }));

const USUARIO = "ffffffff-ffff-ffff-ffff-ffffffffffff";
const UNO = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const DOS = "dddddddd-dddd-dddd-dddd-dddddddddddd";
const RUTAS = { enlace, entradaEmpezar, entradaTerminar, registroEmpezar, registroTerminar, salir, cliente: rutaCliente };

let cookie: string;

beforeEach(() => {
  base = crearBaseDeAcceso();
  ponerEntorno();
  capturarRegistro();
  const token = nuevoToken();
  cookie = `${COOKIE_DE_SESION}=${token}`;
  const venceEn = new Date(Date.now() + 3_600_000);
  base.sesiones.push({ huella: huellaDeToken(token)!, usuario: USUARIO, cliente: null, venceEn, inactiva: false });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function pedido(cuerpo: string, { origen = ORIGEN as string | null, cookies = null as string | null } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  if (origen !== null) headers.set("origin", origen);
  if (cookies !== null) headers.set("cookie", cookies);
  return new Request("https://otro.example/x", { method: "POST", headers, body: cuerpo });
}
const conClientes = (...ids: string[]) => base.clientes.set(USUARIO, ids.map((id) => ({ id, nombre: `Nombre de ${id}` })));
const elegir = (opciones = {}) => cliente(pedido("{}", { cookies: cookie, ...opciones }));

describe.each(Object.entries(RUTAS))("ruta %s", (_, ruta) => {
  test("solo POST", () => {
    expect(Object.keys(ruta).filter((n) => /^(GET|HEAD|PUT|PATCH|DELETE|OPTIONS|POST)$/.test(n))).toEqual(["POST"]);
  });

  test.each([null, "https://ajeno.example", "null"])("con Origin %j responde 403 sin guardarse", async (origen) => {
    const r = await ruta.POST(pedido("{}", { origen }));

    expect([r.status, r.headers.get("cache-control"), r.headers.getSetCookie()]).toEqual([403, "no-store", []]);
    expect(await r.json()).toEqual({ estado: "origen_no_permitido" });
  });

  test("sin configuración responde 503, antes de mirar el origen", async () => {
    vi.stubEnv("VIGIA_ORIGEN", "");

    const r = await ruta.POST(pedido("{}", { origen: "https://ajeno.example" }));

    expect([r.status, r.headers.get("cache-control")]).toEqual([503, "no-store"]);
  });
});

describe("cuerpo inválido", () => {
  // `salir` no lee cuerpo: es la función del 1b.
  test.each(Object.entries(RUTAS).filter(([nombre]) => nombre !== "salir"))("%s responde 400", async (_, ruta) => {
    const r = await ruta.POST(pedido("no es json"));

    expect([r.status, r.headers.get("cache-control")]).toEqual([400, "no-store"]);
  });
});

describe("cliente", () => {
  test.each([
    ["sin_cliente", []],
    ["varios_clientes", [UNO, DOS]],
  ])("%s: solo el estado, y no se elige", async (estado, ids) => {
    conClientes(...ids);
    const eleccion = vi.spyOn(sesion, "elegirClienteDeSesion");

    const r = await elegir();

    expect([r.status, r.headers.get("cache-control"), r.headers.getSetCookie()]).toEqual([200, "no-store", []]);
    expect(await r.text()).toBe(JSON.stringify({ estado }));
    expect(eleccion).not.toHaveBeenCalled();
  });

  test("con uno lo elige y deja pasar la cookie nueva", async () => {
    conClientes(UNO);

    const r = await elegir();

    expect(await r.text()).toBe('{"estado":"elegido"}');
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.getSetCookie()).toEqual([expect.stringContaining(`${COOKIE_DE_SESION}=`)]);
    expect(r.headers.getSetCookie()[0]).not.toContain(cookie);
    expect(base.sesiones.map((s) => s.cliente)).toEqual([UNO]);
  });

  test("un clienteId en el cuerpo se ignora: manda la sesión", async () => {
    conClientes(UNO);
    const r = await cliente(pedido(JSON.stringify({ clienteId: DOS }), { cookies: cookie }));

    expect(await r.text()).toBe('{"estado":"elegido"}');
    expect(base.sesiones.map((s) => s.cliente)).toEqual([UNO]);
  });

  test("sin sesión", async () => {
    conClientes(UNO);

    const r = await elegir({ cookies: null });

    expect([await r.text(), r.headers.get("cache-control")]).toEqual(['{"estado":"sin_sesion"}', "no-store"]);
  });
});
