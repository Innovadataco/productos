/** La pieza de permiso: entrega, renueva una vez, aguanta un corte y no deja tokens huérfanos. */
import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import type { AlmacenAgente } from "@/conexion-x/almacen";
import { AJUSTES_OAUTH } from "@/conexion-x/comun";
import { crearPiezaPermiso } from "@/conexion-x/pieza-permiso";
import { AJUSTES_X } from "@/x/parametros";
import { A, uuid, veinte } from "./apoyo/escenario";
import { ACCESO, HORAS_2, montar, RENOVACION, revocado, tokenNuevo, type Montaje } from "./apoyo/montaje";

const MIN = 60_000;
/** Dentro del margen de renovación, con el acceso todavía vivo 15 minutos. */
const porRenovar = async (m: Montaje) => {
  const id = await m.conectada();
  m.avanzar(HORAS_2 - 15 * MIN);
  return id;
};
const pieza = (m: Montaje, almacen?: AlmacenAgente) => crearPiezaPermiso(m.depsAgente(almacen));
const caido = { estado: 503 };
const caducado = { estado: 400, cuerpo: { error: "invalid_grant" } };

describe("entregar", () => {
  test("con vida de sobra entrega sin llamar a X, sellado", async () => {
    const m = montar();
    const id = await m.conectada();
    const p = await pieza(m).obtener();
    expect(p?.token.revelar()).toBe(ACCESO);
    expect(p?.cuenta).toEqual({ id: "1234567890", esDuenoDeLaApp: false });
    expect(p?.version).toBe(`${id}:1`);
    expect(inspect(p, { depth: 5 }) + JSON.stringify(p)).not.toContain("senuelo");
    expect(m.simulado.peticiones).toEqual([]);
  });

  test("sin conexión, sin confirmar o con el acceso vencido y sin poder renovar: null", async () => {
    const m = montar({ guion: [caido] });
    expect(await pieza(m).obtener()).toBeNull();
    await m.identificando();
    expect(await pieza(m).obtener()).toBeNull();
    expect(m.simulado.peticiones).toEqual([]);
  });

  test("con el acceso vencido y la renovación en espera no se entrega", async () => {
    const m = montar({ guion: [caido] });
    await porRenovar(m);
    await pieza(m).obtener();
    m.avanzar(15 * MIN);
    await m.ag.tomarRenovacion(uuid(3), 1);
    expect(await pieza(m).obtener()).toBeNull();
    expect(m.simulado.peticiones).toHaveLength(1);
  });

  test("la dueña de la app sale con su tarifa", async () => {
    const m = montar();
    await m.conectada();
    await m.e.marcarDuena(m.a.id);
    expect((await pieza(m).obtener())?.cuenta.esDuenoDeLaApp).toBe(true);
  });
});

describe("renovar", () => {
  test("cerca de vencer renueva con un envío y entrega lo nuevo ya guardado", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    const id = await porRenovar(m);
    const p = await pieza(m).obtener();
    expect([p?.token.revelar(), p?.version]).toEqual([`${ACCESO}-2`, `${id}:2`]);
    expect(m.enviados("token")[0]?.cuerpo?.get("refresh_token")).toBe(RENOVACION);
    expect(await m.tokens()).toEqual([`${ACCESO}-2`, `${RENOVACION}-2`]);
    expect(await m.fila()).toMatchObject({ tokenVersion: 2, turnoId: null, renovacionEnvios: 0 });
    expect(m.lineas).toEqual([]);
  });

  test("20 a la vez: un solo envío, y los demás siguen con el acceso vivo", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    await porRenovar(m);
    const salidas = await veinte(() => pieza(m).obtener());
    expect(m.enviados("token")).toHaveLength(1);
    expect(salidas.filter((p) => p === null)).toEqual([]);
  });

  test("20 rechazos de X a la vez: un solo envío", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    const id = await m.conectada();
    const salidas = await veinte(() => pieza(m).renovar(`${id}:1`));
    expect(m.enviados("token")).toHaveLength(1);
    expect(salidas.filter((p) => p !== null).map((p) => p.version)).toContain(`${id}:2`);
  });

  test("rechazado con una versión que otro ya renovó: entrega la nueva sin llamar", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    const id = await porRenovar(m);
    await pieza(m).obtener();
    expect((await pieza(m).renovar(`${id}:1`))?.version).toBe(`${id}:2`);
    expect((await pieza(m).renovar(`${uuid(77)}:2`))?.version).toBe(`${id}:2`);
    expect(m.simulado.peticiones).toHaveLength(1);
  });

  test("rechazado y sin poder renovar: null, aunque el acceso no haya vencido", async () => {
    const m = montar({ guion: [caido] });
    const id = await m.conectada();
    expect(await pieza(m).renovar(`${id}:1`)).toBeNull();
    expect(await pieza(m).renovar(`${id}:1`)).toBeNull();
    expect(m.simulado.peticiones).toHaveLength(1);
  });

  test("con la lectura cancelada no se envía y se entrega lo que hay", async () => {
    const m = montar();
    await porRenovar(m);
    const control = new AbortController();
    control.abort();
    expect((await pieza(m).obtener(control.signal))?.token.revelar()).toBe(ACCESO);
    expect(m.simulado.peticiones).toEqual([]);
  });

  test("sin llaves de la app no se llama a X, queda dicho y el acceso vivo se entrega", async () => {
    const m = montar();
    await porRenovar(m);
    const sin = crearPiezaPermiso({ ...m.depsAgente(), app: null });
    expect((await sin.obtener())?.token.revelar()).toBe(ACCESO);
    expect(m.simulado.peticiones).toEqual([]);
    expect(m.lineas.join("")).toContain("llaves");
    expect((await m.fila()).renovacionEnvios).toBe(0);
  });
});

