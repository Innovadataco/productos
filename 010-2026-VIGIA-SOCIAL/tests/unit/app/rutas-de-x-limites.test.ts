/** Plazos, cupos, configuración dañada y registro de las rutas de X. X siempre simulado. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cupoDeEntrada, cupoDeRegistro } from "@/acceso/cupo";
import { POST as confirmar } from "@/app/api/x/confirmar/route";
import { POST as empezar } from "@/app/api/x/empezar/route";
import { GET as estado } from "@/app/api/x/estado/route";
import { POST as retirar } from "@/app/api/x/retirar/route";
import { GET as retorno } from "@/app/api/x/retorno/route";
import { AVISOS_RETORNO } from "@/conexion-x/contrato";
import { conSesionDelPedido } from "@/conexion-x/servidor-comun";
import { capturarRegistro, ORIGEN } from "../../apoyo/recorrido-de-acceso";
import { CUENTA, uuid } from "../conexion-x/apoyo/escenario";
import {
  CLIENTE, entrar, memoria, mundo, OTRO_CLIENTE, pedirGet, pedirPost, preparar, USUARIO, x,
} from "./apoyo-rutas-de-x";

vi.mock("@/db/prisma", async () => {
  const apoyo = await import("./apoyo-rutas-de-x");
  return { baseDe: async () => apoyo.mundo.prisma };
});
vi.mock("@/conexion-x/almacen-web-base", async () => {
  const apoyo = await import("./apoyo-rutas-de-x");
  return { crearAlmacenWebBase: apoyo.almacenFalso, leerMostrada: apoyo.mostradaFalsa };
});

const AJENO = "a".repeat(43);
let lineas: string[];
let reloj = 0;
beforeEach(() => {
  // El registro calla lo repetido en el mismo minuto: cada prueba empieza en otro.
  reloj += 120_000;
  vi.spyOn(performance, "now").mockReturnValue(reloj);
  preparar();
  lineas = capturarRegistro();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const volver = (cookie: string | null, consulta: string) => retorno(pedirGet("retorno", cookie, consulta));
const destino = async (cookie: string | null, consulta: string) =>
  (await volver(cookie, consulta)).headers.get("location");
const aviso = (nombre: string) => `${ORIGEN}/conectar-x?aviso=${nombre}`;

async function empezado(cookie: string): Promise<string> {
  const r = (await (await empezar(pedirPost("empezar", cookie, {}))).json()) as { url: string };
  return `?state=${new URL(r.url).searchParams.get("state")}&code=senuelo`;
}

/** La base no contesta hasta `soltar`; con `error`, falla al soltarla. */
function colgarLaBase() {
  let soltar: (error?: Error) => void = () => {};
  mundo.estado.atasco = new Promise<void>((resolver, rechazar) => {
    soltar = (error) => (error ? rechazar(error) : resolver());
  });
  return (error?: Error) => {
    mundo.estado.atasco = null;
    soltar(error);
  };
}
const averias = () => lineas.filter((l) => l.includes("conexion_x"));
const cuerpoDe = async (r: Promise<Response>) => {
  const respuesta = await r;
  return { codigo: respuesta.status, cuerpo: (await respuesta.json()) as unknown };
};
const postRetirar = (cookie: string) => retirar(pedirPost("retirar", cookie, { id: uuid(1) }));

describe("el retorno sin un state con su forma", () => {
  test.each([
    ["sin state", "?code=c"],
    ["dos state", `?state=${AJENO}&state=${AJENO}`],
    ["vacío", "?state=&code=c"],
    ["corto", `?state=${"a".repeat(42)}`],
    ["largo", `?state=${"a".repeat(44)}`],
    ["con otros signos", `?state=${"a".repeat(42)}!`],
  ])("%s: «no_vale» sin tocar la base ni la sesión", async (_caso, consulta) => {
    expect(await destino(entrar().cookie, consulta)).toBe(aviso("no_vale"));
    expect(await destino(null, consulta)).toBe(aviso("no_vale"));
    expect(mundo.sql).toEqual([]);
  });

  test("el que genera «empezar» sí pasa", async () => {
    const yo = entrar();
    expect(await destino(yo.cookie, await empezado(yo.cookie))).toBe(`${ORIGEN}/conectar-x`);
  });
});

