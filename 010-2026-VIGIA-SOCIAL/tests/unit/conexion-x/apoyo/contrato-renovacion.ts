/** P4: se anota antes de enviar, un solo reintento, nunca un tercero ni dos a la vez, también tras reiniciar. */
import { describe, expect, test } from "vitest";
import type { DesenlaceRenovacion } from "@/conexion-x/desenlace";
import { A, CUENTA, permiso, sobre, usarEscenario, uuid, veinte, type FabricaAlmacenDeConexion, type Montado, RETIRO } from "./escenario";

const T = (n: number) => uuid(6000 + n);
const INCIERTA: DesenlaceRenovacion = { clase: "incierta" };
const CADUCADA: DesenlaceRenovacion = { clase: "cerrar", motivo: "caducada", revisarEnX: false };
const CORTADA = { estado: "por_retirar", motivo: "renovacion_incierta", revisarEnX: true } as const;

/** Un agente nuevo cada vez: como tras reiniciar el proceso. */
const reiniciado = (m: Montado) => m.otroAgente();
const enviar = async (m: Montado, n: number, version = 1) =>
  reiniciado(m).tomarRenovacion(T(n), (await m.fila()).id, version);

async function primeroIncierto(m: Montado) {
  await m.conectada(1);
  await enviar(m, 1);
  await m.ag.terminarRenovacion(T(1), INCIERTA);
  m.avanzar(A.esperaReintentoMs);
}

function turno(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("queda anotado antes de enviar", async () => {
    await m().conectada(1);
    expect(await enviar(m(), 1)).toMatchObject({ enviosRenovacion: 1, permisoSobre: sobre("p1"), version: 1 });
    expect(await m().fila()).toMatchObject({
      estado: "vigente", renovacionEnvios: 1, turnoId: T(1), turnoVenceEn: m().despuesDe(A.turnoMs),
    });
    // Mientras tanto el acceso actual sigue siendo el que hay.
    expect(await m().ag.vigente()).toMatchObject({ version: 1 });
  });

  test("otra versión no se renueva", async () => {
    await m().conectada(1);
    expect(await enviar(m(), 1, 2)).toBeNull();
    expect((await m().fila()).renovacionEnvios).toBe(0);
  });

  test("20 a la vez: un envío", async () => {
    await m().conectada(1);
    expect((await veinte((n) => enviar(m(), n))).filter(Boolean)).toHaveLength(1);
    expect((await m().fila()).renovacionEnvios).toBe(1);
  });

  test("renovación buena: versión nueva y la cuenta de envíos en cero", async () => {
    await m().conectada(1);
    await enviar(m(), 1);
    const nuevo = permiso("nuevo", m().despuesDe(9_000_000));
    expect(await m().ag.guardarRenovacion(T(1), nuevo)).toEqual({ estado: "vigente", pudoSobrar: false });
    expect(await m().fila()).toMatchObject({
      permisoSobre: sobre("nuevo"), accesoVenceEn: nuevo.accesoVenceEn, tokenVersion: 2,
      renovacionEnvios: 0, turnoId: null, permisoSobrante: false,
    });
    expect(await m().ag.guardarRenovacion(T(2), permiso("otro"))).toEqual({ estado: "turno_perdido" });
    expect((await m().fila()).tokenVersion).toBe(2);
  });
}

