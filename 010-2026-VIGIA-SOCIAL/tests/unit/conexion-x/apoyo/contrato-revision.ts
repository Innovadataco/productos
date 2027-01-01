/**
 * Lo que la primera batería dejaba pasar: guardar dos veces, turnos ajenos, otro cliente con filas de verdad
 * pendientes, carreras cruzadas y la duda en X que no se tapa al reconectar.
 */
import { describe, expect, test } from "vitest";
import { A, CUENTA, huellas, INICIO, intento, OTRA_CUENTA, permiso, sobre, usarEscenario, uuid, veinte, type FabricaAlmacenDeConexion, type Montado, RETIRO } from "./escenario";

const T = (n: number) => uuid(5000 + n);
const DIA = 24 * 3_600_000;
const tomar = async (m: Montado, n: number) => m.ag.tomarRenovacion(T(n), (await m.fila()).id, (await m.fila()).tokenVersion);
const rechazo = { clase: "sin_gasto" } as const;

function guardarDosVeces(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("el canje ya guardado se repite por id: true sin escribir", async () => {
    const id = await m().identificando(1);
    expect(await m().wa.guardarCanje(id, permiso("otro"))).toBe(true);
    expect((await m().fila()).permisoSobre).toEqual(sobre("p1"));
    await m().wa.pedirRetiro(id, "pedido");
    expect(await m().otraWeb().guardarCanje(id, permiso("p1"))).toBe(true);
    expect((await m().fila()).estado).toBe("por_retirar");
    const { web, a, b } = m();
    expect(await web(a.id, a.usuarios[1]).guardarCanje(id, permiso("p1"))).toBe(false);
    expect(await web(b.id, b.usuarios[0]).guardarCanje(id, permiso("p1"))).toBe(false);
  });

  test("cerrada ya no responde true", async () => {
    const id = await m().identificando(1);
    await m().wa.pedirRetiro(id, "pedido");
    await m().ag.tomarRetiro(T(1));
    await m().ag.terminarRetiro(T(1), RETIRO.hecho(m().ahora()));
    expect(await m().wa.guardarCanje(id, permiso("p1"))).toBe(false);
  });

  test("la renovación ya guardada se repite por turno: no escribe ni sube la versión", async () => {
    await m().conectada(1);
    await tomar(m(), 1);
    const primero = await m().ag.guardarRenovacion(T(1), permiso("nuevo"));
    expect(await m().otroAgente().guardarRenovacion(T(1), permiso("otro"))).toEqual(primero);
    expect(await m().fila()).toMatchObject({ tokenVersion: 2, permisoSobre: sobre("nuevo") });
    expect(await m().ag.guardarRenovacion(T(2), permiso("nuevo"))).toEqual({ estado: "turno_perdido" });
    expect(await m().agente(m().b.id).guardarRenovacion(T(1), permiso("nuevo"))).toEqual({ estado: "turno_perdido" });
  });

  test("repetida tras un reintento sigue diciendo que pudo sobrar", async () => {
    await m().conectada(1);
    await tomar(m(), 1);
    await m().ag.terminarRenovacion(T(1), { clase: "incierta" });
    m().avanzar(A.esperaReintentoMs);
    await tomar(m(), 2);
    await m().ag.guardarRenovacion(T(2), permiso("b"));
    expect(await m().ag.guardarRenovacion(T(2), permiso("b"))).toEqual({ estado: "vigente", pudoSobrar: true });
  });

  test("con el turno vencido que nadie tomó SE ACEPTA: el permiso ya se gastó", async () => {
    await m().conectada(1);
    await tomar(m(), 1);
    m().avanzar(A.turnoMs + 1);
    expect(await m().ag.guardarRenovacion(T(1), permiso("tarde"))).toMatchObject({ estado: "vigente" });
    expect((await m().fila()).permisoSobre).toEqual(sobre("tarde"));
  });

  test("la versión se pide de una autorización concreta, no de la que haya", async () => {
    const vieja = await m().conectada(1);
    await m().wa.pedirRetiro(vieja, "pedido");
    await m().conectada(2);
    expect(await m().ag.tomarRenovacion(T(1), vieja, 1)).toBeNull();
    expect((await m().fila()).renovacionEnvios).toBe(0);
  });
}

