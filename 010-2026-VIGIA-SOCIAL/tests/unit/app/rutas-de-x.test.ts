/** Las seis rutas de X: el orden de rechazos, quién puede qué y lo que nunca sale. X siempre simulado. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as rutaConfirmar from "@/app/api/x/confirmar/route";
import * as rutaEmpezar from "@/app/api/x/empezar/route";
import * as rutaEstado from "@/app/api/x/estado/route";
import * as rutaRechazar from "@/app/api/x/rechazar/route";
import * as rutaRetirar from "@/app/api/x/retirar/route";
import * as rutaRetorno from "@/app/api/x/retorno/route";
import { capturarRegistro, ORIGEN } from "../../apoyo/recorrido-de-acceso";
import { CUENTA, uuid } from "../conexion-x/apoyo/escenario";
import {
  ACCESO, CLIENTE, CODIGO, entrar, memoria, mundo, OTRO_CLIENTE, OTRO_USUARIO, pedirGet, pedirPost, preparar, USUARIO, x,
} from "./apoyo-rutas-de-x";

vi.mock("@/db/prisma", async () => {
  const apoyo = await import("./apoyo-rutas-de-x");
  return { baseDe: async () => apoyo.mundo.prisma };
});
vi.mock("@/conexion-x/almacen-web-base", async () => {
  const apoyo = await import("./apoyo-rutas-de-x");
  return { crearAlmacenWebBase: apoyo.almacenFalso, leerMostrada: apoyo.mostradaFalsa };
});

let lineas: string[];
beforeEach(() => {
  preparar();
  lineas = capturarRegistro();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ID = uuid(1);
const AJENO = "a".repeat(43);
type Post = readonly [string, { readonly POST: (r: Request) => Promise<Response> }, object];
const POSTS: readonly [Post, Post, Post, Post] = [
  ["empezar", rutaEmpezar, {}],
  ["confirmar", rutaConfirmar, { id: ID }],
  ["rechazar", rutaRechazar, { id: ID }],
  ["retirar", rutaRetirar, { id: ID }],
];

const cuerpoDe = async (r: Response) => ({ codigo: r.status, cuerpo: (await r.json()) as unknown });
const post = (ruta: Post, cookie: string | null, cuerpo: unknown = ruta[2], origen?: string | null) =>
  ruta[1].POST(pedirPost(ruta[0], cookie, cuerpo, origen)).then(cuerpoDe);
const estado = (cookie: string | null) => rutaEstado.GET(pedirGet("estado", cookie)).then(cuerpoDe);
const retorno = (cookie: string | null, consulta: string) =>
  rutaRetorno.GET(pedirGet("retorno", cookie, consulta));

async function empezado(cookie: string): Promise<{ url: URL; consulta: string }> {
  const r = await rutaEmpezar.POST(pedirPost("empezar", cookie, {}));
  const cuerpo = (await r.json()) as { estado: string; url: string };
  expect(cuerpo.estado).toBe("listo");
  const url = new URL(cuerpo.url);
  return { url, consulta: `?state=${url.searchParams.get("state")}&code=${CODIGO}` };
}
const filaUnica = () => {
  const filas = memoria.deCliente(CLIENTE);
  expect(filas).toHaveLength(1);
  return filas[0]!;
};
/** Lo que haría el agente: dice qué cuenta entró. */
function identificar(): string {
  const f = filaUnica();
  memoria.cambiar("agente", f, { estado: "por_confirmar", cuenta: CUENTA, venceEn: new Date(Date.now() + 600_000) });
  return f.id;
}
const deRetorno = (r: Response) => ({
  codigo: r.status,
  destino: r.headers.get("location"),
  cache: r.headers.get("cache-control"),
  referente: r.headers.get("referrer-policy"),
});
const aviso = (nombre: string | null) => ({
  codigo: 303,
  destino: `${ORIGEN}/conectar-x${nombre ? `?aviso=${nombre}` : ""}`,
  cache: "no-store",
  referente: "no-referrer",
});

