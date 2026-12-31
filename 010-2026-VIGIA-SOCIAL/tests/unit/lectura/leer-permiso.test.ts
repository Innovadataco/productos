/** El permiso se pide solo cuando la pausa deja leer: pedirlo puede gastar su renovación. */
import { describe, expect, test } from "vitest";
import type { EstadoCiclo } from "@/gasto/freno";
import { leerCliente, type DepsCliente } from "@/lectura/leer-cliente";
import { montarCliente, type Opciones } from "./apoyo/montaje-cliente";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const enUnaHora = new Date(AHORA.getTime() + 3_600_000);
const pausa = (fallas: number, hasta: Date | null): EstadoCiclo => ({
  pausa: { fallas, hasta, motivo: "caida" },
  freno: null,
});

/** Cuenta las veces que se pide el permiso. */
function montar(o: Opciones = {}) {
  const m = montarCliente(o);
  let pedidos = 0;
  const leer = () => {
    const deps: DepsCliente = m.deps();
    const obtener = () => ((pedidos += 1), deps.permiso.obtener());
    return leerCliente({ ...deps, permiso: { ...deps.permiso, obtener } });
  };
  /** Lo que se reservó y no se devolvió. */
  const reservas = () => m.ciclo.apuntes.filter((a) => a.estado !== "liberada");
  return { ...m, leer, pedidos: () => pedidos, reservas };
}

const cicloDe = (r: Awaited<ReturnType<ReturnType<typeof montar>["leer"]>>) =>
  r.resultado === "ciclo" ? r.ciclo.resultado : r.resultado;

describe("cuándo se pide", () => {
  test("en pausa no se pide", async () => {
    const m = montar({ estado: pausa(3, enUnaHora) });
    expect(cicloDe(await m.leer())).toBe("no_toca");
    expect(m.pedidos()).toBe(0);
  });

  test("con el tope agotado no se llama a X ni queda gasto apuntado", async () => {
    const m = montar({ topeMicroUsd: 100 });
    expect(cicloDe(await m.leer())).toBe("tope_de_gasto");
    expect([m.x.peticiones.length, m.reservas()]).toEqual([0, []]);
  });

  test("sin día de ciclo no se pide", async () => {
    const m = montar({ ajustes: { diaDeCiclo: undefined } });
    await m.leer();
    expect(m.pedidos()).toBe(0);
  });

  test("se pide una vez por ciclo, también si tras el sondeo sigue la lectura", async () => {
    const m = montar({ estado: pausa(3, AHORA) });
    expect(cicloDe(await m.leer())).toBe("leido");
    expect(m.pedidos()).toBe(1);
  });
});

describe("sin permiso", () => {
  test.each<[string, EstadoCiclo]>([
    ["en una lectura normal", pausa(0, null)],
    ["con dos fallas anotadas", pausa(2, null)],
    ["en un sondeo", pausa(3, AHORA)],
  ])("%s: no llama a X, la pausa queda igual y lo dice", async (_caso, estado) => {
    const m = montar({ estado });
    m.permiso.quitar();
    for (let i = 0; i < 5; i += 1) {
      expect((await m.leer()).resultado).toBe("sin_permiso");
      m.ciclo.avanzar(360);
    }
    expect([m.x.peticiones.length, m.reservas()]).toEqual([0, []]);
    expect(m.ciclo.estado().pausa).toEqual(estado.pausa);
  });

  test("vuelto el permiso, lee enseguida", async () => {
    const m = montar();
    const deps = m.deps();
    await leerCliente({ ...deps, permiso: { ...deps.permiso, obtener: async () => null } });
    expect(cicloDe(await m.leer())).toBe("leido");
  });
});
