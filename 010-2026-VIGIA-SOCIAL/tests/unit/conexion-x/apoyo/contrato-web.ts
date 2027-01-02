/** El intento de un solo uso, el canje, la confirmación y el pedido de retiro. */
import { describe, expect, test } from "vitest";
import { PERMISOS, type Permiso } from "@/x/permisos";
import {
  A, CUENTA, huellas, INICIO, intento, OTRA_CUENTA, permiso, sobre, usarEscenario, uuid, veinte,
  type FabricaAlmacenDeConexion,
} from "./escenario";

function intentoDeUnSoloUso(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("se toma una vez, con todo lo que se guardó, y abre el canje", async () => {
    const { wa } = m();
    await wa.guardarIntento(intento(1));
    expect(await wa.tomarIntento(huellas(1), true)).toEqual({
      id: uuid(1), verificadorSobre: sobre("ver1"), llaveVersion: 1,
    });
    expect(await m().fila()).toMatchObject({
      id: uuid(1), estado: "canjeando", iniciadaPor: m().a.usuarios[0], creadaEn: INICIO,
      venceEn: m().despuesDe(A.canjeMs), permisoSobre: null, revisarEnX: false,
    });
    expect(await wa.tomarIntento(huellas(1), true)).toBeNull();
  });

  test.each([
    ["otra sesión", { state: huellas(1).state, sesion: huellas(2).sesion }],
    ["otro state", { state: huellas(2).state, sesion: huellas(1).sesion }],
  ])("con %s no se toma ni se gasta", async (_nombre, ajenas) => {
    const { wa } = m();
    await wa.guardarIntento(intento(1));
    expect(await wa.tomarIntento(ajenas, true)).toBeNull();
    expect(await wa.tomarIntento(huellas(1), true)).toMatchObject({ id: uuid(1) });
  });

  test("otra persona del mismo cliente no lo gasta", async () => {
    const { wa, web, a } = m();
    await wa.guardarIntento(intento(1));
    expect(await web(a.id, a.usuarios[1]).tomarIntento(huellas(1), true)).toBeNull();
    expect(await wa.tomarIntento(huellas(1), true)).toMatchObject({ id: uuid(1) });
  });

  test("otro cliente no lo ve ni lo gasta", async () => {
    const { wa, web, b } = m();
    await wa.guardarIntento(intento(1));
    expect(await web(b.id, b.usuarios[0]).tomarIntento(huellas(1), true)).toBeNull();
    expect(await m().volcar(b.id)).toEqual([]);
    expect(await wa.tomarIntento(huellas(1), true)).not.toBeNull();
  });

  test("vencido justo en el plazo, no se toma", async () => {
    const { wa, avanzar } = m();
    await wa.guardarIntento(intento(1));
    avanzar(A.intentoMs);
    expect(await wa.tomarIntento(huellas(1), true)).toBeNull();
    expect(await m().volcar(m().a.id)).toEqual([]);
  });

  test("sin abrir canje (X volvió con error) solo se gasta", async () => {
    const { wa } = m();
    await wa.guardarIntento(intento(1));
    expect(await wa.tomarIntento(huellas(1), false)).toMatchObject({ id: uuid(1) });
    expect(await wa.tomarIntento(huellas(1), true)).toBeNull();
    expect(await m().volcar(m().a.id)).toEqual([]);
  });

  test("20 retornos a la vez: un solo canje", async () => {
    const { wa } = m();
    await wa.guardarIntento(intento(1));
    const tomados = await veinte(() => m().otraWeb().tomarIntento(huellas(1), true));
    expect(tomados.filter((t) => t !== null)).toHaveLength(1);
    expect(await m().volcar(m().a.id)).toHaveLength(1);
  });

  test("dos intentos a la vez: el segundo encuentra ocupado y queda gastado", async () => {
    const { wa, web, a } = m();
    await wa.guardarIntento(intento(1));
    const otra = web(a.id, a.usuarios[1]);
    await otra.guardarIntento(intento(2));
    const [uno, dos] = await Promise.all([wa.tomarIntento(huellas(1), true), otra.tomarIntento(huellas(2), true)]);
    expect([uno, dos].filter((t) => t === "ocupada")).toHaveLength(1);
    expect(await m().volcar(m().a.id)).toHaveLength(1);
    expect(await (uno === "ocupada" ? wa.tomarIntento(huellas(1), true) : otra.tomarIntento(huellas(2), true))).toBeNull();
  });
}

