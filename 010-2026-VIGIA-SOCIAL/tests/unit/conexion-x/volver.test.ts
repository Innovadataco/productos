/** El retorno de X: el `state` sirve una vez, y nada de lo canjeado queda vivo si algo falla. */
import { describe, expect, test } from "vitest";
import type { AlmacenWeb } from "@/conexion-x/almacen";
import { volver } from "@/conexion-x/volver";
import { Secreto } from "@/x/secreto";
import { A } from "./apoyo/escenario";
import {
  ACCESO, APP, CODIGO, montar, RENOVACION, revocado, tokenNuevo, type Montaje, type OpcionesMontaje,
} from "./apoyo/montaje";
import { empezado } from "./apoyo/retorno";

const canje = tokenNuevo(2);
const NUEVOS = [`${RENOVACION}-2`, `${ACCESO}-2`];
async function listo(o: OpcionesMontaje = { guion: [canje] }) {
  const m = montar(o);
  return { m, ...(await empezado(m.depsWeb())) };
}
const filas = (m: Montaje) => m.e.volcar(m.a.id);

describe("vuelta buena", () => {
  test("canjea con el retorno de la configuración y deja identificando", async () => {
    const { m, retorno } = await listo();
    expect(await volver(m.depsWeb(), retorno())).toBeNull();
    const cuerpo = m.enviados("token")[0]?.cuerpo;
    expect([cuerpo?.get("code"), cuerpo?.get("redirect_uri")]).toEqual([CODIGO, APP.urlRetorno]);
    expect(await m.fila()).toMatchObject({ estado: "identificando" });
    expect(await m.tokens()).toEqual([`${ACCESO}-2`, `${RENOVACION}-2`]);
  });
});

describe("los cuatro usos malos del state: ni una petición a X", () => {
  const sinPeticiones = async (m: Montaje, r: unknown) => {
    expect(r).toBe("no_vale");
    expect(m.simulado.peticiones).toEqual([]);
  };

  test("usado dos veces", async () => {
    const { m, retorno } = await listo();
    await volver(m.depsWeb(), retorno());
    expect(await volver(m.depsWeb(), retorno())).toBe("no_vale");
    expect(m.simulado.peticiones).toHaveLength(1);
  });

  test("vencido", async () => {
    const { m, retorno } = await listo();
    m.avanzar(A.intentoMs);
    await sinPeticiones(m, await volver(m.depsWeb(), retorno()));
  });

  test("de otra sesión", async () => {
    const { m, retorno } = await listo();
    const sesion = { ...m.sesion, token: new Secreto("otra-sesion") };
    await sinPeticiones(m, await volver({ ...m.depsWeb(), sesion }, retorno()));
  });

  test("de otro cliente", async () => {
    const { m, retorno } = await listo();
    const ajena = m.e.web(m.b.id, m.b.usuarios[0]);
    const b = { sesion: { ...m.sesion, clienteId: m.b.id }, cifrador: { ...m.cifrador, clienteId: m.b.id } };
    await sinPeticiones(m, await volver({ ...m.depsWeb(ajena), ...b }, retorno()));
  });
});