function rechazos(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);
  const rechazar = async (n: number) => {
    expect(await tomar(m(), n)).not.toBeNull();
    await m().ag.terminarRenovacion(T(n), rechazo);
  };

  test("la espera crece con cada rechazo seguido y tiene tope", async () => {
    await m().conectada(1, );
    for (let n = 1; n <= 12; n += 1) {
      await rechazar(n);
      const espera = (await m().fila()).proximoEn!.getTime() - m().ahora().getTime();
      expect(espera).toBe(Math.min(A.esperaRenovacionMs * 2 ** (n - 1), A.esperaRenovacionMaxMs));
      m().avanzar(espera);
      // Con el acceso vencido hace más de un día ya se habría cortado.
      if ((await m().fila()).estado !== "vigente") return;
    }
  });

  test("lo que X pide esperar se respeta, y nunca es menos que la espera propia", async () => {
    await m().conectada(1);
    await tomar(m(), 1);
    await m().ag.terminarRenovacion(T(1), { clase: "sin_gasto", volverEn: m().despuesDe(1_000) });
    expect((await m().fila()).proximoEn).toEqual(m().despuesDe(A.esperaRenovacionMs));
  });

  /** `cuantos` rechazos seguidos, esperando cada vez lo que toca. */
  const rechazadas = async (cuantos: number) => {
    for (let n = 1; n <= cuantos; n += 1) {
      await rechazar(n);
      if (n < cuantos) m().avanzar((await m().fila()).proximoEn!.getTime() - m().ahora().getTime());
    }
  };

  test("un solo rechazo y días parada no la cortan: se envía", async () => {
    await m().conectada(1);
    await rechazar(1);
    m().avanzar(3 * DIA);
    expect(await m().ag.apartarVencidas()).toHaveLength(0);
    expect(await tomar(m(), 2)).not.toBeNull();
  });

  test("lo que X pide esperar tiene tope", async () => {
    await m().conectada(1);
    await tomar(m(), 1);
    await m().ag.terminarRenovacion(T(1), { clase: "sin_gasto", volverEn: m().despuesDe(30 * DIA) });
    expect((await m().fila()).proximoEn).toEqual(m().despuesDe(A.esperaRenovacionMaxMs));
  });

  test("un envío que no se pudo armar no gasta el reintento: un envío menos y un rechazo", async () => {
    await m().conectada(1);
    await tomar(m(), 1);
    await m().ag.terminarRenovacion(T(1), { clase: "incierta" });
    m().avanzar(A.esperaReintentoMs);
    await tomar(m(), 2);
    await m().ag.terminarRenovacion(T(2), { clase: "sin_armar" });
    expect(await m().fila()).toMatchObject({ estado: "vigente", renovacionEnvios: 1, renovacionRechazos: 1 });
  });

  test("con ocho rechazos y el acceso vencido hace más de un día se corta, también por el barrido", async () => {
    await m().conectada(1);
    await rechazadas(8);
    m().avanzar((await m().fila()).accesoVenceEn!.getTime() + DIA - m().ahora().getTime());
    expect(await m().ag.apartarVencidas()).toHaveLength(0);
    m().avanzar(1);
    expect(await m().ag.vigente()).toBeNull();
    expect(await m().ag.apartarVencidas()).toHaveLength(1);
    expect(await m().fila()).toMatchObject({ estado: "por_retirar", motivo: "renovacion_incierta", revisarEnX: true });
  });

  test("sin rechazos, un acceso viejo no se corta: se renueva", async () => {
    await m().conectada(1);
    m().avanzar(30 * DIA);
    expect(await m().ag.apartarVencidas()).toHaveLength(0);
    expect(await tomar(m(), 1)).not.toBeNull();
  });

  test("una renovación buena pone los rechazos en cero", async () => {
    await m().conectada(1);
    await rechazar(1);
    m().avanzar(A.esperaRenovacionMs);
    await tomar(m(), 2);
    await m().ag.guardarRenovacion(T(2), permiso("b"));
    expect(await m().fila()).toMatchObject({ renovacionRechazos: 0, accesoEmitidoEn: m().ahora() });
  });
}