function unaConexionPorCliente(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test.each(["canjeando", "identificando", "porConfirmar"] as const)("abierta en %s: no se empieza otra", async (p) => {
    await m()[p](1);
    const dice = p === "porConfirmar" ? "por_confirmar" : "comprobando";
    expect(await m().wa.guardarIntento(intento(2))).toBe(dice);
  });

  test("conectada: ya_conectada; y el otro cliente sí puede", async () => {
    await m().conectada(1);
    expect(await m().wa.guardarIntento(intento(2))).toBe("ya_conectada");
    const { b, web } = m();
    const wb = web(b.id, b.usuarios[0]);
    expect(await wb.guardarIntento(intento(3))).toBe("guardado");
    expect(await wb.tomarIntento(huellas(3), true)).toMatchObject({ id: uuid(3) });
  });

  test.each([
    ["canjeando", A.canjeMs, { estado: "cerrada", motivo: "canje_incierto", revisarEnX: true }],
    ["identificando", A.identificarMs, { estado: "por_retirar", motivo: "sin_respuesta" }],
    ["porConfirmar", A.confirmarMs, { estado: "por_retirar", motivo: "sin_respuesta", intentos: 0 }],
  ] as const)("empezar aparta lo vencido en %s y deja pasar", async (p, plazo, queda) => {
    await m()[p](1);
    m().avanzar(plazo);
    expect(await m().wa.guardarIntento(intento(2))).toBe("guardado");
    expect(await m().fila(0)).toMatchObject(queda);
  });

  test("diez canjes en una hora y el siguiente espera", async () => {
    const { wa, canjeando, avanzar } = m();
    for (let n = 1; n <= A.canjesPorHora; n += 1) {
      await wa.cerrarCanje(await canjeando(n), { motivo: "codigo_rechazado", revisarEnX: false });
    }
    expect(await wa.guardarIntento(intento(50))).toBe("demasiados");
    avanzar(3_600_000);
    expect(await wa.guardarIntento(intento(51))).toBe("guardado");
  });
}

function canje(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("guardar el permiso pasa a identificando, una sola vez", async () => {
    const { wa } = m();
    const id = await m().identificando(1);
    expect(await m().fila()).toMatchObject({
      estado: "identificando", permisoSobre: sobre("p1"), llaveVersion: 1, permisos: PERMISOS,
      venceEn: m().despuesDe(A.identificarMs), intentos: 0, tokenVersion: 1,
    });
    expect(await wa.guardarCanje(id, permiso("otro"))).toBe(true);
    expect((await m().fila()).permisoSobre).toEqual(sobre("p1"));
  });

  test("un permiso de más o de menos no se guarda", async () => {
    const id = await m().canjeando(1);
    for (const permisos of [[...PERMISOS, "tweet.write" as Permiso], PERMISOS.slice(1)]) {
      await expect(m().wa.guardarCanje(id, { ...permiso("x"), permisos })).rejects.toThrow();
    }
    expect((await m().fila()).permisoSobre).toBeNull();
  });

  test("vencido, de otro usuario o de otro cliente: false", async () => {
    const { web, a, b, avanzar } = m();
    const id = await m().canjeando(1);
    expect(await web(a.id, a.usuarios[1]).guardarCanje(id, permiso("x"))).toBe(false);
    expect(await web(b.id, b.usuarios[0]).guardarCanje(id, permiso("x"))).toBe(false);
    await web(b.id, b.usuarios[0]).cerrarCanje(id, { motivo: "x_no_disponible", revisarEnX: false });
    expect((await m().fila()).estado).toBe("canjeando");
    avanzar(A.canjeMs);
    expect(await m().wa.guardarCanje(id, permiso("x"))).toBe(false);
  });

  test("cerrar el canje deja motivo y revisar; después ya no hace nada", async () => {
    const id = await m().canjeando(1);
    await m().wa.cerrarCanje(id, { motivo: "permisos", revisarEnX: true });
    await m().wa.cerrarCanje(id, { motivo: "configuracion", revisarEnX: false });
    expect(await m().fila()).toMatchObject({ estado: "cerrada", motivo: "permisos", revisarEnX: true });
  });

  test("la web no puede cerrar un canje con un motivo que no es suyo", async () => {
    const id = await m().canjeando(1);
    await expect(m().wa.cerrarCanje(id, { motivo: "baja", revisarEnX: false })).rejects.toThrow();
    expect((await m().fila()).estado).toBe("canjeando");
  });
}

