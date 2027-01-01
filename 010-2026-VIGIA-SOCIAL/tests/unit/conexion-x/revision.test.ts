/** Lo que encontraron los revisores, visto desde los casos de uso. */
import { describe, expect, test } from "vitest";
import { atenderConexiones } from "@/conexion-x/atender";
import { identificar } from "@/conexion-x/identificar";
import { crearPiezaPermiso } from "@/conexion-x/pieza-permiso";
import { retirarPendientes } from "@/conexion-x/retirar-pendientes";
import { A, uuid } from "./apoyo/escenario";
import { caido, ACCESO, HORAS_2, montar, revocado, tokenNuevo, type Montaje } from "./apoyo/montaje";

const MIN = 60_000;
const pieza = (m: Montaje) => crearPiezaPermiso(m.depsAgente());
/** Lee cada minuto durante ese rato. */
async function leer(m: Montaje, minutos: number) {
  const salidas = [];
  for (let n = 0; n < minutos; n += 1) {
    salidas.push(await pieza(m).obtener());
    m.avanzar(MIN);
  }
  return salidas;
}

describe("renovación", () => {
  test("un corte de X de 25 minutos justo al renovar no desconecta", async () => {
    const caido = { estado: 503 };
    const m = montar({ guion: [caido, tokenNuevo(2)] });
    const id = await m.conectada();
    // La primera lectura dentro del margen.
    m.avanzar(HORAS_2 - A.margenRenovacionMs);
    const salidas = await leer(m, 31);
    expect(salidas.filter((p) => p === null)).toEqual([]);
    expect(salidas.at(-1)?.version).toBe(`${id}:2`);
    expect(m.enviados("token")).toHaveLength(2);
  });

  test("un acceso que vive menos que el margen no se renueva en cada lectura", async () => {
    const corto = { expires_in: 1_200 };
    const m = montar({ guion: [tokenNuevo(2, corto), tokenNuevo(3, corto), tokenNuevo(4, corto)] });
    await m.conectada();
    m.avanzar(HORAS_2 - A.margenRenovacionMs);
    await leer(m, 1);
    await leer(m, 9);
    expect(m.enviados("token")).toHaveLength(1);
    await leer(m, 3);
    expect(m.enviados("token")).toHaveLength(2);
  });

  test("X contesta siempre 400 raro: pocos envíos y al cabo de un día, por_retirar", async () => {
    const no = { estado: 400, cuerpo: { error: "invalid_request" } };
    const m = montar({ guion: Array(100).fill(no) });
    await m.conectada();
    m.avanzar(HORAS_2);
    await leer(m, 27 * 60);
    // El corte lo escribe el barrido de cada ronda del agente.
    await m.ag.apartarVencidas();
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "renovacion_incierta" });
    expect(m.enviados("token").length).toBeLessThan(20);
  });

  test.each([
    ["un sobre que no abre", () => ({ cifrador: montar().cifrador }), "ErrorCifrado"],
    ["otra versión de llave", (m: Montaje) => ({ cifrador: { ...m.cifrador, version: 2 } }), "ErrorVersionDeLlave"],
  ])("%s: sin envíos, con espera creciente y al cabo se corta", async (_nombre, cambios, clase) => {
    const m = montar();
    await m.conectada();
    m.avanzar(HORAS_2);
    const rota = crearPiezaPermiso({ ...m.depsAgente(), ...cambios(m) });
    await rota.obtener();
    await rota.obtener();
    expect(await m.fila()).toMatchObject({ renovacionEnvios: 0, renovacionRechazos: 1 });
    expect(m.lineas.join("")).toContain(clase);
    // Siete más, cada uno pasada la espera máxima: con ocho y el acceso vencido hace más de un día se corta.
    for (let n = 0; n < 7; n += 1) {
      m.avanzar(6 * 3_600_000);
      await rota.obtener();
    }
    expect(await rota.obtener()).toBeNull();
    await m.ag.apartarVencidas();
    expect((await m.fila()).estado).toBe("por_retirar");
    expect(m.simulado.peticiones).toEqual([]);
  });

  test("si la autorización cambia entre leer y tomar, no se envía con la nueva", async () => {
    const m = montar();
    const vieja = await m.conectada(1);
    m.avanzar(HORAS_2 - 15 * MIN);
    const almacen = {
      ...m.ag,
      tomarRenovacion: async (t: string, id: string, v: number) => {
        await m.wa.pedirRetiro(vieja, "pedido");
        await m.conectada(2);
        return m.ag.tomarRenovacion(t, id, v);
      },
    };
    await crearPiezaPermiso(m.depsAgente(almacen)).obtener();
    expect(m.simulado.peticiones).toEqual([]);
    expect(await m.fila()).toMatchObject({ id: uuid(2), estado: "vigente", renovacionEnvios: 0 });
  });
});

