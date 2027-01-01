import { describe, expect, test } from "vitest";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { comprobarRetiro } from "@/conexion-x/comprobar-retiro";
import { retirarPendientes } from "@/conexion-x/retirar-pendientes";
import { Secreto } from "@/x/secreto";
import { caido, HORAS_2, ACCESO, montar, RENOVACION, revocado, type Montaje, type OpcionesMontaje } from "./apoyo/montaje";

const noRetira = { estado: 400 };
async function pendiente(o: OpcionesMontaje = {}) {
  const m = montar(o);
  await m.wa.pedirRetiro(await m.conectada(), "pedido");
  return m;
}
const ronda = (m: Montaje) => retirarPendientes(m.depsAgente());

describe("retirar lo pendiente", () => {
  test("retira la renovación y luego el acceso, y cierra sin sobre", async () => {
    const m = await pendiente({ guion: [revocado, revocado, caido] });
    await ronda(m);
    expect(m.retirados()).toEqual([RENOVACION, ACCESO]);
    expect(m.rutas()).toEqual(["revoke", "revoke", "me"]);
    expect(m.simulado.peticiones[2]!.cabeceras.get("authorization")).toBe(`Bearer ${ACCESO}`);
    expect(m.esperas).toContain(AJUSTES_CONEXION.esperaComprobacionMs);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", permisoSobre: null, revisarEnX: false });
  });

  test("si X no confirma, queda pendiente y no se repite en la misma ronda", async () => {
    const m = await pendiente({ guion: [noRetira, noRetira] });
    await ronda(m);
    await ronda(m);
    expect(m.simulado.peticiones).toHaveLength(2);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", intentos: 1, turnoId: null });
  });

  test("con el acceso ya vencido basta con la renovación, no se comprueba y queda a revisar en X", async () => {
    const m = await pendiente({ guion: [revocado, noRetira] });
    m.avanzar(HORAS_2);
    await ronda(m);
    expect(m.rutas()).toEqual(["revoke", "revoke"]);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
    expect(m.lineas.join("")).toContain("revisar en X");
  });

  test("varias pendientes salen en la misma ronda", async () => {
    const m = await pendiente({ guion: [noRetira, noRetira, revocado, revocado, caido] });
    await m.wa.pedirRetiro(await m.conectada(2), "pedido");
    await ronda(m);
    expect(m.simulado.peticiones).toHaveLength(5);
    expect((await m.e.volcar(m.a.id)).map((f) => f.estado)).toEqual(["por_retirar", "cerrada"]);
  });

  test("sin llaves de la app no llama ni gasta intentos, y no lo repite en cada vuelta", async () => {
    const m = await pendiente();
    await retirarPendientes({ ...m.depsAgente(), app: null });
    expect(m.simulado.peticiones).toEqual([]);
    expect((await m.fila()).intentos).toBe(0);
    // Ya se avisa al arrancar el agente.
    expect(m.lineas).toEqual([]);
  });

  test("un sobre que no abre no tumba la ronda y queda para otra", async () => {
    const m = await pendiente();
    await retirarPendientes({ ...m.depsAgente(), cifrador: montar().cifrador });
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", intentos: 1, turnoId: null });
    expect(m.lineas.join("")).toContain("ErrorCifrado");
  });

  test("si no se puede anotar, sigue y lo dice sin datos", async () => {
    const m = await pendiente({ guion: [revocado, revocado, caido] });
    const roto = () => Promise.reject(new TypeError(`fila ${ACCESO}`));
    await expect(retirarPendientes(m.depsAgente({ ...m.ag, terminarRetiro: roto }))).resolves.toBeUndefined();
    expect(m.lineas.join("")).toContain("TypeError");
    expect(m.lineas.join("")).not.toContain("senuelo");
  });
});

/** Un `fetch` que falla como Node cuando la petición no llega a salir, o como cuando se corta por tiempo. */
const sinRed = (code: string) =>
  (async () => {
    throw Object.assign(new TypeError("fetch failed"), { cause: { code } });
  }) as unknown as typeof globalThis.fetch;