function confirmacion(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("solo quien empezó, en su cliente y una vez; fija la cuenta", async () => {
    const { wa, web, a, b } = m();
    const id = await m().porConfirmar(1);
    expect(await web(a.id, a.usuarios[1]).confirmar(id)).toBe(false);
    expect(await web(b.id, b.usuarios[0]).confirmar(id)).toBe(false);
    expect(await m().cuentaFija(a.id)).toBeNull();
    expect(await wa.confirmar(id)).toBe(true);
    expect(await wa.confirmar(id)).toBe(false);
    expect(await m().cuentaFija(a.id)).toBe(CUENTA.id);
    expect(await m().cuentaFija(b.id)).toBeNull();
  });

  test("si la cuenta fija cambió mientras tanto, no se confirma", async () => {
    const id = await m().porConfirmar(1);
    await m().fijarCuenta(m().a.id, OTRA_CUENTA.id);
    expect(await m().wa.confirmar(id)).toBe(false);
    expect((await m().fila()).estado).toBe("por_confirmar");
    expect(await m().cuentaFija(m().a.id)).toBe(OTRA_CUENTA.id);
  });

  test("vencida sin barrer no se confirma", async () => {
    const id = await m().porConfirmar(1);
    m().avanzar(A.confirmarMs);
    expect(await m().wa.confirmar(id)).toBe(false);
  });

  test("lo que no está por confirmar no se confirma", async () => {
    const id = await m().identificando(1);
    expect(await m().wa.confirmar(id)).toBe(false);
  });

  test("20 confirmaciones a la vez: una", async () => {
    const id = await m().porConfirmar(1);
    expect((await veinte(() => m().otraWeb().confirmar(id))).filter(Boolean)).toHaveLength(1);
  });

  test("confirmar y rechazar a la vez: gana uno solo", async () => {
    const id = await m().porConfirmar(1);
    const r = await Promise.all([m().otraWeb().confirmar(id), m().otraWeb().pedirRetiro(id, "rechazada")]);
    expect(r.filter(Boolean)).toHaveLength(1);
  });

  test("otra cuenta distinta de la fija no llega a confirmarse", async () => {
    const id = await m().conectada(1);
    await m().wa.pedirRetiro(id, "pedido");
    await m().identificando(2);
    await m().ag.tomarIdentificacion(uuid(70));
    expect(await m().ag.guardarCuenta(uuid(70), OTRA_CUENTA)).toBe("cuenta_distinta");
    expect(await m().fila()).toMatchObject({
      estado: "por_retirar", motivo: "cuenta_distinta", cuenta: null, turnoId: null,
    });
    expect(await m().cuentaFija(m().a.id)).toBe(CUENTA.id);
  });
}

function pedidoDeRetiro(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test.each([
    ["porConfirmar", "rechazada", true],
    ["porConfirmar", "pedido", false],
    ["identificando", "pedido", true],
    ["identificando", "rechazada", false],
    ["conectada", "pedido", true],
    ["conectada", "rechazada", false],
    ["canjeando", "pedido", false],
  ] as const)("desde %s, «%s»: %s", async (p, motivo, vale) => {
    const id = await m()[p](1);
    const antes = (await m().fila()).estado;
    expect(await m().wa.pedirRetiro(id, motivo)).toBe(vale);
    expect((await m().fila()).estado).toBe(vale ? "por_retirar" : antes);
    expect(await m().wa.pedirRetiro(id, motivo)).toBe(false);
  });

  test("corta el uso en el acto, y los intentos de identificar no cuentan como intentos de retiro", async () => {
    const id = await m().porConfirmar(1);
    await m().wa.pedirRetiro(id, "rechazada");
    expect(await m().fila()).toMatchObject({ intentos: 0, proximoEn: null, retiroPedidoEn: INICIO, venceEn: null });
    expect(await m().ag.vigente()).toBeNull();
  });

  test("otro cliente no puede pedirlo", async () => {
    const id = await m().conectada(1);
    const { b, web } = m();
    expect(await web(b.id, b.usuarios[0]).pedirRetiro(id, "pedido")).toBe(false);
    expect((await m().fila()).estado).toBe("vigente");
  });

  test("la última es la más reciente, sin permiso ni turno, y de su cliente", async () => {
    const { wa, web, b, a, avanzar } = m();
    expect(await wa.ultima()).toBeNull();
    await wa.pedirRetiro(await m().conectada(1), "pedido");
    avanzar(1_000);
    const id = await m().porConfirmar(2);
    expect(await web(a.id, a.usuarios[1]).ultima()).toEqual({
      id, estado: "por_confirmar", motivo: null, iniciadaPor: a.usuarios[0], creadaEn: m().ahora(),
      venceEn: m().despuesDe(A.confirmarMs), confirmadaEn: null, cuenta: CUENTA, revisarEnX: false,
    });
    expect(await web(b.id, b.usuarios[0]).ultima()).toBeNull();
  });
}

