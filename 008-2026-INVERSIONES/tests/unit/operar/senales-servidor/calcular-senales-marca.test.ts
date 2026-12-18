// E3b (a) · A4 · D1 · `calcularSenales` le pasa al ensamblador el precio de trii CON su marca solo si el pedido trae `precioEscritoPorDueno` (la decisión del servidor, `leerPedidoSimulacion`) y hay precio actual; el resto, null.
// La regla «hay precio y no hay instante de Yahoo» NO es respaldo: un precio actual sin marca (con o sin `instanteYahoo`) no cuenta. Rojo primero. Datos FICTICIOS.
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const senalesDelDueno = vi.hoisted(() => vi.fn());
vi.mock("@/operar/senales-servidor/ensamblar", () => ({ senalesDelDueno }));

import { calcularSenales } from "@/operar/guardadas/simular-y-guardar";
import { leerPedidoSimulacion, type PedidoSimulacion } from "@/operar/pantalla/entrada";

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CUERPO = { instrumentoId: ID, lado: "COMPRAR", cantidad: "10", precioLimite: "2000", comisionista: "TRII", saldoComisionista: "", precioActual: "2.010" };
const pedidoDe = (extra: Record<string, string>): PedidoSimulacion => {
  const r = leerPedidoSimulacion({ ...CUERPO, ...extra });
  if (r === null || !r.ok) throw new Error("el pedido ficticio no se leyó");
  return r.valor;
};
const hecha = { entradas: { estado: { posiciones: [{ instrumentoId: ID, nemotecnico: "FICTA", cantidad: 0n }] }, contexto: { hoy: new Date("2027-03-17T00:00:00Z"), tarifas: {} } } } as never;
const opcional = async <T>(fn: () => Promise<T>) => ({ ok: true as const, valor: await fn() });
const precioTriiQueRecibio = async (pedido: PedidoSimulacion): Promise<unknown> => {
  senalesDelDueno.mockClear();
  await calcularSenales({} as never, hecha, pedido, {} as never, { estado: "OCUPADO" }, opcional as never, vi.fn());
  return (senalesDelDueno.mock.calls[0]![1] as { precioTrii?: unknown }).precioTrii;
};

beforeEach(() => {
  senalesDelDueno.mockReset().mockResolvedValue({ version: "senales-v3", lista: [], historia: { usados: 0, noVerificados: 0 } });
});

describe("calcularSenales · la marca «escrito por Jelk» llega al ensamblador", () => {
  it("con la clave «SI» y precio actual: precioTrii = { precio del pedido, escritoPorJelk: true }", async () => {
    const recibido = (await precioTriiQueRecibio(pedidoDe({ precioActualEscritoPorDueno: "SI" }))) as { precio: Prisma.Decimal; escritoPorJelk: boolean };
    expect(recibido.escritoPorJelk).toBe(true);
    expect(recibido.precio).toBeInstanceOf(Prisma.Decimal);
    expect(recibido.precio.toFixed()).toBe("2010");
  });

  it("sin la clave: null (aunque haya precio actual)", async () => {
    expect(await precioTriiQueRecibio(pedidoDe({}))).toBeNull();
  });

  it("sin la clave y CON instante de Yahoo (el precio vino de Yahoo): null; el respaldo «sin instante» ya no cuenta", async () => {
    expect(await precioTriiQueRecibio(pedidoDe({ instanteYahoo: "2027-03-17T14:30:00.000Z" }))).toBeNull();
  });

  it("con la clave pero con otro valor que «SI»: null (solo el valor exacto es la marca)", async () => {
    for (const valor of ["si", "true", "1", "SÍ", ""]) expect(await precioTriiQueRecibio(pedidoDe({ precioActualEscritoPorDueno: valor })), valor).toBeNull();
  });

  it("con la clave «SI» pero SIN precio actual: null (no hay precio que marcar)", async () => {
    expect(await precioTriiQueRecibio(pedidoDe({ precioActual: "", precioActualEscritoPorDueno: "SI" }))).toBeNull();
  });

  it("la marca no cambia el resto de la entrada del ensamblador (instrumento, cantidad y precio de la orden)", async () => {
    await precioTriiQueRecibio(pedidoDe({ precioActualEscritoPorDueno: "SI" }));
    expect(senalesDelDueno.mock.calls[0]![1]).toMatchObject({ instrumentoId: ID, nemotecnico: "FICTA", lado: "COMPRA", cantidad: 10n });
  });
});
