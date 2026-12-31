/** Lo que no se puede perder: la renovación en vuelo y las anotaciones que fallan una vez. */
import { describe, expect, test } from "vitest";
import { identificar } from "@/conexion-x/identificar";
import { crearPiezaPermiso } from "@/conexion-x/pieza-permiso";
import { HORAS_2, montar, tokenNuevo } from "./apoyo/montaje";

/** Falla la primera vez, como una base que reinicia. */
const unaVez = <A extends unknown[], R>(operacion: (...a: A) => Promise<R>) => {
  let fallo = false;
  return async (...a: A): Promise<R> => {
    if (!fallo) {
      fallo = true;
      throw new Error("base caída");
    }
    return operacion(...a);
  };
};

describe("la renovación en vuelo", () => {
  test("vencido el plazo, reposo() espera a que lo que X conteste quede guardado", async () => {
    let contestar = (): void => {};
    const tarde = new Promise<void>((r) => void (contestar = r));
    const m = montar({ guion: [tokenNuevo(2)], durante: () => tarde });
    await m.conectada();
    m.avanzar(HORAS_2 - 1_000);
    const d = m.depsAgente();
    const pieza = crearPiezaPermiso({ ...d, ajustes: { ...d.ajustes, plazoPiezaMs: 20 } });
    expect(await pieza.obtener()).toBeNull();
    setTimeout(contestar, 30);
    await pieza.reposo();
    expect(await m.fila()).toMatchObject({ estado: "vigente", tokenVersion: 2, renovacionEnvios: 0 });
  });

  test("sin nada en vuelo, reposo() termina", async () => {
    await expect(crearPiezaPermiso(montar().depsAgente()).reposo()).resolves.toBeUndefined();
  });
});

describe("una anotación que falla una vez se repite", () => {
  test("el final de una renovación", async () => {
    const m = montar({ guion: [{ estado: 429 }] });
    await m.conectada();
    m.avanzar(HORAS_2 - 1_000);
    const almacen = { ...m.ag, terminarRenovacion: unaVez(m.ag.terminarRenovacion) };
    await crearPiezaPermiso(m.depsAgente(almacen)).obtener();
    expect(await m.fila()).toMatchObject({ renovacionEnvios: 0, renovacionRechazos: 1, turnoId: null });
  });

  test("la cuenta que entró", async () => {
    const m = montar({ guion: [{ cuerpo: { data: { id: "1234567890", username: "cuenta_inventada", name: "Cuenta Inventada" } } }] });
    await m.identificando(1);
    const almacen = { ...m.ag, guardarCuenta: unaVez(m.ag.guardarCuenta) };
    await identificar({ ...m.depsIdentificar(), almacen });
    expect((await m.fila()).estado).toBe("por_confirmar");
  });
});
