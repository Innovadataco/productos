/** Qué corre cada orden y qué escribe. Cada comando se prueba aparte: aquí se sustituyen. */
import { beforeEach, describe, expect, test, vi } from "vitest";
import { altaEnTransaccion } from "@/comandos/alta";
import { darDeBajaCliente } from "@/comandos/baja-cliente";
import { crearAcceso } from "@/comandos/cuenta/acceso";
import { altaAdminEnTransaccion } from "@/comandos/cuenta/alta-admin";
import { AVISO_DE_BAJA, bajaDeCuentaEnTransaccion } from "@/comandos/cuenta/baja";
import { llavesEnTransaccion } from "@/comandos/cuenta/llaves";
import { purgarCuentas } from "@/comandos/cuenta/purgar";
import { revocarEnTransaccion } from "@/comandos/cuenta/revocar";
import { AVISO_DE_ASCENSO, despachar } from "@/comandos/despacho";
import { borrarLoLeidoEnTransaccion } from "@/comandos/x/borrar-lo-leido";
import { cambiarCuentaEnTransaccion } from "@/comandos/x/cambiar-cuenta";
import { duenaEnTransaccion } from "@/comandos/x/duena";

vi.mock("@/comandos/alta", () => ({ altaEnTransaccion: vi.fn() }));
vi.mock("@/comandos/baja-cliente", () => ({ darDeBajaCliente: vi.fn() }));
vi.mock("@/comandos/x/borrar-lo-leido", () => ({ borrarLoLeidoEnTransaccion: vi.fn() }));
vi.mock("@/comandos/x/cambiar-cuenta", () => ({ cambiarCuentaEnTransaccion: vi.fn() }));
vi.mock("@/comandos/x/duena", () => ({ duenaEnTransaccion: vi.fn() }));
vi.mock("@/comandos/cuenta/acceso", () => ({ crearAcceso: vi.fn() }));
vi.mock("@/comandos/cuenta/alta-admin", () => ({ altaAdminEnTransaccion: vi.fn() }));
vi.mock("@/comandos/cuenta/baja", async (original) => ({
  ...(await original<object>()),
  bajaDeCuentaEnTransaccion: vi.fn(),
}));
vi.mock("@/comandos/cuenta/llaves", () => ({ llavesEnTransaccion: vi.fn() }));
vi.mock("@/comandos/cuenta/purgar", () => ({ purgarCuentas: vi.fn() }));
vi.mock("@/comandos/cuenta/revocar", () => ({ revocarEnTransaccion: vi.fn() }));

const DATOS = { correo: "a@ejemplo.example", operador: "b@ejemplo.example" };
const TX = { marca: "tx" } as never;
const LLAVERO = { activa: "v1", claves: new Map() };

beforeEach(() => vi.resetAllMocks());

function montar() {
  const salida: string[] = [];
  const avisos: string[] = [];
  const deps = {
    env: { VIGIA_RP_ID: "localhost" },
    transaccion: vi.fn((fn: (tx: never) => unknown) => Promise.resolve(fn(TX))) as never,
    llavero: vi.fn(() => LLAVERO),
    leerNumero: vi.fn(async () => ""),
    escribir: (texto: string) => salida.push(texto),
    avisar: (texto: string) => avisos.push(texto),
  };
  return { deps, salida, avisos };
}

