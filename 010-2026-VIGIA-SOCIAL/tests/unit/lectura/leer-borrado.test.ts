/** El borrado dentro del ciclo: va antes de leer, pase lo que pase después, y si falla no se lee. */
import { describe, expect, test } from "vitest";
import type { Almacen } from "@/lectura/almacen";
import { borrarVencido } from "@/lectura/borrar";
import { leerCliente } from "@/lectura/leer-cliente";
import { entradas, montarCliente, TOKEN, type Opciones } from "./apoyo/montaje-cliente";

const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s });
const CUATRO_DIAS = 4 * 24 * 60;
const HORAS_72 = 72 * 60;
const TRES_VENCIDAS = { menciones: 3, terceros: 0, huellas: 0, quedan: false };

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
    expect(r.borrado).toEqual(TRES_VENCIDAS);
    expect(await m.ids()).toEqual(["2001", "2002"]);
  });

  test("también sin permiso", async () => {
    const m = await conVencidas();
    m.permiso.quitar();
    const r = await m.leer();
    expect(r).toEqual({ resultado: "sin_permiso", borrado: TRES_VENCIDAS });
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
    await m.ciclo.contador.para("normal").reservar(130_000 - m.ciclo.total(), "menciones");
    const r = await m.leer();
    expect(r.resultado === "ciclo" && r.ciclo.resultado).toBe("tope_de_gasto");
    expect([await m.ids("mencion"), m.pedidas()]).toEqual([[], 0]);
  });

  test("con el turno en manos de otro: borra, no lee y lo dice", async () => {
    const m = await conVencidas();
    await m.memoria.almacen.tomarTurno("otro");
    expect(await m.leer()).toEqual({ resultado: "ocupado", borrado: TRES_VENCIDAS });
    expect([await m.ids("mencion"), m.pedidas()]).toEqual([[], 0]);
  });

  test("si pierde el turno al leer, el resultado trae lo borrado", async () => {
    const m = await conVencidas();
    m.x.desviar(async () => {
      m.ciclo.avanzar(6);
      await m.memoria.almacen.tomarTurno("otro");
      return undefined;
    });
    expect(await m.leer()).toEqual({ resultado: "turno_perdido", borrado: TRES_VENCIDAS });
  });
});

describe("a las 72 horas y un minuto", () => {
  const respuesta = { ...entradas(1, 2_000, new Date("2030-01-02T00:00:00.000Z"), "7")[0]!, respondeA: "95" };

  test("un texto de terceros no sigue, con otro proceso reteniendo el turno todo ese tiempo", async () => {
    const m = montarCliente({ datos: { propias: [respuesta] } });
    await m.leer();
    await m.memoria.almacen.tomarTurno("otro");
    const ajustes = m.deps().ajustes;
    const deTerceros = async () => {
      const v = await m.memoria.volcar();
      return [v.filas.filter((f) => f.origen === "mencion" && f.textoSobre !== null).length, v.terceros.length];
    };
    /** El bucle del agente: cada minuto borra, mientras el otro proceso renueva su turno sin soltarlo. */
    const hasta = async (minuto: number) => {
      while (m.ciclo.minuto() < minuto) {
        m.ciclo.avanzar(1);
        await m.memoria.almacen.estadoDeCiclo("otro").guardar(m.ciclo.estado());
        await borrarVencido(m.memoria.almacen, ajustes);
      }
    };
    await hasta(HORAS_72 - 1);
    expect(await deTerceros()).toEqual([3, 1]);
    await hasta(HORAS_72 + 1);
    expect(await deTerceros()).toEqual([0, 0]);
    expect(await m.memoria.almacen.tomarTurno("un tercero")).toBe(false);
    expect(await m.ids("propia")).toEqual(["2001"]);
  });
});

describe("si el borrado falla", () => {
  const roto = (base: Almacen, error: Error): Almacen => ({ ...base, borrarVencido: () => Promise.reject(error) });

  test("no toma el turno, no lee ni guarda nada, lo dice y registra solo la clase", async () => {
    const m = await conVencidas();
    const antes = await m.memoria.volcar();
    const estado = await m.memoria.almacen.leerEstado("menciones");
    let turnos = 0;
    const almacen = roto(m.memoria.almacen, new TypeError(`no borra ${TOKEN}`));
    const r = await m.leer({ ...almacen, tomarTurno: async (t) => ((turnos += 1), almacen.tomarTurno(t)) });
    expect(r).toEqual({ resultado: "borrado_fallido", borrado: null });
    expect([turnos, m.pedidas(), await m.memoria.volcar()]).toEqual([0, 0, antes]);
    expect(await m.memoria.almacen.leerEstado("menciones")).toEqual(estado);
    const lineas = m.lineas.join("");
    expect(lineas).toContain("TypeError");
    expect(lineas).not.toContain(TOKEN);
  });

  test("al siguiente ciclo, ya sin falla, borra y lee", async () => {
    const m = await conVencidas();
    await m.leer(roto(m.memoria.almacen, new Error("una vez")));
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