function otroClienteYOtroTurno(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("con un retiro y una identificación de verdad pendientes, el otro cliente no los toma", async () => {
    await m().wa.pedirRetiro(await m().conectada(1), "pedido");
    await m().identificando(2);
    const otro = m().agente(m().b.id);
    expect(await otro.tomarRetiro(T(1))).toBeNull();
    expect(await otro.tomarIdentificacion(T(2))).toBeNull();
    expect(await m().ag.tomarRetiro(T(3))).not.toBeNull();
    expect(await m().ag.tomarIdentificacion(T(4))).not.toBeNull();
    await otro.terminarRetiro(T(3), RETIRO.hecho(m().ahora()));
    await otro.terminarIdentificacion(T(4), "sin_saldo");
    expect((await m().volcar(m().a.id)).map((f) => f.estado)).toEqual(["por_retirar", "identificando"]);
  });

  test("terminar la identificación con turno ajeno, o vencido y retomado, no hace nada", async () => {
    await m().identificando(1);
    await m().ag.tomarIdentificacion(T(1));
    await m().ag.terminarIdentificacion(T(9), "sin_saldo");
    expect(await m().fila()).toMatchObject({ estado: "identificando", turnoId: T(1) });
    m().avanzar(A.turnoMs);
    await m().ag.tomarIdentificacion(T(2));
    await m().ag.terminarIdentificacion(T(1), "sin_saldo");
    expect(await m().fila()).toMatchObject({ estado: "identificando", turnoId: T(2) });
  });

  test("una identificación vencida sin barrer no se toma ni cuenta", async () => {
    await m().identificando(1);
    m().avanzar(A.identificarMs);
    expect(await m().ag.tomarIdentificacion(T(1))).toBeNull();
    expect(await m().fila()).toMatchObject({ estado: "por_retirar", motivo: "sin_respuesta", intentos: 0 });
  });

  test("si X pide volver después del plazo, se retira ya", async () => {
    await m().identificando(1);
    await m().ag.tomarIdentificacion(T(1));
    await m().ag.terminarIdentificacion(T(1), "reintentar", m().despuesDe(A.identificarMs));
    expect(await m().fila()).toMatchObject({ estado: "por_retirar", motivo: "no_se_supo_la_cuenta" });
  });

  test("si cabe en el plazo, se vuelve cuando X dijo", async () => {
    await m().identificando(1);
    await m().ag.tomarIdentificacion(T(1));
    await m().ag.terminarIdentificacion(T(1), "reintentar", m().despuesDe(4 * 60_000));
    m().avanzar(4 * 60_000 - 1);
    expect(await m().ag.tomarIdentificacion(T(2))).toBeNull();
    m().avanzar(1);
    expect(await m().ag.tomarIdentificacion(T(2))).not.toBeNull();
  });

  test("la dueña es esa cuenta, no la marca suelta", async () => {
    await m().conectada(1);
    await m().fijarCuenta(m().a.id, OTRA_CUENTA.id);
    await m().marcarDuena(m().a.id);
    expect(await m().ag.vigente()).toMatchObject({ cuenta: CUENTA, esDuena: false });
  });

  test("el abandono cuenta desde que se pidió el retiro, no desde que se conectó", async () => {
    const id = await m().conectada(1);
    m().avanzar(30 * DIA);
    await m().wa.pedirRetiro(id, "pedido");
    await m().ag.tomarRetiro(T(1));
    await m().ag.terminarRetiro(T(1), RETIRO.no_confirmado());
    expect((await m().fila()).estado).toBe("por_retirar");
  });

  test.each([
    ["hecho", 1, "cerrada"],
    ["no_confirmado", 1, "por_retirar"],
    ["no_enviado", 0, "por_retirar"],
  ] as const)("retiro «%s»: cuenta %i envíos", async (resultado, enviados, estado) => {
    await m().wa.pedirRetiro(await m().conectada(1), "pedido");
    await m().ag.tomarRetiro(T(1));
    expect(await m().fila()).toMatchObject({ intentos: 1, retirosEnviados: 0 });
    await m().agente(m().b.id).terminarRetiro(T(1), RETIRO[resultado](m().ahora()));
    await m().ag.terminarRetiro(T(9), RETIRO[resultado](m().ahora()));
    expect((await m().fila()).retirosEnviados).toBe(0);
    await m().ag.terminarRetiro(T(1), RETIRO[resultado](m().ahora()));
    expect(await m().fila()).toMatchObject({ estado, retirosEnviados: enviados });
  });
}