describe("qué cuenta como enviado", () => {
  const con = (m: Montaje, fetch: typeof globalThis.fetch) => {
    const d = m.depsAgente();
    return retirarPendientes({ ...d, x: { ...d.x, fetch } });
  };

  test.each(["ENOTFOUND", "ECONNREFUSED"])("%s: nunca salió, no cuenta ni se abandona", async (code) => {
    const m = await pendiente();
    await con(m, sinRed(code));
    m.avanzar(8 * 24 * 3_600_000);
    await con(m, sinRed(code));
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", retirosEnviados: 0 });
  });

  test("un sobre que no abre: no cuenta, no se llama a X y a los 7 días se abandona", async () => {
    const m = await pendiente();
    const rota = () => retirarPendientes({ ...m.depsAgente(), cifrador: { ...m.cifrador, version: 2 } });
    await rota();
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", retirosEnviados: 0 });
    m.avanzar(8 * 24 * 3_600_000);
    await rota();
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: true, retirosEnviados: 0 });
    expect(m.simulado.peticiones).toEqual([]);
    expect(m.lineas.join("")).toContain("se abandonó");
  });

  test("un corte por tiempo pudo llegar: cuenta", async () => {
    const m = await pendiente();
    await con(m, sinRed("ETIMEDOUT"));
    expect((await m.fila()).retirosEnviados).toBe(1);
  });
});

const vivo = { cuerpo: { data: { id: "1234567890", username: "inventada", name: "Inventada" } } };
const rechaza = { estado: 400, cuerpo: { error: "invalid_request", error_description: "senuelo-descripcion" } };
const MARGEN = AJUSTES_CONEXION.margenComprobacionMs;

describe("cada confirmación por separado", () => {
  test("lo ya confirmado no se vuelve a enviar; el error queda por su nombre", async () => {
    const m = await pendiente({ guion: [revocado, rechaza, revocado, caido] });
    await ronda(m);
    expect(await m.fila()).toMatchObject({
      estado: "por_retirar",
      constancia: { renovacion: { en: m.ahora(), estado: 200 }, acceso: { en: null, estado: 400, error: "invalid_request" } },
    });
    expect(m.lineas.join("")).toContain("invalid_request");
    expect(m.lineas.join("")).not.toContain("senuelo");
    m.avanzar(60_000);
    await ronda(m);
    expect(m.retirados()).toEqual([RENOVACION, ACCESO, ACCESO]);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: false });
  });

  test("con uno sin confirmar no se comprueba", async () => {
    const m = await pendiente({ guion: [noRetira, revocado] });
    await ronda(m);
    expect(m.rutas()).toEqual(["revoke", "revoke"]);
  });
});

