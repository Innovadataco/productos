/** La pieza de permiso: entrega, renueva una vez, aguanta un corte y no deja tokens huérfanos. */
import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import type { AlmacenAgente } from "@/conexion-x/almacen";
import { AJUSTES_OAUTH, ESPERAS_GUARDADO_MS } from "@/conexion-x/comun";
import { crearPiezaPermiso } from "@/conexion-x/pieza-permiso";
import { AJUSTES_X } from "@/x/parametros";
import { A, uuid, veinte } from "./apoyo/escenario";
import { ACCESO, HORAS_2, montar, RENOVACION, revocado, tokenNuevo, type Montaje } from "./apoyo/montaje";

const MIN = 60_000;
/** Dentro del margen de renovación, con el acceso todavía vivo 50 minutos. */
const porRenovar = async (m: Montaje) => {
  const id = await m.conectada();
  m.avanzar(HORAS_2 - 50 * MIN);
  return id;
};
const pieza = (m: Montaje, almacen?: AlmacenAgente) => crearPiezaPermiso(m.depsAgente(almacen));
const caido = { estado: 503 };
const tomar = async (m: Montaje, n: number) => m.ag.tomarRenovacion(uuid(n), (await m.fila()).id, 1);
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

  test("sin conexión o sin confirmar: null y sin llamar", async () => {
    const m = montar();
    expect(await pieza(m).obtener()).toBeNull();
    await m.identificando();
    expect(await pieza(m).obtener()).toBeNull();
    expect(m.simulado.peticiones).toEqual([]);
  });

  test("con el acceso vencido y X caído al renovar: null", async () => {
    const m = montar({ guion: [caido] });
    await m.conectada();
    m.avanzar(HORAS_2);
    expect(await pieza(m).obtener()).toBeNull();
    expect(m.simulado.peticiones).toHaveLength(1);
  });

  test("con el acceso vencido y la renovación en espera no se entrega", async () => {
    const m = montar({ guion: [caido] });
    await porRenovar(m);
    await pieza(m).obtener();
    m.avanzar(50 * MIN);
    await tomar(m, 3);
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
    await tomar(m, 1);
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
    await tomar(m, 1);
    m.avanzar(A.turnoMs);
    await tomar(m, 2);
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
        await tomar(m, 2);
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
  /** Falla las primeras `veces`; con `guardaIgual`, guarda y pierde la respuesta. */
  const conFallos = (m: Montaje, veces: number, guardaIgual = false) => {
    let quedan = veces;
    const almacen: AlmacenAgente = {
      ...m.ag,
      guardarRenovacion: async (turno, p) => {
        if (quedan-- <= 0) return m.ag.guardarRenovacion(turno, p);
        if (guardaIgual) await m.ag.guardarRenovacion(turno, p);
        throw new Error(`base caída ${ACCESO}`);
      },
    };
    return almacen;
  };

  test.each([1, 3])("%i fallos, con espera entre intentos, y al final entra", async (veces) => {
    const m = montar({ guion: [tokenNuevo(2)] });
    await porRenovar(m);
    expect((await pieza(m, conFallos(m, veces)).obtener())?.token.revelar()).toBe(`${ACCESO}-2`);
    expect(m.esperas).toEqual(ESPERAS_GUARDADO_MS.slice(0, veces));
    expect(m.retirados()).toEqual([]);
    expect(m.lineas.join("")).not.toContain("senuelo");
  });

  test("no se sabe si quedó: NO se retira, se anota y se deja vencer el turno", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    await porRenovar(m);
    await pieza(m, conFallos(m, 99)).obtener();
    expect(m.esperas).toEqual(ESPERAS_GUARDADO_MS);
    expect(m.enviados("revoke")).toEqual([]);
    expect(await m.fila()).toMatchObject({ estado: "vigente", renovacionEnvios: 1, tokenVersion: 1 });
    expect((await m.fila()).turnoId).not.toBeNull();
    expect(m.lineas.join("")).toContain("no se sabe");
  });

  test("entró y se perdieron todas las respuestas: tampoco se retira", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    await porRenovar(m);
    await pieza(m, conFallos(m, 99, true)).obtener();
    expect(m.enviados("revoke")).toEqual([]);
    expect(await m.fila()).toMatchObject({ estado: "vigente", tokenVersion: 2 });
  });

  test("entró pero se perdió la primera respuesta: se entrega", async () => {
    const m = montar({ guion: [tokenNuevo(2)] });
    await porRenovar(m);
    expect((await pieza(m, conFallos(m, 1, true)).obtener())?.token.revelar()).toBe(`${ACCESO}-2`);
    expect(m.enviados("revoke")).toEqual([]);
  });

  test("el peor caso (enviar, esperar al guardar y retirar) cabe en el turno", () => {
    const { plazoMs, intentos } = AJUSTES_X;
    const retiroDeUno = intentos * plazoMs + (intentos - 1) * AJUSTES_OAUTH.esperaMaximaMs!;
    const esperas = ESPERAS_GUARDADO_MS.reduce((total, ms) => total + ms, 0);
    expect(ESPERAS_GUARDADO_MS).toEqual([1_000, 5_000, 20_000]);
    expect(plazoMs + esperas + 2 * retiroDeUno).toBeLessThan(A.turnoMs);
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