test("cada ruta tiene sus métodos y ninguno más", () => {
  const metodos = (ruta: object) => Object.keys(ruta).filter((n) => /^(GET|HEAD|PUT|PATCH|DELETE|OPTIONS|POST)$/.test(n)).sort();

  expect(POSTS.map(([, ruta]) => metodos(ruta))).toEqual([["POST"], ["POST"], ["POST"], ["POST"]]);
  expect([metodos(rutaEstado), metodos(rutaRetorno)]).toEqual([["GET"], ["GET", "HEAD"]]);
});

describe.each(POSTS)("POST %s: el orden de los rechazos", (...ruta) => {
  test("sin configuración: 503, antes que el origen", async () => {
    vi.stubEnv("VIGIA_ORIGEN", "");
    expect(await post(ruta, entrar().cookie, ruta[2], "https://ajeno.example")).toEqual({
      codigo: 503, cuerpo: { estado: "no_disponible" },
    });
    expect(mundo.sql).toEqual([]);
  });

  test.each([["https://ajeno.example"], [null]])("origen %s: 403, antes que la forma", async (origen) => {
    expect(await post(ruta, entrar().cookie, "no es JSON", origen)).toEqual({
      codigo: 403, cuerpo: { estado: "origen_no_permitido" },
    });
    expect(mundo.sql).toEqual([]);
  });

  test("cuerpo malo: 400 sin tocar la base", async () => {
    const malos = ruta[0] === "empezar" ? ["{", "[]", "1"] : ["{", "{}", '{"id":"1"}', '{"id":7}', `["${ID}"]`];
    for (const cuerpo of malos) {
      expect(await post(ruta, entrar().cookie, cuerpo)).toEqual({ codigo: 400, cuerpo: { estado: "pedido_invalido" } });
    }
    expect(mundo.sql).toEqual([]);
  });

  test.each([
    ["sin cookie", () => null],
    ["con una sesión que no existe", () => `__Host-vigia_sesion=${"a".repeat(43)}`],
    ["con una cookie mal formada", () => "__Host-vigia_sesion=abc"],
    ["sin cliente elegido", () => entrar(USUARIO, null).cookie],
  ])("%s: sin_sesion", async (_caso, cookie) => {
    expect(await post(ruta, cookie())).toEqual({ codigo: 200, cuerpo: { estado: "sin_sesion" } });
    expect(x.peticiones).toEqual([]);
  });

  test("con la base caída: 503 y queda en el registro sin su mensaje", async () => {
    mundo.estado.caida = new TypeError("clave-secreta-de-la-base");
    expect(await post(ruta, entrar().cookie)).toEqual({ codigo: 503, cuerpo: { estado: "no_disponible" } });
    expect(lineas.join("")).toContain("conexion_x");
    expect(lineas.join("")).not.toContain("clave-secreta");
  });
});

/** Deja atascadas `n` peticiones y devuelve cómo soltarlas. */
async function atascar(n: number, cookie: string) {
  let soltar = () => {};
  mundo.estado.atasco = new Promise<void>((resolver) => void (soltar = resolver));
  const colgadas = Array.from({ length: n }, () => estado(cookie));
  await vi.waitFor(() => expect(mundo.sql.length).toBeGreaterThanOrEqual(n));
  return async () => {
    mundo.estado.atasco = null;
    soltar();
    await Promise.all(colgadas);
  };
}