describe("despachar", () => {
  test("llaves escribe la lista en una línea", async () => {
    const lista = [{ id: "x", equipo: "Equipo inventado", creada: new Date("2031-05-04T10:30:00.000Z") }];
    vi.mocked(llavesEnTransaccion).mockResolvedValue(lista as never);
    const { deps, salida, avisos } = montar();
    await despachar({ comando: "llaves", datos: DATOS }, deps);
    expect(llavesEnTransaccion).toHaveBeenCalledWith(TX, DATOS);
    expect(salida).toEqual(['[{"id":"x","equipo":"Equipo inventado","creada":"2031-05-04T10:30:00.000Z"}]\n']);
    expect(avisos).toEqual([]);
    expect(deps.llavero).not.toHaveBeenCalled();
  });

  test("revocar-llaves escribe los conteos", async () => {
    vi.mocked(revocarEnTransaccion).mockResolvedValue({ llaves: 1, enlaces: 0, sesiones: 2 });
    const { deps, salida } = montar();
    await despachar({ comando: "revocar-llaves", datos: DATOS }, deps);
    expect(revocarEnTransaccion).toHaveBeenCalledWith(TX, DATOS);
    expect(salida).toEqual(['{"llaves":1,"enlaces":0,"sesiones":2}\n']);
  });

  test("baja-cuenta escribe el id y avisa aparte que no tiene vuelta", async () => {
    vi.mocked(bajaDeCuentaEnTransaccion).mockResolvedValue({ usuarioId: "u" });
    const { deps, salida, avisos } = montar();
    await despachar({ comando: "baja-cuenta", datos: DATOS }, deps);
    expect(salida).toEqual(['{"usuarioId":"u"}\n']);
    expect(avisos).toEqual([`${AVISO_DE_BAJA}\n`]);
  });

  test("purgar recibe la transacción para usarla por tanda", async () => {
    vi.mocked(purgarCuentas).mockResolvedValue({ borradas: 500, quedan: true });
    const { deps, salida } = montar();
    await despachar({ comando: "purgar", datos: { operador: DATOS.operador } }, deps);
    expect(purgarCuentas).toHaveBeenCalledWith({ operador: DATOS.operador }, deps.transaccion);
    expect(deps.transaccion).not.toHaveBeenCalled();
    expect(salida).toEqual(['{"borradas":500,"quedan":true}\n']);
  });

  test("alta-admin, al ascender, escribe cuántas llaves revocó y recuerda el enlace", async () => {
    vi.mocked(altaAdminEnTransaccion).mockResolvedValue({ usuarioId: "u", llavesRevocadas: 0 });
    const { deps, salida, avisos } = montar();
    await despachar({ comando: "alta-admin", datos: DATOS }, deps);
    expect(salida).toEqual(['{"usuarioId":"u","llavesRevocadas":0}\n']);
    expect(avisos).toEqual([`${AVISO_DE_ASCENSO}\n`]);
    expect(AVISO_DE_ASCENSO).toContain("cuenta:acceso");
  });

  test("alta-admin sin ascenso no avisa", async () => {
    vi.mocked(altaAdminEnTransaccion).mockResolvedValue({ usuarioId: "u" });
    const { deps, avisos } = montar();
    await despachar({ comando: "alta-admin", datos: DATOS }, deps);
    expect(avisos).toEqual([]);
  });

  test("si el comando falla no escribe ni avisa", async () => {
    vi.mocked(bajaDeCuentaEnTransaccion).mockRejectedValue(new Error("inventado"));
    const { deps, salida, avisos } = montar();
    await expect(despachar({ comando: "baja-cuenta", datos: DATOS }, deps)).rejects.toThrow("inventado");
    expect([salida, avisos]).toEqual([[], []]);
  });

  test("alta y baja de cliente", async () => {
    vi.mocked(altaEnTransaccion).mockResolvedValue({ clienteId: "c", usuarioId: "u" });
    vi.mocked(darDeBajaCliente).mockResolvedValue({ resultado: { llavesDestruidas: 1 } });
    const { deps, salida } = montar();
    const datos = { nombre: "Cliente Ficticio", correo: DATOS.correo, rol: "ejecutivo" };
    await despachar({ comando: "alta", datos }, deps);
    await despachar({ comando: "baja", clienteId: "c" }, deps);
    expect(altaEnTransaccion).toHaveBeenCalledWith(TX, datos, LLAVERO);
    expect(darDeBajaCliente).toHaveBeenCalledWith(
      { clienteId: "c" },
      {
        transaccion: deps.transaccion, avisar: deps.avisar,
        ahora: expect.any(Function), esperar: expect.any(Function),
      },
    );
    expect(salida).toEqual(['{"clienteId":"c","usuarioId":"u"}\n', '{"llavesDestruidas":1}\n']);
  });

  test.each([
    ["duena", duenaEnTransaccion, { clienteId: "c", usuario: "inventada" }],
    ["cambiar-cuenta", cambiarCuentaEnTransaccion, { clienteId: "c" }],
    ["borrar-lo-leido", borrarLoLeidoEnTransaccion, { clienteId: "c" }],
  ] as const)("%s corre en una transacción y escribe su resultado y su aviso", async (comando, funcion, datos) => {
    vi.mocked(funcion).mockResolvedValue({ resultado: { hecho: true }, aviso: "Quedan cosas." });
    const { deps, salida, avisos } = montar();
    await despachar({ comando, datos } as never, deps);
    expect(funcion).toHaveBeenCalledWith(TX, datos);
    expect(deps.transaccion).toHaveBeenCalledTimes(1);
    expect([salida, avisos]).toEqual([['{"hecho":true}\n'], ["Quedan cosas.\n"]]);
  });

  test("acceso escribe su enlace, no JSON", async () => {
    const { deps, salida } = montar();
    await despachar({ comando: "acceso", datos: DATOS }, deps);
    expect(crearAcceso).toHaveBeenCalledWith(DATOS, {
      env: deps.env,
      transaccion: deps.transaccion,
      escribir: deps.escribir,
    });
    expect(salida).toEqual([]);
  });
});