describe("retorno raro", () => {
  test.each([
    ["error=access_denied", "denegada"],
    ["error=server_error", "fallo"],
    ["code=a&code=b", "fallo"],
    ["otra=1", "fallo"],
    [`code=${CODIGO}&error=access_denied`, "denegada"],
  ])("%s → %s, sin peticiones y con el state gastado", async (cola, aviso) => {
    const { m, retorno } = await listo();
    expect(await volver(m.depsWeb(), retorno(cola))).toBe(aviso);
    expect(await volver(m.depsWeb(), retorno())).toBe("no_vale");
    expect(m.simulado.peticiones).toEqual([]);
    expect(await filas(m)).toEqual([]);
  });

  test.each([["state=a&state=a&code=c"], ["code=c"], ["state=&code=c"]])("%s → no_vale sin gastar", async (cola) => {
    const { m, retorno } = await listo();
    expect(await volver(m.depsWeb(), new URLSearchParams(cola))).toBe("no_vale");
    expect(await volver(m.depsWeb(), retorno())).toBeNull();
  });

  test("el state repetido no se acepta aunque una copia sea buena", async () => {
    const { m, state } = await listo();
    const doble = new URLSearchParams(`state=${state}&state=${state}&code=${CODIGO}`);
    expect(await volver(m.depsWeb(), doble)).toBe("no_vale");
    expect(m.simulado.peticiones).toEqual([]);
  });

  test("sin sesión no se gasta nada", async () => {
    const { m, retorno } = await listo();
    const sesion = { ...m.sesion, sigue: async () => false };
    expect(await volver({ ...m.depsWeb(), sesion }, retorno())).toBe("sin_sesion");
    expect(await volver(m.depsWeb(), retorno())).toBeNull();
  });

  test("sin llaves de la app: fallo sin peticiones", async () => {
    const { m, retorno } = await listo();
    expect(await volver({ ...m.depsWeb(), app: null }, retorno())).toBe("fallo");
    expect(m.simulado.peticiones).toEqual([]);
  });
});

describe("dos retornos a la vez", () => {
  test("el mismo: un canje", async () => {
    const { m, retorno } = await listo();
    const r = await Promise.all([volver(m.depsWeb(), retorno()), volver(m.depsWeb(), retorno())]);
    expect(r.sort()).toEqual(["no_vale", null]);
    expect(m.simulado.peticiones).toHaveLength(1);
  });

  test("dos personas del mismo cliente: el código de la segunda no se canjea", async () => {
    const { m, retorno } = await listo();
    const suya = m.depsWeb(m.e.web(m.a.id, m.a.usuarios[1]));
    const otra = await empezado(suya);
    const r = await Promise.all([volver(m.depsWeb(), retorno()), volver(suya, otra.retorno())]);
    expect(r.sort()).toEqual([null, "ocupada"].sort());
    expect(m.simulado.peticiones).toHaveLength(1);
  });
});

/** La sesión vale al volver y deja de valer durante el canje (se cerró o cambió de cliente). */
const seCierra = (m: Montaje, despues: () => Promise<boolean>) => {
  let llamadas = 0;
  return { ...m.depsWeb(), sesion: { ...m.sesion, sigue: () => (llamadas++ === 0 ? Promise.resolve(true) : despues()) } };
};
const roto = () => Promise.reject(new TypeError(`fila ${ACCESO}`));

