/** `retirarParaBaja` sobre cada estado: corta el uso, intenta retirar y dice cómo quedó. */
import { randomUUID } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { retirarParaBaja } from "@/conexion-x/baja";
import { A, huellas, intento, usarEscenario, uuid, type FabricaAlmacenDeConexion, type Montado, RETIRO } from "./escenario";

const T = (n: number) => uuid(8000 + n);

/** La baja con un retiro guionado en lugar de la red. */
function baja(m: Montado, resultado: "hecho" | "no_confirmado" | "no_enviado" = "hecho") {
  const agente = m.agente(m.a.id);
  const retirar = vi.fn(async () => {
    for (let n = 0; n < 3; n += 1) {
      const turno = randomUUID();
      if (!(await agente.tomarRetiro(turno))) return;
      await agente.terminarRetiro(turno, RETIRO[resultado](m.ahora()));
    }
  });
  return { retirar, correr: () => retirarParaBaja({ almacen: m.baja(m.a.id), retirar }) };
}

export function contratoDeLaBaja(fabrica: FabricaAlmacenDeConexion): void {
  describe("la baja del cliente", () => {
    const m = usarEscenario(fabrica);

    test("sin conexión no hay nada que retirar", async () => {
      const b = baja(m());
      expect(await b.correr()).toBe("nada");
      expect(b.retirar).not.toHaveBeenCalled();
    });

    test("conectada, por confirmar o identificando: se corta y se retira", async () => {
      for (const [n, preparar] of [m().conectada, m().porConfirmar, m().identificando].entries()) {
        await preparar(n + 1);
        expect(await baja(m()).correr()).toBe("retirada");
        expect(await m().fila()).toMatchObject({ estado: "cerrada", motivo: "baja", permisoSobre: null });
      }
    });

    test("un canje a medias se cierra con la duda, y un intento sin usar ya no sirve", async () => {
      await m().canjeando(1);
      expect(await baja(m()).correr()).toBe("revisar_en_x");
      expect(await m().fila()).toMatchObject({ estado: "cerrada", motivo: "baja", revisarEnX: true });
      expect(await m().wa.guardarIntento(intento(2))).toBe("guardado");
      await baja(m()).correr();
      expect(await m().wa.tomarIntento(huellas(2), true)).toBeNull();
    });

    test("si X no confirma o no se puede enviar, queda pendiente y ya sin uso", async () => {
      await m().conectada(1);
      expect(await baja(m(), "no_enviado").correr()).toBe("pendiente");
      expect(await m().ag.vigente()).toBeNull();
      expect((await m().fila()).retirosEnviados).toBe(0);
      expect(await baja(m(), "no_confirmado").correr()).toBe("pendiente");
      expect((await m().fila()).retirosEnviados).toBe(1);
    });

    test("un retiro ya pendiente y en espera se intenta otra vez al dar de baja", async () => {
      await m().wa.pedirRetiro(await m().conectada(1), "pedido");
      await m().ag.tomarRetiro(T(1));
      await m().ag.terminarRetiro(T(1), RETIRO.no_confirmado());
      expect(await baja(m()).correr()).toBe("retirada");
    });

    test("con el turno de otro responde ocupada, y vencido el turno sale", async () => {
      const id = await m().conectada(1);
      await m().ag.tomarRenovacion(T(2), id, 1);
      expect(await baja(m()).correr()).toBe("ocupada");
      expect((await m().fila()).estado).toBe("por_retirar");
      m().avanzar(A.turnoMs + 1);
      // La renovación que quedó sin resolver pudo dejar un permiso en X.
      expect(await baja(m()).correr()).toBe("revisar_en_x");
    });
  });
}

export function contratoDelAbandono(fabrica: FabricaAlmacenDeConexion): void {
  describe("lo que no se pudo confirmar", () => {
    const m = usarEscenario(fabrica);
    const pedida = async () => {
      await m().wa.pedirRetiro(await m().conectada(1), "pedido");
    };

    test("sin un solo envío no se abandona, pasen los días que pasen", async () => {
      await pedida();
      await m().ag.tomarRetiro(T(1));
      m().avanzar(A.abandonoRetiroMs + 1);
      await m().ag.terminarRetiro(T(1), RETIRO.no_enviado());
      expect(await m().fila()).toMatchObject({ estado: "por_retirar", retirosEnviados: 0 });
      expect(await baja(m(), "no_enviado").correr()).toBe("pendiente");
    });

    test.each([
      ["antes de los 7 días sigue pendiente", A.abandonoRetiroMs - 1, "por_retirar", false],
      ["a los 7 días se abandona, a revisar en X", A.abandonoRetiroMs, "cerrada", true],
    ] as const)("un sobre que no abre no cuenta como enviado, y %s", async (_caso, ms, estado, revisarEnX) => {
      await pedida();
      m().avanzar(ms);
      await m().ag.tomarRetiro(T(1));
      await m().ag.terminarRetiro(T(1), RETIRO.no_abre());
      expect(await m().fila()).toMatchObject({ estado, revisarEnX, retirosEnviados: 0 });
      // Abandonado, la baja ya no tiene nada que la trabe.
      if (estado === "cerrada") expect(await baja(m()).correr()).toBe("nada");
    });

    test("abandonado tras un envío, la baja no dice «retirada»: hay que revisar en X", async () => {
      await pedida();
      await m().ag.tomarRetiro(T(1));
      await m().ag.terminarRetiro(T(1), RETIRO.no_confirmado());
      m().avanzar(A.abandonoRetiroMs);
      expect(await baja(m(), "no_confirmado").correr()).toBe("revisar_en_x");
      expect(await m().fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
    });
  });
}
