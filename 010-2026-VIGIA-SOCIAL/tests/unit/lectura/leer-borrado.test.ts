/** El borrado dentro del ciclo: va antes de leer, pase lo que pase después, y si falla no se lee. */
import { describe, expect, test } from "vitest";
import { ErrorTurnoPerdido, type Almacen } from "@/lectura/almacen";
import { leerCliente } from "@/lectura/leer-cliente";
import { montarCliente, TOKEN, type Opciones } from "./apoyo/montaje-cliente";

const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
const CUATRO_DIAS = 4 * 24 * 60;

/** Un cliente con tres menciones ya leídas y, pasados cuatro días, vencidas. */
async function conVencidas(o: Opciones = {}) {
  const m = montarCliente(o);
  await m.leer();
  expect(await m.ids("mencion")).toHaveLength(3);
  m.ciclo.avanzar(CUATRO_DIAS);
  const antes = m.x.peticiones.length;
  return { ...m, pedidas: () => m.x.peticiones.length - antes };
}

describe("antes de leer", () => {
  test("borra las menciones vencidas, deja las propias y dice cuántas", async () => {
    const m = await conVencidas();
    let alPedir: number | null = null;
    m.x.desviar(async () => {
      alPedir ??= (await m.ids("mencion")).length;
      return undefined;
    });
    const r = await m.leer();
    expect(alPedir).toBe(0);
    expect(r.resultado === "ciclo" && r.borrado).toEqual({ menciones: 3, terceros: 0, huellas: 0, quedan: false });
    expect(await m.ids()).toEqual(["2001", "2002"]);
  });

  test("también sin permiso", async () => {
    const m = await conVencidas();
    m.permiso.quitar();
    const r = await m.leer();
    expect(r).toEqual({ resultado: "sin_permiso", borrado: { menciones: 3, terceros: 0, huellas: 0, quedan: false } });
    expect(await m.ids("mencion")).toEqual([]);
  });

  test("también en pausa", async () => {
    const m = await conVencidas();
    const hasta = new Date(m.ciclo.ahora().getTime() + 3_600_000);
    await m.ciclo.deps.repositorio.guardar({ pausa: { fallas: 3, hasta, motivo: "caida" }, freno: null });
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("no_toca");
    expect([await m.ids("mencion"), m.pedidas()]).toEqual([[], 0]);
  });

  test("también sin día de ciclo", async () => {
    const m = await conVencidas();
    const deps = m.deps();
    const ajustes = { ...deps.ciclo.ajustes, diaDeCiclo: undefined };
    const r = await leerCliente({ ...deps, ciclo: { ...deps.ciclo, ajustes } });
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("sin_dia_de_ciclo");
    expect([await m.ids("mencion"), m.pedidas()]).toEqual([[], 0]);
  });

  test("también con el tope agotado", async () => {
    // Alcanza para la primera lectura y nada más.
    const m = await conVencidas({ topeMicroUsd: 130_000 });
    await m.ciclo.contador.para("normal").reservar(130_000 - m.ciclo.total());
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("tope_de_gasto");
    expect([await m.ids("mencion"), m.pedidas()]).toEqual([[], 0]);
  });

  test("con el turno en manos de otro no borra", async () => {
    const m = await conVencidas();
    await m.memoria.almacen.tomarTurno("otro");
    expect(await m.leer()).toEqual({ resultado: "ocupado" });
    expect(await m.ids("mencion")).toHaveLength(3);
  });
});

describe("si el borrado falla", () => {
  const roto = (base: Almacen, error: Error): Almacen => ({ ...base, borrarVencido: () => Promise.reject(error) });

  test("no lee ni guarda nada, lo dice y registra solo la clase", async () => {
    const m = await conVencidas();
    const antes = await m.memoria.volcar();
    const estado = await m.memoria.almacen.leerEstado("menciones");
    const r = await m.leer(roto(m.memoria.almacen, new TypeError(`no borra ${TOKEN}`)));
    expect(r).toEqual({ resultado: "borrado_fallido" });
    expect([m.pedidas(), await m.memoria.volcar()]).toEqual([0, antes]);
    expect(await m.memoria.almacen.leerEstado("menciones")).toEqual(estado);
    const lineas = m.lineas.join("");
    expect(lineas).toContain("TypeError");
    expect(lineas).not.toContain(TOKEN);
    // Soltó el turno.
    expect(await m.memoria.almacen.tomarTurno("otro")).toBe(true);
  });

  test("un turno perdido al borrar se dice como tal", async () => {
    const m = await conVencidas();
    expect(await m.leer(roto(m.memoria.almacen, new ErrorTurnoPerdido()))).toEqual({ resultado: "turno_perdido" });
    expect(m.pedidas()).toBe(0);
  });

  test("al siguiente ciclo, ya sin falla, borra y lee", async () => {
    const m = await conVencidas();
    await m.leer(roto(m.memoria.almacen, new Error("una vez")));
    m.x.desviar(() => undefined);
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("leido");
    expect(await m.ids("mencion")).toEqual([]);
  });
});

test("borra aunque la lectura vaya a fallar", async () => {
  const m = await conVencidas();
  m.x.desviar(() => json({}, 500));
  await m.leer();
  expect(await m.ids("mencion")).toEqual([]);
});

test("las menciones vencidas no vuelven aunque X las traiga otra vez", async () => {
  const m = await conVencidas();
  await m.memoria.reponerEstado({ ...(await m.memoria.almacen.leerEstado("menciones")), marca: null, marcaEn: null });
  await m.leer();
  expect(m.pedidas()).toBeGreaterThan(0);
  expect(await m.ids("mencion")).toEqual([]);
});
