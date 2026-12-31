import { describe, expect, test } from "vitest";
import { retirarPendientes } from "@/conexion-x/retirar-pendientes";
import { HORAS_2, ACCESO, montar, RENOVACION, revocado, type Montaje, type OpcionesMontaje } from "./apoyo/montaje";

const noRetira = { estado: 400 };
async function pendiente(o: OpcionesMontaje = {}) {
  const m = montar(o);
  await m.wa.pedirRetiro(await m.conectada(), "pedido");
  return m;
}
const ronda = (m: Montaje) => retirarPendientes(m.depsAgente());

describe("retirar lo pendiente", () => {
  test("retira la renovación y luego el acceso, y cierra sin sobre", async () => {
    const m = await pendiente({ guion: [revocado, revocado] });
    await ronda(m);
    expect(m.retirados()).toEqual([RENOVACION, ACCESO]);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", permisoSobre: null, revisarEnX: false });
  });

  test("si X no confirma, queda pendiente y no se repite en la misma ronda", async () => {
    const m = await pendiente({ guion: [noRetira, noRetira] });
    await ronda(m);
    await ronda(m);
    expect(m.simulado.peticiones).toHaveLength(2);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", intentos: 1, turnoId: null });
  });

  test("con el acceso ya vencido basta con la renovación", async () => {
    const m = await pendiente({ guion: [revocado, noRetira] });
    m.avanzar(HORAS_2);
    await ronda(m);
    expect((await m.fila()).estado).toBe("cerrada");
  });

  test("varias pendientes salen en la misma ronda", async () => {
    const m = await pendiente({ guion: [noRetira, noRetira, revocado, revocado] });
    await m.wa.pedirRetiro(await m.conectada(2), "pedido");
    await ronda(m);
    expect(m.simulado.peticiones).toHaveLength(4);
    expect((await m.e.volcar(m.a.id)).map((f) => f.estado)).toEqual(["por_retirar", "cerrada"]);
  });

  test("sin llaves de la app no llama, no gasta intentos y queda dicho", async () => {
    const m = await pendiente();
    await retirarPendientes({ ...m.depsAgente(), app: null });
    expect(m.simulado.peticiones).toEqual([]);
    expect((await m.fila()).intentos).toBe(0);
    expect(m.lineas.join("")).toContain("llaves");
  });

  test("un sobre que no abre no tumba la ronda y queda para otra", async () => {
    const m = await pendiente();
    await retirarPendientes({ ...m.depsAgente(), cifrador: montar().cifrador });
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", intentos: 1, turnoId: null });
    expect(m.lineas.join("")).toContain("ErrorCifrado");
  });

  test("si no se puede anotar, sigue y lo dice sin datos", async () => {
    const m = await pendiente({ guion: [revocado, revocado] });
    const roto = () => Promise.reject(new TypeError(`fila ${ACCESO}`));
    await expect(retirarPendientes(m.depsAgente({ ...m.ag, terminarRetiro: roto }))).resolves.toBeUndefined();
    expect(m.lineas.join("")).toContain("TypeError");
    expect(m.lineas.join("")).not.toContain("senuelo");
  });
});

/** Un `fetch` que falla como Node cuando la petición no llega a salir, o como cuando se corta por tiempo. */
const sinRed = (code: string) =>
  (async () => {
    throw Object.assign(new TypeError("fetch failed"), { cause: { code } });
  }) as unknown as typeof globalThis.fetch;

describe("qué cuenta como enviado", () => {
  const con = (m: Montaje, fetch: typeof globalThis.fetch) => {
    const d = m.depsAgente();
    return retirarPendientes({ ...d, x: { ...d.x, fetch } });
  };

  test.each(["ENOTFOUND", "ECONNREFUSED"])("%s: nunca salió, no cuenta ni se abandona", async (code) => {
    const m = await pendiente();
    await con(m, sinRed(code));
    m.avanzar(8 * 24 * 3_600_000);
    await con(m, sinRed(code));
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", retirosEnviados: 0 });
  });

  test("un sobre que no abre: no cuenta, no se llama a X y a los 7 días se abandona", async () => {
    const m = await pendiente();
    const rota = () => retirarPendientes({ ...m.depsAgente(), cifrador: { ...m.cifrador, version: 2 } });
    await rota();
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", retirosEnviados: 0 });
    m.avanzar(8 * 24 * 3_600_000);
    await rota();
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: true, retirosEnviados: 0 });
    expect(m.simulado.peticiones).toEqual([]);
    expect(m.lineas.join("")).toContain("se abandonó");
  });

  test("un corte por tiempo pudo llegar: cuenta", async () => {
    const m = await pendiente();
    await con(m, sinRed("ETIMEDOUT"));
    expect((await m.fila()).retirosEnviados).toBe(1);
  });
});
