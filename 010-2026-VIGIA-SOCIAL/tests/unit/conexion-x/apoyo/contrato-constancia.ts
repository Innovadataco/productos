/** Lo que X confirmó de un retiro se guarda por token, se invalida cuando toca y decide cómo se cierra. */
import { describe, expect, test } from "vitest";
import type { ResultadoDeRetiro } from "@/conexion-x/almacen";
import { SIN_CONSTANCIA, trasComprobar, trasEnviar, type Constancia } from "@/conexion-x/constancia";
import { A, permiso, RETIRO, usarEscenario, uuid, type FabricaAlmacenDeConexion } from "./escenario";

const T = (n: number) => uuid(6000 + n);
const intentado = (constancia: Constancia, salio = true): ResultadoDeRetiro => ({ clase: "intentado", salio, constancia });
const si = (en: Date) => ({ en, estado: 200, error: null });
const NO = { en: null, estado: 400, error: "invalid_request" };

export function contratoDeLaConstancia(fabrica: FabricaAlmacenDeConexion): void {
  describe("la constancia del retiro", () => {
    const m = usarEscenario(fabrica);
    const pedido = async () => void (await m().wa.pedirRetiro(await m().conectada(1), "pedido"));
    const pasada = async (n: number, r: ResultadoDeRetiro) => {
      const tomada = await m().ag.tomarRetiro(T(n));
      await m().ag.terminarRetiro(T(n), r);
      m().avanzar(A.esperaRetiroMinMs * 2 ** (n - 1));
      return tomada;
    };

    test("lo confirmado de un token llega al intento siguiente, con el error del otro", async () => {
      await pedido();
      const c = { ...SIN_CONSTANCIA, renovacion: si(m().ahora()), acceso: NO };
      expect((await pasada(1, intentado(c)))?.constancia).toEqual(SIN_CONSTANCIA);
      expect(await m().fila()).toMatchObject({ estado: "por_retirar", constancia: c, turnoId: null });
      expect((await m().otroAgente().tomarRetiro(T(2)))?.constancia).toEqual(c);
    });

    test("comprobado: cierra sin duda y la constancia queda", async () => {
      await pedido();
      const r = RETIRO.hecho(m().ahora());
      await pasada(1, r);
      expect(await m().fila()).toMatchObject({
        estado: "cerrada", revisarEnX: false, constancia: (r as { constancia: Constancia }).constancia,
      });
    });

    test("confirmados los dos sin comprobar: no cierra", async () => {
      await pedido();
      const c = { renovacion: si(m().ahora()), acceso: si(m().ahora()), comprobacion: { en: m().ahora(), estado: 503 } };
      await pasada(1, intentado(c));
      expect(await m().fila()).toMatchObject({ estado: "por_retirar", constancia: c });
    });

    test("un 2xx en la comprobación anula las dos y no cierra", async () => {
      await pedido();
      const dichos = { ...SIN_CONSTANCIA, renovacion: si(m().ahora()), acceso: si(m().ahora()) };
      await pasada(1, intentado(dichos));
      const nulos = { en: null, estado: 200, error: null };
      const vivo = { renovacion: nulos, acceso: nulos, comprobacion: { en: m().ahora(), estado: 200 } };
      await pasada(2, intentado(vivo, false));
      expect(await m().fila()).toMatchObject({ estado: "por_retirar", constancia: vivo, retirosEnviados: 1 });
    });

    // Con las reglas de verdad: los disparadores tienen que admitir volver a confirmar los dos con el 2xx puesto.
    test.each([503, null])("tras un 2xx, volver a confirmar y un %s conserva el 2xx y su hora", async (despues) => {
      await pedido();
      const dicho = { confirmado: true, estado: 200, error: null, salio: true };
      const enviar = (c: Constancia) => trasEnviar(c, { renovacion: dicho, acceso: dicho }, m().ahora());
      const vivo = trasComprobar(enviar(SIN_CONSTANCIA), 200, m().ahora());
      await pasada(1, intentado(vivo));
      const segunda = trasComprobar(enviar(vivo), despues, m().ahora());
      await pasada(2, intentado(segunda));
      expect(await m().fila()).toMatchObject({
        estado: "por_retirar", retirosEnviados: 2,
        constancia: {
          renovacion: { en: segunda.renovacion.en }, acceso: { en: segunda.acceso.en }, comprobacion: vivo.comprobacion,
        },
      });
      expect(segunda.renovacion.en).not.toBeNull();
    });

    test.each([
      ["solo la renovación", false],
      ["los dos", true],
    ])("con el acceso vencido y la palabra de X sobre %s, cierra a revisar en X", async (_, ambos) => {
      await pedido();
      m().avanzar(7_200_000);
      const c = { ...SIN_CONSTANCIA, renovacion: si(m().ahora()), acceso: ambos ? si(m().ahora()) : NO };
      await pasada(1, intentado(c));
      expect(await m().fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
    });

    test("un permiso nuevo empieza sin constancia", async () => {
      const id = await m().conectada(1);
      await m().ag.tomarRenovacion(T(1), id, 1);
      await m().wa.pedirRetiro(id, "pedido");
      await m().ag.guardarRenovacion(T(1), permiso("nuevo"));
      expect(await m().ag.tomarRetiro(T(2))).toMatchObject({ version: 2, constancia: SIN_CONSTANCIA });
    });

    test("si X da por caducada la renovación con el retiro ya pedido, cierra a revisar en X", async () => {
      const id = await m().conectada(1);
      await m().ag.tomarRenovacion(T(1), id, 1);
      await m().wa.pedirRetiro(id, "pedido");
      await m().ag.terminarRenovacion(T(1), { clase: "cerrar", motivo: "caducada", revisarEnX: false });
      expect(await m().fila()).toMatchObject({ estado: "cerrada", motivo: "pedido", revisarEnX: true });
    });
  });
}
