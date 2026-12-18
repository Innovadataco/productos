// ts #11 (E2') · `calcularSenales` no afirma un hecho que no comprobó: sin la posición operada entre las posiciones del estado (inalcanzable por la ruta: `revisarOperacion` ya da ESPECIE_DESCONOCIDA),
// el nemotécnico quedaría «» y la señal 1 diría SIN_DECRETO sin haberlo mirado. Debe lanzar DENTRO del savepoint de SENALES: null y la degradada SENALES, sin llamar al ensamblador. Datos FICTICIOS.
import { beforeEach, describe, expect, it, vi } from "vitest";

const senalesDelDueno = vi.hoisted(() => vi.fn());
vi.mock("@/operar/senales-servidor/ensamblar", () => ({ senalesDelDueno }));

import { calcularSenales } from "@/operar/guardadas/simular-y-guardar";

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const pedido = { operacion: { instrumentoId: ID, lado: "COMPRAR", cantidad: 10n, precioLimite: { toString: () => "1" } }, punta: undefined } as never;
const hechaCon = (posiciones: unknown[]) => ({ entradas: { estado: { posiciones }, contexto: { hoy: new Date("2027-03-17T00:00:00Z"), tarifas: {} } } }) as never;
/** El mismo contrato que `opcional`: corre, y si lanza devuelve el nombre del error. */
const opcional = async <T>(fn: () => Promise<T>) => {
  try {
    return { ok: true as const, valor: await fn() };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.name : "desconocido" };
  }
};

beforeEach(() => {
  senalesDelDueno.mockReset();
  senalesDelDueno.mockResolvedValue({ version: "senales-v1", lista: [], historia: { usados: 0, noVerificados: 0 } });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("calcularSenales · la especie operada", () => {
  it("sin la posición operada: devuelve null, degrada SENALES con el nombre del error y NO llama al ensamblador (no se afirma SIN_DECRETO sin comprobarlo)", async () => {
    const degradar = vi.fn();
    const r = await calcularSenales({} as never, hechaCon([]), pedido, {} as never, { estado: "OCUPADO" }, opcional, degradar);
    expect(r).toBeNull();
    expect(degradar).toHaveBeenCalledWith("SENALES", "RangeError");
    expect(senalesDelDueno).not.toHaveBeenCalled();
  });
  it("CONTROL · con la posición operada llama al ensamblador con su nemotécnico y no degrada", async () => {
    const degradar = vi.fn();
    const r = await calcularSenales({} as never, hechaCon([{ instrumentoId: ID, nemotecnico: "ACC-FICT", cantidad: 5n }]), pedido, {} as never, { estado: "OCUPADO" }, opcional, degradar);
    expect(r).not.toBeNull();
    expect(degradar).not.toHaveBeenCalled();
    expect(senalesDelDueno.mock.calls[0]![1]).toMatchObject({ nemotecnico: "ACC-FICT", tenencia: 5n });
  });
});