describe("los cupos", () => {
  test("sin lugar: 429 en los POST y en el estado, y el retorno sigue teniendo el suyo", async () => {
    const { cookie } = entrar();
    const soltar = await atascar(8, cookie);
    const ocupado = { codigo: 429, cuerpo: { estado: "ocupado" } };

    for (const ruta of POSTS) expect(await post(ruta, cookie)).toEqual(ocupado);
    expect(await estado(cookie)).toEqual(ocupado);
    mundo.estado.atasco = null;
    expect(deRetorno(await retorno(cookie, `?state=${AJENO}&code=c`))).toEqual(aviso("no_vale"));
    await soltar();
  });

  test("retorno sin lugar: «fallo», sin gastar el intento", async () => {
    const { cookie } = entrar();
    const { consulta } = await empezado(cookie);
    let soltar = () => {};
    mundo.estado.atasco = new Promise<void>((resolver) => void (soltar = resolver));
    const colgadas = Array.from({ length: 8 }, () => retorno(cookie, `?state=${AJENO}&code=c`));

    expect(deRetorno(await retorno(cookie, consulta))).toEqual(aviso("fallo"));
    mundo.estado.atasco = null;
    soltar();
    await Promise.all(colgadas);
    expect(deRetorno(await retorno(cookie, consulta))).toEqual(aviso(null));
  });
});