describe("el retorno con la configuración dañada no gasta el intento", () => {
  test.each([
    ["sin las llaves de la app", "VIGIA_X_SECRETO_CLIENTE", ""],
    ["con la clave maestra mal escrita", "VIGIA_CLAVE_MAESTRA_V1", "roto"],
    ["con otra clave maestra", "VIGIA_CLAVE_MAESTRA_V1", Buffer.alloc(32, 9).toString("base64")],
  ])("%s", async (_caso, variable, valor) => {
    const yo = entrar();
    const consulta = await empezado(yo.cookie);
    vi.stubEnv(variable, valor);

    expect(await destino(yo.cookie, consulta)).toBe(aviso("fallo"));
    expect(memoria.intentos.size).toBe(1);
    expect(x.peticiones).toEqual([]);
  });
});

describe("el estado", () => {
  test("de otro cliente: sin_conectar", async () => {
    const yo = entrar();
    await volver(yo.cookie, await empezado(yo.cookie));
    const ver = async (cookie: string) => (await estado(pedirGet("estado", cookie))).json() as Promise<unknown>;
    expect(await ver(yo.cookie)).toMatchObject({ conexion: { situacion: "comprobando" } });
    expect(memoria.deCliente(CLIENTE)).toHaveLength(1);

    expect(await ver(entrar(USUARIO, OTRO_CLIENTE).cookie)).toEqual({
      estado: "conexion", conexion: { situacion: "sin_conectar" },
    });
  });
});

describe("los cupos y el plazo", () => {
  test("X lento en las rutas de X no ocupa los cupos de acceso", async () => {
    const { cookie } = entrar();
    const soltar = colgarLaBase();
    const colgadas = [
      ...Array.from({ length: 8 }, () => postRetirar(cookie)),
      ...Array.from({ length: 8 }, () => volver(cookie, `?state=${AJENO}`)),
    ];
    expect((await postRetirar(cookie)).status).toBe(429);

    for (const cupo of [cupoDeEntrada, cupoDeRegistro]) {
      expect(await cupo(async () => 1)).toEqual({ estado: "hecho", valor: 1 });
    }
    soltar();
    await Promise.all(colgadas);
  });

  test("un POST que vence a los 10 s: 503 y una avería sin datos", async () => {
    const yo = entrar();
    const soltar = colgarLaBase();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let respuesta: Response | undefined;
    const pendiente = postRetirar(yo.cookie).then((r) => (respuesta = r));

    await vi.advanceTimersByTimeAsync(9_999);
    expect(respuesta).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await pendiente;
    expect(respuesta!.status).toBe(503);
    expect(averias()).toHaveLength(1);
    expect(averias()[0]).toContain("plazo");
    expect(averias()[0]).not.toContain(yo.token);
    soltar();
  });

  test.each([
    ["un POST", postRetirar, 10_000],
    ["el retorno", (cookie: string) => volver(cookie, `?state=${AJENO}`), 120_000],
  ])("%s que falla después del plazo queda anotado una sola vez", async (_caso, pedir, plazo) => {
    const soltar = colgarLaBase();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pendiente = pedir(entrar().cookie);
    await vi.advanceTimersByTimeAsync(plazo);
    await pendiente;
    expect(averias()).toHaveLength(1);

    soltar(new TypeError("dato-de-la-base"));
    await vi.advanceTimersByTimeAsync(1);
    expect(averias()).toHaveLength(2);
    expect(lineas.join("")).not.toContain("dato-de-la-base");
  });
});