describe("identificar", () => {
  const limite = (segundos: string) => ({ estado: 429, cabeceras: { "retry-after": segundos } });

  test("un 429 largo retira ya, sin más llamadas", async () => {
    const m = montar({ guion: [limite("900")] });
    await m.identificando();
    for (let n = 0; n < 3; n += 1) {
      await identificar(m.depsIdentificar());
      m.avanzar(A.esperaIdentificacionMs);
    }
    expect(m.simulado.peticiones).toHaveLength(1);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "no_se_supo_la_cuenta" });
  });

  test("un 429 corto espera lo que dijo X", async () => {
    const m = montar({ guion: [limite("240")] });
    await m.identificando();
    await identificar(m.depsIdentificar());
    m.avanzar(3 * MIN);
    await identificar(m.depsIdentificar());
    expect(m.simulado.peticiones).toHaveLength(1);
    expect((await m.fila()).proximoEn?.getTime()).toBe(m.ahora().getTime() + MIN);
  });

  test("sin permiso para la lectura es definitivo", async () => {
    const m = montar({ guion: [{ estado: 403 }] });
    await m.identificando();
    await identificar(m.depsIdentificar());
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "no_se_supo_la_cuenta" });
  });

  test("con otra versión de llave no se llama", async () => {
    const m = montar();
    await m.identificando();
    await identificar({ ...m.depsIdentificar(), cifrador: { ...m.cifrador, version: 2 } });
    expect([m.simulado.peticiones, m.gasto.apuntes]).toEqual([[], []]);
    expect(m.lineas.join("")).toContain("ErrorVersionDeLlave");
  });
});

describe("retirar", () => {
  const pendiente = async (m: Montaje, n = 1) => void (await m.wa.pedirRetiro(await m.conectada(n), "pedido"));

  test("si X no confirma, queda dicho sin datos", async () => {
    const no = { estado: 400 };
    const m = montar({ guion: [no, no] });
    await pendiente(m);
    await retirarPendientes(m.depsAgente());
    expect(m.lineas.join("")).toContain("no consta que X haya retirado");
    expect(m.lineas.join("")).not.toContain("senuelo");
    expect((await m.fila()).retirosEnviados).toBe(1);
  });

  test("un sobre que no abre no cuenta como retiro enviado", async () => {
    const m = montar();
    await pendiente(m);
    await retirarPendientes({ ...m.depsAgente(), cifrador: montar().cifrador });
    expect(await m.fila()).toMatchObject({ intentos: 1, retirosEnviados: 0 });
  });

  test("con X caído cuenta como enviado", async () => {
    const corte = { corte: "ECONNRESET" };
    const m = montar({ guion: Array(6).fill(corte) });
    await pendiente(m);
    await retirarPendientes(m.depsAgente());
    expect((await m.fila()).retirosEnviados).toBe(1);
  });

  test("si el proceso muere antes de anotar, no cuenta y se repite", async () => {
    const m = montar({ guion: [revocado, revocado, caido, revocado, revocado, caido] });
    await pendiente(m);
    await retirarPendientes(m.depsAgente({ ...m.ag, terminarRetiro: () => Promise.reject(new TypeError("x")) }));
    expect((await m.fila()).retirosEnviados).toBe(0);
    m.avanzar(A.turnoMs);
    await retirarPendientes(m.depsAgente());
    expect(await m.fila()).toMatchObject({ estado: "cerrada", retirosEnviados: 1 });
  });
});

describe("cancelar la ronda", () => {
  test("cancelada de entrada no hace nada", async () => {
    const m = montar();
    await m.identificando();
    const control = new AbortController();
    control.abort();
    await atenderConexiones(m.depsIdentificar(), control.signal);
    expect(m.simulado.peticiones).toEqual([]);
    expect((await m.fila()).intentos).toBe(0);
  });

  test("cancelada a mitad de un retiro, lo termina entero y no empieza otro", async () => {
    const control = new AbortController();
    const m = montar({ guion: [revocado, revocado, caido], durante: () => control.abort() });
    await m.wa.pedirRetiro(await m.conectada(1), "pedido");
    await m.wa.pedirRetiro(await m.conectada(2), "pedido");
    await atenderConexiones(m.depsIdentificar(), control.signal);
    expect(m.rutas()).toEqual(["revoke", "revoke", "me"]);
    expect((await m.e.volcar(m.a.id)).map((f) => f.estado)).toEqual(["cerrada", "por_retirar"]);
  });
});