describe("algo falla después del canje: no queda nada vivo", () => {
  test.each([
    ["la sesión se cierra o cambia de cliente", async () => false, "sin_sesion"],
    ["no se puede comprobar la sesión", roto, "fallo"],
  ])("%s", async (_nombre, despues, aviso) => {
    const { m, retorno } = await listo({ guion: [canje, revocado, revocado] });
    expect(await volver(seCierra(m, despues), retorno())).toBe(aviso);
    expect(m.retirados()).toEqual(NUEVOS);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", permisoSobre: null, revisarEnX: true });
  });

  test.each<[string, Partial<AlmacenWeb>]>([
    ["el guardado lanza", { guardarCanje: roto }],
    ["el guardado dice que no", { guardarCanje: async () => false }],
  ])("%s", async (_nombre, cambios) => {
    const { m, retorno } = await listo({ guion: [canje, revocado, revocado] });
    expect(await volver(m.depsWeb({ ...m.wa, ...cambios }), retorno())).toBe("fallo");
    expect(m.retirados()).toEqual(NUEVOS);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", motivo: "canje_incompleto", revisarEnX: true });
  });

  test("y si X no confirma el retiro, queda a revisar", async () => {
    const no = { estado: 400 };
    const { m, retorno } = await listo({ guion: [canje, no, no] });
    await volver(m.depsWeb({ ...m.wa, guardarCanje: async () => false }), retorno());
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
  });

  test("entra y se pierde la respuesta: el reintento lo confirma y no se retira", async () => {
    const { m, retorno } = await listo({ guion: [canje] });
    let primera = true;
    const guardarCanje: AlmacenWeb["guardarCanje"] = async (id, p) => {
      const r = await m.wa.guardarCanje(id, p);
      if (primera) {
        primera = false;
        throw new Error("red");
      }
      return r;
    };
    expect(await volver(m.depsWeb({ ...m.wa, guardarCanje }), retorno())).toBeNull();
    expect(m.enviados("revoke")).toEqual([]);
    expect((await m.fila()).estado).toBe("identificando");
    expect(m.esperas).toHaveLength(1);
  });

  test("entra y se pierden todas las respuestas: se ve que quedó", async () => {
    const { m, retorno } = await listo({ guion: [canje] });
    const guardarCanje: AlmacenWeb["guardarCanje"] = async (id, p) => {
      await m.wa.guardarCanje(id, p);
      throw new Error("red");
    };
    expect(await volver(m.depsWeb({ ...m.wa, guardarCanje }), retorno())).toBeNull();
    expect(m.enviados("revoke")).toEqual([]);
  });

  test("no se sabe si quedó: no se retira y se anota", async () => {
    const { m, retorno } = await listo({ guion: [canje] });
    const ciega = { ...m.wa, guardarCanje: roto, estadoDe: roto };
    expect(await volver(m.depsWeb(ciega), retorno())).toBe("fallo");
    expect(m.enviados("revoke")).toEqual([]);
    expect(m.lineas.join("")).toContain("no se sabe");
    expect((await m.fila()).estado).toBe("canjeando");
  });

  test("la sesión se cierra con la fila ya viva: se retira y queda por retirar, no «comprobando»", async () => {
    const { m, retorno } = await listo({ guion: [canje, revocado, revocado] });
    let llamadas = 0;
    const sesion = { ...m.sesion, sigue: async () => llamadas++ < 2 };
    const guardarCanje: AlmacenWeb["guardarCanje"] = async (id, p) => {
      await m.wa.guardarCanje(id, p);
      throw new Error("red");
    };
    const d = { ...m.depsWeb({ ...m.wa, guardarCanje }), sesion };
    expect(await volver(d, retorno())).toBe("sin_sesion");
    expect(m.retirados()).toEqual(NUEVOS);
    expect((await m.fila()).estado).toBe("por_retirar");
  });

  test("la sesión se cierra justo antes del último guardado: se retira, no queda en «no se sabe»", async () => {
    const { m, retorno } = await listo({ guion: [canje, revocado, revocado] });
    let intentos = 0;
    let viva = true;
    // Como la puerta real: al cerrarse la sesión, la base ya no se abre.
    const guardarCanje: AlmacenWeb["guardarCanje"] = async () => {
      if (++intentos === 3) viva = false;
      throw new Error("puerta cerrada");
    };
    const d = { ...m.depsWeb({ ...m.wa, guardarCanje, estadoDe: roto }), sesion: { ...m.sesion, sigue: async () => viva } };
    expect(await volver(d, retorno())).toBe("sin_sesion");
    expect(m.retirados()).toEqual(NUEVOS);
  });

  test("lo guardado justo al cerrarse la sesión no se usa sin confirmar y se retira al vencer", async () => {
    const { m, retorno } = await listo({ guion: [canje] });
    let viva = true;
    const sesion = { ...m.sesion, sigue: async () => viva };
    const guardarCanje: AlmacenWeb["guardarCanje"] = async (id, p) => {
      const r = await m.wa.guardarCanje(id, p);
      viva = false;
      return r;
    };
    expect(await volver({ ...m.depsWeb({ ...m.wa, guardarCanje }), sesion }, retorno())).toBeNull();
    expect(await m.ag.vigente()).toBeNull();
    m.avanzar(A.identificarMs);
    await m.ag.apartarVencidas();
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "sin_respuesta" });
  });

  test("el verificador de otra versión de llave no se abre ni se canjea", async () => {
    const { m, retorno } = await listo();
    const cifrador = { ...m.cifrador, version: 2 };
    expect(await volver({ ...m.depsWeb(), cifrador }, retorno())).toBe("fallo");
    expect(m.simulado.peticiones).toEqual([]);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", motivo: "configuracion" });
    expect(m.lineas.join("")).toContain("ErrorVersionDeLlave");
  });

  /** `fallos` veces lanza la comprobación que sigue al canje. */
  const sesionConCortes = (m: Montaje, fallos: number) => {
    let llamadas = 0;
    const sigue = async () => {
      if (llamadas++ > 0 && llamadas <= 1 + fallos) throw new TypeError("base");
      return true;
    };
    return { ...m.sesion, sigue };
  };

  test("la sesión no se puede comprobar una vez: se reintenta y el permiso no se pierde", async () => {
    const { m, retorno } = await listo({ guion: [canje] });
    expect(await volver({ ...m.depsWeb(), sesion: sesionConCortes(m, 1) }, retorno())).toBeNull();
    expect(m.enviados("revoke")).toEqual([]);
    expect((await m.fila()).estado).toBe("identificando");
  });

  test("si nunca se puede comprobar ni mirar la fila, no se retira", async () => {
    const { m, retorno } = await listo({ guion: [canje] });
    const d = { ...m.depsWeb({ ...m.wa, estadoDe: roto }), sesion: sesionConCortes(m, 99) };
    expect(await volver(d, retorno())).toBe("fallo");
    expect(m.enviados("revoke")).toEqual([]);
  });

  test("tampoco se puede cerrar la fila: el retiro ya se hizo y no lanza", async () => {
    const { m, retorno } = await listo({ guion: [canje, revocado, revocado] });
    const caida = { ...m.wa, guardarCanje: roto, cerrarCanje: roto };
    expect(await volver(m.depsWeb(caida), retorno())).toBe("fallo");
    expect(m.retirados()).toEqual(NUEVOS);
    expect(m.lineas.join("")).not.toContain("senuelo");
  });
});

