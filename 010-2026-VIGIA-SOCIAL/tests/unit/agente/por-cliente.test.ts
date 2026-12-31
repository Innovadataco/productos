import { afterEach, describe, expect, test, vi } from "vitest";
import { porCadaCliente, type OpcionesPorCliente } from "@/agente/por-cliente";
import { asentar } from "./apoyo/reloj-simulado";

const opciones = (cambios: Partial<OpcionesPorCliente> = {}): OpcionesPorCliente => ({
  vuelta: 0,
  aLaVez: 1,
  senal: new AbortController().signal,
  alFallar: () => {},
  ...cambios,
});

/** Cada cliente queda abierto hasta que la prueba lo termina. */
function abiertos() {
  const empezados: string[] = [];
  const soltar = new Map<string, () => void>();
  const fn = (id: string) => {
    empezados.push(id);
    return new Promise<void>((resolver) => soltar.set(id, resolver));
  };
  return { empezados, fn, soltar: (id: string) => soltar.get(id)?.() };
}

describe("porCadaCliente", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.each([
    [0, ["a", "b", "c"]],
    [1, ["b", "c", "a"]],
    [5, ["c", "a", "b"]],
  ])("en la vuelta %i recorre %j", async (vuelta, esperado) => {
    const vistos: string[] = [];
    const ids = ["a", "b", "c"];
    await porCadaCliente(ids, opciones({ vuelta }), async (id) => void vistos.push(id));
    expect(vistos).toEqual(esperado);
    expect(ids).toEqual(["a", "b", "c"]);
  });

  test("con la lista vacía no hace nada", async () => {
    const fn = vi.fn();
    await porCadaCliente([], opciones({ vuelta: 3 }), fn);
    expect(fn).not.toHaveBeenCalled();
  });

  test("no pasa de aLaVez y toma el siguiente al quedar un hueco", async () => {
    const c = abiertos();
    void porCadaCliente(["a", "b", "c", "d"], opciones({ aLaVez: 2 }), c.fn);
    await asentar();
    expect(c.empezados).toEqual(["a", "b"]);
    c.soltar("b");
    await asentar();
    expect(c.empezados).toEqual(["a", "b", "c"]);
  });

  test("el fallo de uno se entrega a alFallar y no corta a los demás", async () => {
    const fallo = new Error("fallo inventado");
    const alFallar = vi.fn();
    const vistos: string[] = [];
    await porCadaCliente(["a", "b", "c"], opciones({ alFallar }), async (id) => {
      vistos.push(id);
      if (id === "a") throw fallo;
    });
    expect(vistos).toEqual(["a", "b", "c"]);
    expect(alFallar.mock.calls).toEqual([["a", fallo]]);
  });

  test("si alFallar lanza, avisa por stderr sin el mensaje ajeno y sigue", async () => {
    const avisos = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const vistos: string[] = [];
    const alFallar = () => {
      throw new Error("mensaje-senuelo");
    };
    await porCadaCliente(["a", "b"], opciones({ alFallar }), async (id) => {
      vistos.push(id);
      throw new Error("mensaje-senuelo");
    });
    expect(vistos).toEqual(["a", "b"]);
    expect(avisos).toHaveBeenCalledTimes(2);
    expect(String(avisos.mock.calls)).not.toContain("mensaje-senuelo");
  });

  test("al abortar no toma más, pero espera a los que ya empezaron", async () => {
    const c = abiertos();
    const control = new AbortController();
    let acabado = false;
    void porCadaCliente(["a", "b", "c"], opciones({ aLaVez: 2, senal: control.signal }), c.fn).then(
      () => (acabado = true),
    );
    await asentar();
    control.abort();
    c.soltar("a");
    await asentar();
    expect(acabado).toBe(false);
    expect(c.empezados).toEqual(["a", "b"]);
    c.soltar("b");
    await asentar();
    expect(acabado).toBe(true);
    expect(c.empezados).toEqual(["a", "b"]);
  });

  test.each([0, -1, 1.5, Number.NaN])("se niega con aLaVez = %s en vez de no hacer nada", async (aLaVez) => {
    await expect(porCadaCliente(["a"], opciones({ aLaVez }), async () => {})).rejects.toThrow(/aLaVez/);
  });

  test("con 10.000 clientes los recorre todos", async () => {
    const ids = Array.from({ length: 10_000 }, (_, i) => `cliente-${i}`);
    const vistos = new Set<string>();
    await porCadaCliente(ids, opciones({ aLaVez: 7, vuelta: 123 }), async (id) => void vistos.add(id));
    expect(vistos.size).toBe(ids.length);
  });
});
