/** Lo vencido, la identificación, el retiro, la ida y vuelta de la fila y el aislamiento del agente. */
import { SIN_CONSTANCIA } from "@/conexion-x/constancia";
import { describe, expect, test } from "vitest";
import { PERMISOS } from "@/x/permisos";
import {
  A, CUENTA, INICIO, intento, permiso, sobre, usarEscenario, uuid, veinte, type FabricaAlmacenDeConexion, RETIRO,
} from "./escenario";

const DIA = 24 * 3_600_000;

function vencidas(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test.each([
    ["canjeando", A.canjeMs, { estado: "cerrada", motivo: "canje_incierto", revisarEnX: true }],
    ["identificando", A.identificarMs, { estado: "por_retirar", motivo: "sin_respuesta" }],
    ["porConfirmar", A.confirmarMs, { estado: "por_retirar", motivo: "sin_respuesta" }],
  ] as const)("%s: intacta un instante antes y apartada en el plazo", async (p, plazo, queda) => {
    await m()[p](1);
    m().avanzar(plazo - 1);
    expect(await m().ag.apartarVencidas()).toHaveLength(0);
    m().avanzar(1);
    expect(await m().ag.apartarVencidas()).toHaveLength(1);
    expect(await m().fila()).toMatchObject(queda);
    expect(await m().ag.apartarVencidas()).toHaveLength(0);
  });

  test("lo conectado no vence", async () => {
    await m().conectada(1);
    m().avanzar(30 * DIA);
    expect(await m().ag.apartarVencidas()).toHaveLength(0);
  });
}

function identificacion(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);
  const T = (n: number) => uuid(8000 + n);

  test("20 a la vez: uno la toma, con el permiso y el intento ya contado", async () => {
    await m().identificando(1);
    const tomadas = (await veinte((n) => m().otroAgente().tomarIdentificacion(T(n)))).filter(Boolean);
    expect(tomadas).toHaveLength(1);
    expect(tomadas[0]).toMatchObject({ permisoSobre: sobre("p1"), intentos: 1, cuenta: null });
    expect((await m().fila()).intentos).toBe(1);
  });

  test("tres como máximo: el que muere también cuenta", async () => {
    await m().identificando(1);
    for (const n of [1, 2]) {
      expect(await m().ag.tomarIdentificacion(T(n))).toMatchObject({ intentos: n });
      expect(await m().ag.tomarIdentificacion(T(n + 10))).toBeNull();
      await m().ag.terminarIdentificacion(T(n), "reintentar");
      m().avanzar(A.esperaIdentificacionMs);
    }
    expect(await m().ag.tomarIdentificacion(T(3))).toMatchObject({ intentos: 3 });
    // Aquí muere: nadie termina el tercero. Vence el turno antes que la identificación.
    m().avanzar(A.turnoMs);
    expect(await m().ag.tomarIdentificacion(T(4))).toBeNull();
    expect(await m().ag.apartarVencidas()).toHaveLength(1);
    expect(await m().fila()).toMatchObject({ estado: "por_retirar", motivo: "no_se_supo_la_cuenta" });
  });

  test("entre un intento y otro se espera, y esa espera no frena la renovación después", async () => {
    await m().identificando(1);
    await m().ag.tomarIdentificacion(T(1));
    await m().ag.terminarIdentificacion(T(1), "reintentar");
    m().avanzar(A.esperaIdentificacionMs - 1);
    expect(await m().ag.tomarIdentificacion(T(2))).toBeNull();
    m().avanzar(1);
    expect(await m().ag.tomarIdentificacion(T(2))).toMatchObject({ intentos: 2 });
    await m().ag.guardarCuenta(T(2), CUENTA);
    expect((await m().fila()).proximoEn).toBeNull();
  });

  test("agotados los intentos con el proceso vivo, se retira", async () => {
    await m().identificando(1);
    for (let n = 1; n <= A.intentosIdentificar; n += 1) {
      await m().ag.tomarIdentificacion(T(n));
      await m().ag.terminarIdentificacion(T(n), "reintentar");
      m().avanzar(A.esperaIdentificacionMs);
    }
    expect(await m().fila()).toMatchObject({
      estado: "por_retirar", motivo: "no_se_supo_la_cuenta", turnoId: null, intentos: 0,
    });
  });

  test.each(["sin_saldo", "sin_configurar", "no_se_supo_la_cuenta"] as const)("%s retira ya", async (fallo) => {
    await m().identificando(1);
    await m().ag.tomarIdentificacion(T(1));
    await m().ag.terminarIdentificacion(T(1), fallo);
    expect(await m().fila()).toMatchObject({ estado: "por_retirar", motivo: fallo });
  });

  test("guardar la cuenta da el plazo para confirmar y suelta el turno", async () => {
    await m().porConfirmar(1);
    expect(await m().fila()).toMatchObject({
      estado: "por_confirmar", cuenta: CUENTA, venceEn: m().despuesDe(A.confirmarMs), turnoId: null,
    });
  });

  test("con otro turno no se guarda, y un id de cuenta que no es de X se rechaza", async () => {
    await m().identificando(1);
    await m().ag.tomarIdentificacion(T(1));
    expect(await m().ag.guardarCuenta(T(2), CUENTA)).toBe("turno_perdido");
    await expect(m().ag.guardarCuenta(T(1), { ...CUENTA, id: "1; drop" })).rejects.toThrow();
    expect((await m().fila()).estado).toBe("identificando");
  });

  test("vencida antes de guardar: no revive", async () => {
    await m().identificando(1);
    await m().ag.tomarIdentificacion(T(1));
    m().avanzar(A.identificarMs);
    expect(await m().ag.guardarCuenta(T(1), CUENTA)).toBe("turno_perdido");
    expect(await m().fila()).toMatchObject({ estado: "por_retirar", motivo: "sin_respuesta" });
  });

  test("piden retirar mientras se pregunta: se suelta el turno y el retiro sigue", async () => {
    const id = await m().identificando(1);
    await m().ag.tomarIdentificacion(T(1));
    await m().wa.pedirRetiro(id, "pedido");
    expect(await m().ag.tomarRetiro(T(2))).toBeNull();
    expect(await m().ag.guardarCuenta(T(1), CUENTA)).toBe("turno_perdido");
    expect(await m().ag.tomarRetiro(T(3))).toMatchObject({ id });
  });
}