function topeDeCanjes(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("el intento nuevo de un usuario reemplaza al suyo anterior: repetir «empezar» no bloquea al cliente", async () => {
    const veces = A.canjesPorHora + 5;
    for (let n = 1; n <= veces; n += 1) expect(await m().wa.guardarIntento(intento(n))).toBe("guardado");
    expect(await m().wa.tomarIntento(huellas(1), true)).toBeNull();
    expect(await m().wa.tomarIntento(huellas(veces), true)).not.toBeNull();
  });

  test("reemplazar no reinicia el tope, y el intento vivo de otro usuario cuenta", async () => {
    const { wa, web, a, canjeando } = m();
    for (let n = 1; n < A.canjesPorHora; n += 1) {
      await wa.cerrarCanje(await canjeando(n), { motivo: "codigo_rechazado", revisarEnX: false });
    }
    expect(await web(a.id, a.usuarios[1]).guardarIntento(intento(30))).toBe("guardado");
    expect(await wa.guardarIntento(intento(31))).toBe("demasiados");
  });

  test("el tope es de cada cliente", async () => {
    for (let n = 1; n <= A.canjesPorHora; n += 1) await m().wa.guardarIntento(intento(n));
    const { web, b } = m();
    expect(await web(b.id, b.usuarios[0]).guardarIntento(intento(60))).toBe("guardado");
  });
}

function carreras(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test.each([
    [1, true, 0, "vigente"],
    [0, false, 1, "por_retirar"],
  ] as const)("confirmar contra el barrido, a %i ms del plazo", async (antes, confirmada, movidas, estado) => {
    const id = await m().porConfirmar(1);
    m().avanzar(A.confirmarMs - antes);
    const [a, b] = await Promise.all([m().otroAgente().apartarVencidas(), m().otraWeb().confirmar(id)]);
    expect([a.length, b, (await m().fila()).estado]).toEqual([movidas, confirmada, estado]);
  });

  test.each([false, true])("pedir retiro contra guardar la renovación (al revés: %s)", async (alReves) => {
    const id = await m().conectada(1);
    await tomar(m(), 1);
    const pasos = [
      () => m().otraWeb().pedirRetiro(id, "pedido"),
      () => m().otroAgente().guardarRenovacion(T(1), permiso("n")),
    ];
    await Promise.all((alReves ? pasos.reverse() : pasos).map((p) => p() as Promise<unknown>));
    expect(await m().fila()).toMatchObject({ estado: "por_retirar", permisoSobre: sobre("n"), tokenVersion: 2 });
  });
}

