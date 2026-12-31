import { describe, expect, it } from "vitest";
import { crearContadorEnMemoria, esContador, type ContadorGasto } from "@/ia/contador";

async function reservado(contador: ContadorGasto, maximo: number): Promise<string> {
  const reserva = await contador.reservar(maximo);
  if (!reserva.ok) throw new Error("no hubo saldo");
  return reserva.id;
}
const nuevo = (gasto = 100, llamadas?: number) => crearContadorEnMemoria({ gasto, llamadas });
const medida = (costo: number, duracionMs = 0) => ({ costo, duracionMs });
const MALOS = [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1];
const conCodigo = (codigo: string) => expect.objectContaining({ codigo });

describe("reservar", () => {
  it("cobra y anota la llamada al reservar, aunque nunca se liquide", async () => {
    const contador = nuevo();
    await reservado(contador, 70);
    expect(contador.resumen()).toEqual({ gastado: 70, llamadas: 1, duracionMs: 0 });
    expect(await contador.reservar(31)).toEqual({ ok: false });
    expect(contador.resumen()).toEqual({ gastado: 70, llamadas: 1, duracionMs: 0 });
  });

  it("admite justo el tope", async () => {
    const contador = nuevo();
    await reservado(contador, 100);
    expect(contador.resumen().gastado).toBe(100);
  });

  it("dos reservas simultáneas con saldo para una: pasa una", async () => {
    const contador = nuevo();
    const reservas = await Promise.all([contador.reservar(60), contador.reservar(60)]);
    expect(reservas.map((r) => r.ok)).toEqual([true, false]);
    expect(contador.resumen().gastado).toBe(60);
  });

  it("con costo cero y gasto tope cero, la reserva pasa", async () => {
    const contador = nuevo(0);
    await reservado(contador, 0);
    await reservado(contador, 0);
    expect(contador.resumen()).toEqual({ gastado: 0, llamadas: 2, duracionMs: 0 });
  });

  it("el tope de llamadas corta, también entre simultáneas y con costo cero", async () => {
    const contador = nuevo(0, 1);
    const reservas = await Promise.all([contador.reservar(0), contador.reservar(0)]);
    expect(reservas.map((r) => r.ok)).toEqual([true, false]);
    expect(contador.resumen().llamadas).toBe(1);
  });

  it("tope de cero llamadas: no pasa ninguna", async () => {
    expect(await nuevo(100, 0).reservar(0)).toEqual({ ok: false });
  });

  it.each(MALOS)("rechaza un máximo %d sin cobrar", async (maximo) => {
    const contador = nuevo();
    await expect(contador.reservar(maximo)).rejects.toEqual(conCodigo("MONTO_INVALIDO"));
    expect(contador.resumen()).toEqual({ gastado: 0, llamadas: 0, duracionMs: 0 });
  });
});

describe("liquidar", () => {
  it("devuelve lo no usado y suma la duración", async () => {
    const contador = nuevo();
    await contador.liquidar(await reservado(contador, 40), medida(20, 1500));
    await contador.liquidar(await reservado(contador, 40), medida(0, 500));
    expect(contador.resumen()).toEqual({ gastado: 20, llamadas: 2, duracionMs: 2000 });
  });

  it("una sola vez por id: repetir lanza y no devuelve saldo", async () => {
    const contador = nuevo();
    const primera = await reservado(contador, 40);
    await reservado(contador, 40);
    await contador.liquidar(primera, medida(10, 5));
    await expect(contador.liquidar(primera, medida(0, 5))).rejects.toEqual(conCodigo("RESERVA_DESCONOCIDA"));
    expect(contador.resumen()).toEqual({ gastado: 50, llamadas: 2, duracionMs: 5 });
  });

  it("un id desconocido, o de otro contador, lanza", async () => {
    const contador = nuevo();
    await reservado(contador, 40);
    const ajeno = await reservado(nuevo(), 40);
    for (const id of ["no-existe", ajeno]) {
      await expect(contador.liquidar(id, medida(0))).rejects.toEqual(conCodigo("RESERVA_DESCONOCIDA"));
    }
    expect(contador.resumen().gastado).toBe(40);
  });

  it.each(MALOS.flatMap((v) => [medida(v), medida(0, v)]))("rechaza la medida %j y la reserva sigue viva", async (mala) => {
    const contador = nuevo();
    const id = await reservado(contador, 40);
    await expect(contador.liquidar(id, mala)).rejects.toEqual(conCodigo("MONTO_INVALIDO"));
    expect(contador.resumen()).toEqual({ gastado: 40, llamadas: 1, duracionMs: 0 });
    await contador.liquidar(id, medida(5, 7));
    expect(contador.resumen()).toEqual({ gastado: 5, llamadas: 1, duracionMs: 7 });
  });

  it("si el real supera la reserva se cobra el real, aunque pase el tope", async () => {
    const contador = nuevo();
    await contador.liquidar(await reservado(contador, 90), medida(130));
    expect(contador.resumen().gastado).toBe(130);
    expect(await contador.reservar(0)).toEqual({ ok: false });
  });

  it("tras un exceso no admite reservas, aunque quede saldo", async () => {
    const contador = nuevo(1000);
    await contador.liquidar(await reservado(contador, 10), medida(11));
    expect(await contador.reservar(1)).toEqual({ ok: false });
  });

  it("un gasto que no cabe en un entero seguro lanza y cierra el contador", async () => {
    const contador = nuevo();
    await reservado(contador, 10);
    const id = await reservado(contador, 10);
    await expect(contador.liquidar(id, medida(Number.MAX_SAFE_INTEGER))).rejects.toEqual(conCodigo("MONTO_INVALIDO"));
    expect(contador.resumen().gastado).toBe(20);
    expect(await contador.reservar(1)).toEqual({ ok: false });
  });

  it("una duración que no cabe en un entero seguro lanza", async () => {
    const contador = nuevo();
    await contador.liquidar(await reservado(contador, 1), medida(0, Number.MAX_SAFE_INTEGER));
    const id = await reservado(contador, 1);
    await expect(contador.liquidar(id, medida(0, 1))).rejects.toEqual(conCodigo("MONTO_INVALIDO"));
    expect(contador.resumen().duracionMs).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe("construcción", () => {
  it.each(MALOS)("rechaza un tope de gasto o de llamadas %d", (tope) => {
    expect(() => crearContadorEnMemoria({ gasto: tope })).toThrow(conCodigo("MONTO_INVALIDO"));
    expect(() => crearContadorEnMemoria({ gasto: 1, llamadas: tope })).toThrow(conCodigo("MONTO_INVALIDO"));
  });

  it("el contador y su resumen están congelados", () => {
    expect(Object.isFrozen(nuevo())).toBe(true);
    expect(Object.isFrozen(nuevo().resumen())).toBe(true);
  });

  it("esContador exige las dos operaciones", () => {
    const nada = async () => undefined;
    expect(esContador(nuevo())).toBe(true);
    expect(esContador({ reservar: nada, liquidar: nada })).toBe(true);
    for (const malo of [null, undefined, 3, "x", {}, { reservar: nada }, { liquidar: nada }, { reservar: 1, liquidar: 2 }]) {
      expect(esContador(malo)).toBe(false);
    }
  });
});