function retiro(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);
  const T = (n: number) => uuid(7000 + n);
  const pedido = async () => void (await m().wa.pedirRetiro(await m().conectada(1), "pedido"));

  test("hecho: cerrada, sin sobre ni cuenta, con el motivo que traía", async () => {
    await pedido();
    expect(await m().ag.tomarRetiro(T(1))).toMatchObject({ permisoSobre: sobre("p1"), intentos: 1 });
    await m().ag.terminarRetiro(T(1), RETIRO.hecho(m().ahora()));
    expect(await m().fila()).toMatchObject({
      estado: "cerrada", motivo: "pedido", permisoSobre: null, cuenta: null, revisarEnX: false,
    });
    expect(await m().ag.tomarRetiro(T(2))).toBeNull();
  });

  test("20 a la vez: uno", async () => {
    await pedido();
    expect((await veinte((n) => m().otroAgente().tomarRetiro(T(n)))).filter(Boolean)).toHaveLength(1);
  });

  test("si falla, espera cada vez más", async () => {
    await pedido();
    for (const [n, espera] of [[1, A.esperaRetiroMinMs], [2, 2 * A.esperaRetiroMinMs]] as const) {
      expect(await m().ag.tomarRetiro(T(n))).toMatchObject({ intentos: n });
      await m().ag.terminarRetiro(T(n), RETIRO.no_confirmado());
      m().avanzar(espera - 1);
      expect(await m().ag.tomarRetiro(T(50))).toBeNull();
      m().avanzar(1);
    }
    expect(await m().ag.tomarRetiro(T(3))).not.toBeNull();
  });

  test("si el proceso muere, otro lo toma al vencer el turno", async () => {
    await pedido();
    await m().ag.tomarRetiro(T(1));
    m().avanzar(A.turnoMs - 1);
    expect(await m().ag.tomarRetiro(T(2))).toBeNull();
    m().avanzar(1);
    expect(await m().ag.tomarRetiro(T(2))).not.toBeNull();
    await m().ag.terminarRetiro(T(1), RETIRO.hecho(m().ahora()));
    expect((await m().fila()).estado).toBe("por_retirar");
  });

  test.each([
    [A.abandonoRetiroMs - 1, "por_retirar", false],
    [A.abandonoRetiroMs, "cerrada", true],
  ] as const)("fallando a los %i ms: %s", async (ms, estado, revisarEnX) => {
    await pedido();
    m().avanzar(ms);
    await m().ag.tomarRetiro(T(1));
    await m().ag.terminarRetiro(T(1), RETIRO.no_confirmado());
    expect(await m().fila()).toMatchObject({ estado, revisarEnX });
  });
}