function dudaEnX(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  /** Un canje que venció deja la duda sin que haya habido conexión. */
  const canjeIncierto = async (n: number) => {
    await m().canjeando(n);
    m().avanzar(A.canjeMs);
    await m().ag.apartarVencidas();
  };
  const desconectar = async (id: string, turno: number, resultado: "hecho" | "no_confirmado") => {
    await m().wa.pedirRetiro(id, "pedido");
    if (resultado === "no_confirmado") m().avanzar(A.abandonoRetiroMs);
    await m().ag.tomarRetiro(T(turno));
    await m().ag.terminarRetiro(T(turno), RETIRO[resultado](m().ahora()));
  };
  const intentoFallido = async (n: number) => {
    await m().wa.cerrarCanje(await m().canjeando(n), { motivo: "permisos", revisarEnX: false });
  };
  const avisa = async (revisarEnX: boolean) => expect(await m().wa.ultima()).toMatchObject({ revisarEnX });

  test("reconectar apaga el aviso y desconectar limpio no lo devuelve", async () => {
    await canjeIncierto(1);
    const id = await m().conectada(2);
    await avisa(false);
    await desconectar(id, 1, "hecho");
    await avisa(false);
    await intentoFallido(3);
    await avisa(false);
  });

  test("la duda de la última conexión confirmada avisa, también tras un intento que falla", async () => {
    await desconectar(await m().conectada(1), 1, "no_confirmado");
    await avisa(true);
    await intentoFallido(2);
    await avisa(true);
  });

  test("la duda de una conexión anterior no vuelve tras reconectar y desconectar limpio", async () => {
    await desconectar(await m().conectada(1), 1, "no_confirmado");
    await desconectar(await m().conectada(2), 2, "hecho");
    await avisa(false);
  });

  test("sin ninguna confirmada cuentan todas las filas", async () => {
    await canjeIncierto(1);
    await intentoFallido(2);
    await avisa(true);
  });

  test("lo que otro cliente conecte o deje en duda no influye", async () => {
    await canjeIncierto(1);
    const { web, agente, b } = m();
    const [wb, ab] = [web(b.id, b.usuarios[0]), agente(b.id)];
    await wb.guardarIntento(intento(3));
    await wb.tomarIntento(huellas(3), true);
    expect(await wb.ultima()).toMatchObject({ revisarEnX: false });
    await wb.guardarCanje(uuid(3), permiso("b"));
    await ab.tomarIdentificacion(T(3));
    await ab.guardarCuenta(T(3), OTRA_CUENTA);
    expect(await wb.confirmar(uuid(3))).toBe(true);
    await avisa(true);
  });

  test("un retiro abandonado sigue diciéndolo después", async () => {
    await m().wa.pedirRetiro(await m().conectada(1), "pedido");
    m().avanzar(A.abandonoRetiroMs);
    await m().ag.tomarRetiro(T(1));
    await m().ag.terminarRetiro(T(1), RETIRO.no_confirmado());
    await m().identificando(2);
    expect(await m().wa.ultima()).toMatchObject({ estado: "identificando", revisarEnX: true });
    expect(m().ahora().getTime()).toBeGreaterThan(INICIO.getTime());
  });

  test("20 guardados iguales a la vez: una sola subida de versión", async () => {
    await m().conectada(1);
    await tomar(m(), 1);
    const nuevo = permiso("n");
    const r = await veinte(() => m().otroAgente().guardarRenovacion(T(1), nuevo));
    expect(r.every((x) => x.estado === "vigente")).toBe(true);
    expect((await m().fila()).tokenVersion).toBe(2);
  });
}

export function contratoDeLaRevision(fabrica: FabricaAlmacenDeConexion): void {
  describe("guardar dos veces y turnos", () => guardarDosVeces(fabrica));
  describe("rechazos sin gasto", () => rechazos(fabrica));
  describe("otro cliente, otro turno y plazos", () => otroClienteYOtroTurno(fabrica));
  describe("tope de canjes", () => topeDeCanjes(fabrica));
  describe("carreras cruzadas", () => carreras(fabrica));
  describe("duda en X", () => dudaEnX(fabrica));
}