describe("X caído justo al renovar", () => {
  test("un corte de 3 minutos no desconecta al cliente", async () => {
    const m = montar({ guion: [caido, tokenNuevo(2)] });
    const id = await porRenovar(m);
    expect((await pieza(m).obtener())?.token.revelar()).toBe(ACCESO);
    m.avanzar(3 * MIN);
    expect((await pieza(m).obtener())?.token.revelar()).toBe(ACCESO);
    expect(m.simulado.peticiones).toHaveLength(1);
    m.avanzar(A.esperaReintentoMs - 3 * MIN);
    expect((await pieza(m).obtener())?.version).toBe(`${id}:2`);
    expect(await m.fila()).toMatchObject({ estado: "vigente", permisoSobrante: true });
    expect(m.lineas.join("")).toContain("sobrar");
  });

  test("«no salió» no gira: una petición por espera", async () => {
    const sinRed = { corte: "ECONNREFUSED" };
    const m = montar({ guion: [sinRed, sinRed, sinRed] });
    await porRenovar(m);
    for (let n = 0; n < 5; n += 1) await pieza(m).obtener();
    expect(m.simulado.peticiones).toHaveLength(1);
    m.avanzar(A.esperaRenovacionMs);
    await pieza(m).obtener();
    await pieza(m).obtener();
    expect(m.simulado.peticiones).toHaveLength(2);
    expect((await m.fila()).estado).toBe("vigente");
  });

  test("X deja de aceptar la autorización: cerrada y null", async () => {
    const m = montar({ guion: [caducado] });
    await porRenovar(m);
    expect(await pieza(m).obtener()).toBeNull();
    expect(await m.fila()).toMatchObject({ estado: "cerrada", motivo: "caducada", permisoSobre: null });
  });

  test("permiso de más al renovar: se retira y se cierra", async () => {
    const m = montar({ guion: [tokenNuevo(2, { scope: "tweet.write" }), revocado, revocado] });
    await porRenovar(m);
    expect(await pieza(m).obtener()).toBeNull();
    expect(m.retirados()).toEqual([`${RENOVACION}-2`, `${ACCESO}-2`]);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", motivo: "permisos", revisarEnX: false });
  });
});

describe("muerte en cada paso", () => {
  test("con el turno tomado y sin enviar: espera al turno y hace el único reintento", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    await porRenovar(m);
    await m.ag.tomarRenovacion(uuid(1), 1);
    expect((await pieza(m).obtener())?.token.revelar()).toBe(ACCESO);
    expect(m.simulado.peticiones).toEqual([]);
    m.avanzar(A.turnoMs);
    expect((await pieza(m).obtener())?.token.revelar()).toBe(`${ACCESO}-2`);
    expect(m.simulado.peticiones).toHaveLength(1);
  });

  test("con X ya contestado y sin guardar: un reintento, X lo rechaza y se corta", async () => {
    const m = montar({ guion: [tokenNuevo(2), caducado] });
    await porRenovar(m);
    const muere: AlmacenAgente = { ...m.ag, guardarRenovacion: () => new Promise(() => {}) };
    void pieza(m, muere).obtener();
    await new Promise((listo) => setImmediate(listo));
    m.avanzar(A.turnoMs);
    expect(await pieza(m).obtener()).toBeNull();
    expect(await pieza(m).obtener()).toBeNull();
    expect(m.enviados("token")).toHaveLength(2);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "renovacion_incierta", revisarEnX: true });
  });

  test("muere dos veces: no hay tercer envío", async () => {
    const m = montar();
    await porRenovar(m);
    await m.ag.tomarRenovacion(uuid(1), 1);
    m.avanzar(A.turnoMs);
    await m.ag.tomarRenovacion(uuid(2), 1);
    m.avanzar(A.turnoMs);
    expect(await pieza(m).obtener()).toBeNull();
    expect(m.simulado.peticiones).toEqual([]);
  });

  test("guardado y sin entregar: la siguiente lo encuentra", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    await porRenovar(m);
    await pieza(m).obtener();
    expect((await pieza(m).obtener())?.token.revelar()).toBe(`${ACCESO}-2`);
    expect(m.simulado.peticiones).toHaveLength(1);
  });
});