function idaYVuelta(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("la fila entera y lo que lee el agente", async () => {
    const id = await m().conectada(1);
    const comun = {
      id, estado: "vigente", motivo: null, permisoSobre: sobre("p1"), llaveVersion: 1,
      accesoVenceEn: permiso("p1").accesoVenceEn, permisos: PERMISOS, cuenta: CUENTA, intentos: 1,
    } as const;
    expect(await m().fila()).toEqual({
      ...comun, clienteId: m().a.id, iniciadaPor: m().a.usuarios[0], creadaEn: INICIO, tokenVersion: 1,
      // En la base la pone ella; en memoria, el reloj de la prueba.
      venceEn: null, confirmadaEn: expect.any(Date), turnoId: null, turnoVenceEn: null, renovacionEnvios: 0,
      proximoEn: null, retiroPedidoEn: null, permisoSobrante: false, revisarEnX: false,
      accesoEmitidoEn: INICIO, renovacionRechazos: 0, turnoAplicado: null, retirosEnviados: 0, constancia: SIN_CONSTANCIA,
    });
    const leida = { ...comun, constancia: SIN_CONSTANCIA, version: 1, esDuena: false, enviosRenovacion: 0, accesoEmitidoEn: INICIO };
    expect(await m().ag.vigente()).toEqual(leida);
  });

  test("dueña solo si consta", async () => {
    await m().conectada(1);
    await m().marcarDuena(m().a.id);
    expect(await m().ag.vigente()).toMatchObject({ esDuena: true });
  });

  test.each(["identificando", "porConfirmar"] as const)("en %s no hay permiso vigente", async (p) => {
    await m()[p](1);
    expect(await m().ag.vigente()).toBeNull();
    expect(await m().ag.tomarRenovacion(uuid(1), (await m().fila()).id, 1)).toBeNull();
  });

  test("el agente de otro cliente no ve ni mueve nada", async () => {
    await m().conectada(1);
    const otro = m().agente(m().b.id);
    expect(await otro.vigente()).toBeNull();
    expect(await otro.tomarRenovacion(uuid(1), (await m().fila()).id, 1)).toBeNull();
    await m().ag.tomarRenovacion(uuid(2), (await m().fila()).id, 1);
    expect(await otro.guardarRenovacion(uuid(2), permiso("ajeno"))).toEqual({ estado: "turno_perdido" });
    await otro.terminarRenovacion(uuid(2), { clase: "incierta" });
    expect((await m().fila()).turnoId).toBe(uuid(2));
    await m().wa.guardarIntento(intento(9));
    m().avanzar(DIA);
    expect(await otro.apartarVencidas()).toHaveLength(0);
    expect(await otro.tomarRetiro(uuid(3))).toBeNull();
    expect((await m().fila()).estado).toBe("vigente");
  });
}

export function contratoDelAgente(fabrica: FabricaAlmacenDeConexion): void {
  describe("lo vencido", () => vencidas(fabrica));
  describe("identificación", () => identificacion(fabrica));
  describe("retiro", () => retiro(fabrica));
  describe("ida y vuelta, y aislamiento", () => idaYVuelta(fabrica));
}
