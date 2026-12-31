/** `data` vacía, un `result_count` que dice otra cosa y sin más páginas: no es «no hay nada más». */
import { describe, expect, test } from "vitest";
import { CON_RELECTURAS, montarCliente } from "./apoyo/montaje-cliente";

const vaciaRara = () => new Response('{"data":[],"meta":{"result_count":3}}', { status: 200 });
const deVerdadVacia = () => new Response('{"data":[],"meta":{"result_count":0}}', { status: 200 });

describe("una página vacía que no se entiende", () => {
  test.each(["propias", "menciones"] as const)("en %s no da el recorrido por terminado", async (fuente) => {
    const m = montarCliente();
    const fin = fuente === "propias" ? "tweets" : "mentions";
    m.x.desviar((_n, u) => (u.pathname.endsWith(fin) ? vaciaRara() : undefined));
    await m.leer().catch(() => {});
    const e = await m.memoria.almacen.leerEstado(fuente);
    expect([e.marca, e.marcaEn]).toEqual([null, null]);
    expect(e.recorrido?.porPagina).toBe(5);
  });

  test("con result_count 0 sí termina", async () => {
    const m = montarCliente();
    m.x.desviar((_n, u) => (u.pathname.endsWith("tweets") ? deVerdadVacia() : undefined));
    await m.leer();
    const e = await m.memoria.almacen.leerEstado("propias");
    expect([e.recorrido, e.marcaEn === null]).toEqual([null, false]);
  });

  test("en la relectura a la hora no la da por hecha", async () => {
    const m = montarCliente({ lectura: CON_RELECTURAS });
    await m.leer();
    m.ciclo.avanzar(90);
    m.x.desviar((_n, u) => (u.searchParams.has("end_time") ? vaciaRara() : undefined));
    await m.leer();
    expect(m.x.peticiones.filter((u) => u.searchParams.has("end_time"))).toHaveLength(1);
    expect((await m.memoria.almacen.leerRelectura()).horaHasta).toBeNull();
  });
});
