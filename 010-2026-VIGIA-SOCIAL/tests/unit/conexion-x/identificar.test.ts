import { describe, expect, test } from "vitest";
import { identificar } from "@/conexion-x/identificar";
import { A } from "./apoyo/escenario";
import { ACCESO, montar, type OpcionesMontaje } from "./apoyo/montaje";
import type { Paso } from "../x/apoyo/x-simulado";

const quien = (id = "1234567890"): Paso => ({
  cuerpo: { data: { id, username: "cuenta_inventada", name: "Cuenta Inventada" } },
});
async function preparado(o: OpcionesMontaje = {}) {
  const m = montar(o);
  await m.identificando();
  return m;
}

describe("preguntar qué cuenta entró", () => {
  test("una petición con el acceso, una reserva normal, y queda por confirmar", async () => {
    const m = await preparado({ guion: [quien()] });
    await identificar(m.depsIdentificar());
    expect(m.rutas()).toEqual(["me"]);
    expect(m.simulado.peticiones[0]?.cabeceras.get("authorization")).toBe(`Bearer ${ACCESO}`);
    expect(m.gasto.apuntes).toMatchObject([{ modo: "normal", estado: "confirmada", costo: 10_000 }]);
    expect(await m.fila()).toMatchObject({
      estado: "por_confirmar",
      cuenta: { id: "1234567890", usuario: "cuenta_inventada", nombre: "Cuenta Inventada" },
    });
  });

  test("sin nada pendiente no hace nada", async () => {
    const m = montar();
    await identificar(m.depsIdentificar());
    await m.conectada();
    await identificar(m.depsIdentificar());
    expect([m.simulado.peticiones, m.gasto.apuntes]).toEqual([[], []]);
  });

  test.each([
    ["sin día de ciclo", { diaDeCiclo: undefined }],
    ["con un día imposible", { diaDeCiclo: 40 }],
    ["sin llaves de la app", { app: null }],
  ])("%s no llama a X y queda dicho", async (_nombre, cambios) => {
    const m = await preparado();
    await identificar({ ...m.depsIdentificar(), ...cambios });
    expect([m.simulado.peticiones, m.gasto.apuntes]).toEqual([[], []]);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "sin_configurar" });
    expect(m.lineas).toHaveLength(1);
  });

  test("sin saldo no sale y se retira", async () => {
    const m = await preparado({ topeMicroUsd: 0 });
    await identificar(m.depsIdentificar());
    expect(m.simulado.peticiones).toEqual([]);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "sin_saldo" });
  });

  test("sin créditos en X también es sin saldo", async () => {
    const m = await preparado({ guion: [{ estado: 402 }] });
    await identificar(m.depsIdentificar());
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "sin_saldo" });
  });

  test.each<[string, Paso]>([
    ["X caído", { estado: 503 }],
    ["un token rechazado", { estado: 401 }],
    ["una respuesta ilegible", { texto: "nada" }],
    ["otra cosa que no es una cuenta", { cuerpo: { data: {} } }],
  ])("%s: un solo envío, espera y vuelve a intentar", async (_nombre, paso) => {
    const m = await preparado({ guion: [paso, quien()] });
    await identificar(m.depsIdentificar());
    await identificar(m.depsIdentificar());
    expect(m.simulado.peticiones).toHaveLength(1);
    expect((await m.fila()).estado).toBe("identificando");
    m.avanzar(A.esperaIdentificacionMs);
    await identificar(m.depsIdentificar());
    expect((await m.fila()).estado).toBe("por_confirmar");
  });

  test("tres fallos: se retira sin un cuarto", async () => {
    const caido = { estado: 503 };
    const m = await preparado({ guion: [caido, caido, caido, quien()] });
    for (let n = 0; n < 5; n += 1) {
      await identificar(m.depsIdentificar());
      m.avanzar(A.esperaIdentificacionMs);
    }
    expect(m.simulado.peticiones).toHaveLength(3);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "no_se_supo_la_cuenta" });
  });

  test("entra otra cuenta distinta de la fija: se retira", async () => {
    const m = await preparado({ guion: [quien("555")] });
    await m.e.fijarCuenta(m.a.id, "1234567890");
    await identificar(m.depsIdentificar());
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "cuenta_distinta", cuenta: null });
  });
});