function loQueSeMuestra(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("mientras no haya una abierta se muestra la que se está retirando, aunque haya otra cerrada después", async () => {
    const id = await m().conectada(1);
    await m().wa.pedirRetiro(id, "pedido");
    m().avanzar(1_000);
    await m().wa.cerrarCanje(await m().canjeando(2), { motivo: "codigo_rechazado", revisarEnX: false });
    expect(await m().wa.ultima()).toMatchObject({ id, estado: "por_retirar" });
  });
}

function sesionAlGuardar(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);
  const conSesion = (viva: () => Promise<boolean>) => m().web(m().a.id, m().a.usuarios[0], viva);

  test("sin la sesión viva no guarda nada", async () => {
    const id = await m().canjeando(1);
    expect(await conSesion(async () => false).guardarCanje(id, permiso("x"))).toBe(false);
    expect(await m().fila()).toMatchObject({ estado: "canjeando", permisoSobre: null });
  });

  test("si no se puede comprobar, lanza y no guarda", async () => {
    const id = await m().canjeando(1);
    const rota = conSesion(() => Promise.reject(new Error("base")));
    await expect(rota.guardarCanje(id, permiso("x"))).rejects.toThrow("base");
    expect((await m().fila()).estado).toBe("canjeando");
  });

  test("lo que ya quedó guardado se sigue diciendo guardado, sin escribir otra vez", async () => {
    const id = await m().identificando(1);
    const antes = await m().fila();
    expect(await conSesion(async () => false).guardarCanje(id, permiso("otro"))).toBe(true);
    expect(await m().fila()).toEqual(antes);
  });
}

function rechazo(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test.each([
    ["porConfirmar", "rechazada"],
    ["identificando", "pedido"],
  ] as const)("en %s, quien empezó la retira con «%s», una sola vez", async (paso, motivo) => {
    const id = await m()[paso](1);
    expect(await m().wa.rechazar(id)).toBe(true);
    expect(await m().fila()).toMatchObject({ estado: "por_retirar", motivo });
    expect(await m().wa.rechazar(id)).toBe(false);
  });

  test.each(["canjeando", "conectada"] as const)("en %s no vale: nada cambia", async (paso) => {
    const id = await m()[paso](1);
    const antes = await m().fila();
    expect(await m().wa.rechazar(id)).toBe(false);
    expect(await m().fila()).toEqual(antes);
  });

  test("otro usuario del cliente y otro cliente no pueden", async () => {
    const { web, a, b } = m();
    const id = await m().porConfirmar(1);
    expect(await web(a.id, a.usuarios[1]).rechazar(id)).toBe(false);
    expect(await web(b.id, b.usuarios[0]).rechazar(id)).toBe(false);
    expect((await m().fila()).estado).toBe("por_confirmar");
  });

  test("confirmar y rechazar a la vez: gana uno solo", async () => {
    const id = await m().porConfirmar(1);
    const r = await Promise.all([m().otraWeb().confirmar(id), m().otraWeb().rechazar(id)]);
    expect(r.filter(Boolean)).toHaveLength(1);
  });
}

function laMasReciente(fabrica: FabricaAlmacenDeConexion) {
  const m = usarEscenario(fabrica);

  test("es la última que se creó, aunque el reloj haya retrocedido", async () => {
    await m().wa.cerrarCanje(await m().canjeando(1), { motivo: "codigo_rechazado", revisarEnX: false });
    m().avanzar(-2 * 3_600_000);
    const id = await m().canjeando(2);
    await m().wa.cerrarCanje(id, { motivo: "permisos", revisarEnX: false });
    expect(await m().wa.ultima()).toMatchObject({ id, motivo: "permisos" });
  });
}

export function contratoDeLaWeb(fabrica: FabricaAlmacenDeConexion): void {
  describe("lo que se muestra", () => loQueSeMuestra(fabrica));
  describe("intento de un solo uso", () => intentoDeUnSoloUso(fabrica));
  describe("una conexión por cliente", () => unaConexionPorCliente(fabrica));
  describe("canje", () => canje(fabrica));
  describe("confirmación", () => confirmacion(fabrica));
  describe("pedido de retiro", () => pedidoDeRetiro(fabrica));
  describe("la sesión al guardar el canje", () => sesionAlGuardar(fabrica));
  describe("rechazar lo que está a medias", () => rechazo(fabrica));
  describe("la más reciente", () => laMasReciente(fabrica));
}