function reintento(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("no sale con el primero en curso; al vencer su turno sale uno", async () => {
    await m().conectada(1);
    await enviar(m(), 1);
    m().avanzar(A.turnoMs - 1);
    expect(await enviar(m(), 2)).toBeNull();
    m().avanzar(1);
    expect(await enviar(m(), 2)).toMatchObject({ enviosRenovacion: 2 });
  });

  test("tras un incierto espera su plazo: con X caído no se gasta en el mismo corte", async () => {
    await m().conectada(1);
    await enviar(m(), 1);
    await m().ag.terminarRenovacion(T(1), INCIERTA);
    m().avanzar(A.esperaReintentoMs - 1);
    expect(await enviar(m(), 2)).toBeNull();
    expect(await m().ag.vigente()).toMatchObject({ version: 1 });
    m().avanzar(1);
    expect(await enviar(m(), 2)).toMatchObject({ enviosRenovacion: 2 });
  });

  test("y al cumplirse, 20 a la vez dan uno", async () => {
    await primeroIncierto(m());
    expect(await m().fila()).toMatchObject({ estado: "vigente", renovacionEnvios: 1, turnoId: null });
    expect((await veinte((n) => enviar(m(), 10 + n))).filter(Boolean)).toHaveLength(1);
    expect((await m().fila()).renovacionEnvios).toBe(2);
  });

  test("el proceso muere dos veces: no hay tercer envío, ni tras reiniciar", async () => {
    await m().conectada(1);
    await enviar(m(), 1);
    m().avanzar(A.turnoMs);
    await enviar(m(), 2);
    expect(await enviar(m(), 3)).toBeNull();
    m().avanzar(A.turnoMs);
    expect(await reiniciado(m()).vigente()).toBeNull();
    for (let n = 3; n < 8; n += 1) expect(await enviar(m(), n)).toBeNull();
    expect(await m().fila()).toMatchObject({ ...CORTADA, turnoId: null });
  });

  test("el barrido también corta el reintento muerto", async () => {
    await primeroIncierto(m());
    await enviar(m(), 2);
    m().avanzar(A.turnoMs);
    expect(await reiniciado(m()).apartarVencidas()).toHaveLength(1);
    expect(await m().fila()).toMatchObject(CORTADA);
  });

  test.each<[string, DesenlaceRenovacion]>([
    ["vuelve a quedar incierto", INCIERTA],
    ["X lo rechaza por caducado", CADUCADA],
    ["X lo rechaza sin gastarlo", { clase: "sin_gasto" }],
  ])("si el reintento %s, se corta el uso", async (_nombre, desenlace) => {
    await primeroIncierto(m());
    await enviar(m(), 2);
    await m().ag.terminarRenovacion(T(2), desenlace);
    expect(await m().fila()).toMatchObject({ ...CORTADA, turnoId: null });
    expect(await m().ag.vigente()).toBeNull();
    expect(await enviar(m(), 3)).toBeNull();
  });

  test("si funciona, consta que pudo sobrar un permiso, y sigue constando", async () => {
    await primeroIncierto(m());
    await enviar(m(), 2);
    expect(await m().ag.guardarRenovacion(T(2), permiso("b"))).toEqual({ estado: "vigente", pudoSobrar: true });
    expect(await m().fila()).toMatchObject({ renovacionEnvios: 0, permisoSobrante: true, tokenVersion: 2 });
    // La cuenta volvió a cero: la siguiente tiene otra vez su envío y su reintento.
    expect(await enviar(m(), 3, 2)).toMatchObject({ enviosRenovacion: 1 });
    expect(await m().ag.guardarRenovacion(T(3), permiso("c"))).toEqual({ estado: "vigente", pudoSobrar: false });
    await m().wa.pedirRetiro((await m().fila()).id, "pedido");
    await m().ag.tomarRetiro(T(4));
    await m().ag.terminarRetiro(T(4), RETIRO.hecho(m().ahora()));
    expect(await m().fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
  });

  test("el primero que contesta tarde no pisa al reintento", async () => {
    await m().conectada(1);
    await enviar(m(), 1);
    m().avanzar(A.turnoMs);
    await enviar(m(), 2);
    expect(await m().ag.guardarRenovacion(T(1), permiso("tarde"))).toEqual({ estado: "turno_perdido" });
    await m().ag.terminarRenovacion(T(1), CADUCADA);
    expect(await m().fila()).toMatchObject({ estado: "vigente", turnoId: T(2), permisoSobre: sobre("p1") });
  });
}

function sinGasto(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test.each<[string, DesenlaceRenovacion]>([
    ["no salió", { clase: "no_salio" }],
    ["X no lo gastó", { clase: "sin_gasto" }],
  ])("el primero %s: la cuenta vuelve a cero y espera", async (_nombre, desenlace) => {
    await m().conectada(1);
    await enviar(m(), 1);
    await m().ag.terminarRenovacion(T(1), desenlace);
    expect(await m().fila()).toMatchObject({ estado: "vigente", renovacionEnvios: 0, turnoId: null });
    m().avanzar(A.esperaRenovacionMs - 1);
    expect(await enviar(m(), 2)).toBeNull();
    m().avanzar(1);
    expect(await enviar(m(), 2)).toMatchObject({ enviosRenovacion: 1 });
  });

  test("«no salió» repetido no gira sin espera", async () => {
    await m().conectada(1);
    for (let n = 1; n <= 3; n += 1) {
      expect(await enviar(m(), n)).not.toBeNull();
      await m().ag.terminarRenovacion(T(n), { clase: "no_salio" });
      expect(await enviar(m(), 10 + n)).toBeNull();
      m().avanzar(A.esperaRenovacionMs);
    }
  });

  test("respeta cuándo volver", async () => {
    await m().conectada(1);
    await enviar(m(), 1);
    const volverEn = m().despuesDe(15 * 60_000);
    await m().ag.terminarRenovacion(T(1), { clase: "sin_gasto", volverEn });
    m().avanzar(15 * 60_000 - 1);
    expect(await enviar(m(), 2)).toBeNull();
    m().avanzar(1);
    expect(await enviar(m(), 2)).not.toBeNull();
  });

  test("un reintento que no salió se sigue debiendo, y sigue siendo el reintento", async () => {
    await primeroIncierto(m());
    await enviar(m(), 2);
    await m().ag.terminarRenovacion(T(2), { clase: "no_salio" });
    m().avanzar(A.esperaRenovacionMs);
    expect(await enviar(m(), 3)).toMatchObject({ enviosRenovacion: 2 });
  });

  test.each<[DesenlaceRenovacion, object]>([
    [CADUCADA, { estado: "cerrada", motivo: "caducada", revisarEnX: false }],
    [
      { clase: "cerrar", motivo: "renovacion_incompleta", revisarEnX: true },
      { estado: "cerrada", motivo: "renovacion_incompleta", revisarEnX: true },
    ],
  ])("el primero que cierra (%j) cierra sin sobre", async (desenlace, queda) => {
    await m().conectada(1);
    await enviar(m(), 1);
    await m().ag.terminarRenovacion(T(1), desenlace);
    expect(await m().fila()).toMatchObject({ ...queda, permisoSobre: null, turnoId: null });
  });
}

function retiroDurante(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);
  const pedirDurante = async () => {
    const id = await m().conectada(1);
    await enviar(m(), 1);
    expect(await m().wa.pedirRetiro(id, "pedido")).toBe(true);
    expect(await m().ag.tomarRetiro(T(9))).toBeNull();
  };
  const retirar = async () => {
    const tomada = await m().ag.tomarRetiro(T(8));
    await m().ag.terminarRetiro(T(8), RETIRO.hecho(m().ahora()));
    return tomada;
  };

  test("el turno de renovación no se suelta por la vía de identificar", async () => {
    await pedirDurante();
    await m().ag.terminarIdentificacion(T(1), "reintentar");
    expect(await m().ag.guardarCuenta(T(1), CUENTA)).toBe("turno_perdido");
    expect((await m().fila()).turnoId).toBe(T(1));
  });

  test("se guardan los tokens nuevos sin volver a vigente, y esos se retiran", async () => {
    await pedirDurante();
    const r = await m().ag.guardarRenovacion(T(1), permiso("nuevo"));
    expect(r).toEqual({ estado: "por_retirar", pudoSobrar: false });
    expect(await retirar()).toMatchObject({ permisoSobre: sobre("nuevo"), version: 2 });
    expect(await m().fila()).toMatchObject({ estado: "cerrada", motivo: "pedido", revisarEnX: false });
  });

  test("si queda incierta, se retira lo que hay y queda a revisar", async () => {
    await pedirDurante();
    await m().ag.terminarRenovacion(T(1), INCIERTA);
    expect(await enviar(m(), 2)).toBeNull();
    await retirar();
    expect(await m().fila()).toMatchObject({ estado: "cerrada", motivo: "pedido", revisarEnX: true });
  });

  test("si X ya no la acepta, se cierra conservando el motivo", async () => {
    await pedirDurante();
    await m().ag.terminarRenovacion(T(1), CADUCADA);
    expect(await m().fila()).toMatchObject({ estado: "cerrada", motivo: "pedido", revisarEnX: true });
  });

  test("si el proceso muere, el retiro toma el turno vencido y el tardío ya no guarda", async () => {
    await pedirDurante();
    m().avanzar(A.turnoMs);
    expect(await m().ag.tomarRetiro(T(8))).not.toBeNull();
    expect(await m().ag.guardarRenovacion(T(1), permiso("tarde"))).toEqual({ estado: "turno_perdido" });
    await m().ag.terminarRetiro(T(8), RETIRO.hecho(m().ahora()));
    expect(await m().fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
  });
}

export function contratoDeLaRenovacion(fabrica: FabricaAlmacenDeConexion): void {
  describe("turno de renovación", () => turno(fabrica));
  describe("un solo reintento", () => reintento(fabrica));
  describe("lo que X no llegó a gastar", () => sinGasto(fabrica));
  describe("piden retirar mientras se renueva", () => retiroDurante(fabrica));
}