describe("retiro pedido y turno perdido", () => {
  test("piden retirar durante la renovación: null, y los tokens nuevos quedan para retirar", async () => {
    let id = "";
    const m: Montaje = montar({ guion: [tokenNuevo(2)], durante: async () => void (await m.wa.pedirRetiro(id, "pedido")) });
    id = await porRenovar(m);
    expect(await pieza(m).obtener()).toBeNull();
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "pedido", tokenVersion: 2 });
    expect(await m.tokens()).toEqual([`${ACCESO}-2`, `${RENOVACION}-2`]);
    expect(m.retirados()).toEqual([]);
  });

  test("turno perdido con tokens nuevos en la mano: se retiran", async () => {
    const m: Montaje = montar({
      guion: [tokenNuevo(2), revocado, revocado],
      durante: async (n) => {
        if (n !== 1) return;
        m.avanzar(A.turnoMs);
        await m.ag.tomarRenovacion(uuid(2), 1);
      },
    });
    await porRenovar(m);
    // Lo nuevo no se entrega: sirve el acceso guardado mientras viva.
    expect((await pieza(m).obtener())?.token.revelar()).toBe(ACCESO);
    expect(m.retirados()).toEqual([`${RENOVACION}-2`, `${ACCESO}-2`]);
    expect(await m.fila()).toMatchObject({ turnoId: uuid(2), tokenVersion: 1 });
  });
});

describe("el guardado falla", () => {
  const conFallos = (m: Montaje, veces: number, guardaIgual = false): AlmacenAgente => {
    let quedan = veces;
    return {
      ...m.ag,
      guardarRenovacion: async (turno, p) => {
        if (quedan-- <= 0) return m.ag.guardarRenovacion(turno, p);
        if (guardaIgual) await m.ag.guardarRenovacion(turno, p);
        throw new Error(`base caída ${ACCESO}`);
      },
    };
  };

  test("dos fallos y al tercero entra: se entrega", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    await porRenovar(m);
    expect((await pieza(m, conFallos(m, 2)).obtener())?.token.revelar()).toBe(`${ACCESO}-2`);
    expect(m.retirados()).toEqual([]);
    expect(m.lineas.join("")).not.toContain("senuelo");
  });

  test.each([
    [revocado, false],
    [{ estado: 400 }, true],
  ])("tres fallos: se retira lo nuevo y se cierra (retiro %j, revisar %s)", async (paso, revisarEnX) => {
    const m = montar({ guion: [tokenNuevo(2), paso, paso] });
    await porRenovar(m);
    expect(await pieza(m, conFallos(m, 3)).obtener()).toBeNull();
    expect(m.retirados()).toEqual([`${RENOVACION}-2`, `${ACCESO}-2`]);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", motivo: "renovacion_incompleta", revisarEnX });
  });

  test("si además no se puede comprobar, no se entrega y se retira", async () => {
    const m = montar({ guion: [tokenNuevo(2), revocado, revocado] });
    await porRenovar(m);
    let lecturas = 0;
    const almacen = conFallos(m, 3);
    const ciego = { ...almacen, vigente: () => (lecturas++ === 0 ? m.ag.vigente() : Promise.reject(new TypeError("x"))) };
    expect(await pieza(m, ciego).obtener()).toBeNull();
    expect(m.retirados()).toEqual([`${RENOVACION}-2`, `${ACCESO}-2`]);
  });

  test("entró pero se perdió la respuesta: no se retira lo que quedó guardado", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    await porRenovar(m);
    expect((await pieza(m, conFallos(m, 1, true)).obtener())?.token.revelar()).toBe(`${ACCESO}-2`);
    expect(m.retirados()).toEqual([]);
  });
});

describe("nunca lanza", () => {
  const roto = () => Promise.reject(new TypeError(`fila ${ACCESO} ${RENOVACION}`));

  test.each(["vigente", "tomarRenovacion", "terminarRenovacion"] as const)("si falla %s", async (metodo) => {
    const m = montar({ guion: [caido] });
    const id = await porRenovar(m);
    const p = pieza(m, { ...m.ag, [metodo]: roto });
    await expect(p.renovar(`${id}:1`)).resolves.toBeNull();
    await expect(p.obtener()).resolves.toBeDefined();
    expect(m.lineas.join("")).toContain("TypeError");
    expect(m.lineas.join("")).not.toContain("senuelo");
  });

  test("un sobre que no abre no gasta un envío", async () => {
    const m = montar();
    await porRenovar(m);
    const ajeno = { ...m.depsAgente(), cifrador: montar().cifrador };
    await expect(crearPiezaPermiso(ajeno).obtener()).resolves.toBeNull();
    expect(m.simulado.peticiones).toEqual([]);
    expect((await m.fila()).renovacionEnvios).toBe(0);
  });
});

test("el peor caso de enviar y retirar cabe en el turno", () => {
  const { plazoMs, intentos } = AJUSTES_X;
  const retiroDeUno = intentos * plazoMs + (intentos - 1) * AJUSTES_OAUTH.esperaMaximaMs!;
  expect(plazoMs + 2 * retiroDeUno).toBeLessThan(A.turnoMs);
});
