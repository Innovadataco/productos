/** La sesión desde la web (T11): estado, clientes, elegir y salir. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { leerPedido } from "@/acceso/pedido";
import { responder } from "@/acceso/resultado";
import { clientesDeSesion, elegirClienteDeSesion, estadoDeSesion, salir, tokenDeSesion } from "@/acceso/sesion";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { crearBaseDeAcceso, type BaseDeAcceso } from "../../apoyo/base-de-acceso";
import { capturarRegistro, COOKIE_DE_SESION, ORIGEN, ponerEntorno, post, valorDe } from "../../apoyo/recorrido-de-acceso";

let base: BaseDeAcceso;
vi.mock("@/db/prisma", () => ({ baseDe: async () => base.db }));

const USUARIO = "ffffffff-ffff-ffff-ffff-ffffffffffff";
const CLIENTE = "cccccccc-cccc-cccc-cccc-cccccccccccc";
let lineas: string[];
let token: string;
let cookie: string;
let venceEn: Date;

beforeEach(() => {
  base = crearBaseDeAcceso();
  ponerEntorno();
  lineas = capturarRegistro();
  token = nuevoToken();
  cookie = `${COOKIE_DE_SESION}=${token}`;
  venceEn = new Date(Date.now() + 3_600_000);
  base.sesiones.push({ huella: huellaDeToken(token)!, usuario: USUARIO, cliente: null, venceEn, inactiva: false });
  base.clientes.set(USUARIO, [{ id: CLIENTE, nombre: "Cliente Ficticio" }]);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const NO_DISPONIBLE = { codigo: 503, cuerpo: { estado: "no_disponible" }, cookies: [] };
const BORRADA = expect.stringMatching(new RegExp(`^${COOKIE_DE_SESION}=; .*Max-Age=0$`));
const SIN_SESION = [null, "", "otra=1", `${COOKIE_DE_SESION}=corto`, `${COOKIE_DE_SESION}=${"a".repeat(43)}; ${COOKIE_DE_SESION}=b`];

describe("tokenDeSesion", () => {
  test("el de la cookie, o nada", () => {
    expect(tokenDeSesion(`otra=1; ${cookie}`)).toBe(token);
    for (const cabecera of SIN_SESION) expect(tokenDeSesion(cabecera)).toBeNull();
    expect(tokenDeSesion(`${cookie}; ${cookie}`)).toBeNull();
  });
});

describe("estadoDeSesion", () => {
  test("abierta, con cliente y vencimiento", async () => {
    await expect(estadoDeSesion(cookie)).resolves.toEqual({ estado: "abierta", clienteId: null, venceEn });
    base.sesiones[0]!.cliente = CLIENTE;
    await expect(estadoDeSesion(cookie)).resolves.toEqual({ estado: "abierta", clienteId: CLIENTE, venceEn });
  });

  test("cerrada por inactividad", async () => {
    base.sesiones[0]!.inactiva = true;
    await expect(estadoDeSesion(cookie)).resolves.toEqual({ estado: "cerrada", motivo: "inactividad" });
  });

  test("ninguna: sin cookie no toca la base; inventada tampoco es distinta", async () => {
    for (const cabecera of SIN_SESION) await expect(estadoDeSesion(cabecera)).resolves.toEqual({ estado: "ninguna" });
    expect(base.llamadas).toEqual([]);
    await expect(estadoDeSesion(`${COOKIE_DE_SESION}=${nuevoToken()}`)).resolves.toEqual({ estado: "ninguna" });
  });

  test("no_disponible con la base caída, sin el mensaje ni el token en el registro", async () => {
    base.averiar({ funcion: "vs010_sesion_validar", cuando: "antes", error: new Error(`secreto ${token}`) });
    await expect(estadoDeSesion(cookie)).resolves.toEqual({ estado: "no_disponible" });
    expect(lineas.join("")).toContain("error no previsto (Error)");
    expect(lineas.join("")).not.toContain("secreto");
    expect(lineas.join("")).not.toContain(token);
  });
});

describe("clientesDeSesion", () => {
  test("id y nombre, sin cookies", async () => {
    await expect(clientesDeSesion(cookie)).resolves.toEqual({
      codigo: 200,
      cuerpo: { estado: "clientes", clientes: [{ id: CLIENTE, nombre: "Cliente Ficticio" }] },
      cookies: [],
    });
  });

  test("con sesión y sin clientes es una lista vacía, no «sin sesión»", async () => {
    base.clientes.clear();
    await expect(clientesDeSesion(cookie)).resolves.toMatchObject({ cuerpo: { estado: "clientes", clientes: [] } });
  });

  test("sin sesión, inventada o inactiva: sin_sesion", async () => {
    base.sesiones[0]!.inactiva = true;
    for (const cabecera of [...SIN_SESION, cookie, `${COOKIE_DE_SESION}=${nuevoToken()}`]) {
      await expect(clientesDeSesion(cabecera)).resolves.toEqual({ codigo: 200, cuerpo: { estado: "sin_sesion" }, cookies: [] });
    }
    expect(base.funciones()).not.toContain("vs010_sesion_clientes");
  });

  test.each(["vs010_sesion_validar", "vs010_sesion_clientes"])("fallo de la base en %s: 503", async (funcion) => {
    base.averiar({ funcion, cuando: "antes" });
    await expect(clientesDeSesion(cookie)).resolves.toEqual(NO_DISPONIBLE);
  });
});

const FUNCIONES_CON_POST = [
  ["elegirClienteDeSesion", (p: Parameters<typeof salir>[0]) => elegirClienteDeSesion(p, CLIENTE)],
  ["salir", salir],
] as const;

describe.each(FUNCIONES_CON_POST)("%s: configuración y origen", (_nombre, funcion) => {
  test("sin configuración 503; con origen ajeno, null o ausente 403; sin tocar la base", async () => {
    for (const origen of ["https://ajeno.example", "null", null, `${ORIGEN}/`]) {
      await expect(funcion(post({}, cookie, origen))).resolves.toEqual({
        codigo: 403,
        cuerpo: { estado: "origen_no_permitido" },
        cookies: [],
      });
    }
    vi.stubEnv("VIGIA_RP_ID", "");
    await expect(funcion(post({}, cookie, "null"))).resolves.toEqual(NO_DISPONIBLE);
    expect(base.llamadas).toEqual([]);
  });

  test("Host y X-Forwarded-* falsos no cambian nada", async () => {
    const pedir = (origen: string, falso: string) =>
      leerPedido(
        new Request("http://127.0.0.1:5011/x", {
          method: "POST",
          headers: {
            origin: origen,
            cookie,
            host: falso,
            "x-forwarded-host": falso,
            "x-forwarded-proto": "https",
            "content-type": "application/json",
          },
          body: "{}",
        }),
      );
    await expect(funcion(await pedir("https://ajeno.example", "vigia.example"))).resolves.toMatchObject({ codigo: 403 });
    await expect(funcion(await pedir(ORIGEN, "ajeno.example"))).resolves.toMatchObject({ codigo: 200 });
  });
});

describe("elegirClienteDeSesion", () => {
  test("elegido: cookie nueva con el vencimiento de la sesión, y la anterior muere", async () => {
    const resultado = await elegirClienteDeSesion(post({}, cookie), CLIENTE);

    expect(resultado).toMatchObject({ codigo: 200, cuerpo: { estado: "elegido" } });
    const nuevo = valorDe(resultado, COOKIE_DE_SESION);
    expect(nuevo).not.toBe(token);
    expect(resultado.cookies).toEqual([expect.stringMatching(/; SameSite=Lax; Max-Age=(3600|3599)$/)]);
    await expect(estadoDeSesion(cookie)).resolves.toEqual({ estado: "ninguna" });
    await expect(estadoDeSesion(`${COOKIE_DE_SESION}=${nuevo}`)).resolves.toEqual({ estado: "abierta", clienteId: CLIENTE, venceEn });
    expect(JSON.stringify(resultado.cuerpo)).not.toContain(nuevo);
  });

  test("cliente ajeno, mal formado o sin sesión: no_se_pudo, sin cookies y la sesión sigue", async () => {
    const NO = { codigo: 200, cuerpo: { estado: "no_se_pudo" }, cookies: [] };
    await expect(elegirClienteDeSesion(post({}, cookie), "dddddddd-dddd-dddd-dddd-dddddddddddd")).resolves.toEqual(NO);
    await expect(elegirClienteDeSesion(post({}, cookie), "x'; --")).resolves.toEqual(NO);
    await expect(elegirClienteDeSesion(post({}, null), CLIENTE)).resolves.toEqual(NO);
    await expect(estadoDeSesion(cookie)).resolves.toMatchObject({ estado: "abierta" });
  });

  test("se valida antes de elegir, y si la sesión muere entre las dos: no_se_pudo, sin cookie", async () => {
    const soltar = base.retener("vs010_sesion_fijar_cliente");
    const respuesta = elegirClienteDeSesion(post({}, cookie), CLIENTE);
    await vi.waitFor(() => expect(base.funciones()).toEqual(["vs010_sesion_validar", "vs010_sesion_fijar_cliente"]));
    base.sesiones.length = 0;
    soltar();
    await expect(respuesta).resolves.toMatchObject({ cuerpo: { estado: "no_se_pudo" }, cookies: [] });
  });

  test("una sesión que no está viva no elige", async () => {
    base.sesiones[0]!.inactiva = true;
    await expect(elegirClienteDeSesion(post({}, cookie), CLIENTE)).resolves.toMatchObject({ cuerpo: { estado: "no_se_pudo" } });
    expect(base.funciones()).not.toContain("vs010_sesion_fijar_cliente");
  });

  test("si la validación falla, no se rota el token: la persona sigue dentro", async () => {
    base.averiar({ funcion: "vs010_sesion_validar", cuando: "antes" });
    await expect(elegirClienteDeSesion(post({}, cookie), CLIENTE)).resolves.toEqual(NO_DISPONIBLE);
    await expect(estadoDeSesion(cookie)).resolves.toMatchObject({ estado: "abierta", clienteId: null });
  });

  test.each(["vs010_sesion_fijar_cliente", "vs010_sesion_validar"])("fallo de la base en %s: 503", async (funcion) => {
    base.averiar({ funcion, cuando: "antes" });
    await expect(elegirClienteDeSesion(post({}, cookie), CLIENTE)).resolves.toEqual(NO_DISPONIBLE);
  });
});

describe("salir", () => {
  test("cierra y borra la cookie", async () => {
    await expect(salir(post({}, cookie))).resolves.toEqual({ codigo: 200, cuerpo: { estado: "fuera" }, cookies: [BORRADA] });
    expect(base.sesiones).toEqual([]);
  });

  test("sin sesión también es fuera, con cualquier cuerpo", async () => {
    for (const cabecera of [...SIN_SESION, `${COOKIE_DE_SESION}=${nuevoToken()}`]) {
      await expect(salir(post(undefined, cabecera))).resolves.toEqual({ codigo: 200, cuerpo: { estado: "fuera" }, cookies: [BORRADA] });
    }
  });

  test("si la base falla: 503 y la cookie se conserva", async () => {
    base.averiar({ funcion: "vs010_sesion_cerrar", cuando: "antes" });
    const resultado = await salir(post({}, cookie));
    expect(resultado).toEqual(NO_DISPONIBLE);
    expect(responder(resultado).headers.get("set-cookie")).toBeNull();
    expect(base.sesiones).toHaveLength(1);
  });
});