describe("el canje falla", () => {
  const malo = tokenNuevo(2, { scope: "tweet.read users.read offline.access tweet.write" });

  test("permiso de más: X simulado lo entrega, se retira y no se guarda", async () => {
    const { m, retorno } = await listo({ guion: [malo, revocado, revocado] });
    expect(await volver(m.depsWeb(), retorno())).toBe("fallo");
    expect(m.retirados()).toEqual(NUEVOS);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", motivo: "permisos", permisoSobre: null });
  });

  test.each([
    [{ estado: 400, cuerpo: { error: "invalid_grant" } }, "codigo_rechazado", false],
    [{ estado: 503 }, "canje_incierto", true],
    [{ corte: "ECONNREFUSED" }, "x_no_disponible", false],
  ])("%j → %s", async (paso, motivo, revisarEnX) => {
    const { m, retorno } = await listo({ guion: [paso] });
    expect(await volver(m.depsWeb(), retorno())).toBe("fallo");
    expect(await m.fila()).toMatchObject({ estado: "cerrada", motivo, revisarEnX });
  });

  test("el verificador no abre: se cierra sin llamar", async () => {
    const { m, retorno } = await listo();
    expect(await volver({ ...m.depsWeb(), cifrador: montar().cifrador }, retorno())).toBe("fallo");
    expect(m.simulado.peticiones).toEqual([]);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", motivo: "configuracion" });
  });

  test("el almacén cae antes del canje: fallo sin peticiones ni datos", async () => {
    const { m, retorno } = await listo();
    expect(await volver(m.depsWeb({ ...m.wa, tomarIntento: roto }), retorno())).toBe("fallo");
    expect(m.simulado.peticiones).toEqual([]);
    expect(m.lineas.join("")).toContain("TypeError");
    expect(m.lineas.join("")).not.toContain("senuelo");
  });
});