describe("conectar de punta a punta", () => {
  test("empezar, volver, confirmar, ver y que otro usuario desconecte", async () => {
    const yo = entrar();
    const { url, consulta } = await empezado(yo.cookie);
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGEN}/api/x/retorno`);

    expect(deRetorno(await retorno(yo.cookie, consulta))).toEqual(aviso(null));
    expect(filaUnica().estado).toBe("identificando");
    const id = identificar();
    expect(await post(POSTS[1], yo.cookie, { id })).toEqual({ codigo: 200, cuerpo: { estado: "conectada" } });

    const visto = await estado(yo.cookie);
    expect(visto).toEqual({
      codigo: 200,
      cuerpo: {
        estado: "conexion",
        conexion: {
          situacion: "conectada", id, cuenta: { usuario: CUENTA.usuario, nombre: CUENTA.nombre },
          desde: expect.any(String),
        },
      },
    });
    for (const oculto of [CUENTA.id, ACCESO, "permiso", "turno", "sobre"]) {
      expect(JSON.stringify(visto)).not.toContain(oculto);
    }

    const otro = entrar(OTRO_USUARIO);
    expect(await post(POSTS[3], otro.cookie, { id })).toEqual({ codigo: 200, cuerpo: { estado: "retirando" } });
    expect(filaUnica()).toMatchObject({ estado: "por_retirar", motivo: "pedido" });
  });

  test("otro usuario del cliente no confirma ni rechaza; otro cliente, nada", async () => {
    const yo = entrar();
    const { consulta } = await empezado(yo.cookie);
    await retorno(yo.cookie, consulta);
    const id = identificar();
    const noVale = { codigo: 200, cuerpo: { estado: "no_vale" } };

    for (const ajeno of [entrar(OTRO_USUARIO), entrar(USUARIO, OTRO_CLIENTE)]) {
      for (const ruta of [POSTS[1], POSTS[2], POSTS[3]]) expect(await post(ruta, ajeno.cookie, { id })).toEqual(noVale);
    }
    expect(filaUnica().estado).toBe("por_confirmar");
    expect(await post(POSTS[2], yo.cookie, { id })).toEqual({ codigo: 200, cuerpo: { estado: "retirando" } });
    expect(filaUnica()).toMatchObject({ estado: "por_retirar", motivo: "rechazada" });
  });

  test("del navegador solo entra el id: lo demás se ignora", async () => {
    const yo = entrar();
    const { consulta } = await empezado(yo.cookie);
    await retorno(yo.cookie, consulta);
    const id = identificar();
    const colado = { id, clienteId: OTRO_CLIENTE, usuarioId: OTRO_USUARIO };

    expect(await post(POSTS[1], yo.cookie, colado)).toEqual({ codigo: 200, cuerpo: { estado: "conectada" } });
  });
});

describe("GET estado", () => {
  test("mira la sesión sin renovarla y en solo lectura", async () => {
    expect(await estado(entrar().cookie)).toEqual({
      codigo: 200, cuerpo: { estado: "conexion", conexion: { situacion: "sin_conectar" } },
    });
    const sql = mundo.sql.join("\n");
    expect(sql).toContain("vs010_sesion_mirar");
    expect(sql).not.toContain("vs010_sesion_validar");
    expect(sql).toContain("SET TRANSACTION READ ONLY");
  });

  test("lo vencido se muestra como quedará, sin escribirlo", async () => {
    const yo = entrar();
    const { consulta } = await empezado(yo.cookie);
    await retorno(yo.cookie, consulta);
    memoria.filas.set(filaUnica().id, { ...filaUnica(), venceEn: new Date(0) });

    expect(await estado(yo.cookie)).toMatchObject({ cuerpo: { conexion: { situacion: "retirando" } } });
    expect(filaUnica().estado).toBe("identificando");
  });

  test.each([
    ["sin cookie", () => null],
    ["sin cliente elegido", () => entrar(USUARIO, null).cookie],
  ])("%s: sin_sesion", async (_caso, cookie) => {
    expect(await estado(cookie())).toEqual({ codigo: 200, cuerpo: { estado: "sin_sesion" } });
  });

  test("sin configuración o con la base caída: 503", async () => {
    const { cookie } = entrar();
    const caido = { codigo: 503, cuerpo: { estado: "no_disponible" } };
    mundo.estado.caida = new TypeError("base");
    expect(await estado(cookie)).toEqual(caido);
    mundo.estado.caida = null;
    vi.stubEnv("VIGIA_ORIGEN", "");
    expect(await estado(cookie)).toEqual(caido);
  });

  test("la respuesta no se guarda en caché", async () => {
    const r = await rutaEstado.GET(pedirGet("estado", entrar().cookie));
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
});

describe("el retorno", () => {
  test("sin sesión, sin cliente, state ajeno o denegado: su aviso, con las dos cabeceras", async () => {
    const yo = entrar();
    expect(deRetorno(await retorno(null, `?state=${AJENO}&code=b`))).toEqual(aviso("sin_sesion"));
    expect(deRetorno(await retorno(entrar(USUARIO, null).cookie, `?state=${AJENO}&code=b`))).toEqual(aviso("sin_sesion"));
    expect(deRetorno(await retorno(yo.cookie, `?state=${AJENO}&code=b`))).toEqual(aviso("no_vale"));
    const { url } = await empezado(yo.cookie);
    const negada = `?state=${url.searchParams.get("state")}&error=access_denied`;
    expect(deRetorno(await retorno(yo.cookie, negada))).toEqual(aviso("denegada"));
  });

  test("dos veces, o desde otra sesión u otro cliente: no_vale y un solo canje", async () => {
    const yo = entrar();
    const { consulta } = await empezado(yo.cookie);
    for (const ajeno of [entrar(), entrar(USUARIO, OTRO_CLIENTE)]) {
      expect(deRetorno(await retorno(ajeno.cookie, consulta))).toEqual(aviso("no_vale"));
    }
    expect(deRetorno(await retorno(yo.cookie, consulta))).toEqual(aviso(null));
    expect(deRetorno(await retorno(yo.cookie, consulta))).toEqual(aviso("no_vale"));
    expect(x.peticiones.filter((p) => p.ruta === "token")).toHaveLength(1);
  });

  test("vencido: no_vale", async () => {
    const yo = entrar();
    const { consulta } = await empezado(yo.cookie);
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ["Date"] });
    expect(deRetorno(await retorno(yo.cookie, consulta))).toEqual(aviso("no_vale"));
    expect(x.peticiones).toEqual([]);
  });

  test("sin configuración de acceso: 503 con las dos cabeceras", async () => {
    vi.stubEnv("VIGIA_ORIGEN", "");
    const r = await retorno(entrar().cookie, `?state=${AJENO}&code=b`);
    expect(deRetorno(r)).toEqual({ codigo: 503, destino: null, cache: "no-store", referente: "no-referrer" });
  });

  test("HEAD no gasta nada y lleva las cabeceras", async () => {
    const r = await rutaRetorno.HEAD();
    expect(deRetorno(r)).toEqual({ codigo: 405, destino: null, cache: "no-store", referente: "no-referrer" });
    expect(mundo.sql).toEqual([]);
  });

  test.each([
    ["X rechaza el canje", () => void (x.estado = 400)],
    ["la base falla al volver", () => void (mundo.estado.caida = new TypeError(`fila ${CODIGO} ${ACCESO}`))],
  ])("%s: «fallo», y ni el código, ni el state ni la dirección salen", async (_caso, romper) => {
    const yo = entrar();
    const { url, consulta } = await empezado(yo.cookie);
    romper();
    const r = await retorno(yo.cookie, consulta);
    expect(deRetorno(r)).toEqual(aviso("fallo"));
    const salidas = `${lineas.join("")} ${await r.text()} ${JSON.stringify([...r.headers])}`;
    for (const secreto of [CODIGO, url.searchParams.get("state")!, ACCESO, "otro.example", "/api/x/retorno"]) {
      expect(salidas).not.toContain(secreto);
    }
  });

  test.each([
    ["se cierra la sesión", (s: ReturnType<typeof entrar>) => s.cerrar()],
    ["se cambia de cliente", (s: ReturnType<typeof entrar>) => s.cambiarCliente(OTRO_CLIENTE)],
  ])("si mientras X contesta %s: no se guarda y se retira en X", async (_caso, hacer) => {
    const yo = entrar();
    const { consulta } = await empezado(yo.cookie);
    x.durante = () => hacer(yo);

    expect(deRetorno(await retorno(yo.cookie, consulta))).toEqual(aviso("sin_sesion"));
    expect(x.peticiones.map((p) => p.ruta)).toEqual(["token", "revoke", "revoke"]);
    expect(filaUnica()).toMatchObject({ estado: "canjeando", permisoSobre: null });
    expect(memoria.deCliente(OTRO_CLIENTE)).toEqual([]);
  });

  test("si la sesión se cierra justo antes de validarla al guardar: no se guarda y se retira en X", async () => {
    const yo = entrar();
    const { consulta } = await empezado(yo.cookie);
    x.antesDeValidar = () => yo.cerrar();

    expect(deRetorno(await retorno(yo.cookie, consulta))).toEqual(aviso("fallo"));
    expect(x.peticiones.map((p) => p.ruta)).toEqual(["token", "revoke", "revoke"]);
    expect(filaUnica()).toMatchObject({ estado: "canjeando", permisoSobre: null });
  });

  test("si la sesión se cierra justo antes de gastar el intento: «sin_sesion» y no se llama a X", async () => {
    const yo = entrar();
    const { consulta } = await empezado(yo.cookie);
    x.antesDeTomar = () => yo.cerrar();

    expect(deRetorno(await retorno(yo.cookie, consulta))).toEqual(aviso("sin_sesion"));
    expect(x.peticiones).toEqual([]);
  });

  test("pasados 2 minutos: sin aviso, y el canje sigue hasta terminar", async () => {
    const yo = entrar();
    const { consulta } = await empezado(yo.cookie);
    let soltar = () => {};
    // Lo que tarda es la base al guardar: las llamadas a X ya tienen su propio plazo, más corto.
    x.durante = () => void (mundo.estado.atasco = new Promise<void>((resolver) => void (soltar = resolver)));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let respuesta: Response | undefined;
    const pendiente = retorno(yo.cookie, consulta).then((r) => (respuesta = r));

    await vi.advanceTimersByTimeAsync(119_999);
    expect(respuesta).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await pendiente;
    expect(deRetorno(respuesta!)).toEqual(aviso(null));
    expect(filaUnica().estado).toBe("canjeando");
    mundo.estado.atasco = null;
    soltar();
    await vi.waitFor(() => expect(filaUnica().estado).toBe("identificando"));
  });
});