describe("el aviso de configuración dice qué falta, sin valores", () => {
  test.each([
    ["sin día de ciclo", "VIGIA_CICLO_X_DIA", "VIGIA_CICLO_X_DIA", ""],
    ["con un día imposible", "VIGIA_CICLO_X_DIA", "VIGIA_CICLO_X_DIA", "senuelo-dia"],
    ["sin el secreto", "VIGIA_X_SECRETO_CLIENTE", "VIGIA_X_SECRETO_CLIENTE", ""],
    ["con la clave mal escrita", "VIGIA_CLAVE_MAESTRA", "VIGIA_CLAVE_MAESTRA_V1", "senuelo-clave"],
  ])("%s", async (_caso, nombre, variable, valor) => {
    vi.stubEnv(variable, valor);
    await empezar(pedirPost("empezar", entrar().cookie, {}));

    const registro = lineas.join("");
    expect(registro).toContain(nombre);
    for (const oculto of ["senuelo-dia", "senuelo-clave", "secreto-inventado", "app-inventada"]) {
      expect(registro).not.toContain(oculto);
    }
  });
});

test("los avisos del retorno son una lista cerrada, también al correr", () => {
  expect([...AVISOS_RETORNO].sort()).toEqual(["denegada", "fallo", "no_vale", "ocupada", "sin_sesion"]);
  expect(Object.isFrozen(AVISOS_RETORNO)).toBe(true);
});

test("las respuestas se comprueban contra el contrato (lo exige el typecheck)", () => {
  // @ts-expect-error «otra» no es un estado de ninguna ruta de X.
  const mala = () => conSesionDelPedido(null, async () => ({ estado: "otra" }));
  expect(mala).toBeTypeOf("function");
});

describe("la configuración de X en la web", () => {
  const sinConfigurar = { codigo: 200, cuerpo: { estado: "sin_configurar" } };

  test.each([
    ["sin las llaves de la app", { VIGIA_X_ID_CLIENTE: "", VIGIA_X_SECRETO_CLIENTE: "" }],
    ["con media llave de la app", { VIGIA_X_SECRETO_CLIENTE: "" }],
    ["sin clave maestra", { VIGIA_CLAVE_MAESTRA_ACTIVA: "", VIGIA_CLAVE_MAESTRA_V1: "" }],
    ["con la clave maestra mal escrita", { VIGIA_CLAVE_MAESTRA_V1: "no-es-base64" }],
    ["con otra clave maestra", { VIGIA_CLAVE_MAESTRA_V1: Buffer.alloc(32, 9).toString("base64") }],
    ["sin día de ciclo", { VIGIA_CICLO_X_DIA: "" }],
    ["con un día de ciclo imposible", { VIGIA_CICLO_X_DIA: "45" }],
  ])("%s: empezar dice «sin_configurar»", async (_caso, cambios) => {
    for (const [variable, valor] of Object.entries(cambios)) vi.stubEnv(variable, valor);
    expect(await cuerpoDe(empezar(pedirPost("empezar", entrar().cookie, {})))).toEqual(sinConfigurar);
    expect(memoria.intentos.size).toBe(0);
  });

  test("con todo mal escrito se puede mirar el estado y desconectar", async () => {
    const yo = entrar();
    await volver(yo.cookie, await empezado(yo.cookie));
    const [fila] = memoria.deCliente(CLIENTE);
    memoria.cambiar("agente", fila!, { estado: "por_confirmar", cuenta: CUENTA, venceEn: new Date(Date.now() + 600_000) });
    const { id } = fila!;
    await confirmar(pedirPost("confirmar", yo.cookie, { id }));
    for (const variable of ["VIGIA_X_ID_CLIENTE", "VIGIA_CLAVE_MAESTRA_ACTIVA", "VIGIA_CICLO_X_DIA"]) {
      vi.stubEnv(variable, "¿?");
    }
    vi.stubEnv("VIGIA_CLAVE_MAESTRA_V1", "roto");

    expect(await cuerpoDe(estado(pedirGet("estado", yo.cookie)))).toMatchObject({ cuerpo: { conexion: { situacion: "conectada" } } });
    expect(await cuerpoDe(retirar(pedirPost("retirar", yo.cookie, { id })))).toEqual({ codigo: 200, cuerpo: { estado: "retirando" } });
  });
});
