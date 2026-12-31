/** Lo que la pantalla del gasto necesita sale de los mismos tamaños y tarifas con que se lee. */
import { describe, expect, test } from "vitest";
import { datosDePantalla } from "@/lectura/para-pantalla";
import { estadoInicial } from "@/lectura/recorrido";
import { AJUSTES } from "./apoyo/ajustes";
import { CON_RELECTURAS, montarCliente } from "./apoyo/montaje-cliente";

/** Varias lecturas de verdad: la primera, las normales con sus relecturas y un sondeo. */
async function loPedido(dueno: boolean) {
  const m = montarCliente({ dueno, lectura: CON_RELECTURAS });
  for (let c = 0; c < 200; c += 1) {
    await m.leer();
    m.ciclo.avanzar(15);
  }
  let caido = true;
  m.x.desviar(() => (caido ? new Response("{}", { status: 503 }) : undefined));
  for (let c = 0; c < 3; c += 1) {
    await m.leer().catch(() => {});
    m.ciclo.avanzar(15);
  }
  caido = false;
  m.ciclo.avanzar(24 * 60);
  await m.leer();
  const paginas = m.x.peticiones.flatMap((u, i) =>
    u.searchParams.has("max_results")
      ? [{ propia: u.pathname.endsWith("tweets"), tamano: Number(u.searchParams.get("max_results")), peor: m.ciclo.apuntes[i]!.peorCaso }]
      : [],
  );
  return { paginas, reservas: m.ciclo.apuntes.length, peticiones: m.x.peticiones.length };
}

const cuenta = (dueno: boolean) => ({ id: "7", esDuenoDeLaApp: dueno });

describe("los datos de la pantalla del gasto", () => {
  test.each([true, false])("dueña %s: coinciden con lo que la lectura pide y reserva", async (dueno) => {
    const { paginas, reservas, peticiones } = await loPedido(dueno);
    expect(reservas).toBe(peticiones);
    const datos = datosDePantalla({ propias: estadoInicial("propias"), ajustes: { ...AJUSTES, ...CON_RELECTURAS }, cuenta: cuenta(dueno) });
    const propias = paginas.filter((p) => p.propia).map((p) => p.tamano);
    expect(datos.lecturaPropia.porPagina).toBe(Math.min(...propias));
    expect(paginas.some((p) => !p.propia && p.tamano === AJUSTES.porPaginaSondeo)).toBe(true);
    expect(datos.lecturaMinimaMicroUsd).toBe(Math.min(...paginas.map((p) => p.peor)));
    expect(datos.lecturaPropia.conAutor).toBe(false);
  }, 60_000);

  test("la relectura diaria solo cuenta si de verdad se pide: con dueña y encendida", () => {
    const ajustes = { ...AJUSTES, porPaginaRelecturaDia: 6 };
    const de = (dueno: boolean, dias: number) =>
      datosDePantalla({ propias: estadoInicial("propias"), ajustes: { ...ajustes, relecturaPropiasDias: dias }, cuenta: cuenta(dueno) }).lecturaPropia.porPagina;
    expect([de(true, 8), de(false, 8), de(true, 0)]).toEqual([6, 20, 20]);
  });

  test("sin permiso a la vista vale la tarifa alta, y las tarifas configuradas llegan a las dos", () => {
    const sin = datosDePantalla({ propias: estadoInicial("propias"), ajustes: AJUSTES, cuenta: undefined });
    expect([sin.lecturaMinimaMicroUsd, sin.lecturaPropia.cuentaPropia]).toEqual([25_000, undefined]);
    const otra = datosDePantalla({ propias: estadoInicial("propias"), ajustes: AJUSTES, cuenta: undefined, x: { tarifaPublicacionMicroUsd: 7_000 } });
    expect([otra.lecturaMinimaMicroUsd, otra.lecturaPropia.ajustes]).toEqual([35_000, { tarifaPublicacionMicroUsd: 7_000 }]);
  });
});