describe("la comprobación", () => {
  test.each([["con cuerpo", vivo], ["ilegible", { texto: "<html>" }]])(
    "un 200 %s anula lo confirmado y el intento siguiente envía los dos",
    async (_, paso) => {
      const m = await pendiente({ guion: [revocado, revocado, paso, revocado, revocado, caido] });
      await ronda(m);
      expect(await m.fila()).toMatchObject({
        estado: "por_retirar", constancia: { renovacion: { en: null }, acceso: { en: null }, comprobacion: { estado: 200 } },
      });
      m.avanzar(60_000);
      await ronda(m);
      expect(m.retirados()).toEqual([RENOVACION, ACCESO, RENOVACION, ACCESO]);
      expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: false });
    },
  );

  test.each([
    ["un 403", { estado: 403 }], ["un 429", { estado: 429 }], ["un 503", { estado: 503 }],
    ["un corte", { corte: "ECONNRESET" }], ["sin red", { corte: "ENOTFOUND" }],
  ])("%s no dice nada: un solo envío, no cierra y en el intento siguiente solo se comprueba", async (_, paso) => {
    const m = await pendiente({ guion: [revocado, revocado, paso, caido] });
    await ronda(m);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", constancia: { renovacion: { en: m.ahora() } } });
    m.avanzar(60_000);
    await ronda(m);
    expect(m.rutas()).toEqual(["revoke", "revoke", "me", "me"]);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: false });
  });

  test("con el acceso a punto de vencer no se pregunta: espera a que venza y queda a revisar", async () => {
    const m = await pendiente({ guion: [revocado, revocado] });
    m.avanzar(HORAS_2 - MARGEN + 1);
    await ronda(m);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar" });
    m.avanzar(MARGEN);
    await ronda(m);
    expect(m.rutas()).toEqual(["revoke", "revoke"]);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
  });

  test("un 401 que llega ya sin margen no prueba nada", async () => {
    let m: Montaje | null = null;
    const durante = (n: number) => (n === 3 ? m!.avanzar(2) : undefined);
    m = await pendiente({ guion: [revocado, revocado, caido], durante });
    m.avanzar(HORAS_2 - MARGEN - 1);
    await ronda(m);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", constancia: { comprobacion: { estado: 401 } } });
  });

  test("si falla la espera, lo confirmado se guarda y no se reenvía", async () => {
    const m = await pendiente({ guion: [revocado, revocado, caido] });
    const d = m.depsAgente();
    await retirarPendientes({ ...d, x: { ...d.x, esperar: () => Promise.reject(new TypeError("senuelo")) } });
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", constancia: { renovacion: { estado: 200 }, acceso: { estado: 200 } } });
    m.avanzar(AJUSTES_CONEXION.turnoMs);
    await ronda(m);
    expect(m.rutas()).toEqual(["revoke", "revoke", "me"]);
    expect((await m.fila()).estado).toBe("cerrada");
  });

  test("a los 7 días sin poder comprobar se abandona a revisar en X", async () => {
    const m = montar({ guion: [revocado, revocado, { estado: 503 }, { estado: 503 }] });
    const lejos = new Date(m.ahora().getTime() + 30 * 24 * 3_600_000);
    await m.wa.pedirRetiro(await m.conectada(1, lejos), "pedido");
    await ronda(m);
    m.avanzar(AJUSTES_CONEXION.abandonoRetiroMs);
    await ronda(m);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
    expect(m.lineas.join("")).toContain("se abandonó");
  });
});

describe("después de que X lo mostrara vivo", () => {
  const DIAS_30 = 30 * 24 * 3_600_000;
  const lejos = async (guion: OpcionesMontaje["guion"]) => {
    const m = montar({ guion });
    await m.wa.pedirRetiro(await m.conectada(1, new Date(m.ahora().getTime() + DIAS_30)), "pedido");
    return m;
  };

  test.each([["un corte", { corte: "ECONNRESET" }], ["un 503", { estado: 503 }]])(
    "200 y %s: consta el 200 con su hora, y a los 7 días el aviso dice que el permiso está vivo",
    async (_, despues) => {
      const m = await lejos([revocado, revocado, vivo, revocado, revocado, despues, despues]);
      await ronda(m);
      const del200 = m.ahora();
      m.avanzar(60_000);
      await ronda(m);
      const consta = { comprobacion: { en: del200, estado: 200 } };
      expect(await m.fila()).toMatchObject({ estado: "por_retirar", constancia: consta });
      m.avanzar(AJUSTES_CONEXION.abandonoRetiroMs);
      await ronda(m);
      expect(await m.fila()).toMatchObject({
        estado: "cerrada", revisarEnX: true, constancia: { comprobacion: { en: del200, estado: 200 } },
      });
      expect(m.lineas.join("")).toContain("X mostró el permiso vivo");
      expect(m.lineas.join("")).toContain("quitar la app en X");
    },
  );

  test("200 y 401: cierra comprobado", async () => {
    const m = await lejos([revocado, revocado, vivo, revocado, revocado, caido]);
    await ronda(m);
    m.avanzar(60_000);
    await ronda(m);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: false });
  });

  test("si el acceso vence antes, el aviso del cierre también lo dice", async () => {
    const m = await pendiente({ guion: [revocado, revocado, vivo, revocado, revocado] });
    await ronda(m);
    m.avanzar(HORAS_2);
    await ronda(m);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
    expect(m.lineas.join("")).toContain("X mostró el permiso vivo y el acceso venció");
  });

  test("abandonado con un sobre que ya no abre, sigue diciendo que estaba vivo", async () => {
    const m = await lejos([revocado, revocado, vivo]);
    await ronda(m);
    m.avanzar(AJUSTES_CONEXION.abandonoRetiroMs);
    await retirarPendientes({ ...m.depsAgente(), cifrador: { ...m.cifrador, version: 2 } });
    expect((await m.fila()).estado).toBe("cerrada");
    expect(m.lineas.join("")).toContain("X mostró el permiso vivo");
  });

  test("sin un 2xx, el aviso del abandono es el de siempre", async () => {
    const m = await lejos([revocado, revocado, { estado: 503 }, { estado: 503 }]);
    await ronda(m);
    m.avanzar(AJUSTES_CONEXION.abandonoRetiroMs);
    await ronda(m);
    expect(m.lineas.join("")).toContain("se abandonó un retiro de X sin confirmar: revisar en X");
    expect(m.lineas.join("")).not.toContain("vivo");
  });
});

