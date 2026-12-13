// Datos que el servidor le pasa al reloj: la hora del servidor y el calendario serializable (rebanada 8).
import { afterEach, describe, expect, it, vi } from "vitest";
import { CALENDARIO_2027 } from "../bolsa/ayudas";

vi.mock("@/lib/db", () => ({ db: {} }));
const leer = vi.fn();
vi.mock("@/app/_comun/calendario-con-respaldo", () => ({ calendarioConRespaldo: (...a: unknown[]) => leer(...a) }));

afterEach(() => {
  vi.useRealTimers();
  leer.mockReset();
});

describe("aDatosReloj", () => {
  it("serializa el calendario (ordenado) y la hora", async () => {
    const { aDatosReloj } = await import("@/app/_comun/reloj-bolsa/datos-reloj");
    const ahora = new Date("2027-02-10T20:42:10.000Z");
    expect(aDatosReloj(ahora, CALENDARIO_2027)).toEqual({
      ahoraMs: ahora.getTime(),
      noHabiles: ["2027-03-22", "2027-05-06", "2027-05-07"],
      aniosCubiertos: [2027],
      respaldo: false,
    });
  });

  it("marca el respaldo cuando la lectura del calendario cayó", async () => {
    const { aDatosReloj } = await import("@/app/_comun/reloj-bolsa/datos-reloj");
    expect(aDatosReloj(new Date(0), { noHabiles: new Set(), aniosCubiertos: new Set(), respaldo: true }).respaldo).toBe(true);
  });
});

describe("datosReloj", () => {
  it("lee el calendario con respaldo y toma la hora del servidor", async () => {
    vi.useFakeTimers({ now: new Date("2027-02-10T20:42:10.000Z") });
    leer.mockResolvedValue(CALENDARIO_2027);
    const { datosReloj } = await import("@/app/_comun/reloj-bolsa/datos-reloj");
    const d = await datosReloj();
    expect(leer).toHaveBeenCalledWith({}, "reloj");
    expect(d.ahoraMs).toBe(Date.parse("2027-02-10T20:42:10.000Z"));
    expect(d.aniosCubiertos).toEqual([2027]);
  });

  it("cualquier falla de la lectura (no solo de la base) cae al respaldo, sin lanzar", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    leer.mockRejectedValue(new TypeError("no es de la base"));
    const { datosReloj } = await import("@/app/_comun/reloj-bolsa/datos-reloj");
    const d = await datosReloj();
    expect(d).toMatchObject({ noHabiles: [], aniosCubiertos: [], respaldo: true });
  });

  it("una falla síncrona de la lectura también cae al respaldo", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    leer.mockImplementation(() => { throw new Error("síncrona"); });
    const { datosReloj } = await import("@/app/_comun/reloj-bolsa/datos-reloj");
    expect((await datosReloj()).respaldo).toBe(true);
  });

  it("una lectura que no responde en 1.500 ms cae al respaldo y no deja temporizadores", async () => {
    vi.useFakeTimers({ now: new Date("2027-02-10T20:42:10.000Z") });
    leer.mockReturnValue(new Promise(() => {}));
    const { datosReloj, LIMITE_LECTURA_MS } = await import("@/app/_comun/reloj-bolsa/datos-reloj");
    expect(LIMITE_LECTURA_MS).toBe(1500);
    let resultado: unknown = null;
    const espera = datosReloj().then((d) => { resultado = d; });
    await vi.advanceTimersByTimeAsync(1499);
    expect(resultado).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await espera;
    expect(resultado).toMatchObject({ respaldo: true, aniosCubiertos: [] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("una lectura que responde a tiempo limpia el temporizador del límite", async () => {
    vi.useFakeTimers({ now: new Date("2027-02-10T20:42:10.000Z") });
    leer.mockResolvedValue(CALENDARIO_2027);
    const { datosReloj } = await import("@/app/_comun/reloj-bolsa/datos-reloj");
    expect((await datosReloj()).respaldo).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("la hora se lee en cada pedido, sin caché", async () => {
    vi.useFakeTimers({ now: new Date("2027-02-10T20:42:10.000Z") });
    leer.mockResolvedValue(CALENDARIO_2027);
    const { datosReloj } = await import("@/app/_comun/reloj-bolsa/datos-reloj");
    const a = await datosReloj();
    vi.setSystemTime(new Date("2027-02-10T20:47:10.000Z"));
    const b = await datosReloj();
    expect(b.ahoraMs - a.ahoraMs).toBe(5 * 60_000);
  });
});

