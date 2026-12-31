/** Un id absurdo de X no puede dejar mudas las menciones. Ciclos completos en memoria, todo inventado. */
import { describe, expect, test } from "vitest";
import { entradas, montarCliente } from "./apoyo/montaje-cliente";
import type { Entrada } from "./apoyo/x-cronologia";

/** Su fecha implícita queda décadas después del reloj de las pruebas. */
const ABSURDO = "9000000000000000000";

const cruda = (e: Entrada) => ({ id: e.id, author_id: e.autorId, created_at: e.creadaEn.toISOString(), text: e.texto });
const pagina = (data: readonly unknown[]) =>
  new Response(JSON.stringify({ data, meta: { result_count: data.length } }), { status: 200 });

function montar(fuente: "mentions" | "tweets", primera: (buenas: readonly Entrada[]) => unknown[]) {
  const menciones: Entrada[] = [];
  const propias: Entrada[] = [];
  const m = montarCliente({ datos: { menciones, propias } });
  const lista = fuente === "mentions" ? menciones : propias;
  const autor = fuente === "mentions" ? "200" : "7";
  lista.push(...entradas(2, 1_000, m.ciclo.ahora(), autor));
  let dadas = 0;
  m.x.desviar((_n, u) => (u.pathname.endsWith(fuente) && dadas++ === 0 ? pagina(primera(lista)) : undefined));
  const marca = async () => (await m.memoria.almacen.leerEstado(fuente === "mentions" ? "menciones" : "propias")).marca;
  const desde = () => m.x.peticiones.filter((u) => u.pathname.endsWith(fuente)).at(-1)?.searchParams.get("since_id");
  const otroCiclo = async (nueva: number) => {
    m.ciclo.avanzar(15);
    // `entradas` las fecha una hora antes: así queda escrita después de la lectura anterior, como una nueva.
    lista.push(...entradas(1, nueva, new Date(m.ciclo.ahora().getTime() + 59 * 60_000), autor));
    await m.leer();
  };
  return { m, marca, desde, otroCiclo };
}

describe.each(["mentions", "tweets"] as const)("un id con fecha futura en %s", (fuente) => {
  test.each<[string, (b: readonly Entrada[]) => unknown[]]>([
    ["en una entrada descartada", (b) => [{ id: ABSURDO }, ...b.map(cruda)]],
    ["en una publicación válida", (b) => [cruda({ ...b[0]!, id: ABSURDO }), ...b.map(cruda)]],
  ])("%s: la marca es la buena y lo siguiente entra", async (_caso, primera) => {
    const { m, marca, desde, otroCiclo } = montar(fuente, primera);
    await m.leer();
    expect(await marca()).toBe("1002");
    await otroCiclo(1_002);
    expect(desde()).toBe("1002");
    expect(await m.ids()).toContain("1003");
    expect(await marca()).toBe("1003");
  });

  test("solo ese id: la marca no se mueve y el ciclo siguiente sigue leyendo", async () => {
    const { m, marca, otroCiclo } = montar(fuente, () => [{ id: ABSURDO }]);
    await m.leer();
    expect(await marca()).toBeNull();
    await otroCiclo(1_002);
    expect(await m.ids()).toContain("1003");
    expect(await marca()).toBe("1003");
  });

  test("se anota la clase, la fuente y cuántos, nunca el id", async () => {
    const { m } = montar(fuente, (b) => [{ id: ABSURDO }, ...b.map(cruda)]);
    await m.leer();
    const aviso = m.lineas.find((l) => l.includes("ids con fecha futura"));
    expect(aviso).toContain('"motivo":"id_futuro"');
    expect(aviso).toContain(`"fuente":"${fuente === "mentions" ? "menciones" : "propias"}"`);
    expect(aviso).toContain('"cuantas":1');
    expect(m.lineas.join("\n")).not.toContain(ABSURDO);
  });
});