describe("el gasto de comprobar", () => {
  const TARIFA = 10_000;
  test.each([
    ["un 401 no cuesta", caido, "liberada"], ["un 200 cuesta un usuario", vivo, "confirmada"],
    ["un corte se da por gastado", { corte: "ECONNRESET" }, "dudosa"], ["sin red no cuesta", { corte: "ENOTFOUND" }, "liberada"],
  ])("%s", async (_, paso, estado) => {
    const m = await pendiente({ guion: [revocado, revocado, paso] });
    await ronda(m);
    expect(m.gasto.apuntes).toHaveLength(1);
    expect(m.gasto.apuntes[0]).toMatchObject({ modo: "retiro", peorCaso: TARIFA, estado });
  });

  test("el tope lleno no la frena", async () => {
    const m = await pendiente({ guion: [revocado, revocado, caido], topeMicroUsd: 1 });
    await ronda(m);
    expect((await m.fila()).estado).toBe("cerrada");
  });

  test.each(["reservar", "cerrar"])("si el gasto falla al %s, se comprueba igual y se dice", async (donde) => {
    const m = await pendiente({ guion: [revocado, revocado, caido] });
    const roto = () => Promise.reject(new TypeError("senuelo"));
    const reserva = { confirmar: roto, liberar: roto, darPorGastado: roto };
    const para = () => ({ negadaPor: () => null, reservar: donde === "reservar" ? roto : async () => reserva });
    const d = m.depsAgente();
    await retirarPendientes({ ...d, contador: { ...d.contador, para } });
    expect(await m.fila()).toMatchObject({ estado: "cerrada", revisarEnX: false });
    expect(m.lineas.join("")).toContain("el gasto de comprobar");
    expect(m.lineas.join("")).not.toContain("senuelo");
  });

  test("si el acceso no se puede ni enviar, la reserva no queda abierta", async () => {
    const m = montar();
    await expect(comprobarRetiro(m.depsAgente(), new Secreto("con espacio"))).rejects.toThrow();
    expect(m.simulado.peticiones).toEqual([]);
    expect(m.gasto.apuntes).toMatchObject([{ modo: "retiro", estado: "liberada" }]);
  });

  test("con el contador de otro cliente no se llama a X", async () => {
    const m = await pendiente();
    const d = m.depsAgente();
    await expect(retirarPendientes({ ...d, contador: { ...d.contador, clienteId: m.b.id } })).rejects.toThrow(/mismo cliente/);
    expect(m.simulado.peticiones).toEqual([]);
  });
});
