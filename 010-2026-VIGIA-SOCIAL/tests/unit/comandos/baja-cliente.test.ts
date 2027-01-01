/** `cliente:baja` con una base falsa y el reloj en la mano. Con la base real, en tests/integracion/x-comandos. */
import { describe, expect, test } from "vitest";
import { darDeBajaCliente, ESPERA_DE_BAJA_MS, PAUSA_DE_BAJA_MS } from "@/comandos/baja-cliente";
import { CLIENTE, crearMundo, type Mundo } from "./apoyo/tx-comandos";

function montar(cambios: Partial<Mundo> = {}) {
  const base = crearMundo(cambios);
  let pasado = 0;
  const esperas: number[] = [];
  const avisos: string[] = [];
  const deps = {
    avisar: (texto: string) => avisos.push(texto),
    transaccion: base.transaccion,
    ahora: () => new Date(Date.UTC(2030, 0, 2) + pasado),
    esperar: async (ms: number) => {
      expect(base.abiertas(), "sin transacción abierta mientras espera").toBe(0);
      esperas.push(ms);
      pasado += ms;
    },
  };
  const correr = (aunqueXNoResponda = false) => darDeBajaCliente({ clienteId: CLIENTE, aunqueXNoResponda }, deps);
  const fallo = async (aunque = false) => {
    const error = await correr(aunque).then(() => null, (e: Error) => e);
    expect(error, "tenía que negarse").not.toBeNull();
    return error!.message;
  };
  const seDioDeBaja = () => base.escritas().some((s) => s.startsWith("UPDATE cliente"));
  return { ...base, deps, esperas, avisos, correr, fallo, seDioDeBaja, pasado: () => pasado };
}
const PENDIENTE = { ids: "a" } as const;
const sinEnvio = () => ({ porRetirar: 1, sinEnvio: 1 });
const enviado = () => ({ porRetirar: 1 });
const vivo = () => ({ porRetirar: 2, vivas: 1 });
const HORA = "2030-01-02T00:00:00+00:00";
const detalle = (estado: number | null, cambios: object = {}) => ({
  autorizacion: "a", revisar_en_x: true, comprobacion_estado: estado,
  comprobacion_en: estado === null ? null : HORA, ...cambios,
});

test("la espera es de 3 minutos, mirando cada 2 segundos", () => {
  expect([ESPERA_DE_BAJA_MS, PAUSA_DE_BAJA_MS]).toEqual([180_000, 2_000]);
});

describe("cuándo da la baja", () => {
  test("sin conexión con X es la de siempre, sin esperar ni avisar", async () => {
    const m = montar();
    expect(await m.correr()).toEqual({ resultado: { llavesDestruidas: 1 }, aviso: undefined });
    expect(m.esperas).toEqual([]);
  });

  test("espera a que el agente retire, y entonces la da", async () => {
    const m = montar(PENDIENTE);
    m.mundo.retiros = () => (m.pasado() < 4_000 ? sinEnvio() : {});
    expect((await m.correr()).resultado).toEqual({ llavesDestruidas: 1 });
    expect(m.esperas).toEqual([2_000, 2_000]);
  });

  test("toma la fila del cliente, lectura, análisis y conexión, en ese orden, y vuelve a mirar antes de dar la baja", async () => {
    const m = montar(PENDIENTE);
    await m.correr();
    const desde = m.pasos.findIndex((s) => s.includes("vs010:lectura"));
    const orden = m.pasos.slice(desde).flatMap((s) => {
      const candado = /vs010:(lectura|analisis|conexion-x):/.exec(s)?.[1];
      if (candado) return [candado];
      if (s.includes('"sinEnvio"')) return ["mirar"];
      return s.startsWith("UPDATE cliente") ? ["baja"] : [];
    });
    expect(orden.slice(0, 5)).toEqual(["lectura", "analisis", "conexion-x", "mirar", "baja"]);
    // La fila antes que los candados, como `x:cambiar-cuenta`, y el plazo antes que todo.
    expect(m.pasos.slice(desde - 2, desde)).toEqual([
      "SET LOCAL lock_timeout = '2s'", expect.stringMatching(/^SELECT 1 FROM cliente .* FOR NO KEY UPDATE$/),
    ]);
  });

  test("un 2xx que llega entre la espera y la transacción la detiene", async () => {
    const m = montar(PENDIENTE);
    m.mundo.retiros = (enBaja) => (enBaja ? vivo() : {});
    expect(await m.fallo(true)).toContain("X lo aceptaba");
    expect(m.seDioDeBaja()).toBe(false);
  });

  test("una conexión nueva durante la espera no pasa", async () => {
    const m = montar(PENDIENTE);
    m.mundo.retiros = (enBaja) => (enBaja ? { abiertas: 1 } : {});
    const mensaje = await m.fallo(true);
    expect(mensaje).toMatch(/conexión nueva/);
    expect(mensaje).toContain("Repita la baja");
    expect(m.seDioDeBaja()).toBe(false);
  });
});

describe("vencidos los 3 minutos", () => {
  test("sin envío, dice qué quedó cortado, qué falta y que revise el agente", async () => {
    const m = montar({ ...PENDIENTE, retiros: () => ({ porRetirar: 2, sinEnvio: 2 }) });
    const mensaje = await m.fallo();
    expect(m.pasado()).toBe(ESPERA_DE_BAJA_MS);
    expect(mensaje).toContain("ya quedó cortada");
    expect(mensaje).toContain("Retiros sin terminar: 2");
    expect(mensaje).toMatch(/agente está encendido.*avisos/);
    expect(mensaje).toContain("Repita la baja");
    expect(mensaje).not.toContain("--aunque-x-no-responda");
    expect(mensaje).not.toContain("no se cambió nada");
    expect(m.seDioDeBaja()).toBe(false);
  });

  test("enviado sin confirmar y sin la opción, además la nombra", async () => {
    const m = montar({ ...PENDIENTE, retiros: enviado });
    const mensaje = await m.fallo();
    expect(m.pasado()).toBe(ESPERA_DE_BAJA_MS);
    expect(mensaje).toContain("No consta que el retiro haya terminado: si X no va a responder");
    expect(mensaje).toContain("--aunque-x-no-responda");
    expect(mensaje).toContain("ya quedó cortada");
  });

  test.each([false, true])("con un 2xx (opción: %s) da las tres salidas", async (aunque) => {
    const m = montar({ ...PENDIENTE, retiros: vivo });
    const mensaje = await m.fallo(aunque);
    expect(m.pasado()).toBe(ESPERA_DE_BAJA_MS);
    expect(mensaje).toContain("lo último que se supo");
    expect(mensaje).toContain("X lo aceptaba");
    expect(mensaje).not.toMatch(/sigue (aceptando|vivo)/);
    expect(mensaje).toContain("el cliente quite la app en X");
    expect(mensaje).toContain("puede no bastar enseguida");
    expect(mensaje).toContain("unos 7 días como mucho");
    expect(mensaje).toContain("agente encendido");
    expect(mensaje).toContain("x:borrar-lo-leido");
    expect(m.seDioDeBaja()).toBe(false);
  });
});

describe("con --aunque-x-no-responda", () => {
  test("con cada fila enviada, ninguna en curso ni viva, no espera", async () => {
    const m = montar({ ...PENDIENTE, retiros: enviado });
    expect((await m.correr(true)).resultado).toEqual({ llavesDestruidas: 1 });
    expect(m.esperas).toEqual([]);
  });

  test.each([
    ["sin envío", { sinEnvio: 1 }],
    ["en curso", { enCurso: 1 }],
    ["en 2xx", { vivas: 1 }],
  ])("con una %s sigue esperando", async (_caso, falta) => {
    const m = montar(PENDIENTE);
    m.mundo.retiros = () => ({ porRetirar: 1, ...(m.pasado() < 2_000 ? falta : {}) });
    await m.correr(true);
    expect(m.esperas).toEqual([2_000]);
  });

  test("sin un envío no la da", async () => {
    const m = montar({ ...PENDIENTE, retiros: sinEnvio });
    await m.fallo(true);
    expect(m.seDioDeBaja()).toBe(false);
  });
});

describe("lo que hay que revisar en X", () => {
  test("una fila viva: X mostró el permiso vivo", async () => {
    const m = montar({ detalles: [detalle(null), detalle(200)] });
    const { aviso } = await m.correr();
    expect(aviso).toContain("X mostró el permiso vivo");
    expect(aviso).toContain("quitar la app en X");
  });

  test.each([
    ["sin respuesta", detalle(null)],
    ["anterior a la 0053", { autorizacion: "a", revisar_en_x: true }],
    ["malformado", "texto"],
  ])("%s: revisar en X, sin decir que murió ni que vive", async (_caso, d) => {
    const { aviso } = await montar({ detalles: [d] }).correr();
    expect(aviso).toContain("Revisar en X");
    expect(aviso).toContain("no consta");
    expect(aviso).not.toContain("mostró el permiso vivo");
  });

  test("repetida sobre un cliente ya de baja lo vuelve a decir, sin cambiar nada", async () => {
    const m = montar({ cliente: "baja", detalles: [detalle(200)] });
    const { resultado, aviso } = await m.correr();
    expect(resultado).toEqual({ yaEstabaDeBaja: true });
    expect(aviso).toContain("ya estaba de baja");
    expect(aviso).toContain("X mostró el permiso vivo");
    expect(m.escritas()).toEqual([]);
  });

  test("ya de baja y sin nada por revisar, solo lo dice", async () => {
    const { aviso } = await montar({ cliente: "baja" }).correr();
    expect(aviso).toContain("ya estaba de baja");
    expect(aviso).not.toContain("Revisar en X");
  });
});

describe("cuando no procede", () => {
  test("un cliente que no existe da el error de siempre y no corta nada", async () => {
    const m = montar({ cliente: null });
    expect(await m.fallo()).toBe("No hay un cliente activo con ese id.");
    expect(m.escritas()).toEqual([]);
  });

  test("con un id que no es uuid no toca la base", async () => {
    const m = montar();
    await expect(darDeBajaCliente({ clienteId: "todos" }, m.deps)).rejects.toThrow(/uuid/);
    expect(m.pasos).toEqual([]);
  });

  test("como otro rol no corta nada", async () => {
    const m = montar({ rol: { actual: "vs010_app", sesion: "vs010_app", rolsuper: false, rolbypassrls: false } });
    expect(await m.fallo()).toContain("vs010_migrador");
    expect(m.escritas()).toEqual([]);
  });

  test("ocupado antes de cortar, dice que no cambió nada", async () => {
    const m = montar({ ...PENDIENTE, ocupada: "vs010:conexion-x" });
    expect(await m.fallo()).toContain("no se cambió nada");
  });

  test.each(["vs010:lectura", "vs010:analisis", "UPDATE cliente"])(
    "ocupado en «%s» ya cortada la conexión, no dice que no cambió nada",
    async (ocupada) => {
      const m = montar({ ...PENDIENTE, ocupada });
      const mensaje = await m.fallo();
      expect(mensaje).toContain("ya quedó cortada");
      expect(mensaje).not.toContain("no se cambió nada");
    },
  );
});

describe("con un retiro que el agente tiene tomado", () => {
  test.each([false, true])("en la mirada final no la da (opción: %s)", async (aunque) => {
    const m = montar(PENDIENTE);
    m.mundo.retiros = (enBaja) => (enBaja ? { porRetirar: 1, enCurso: 1 } : {});
    const mensaje = await m.fallo(aunque);
    expect(mensaje).toContain("el agente está terminando un retiro ahora");
    expect(mensaje).toContain("en unos minutos");
    expect(m.seDioDeBaja()).toBe(false);
  });

  test("tampoco al vencer los 3 minutos", async () => {
    const m = montar({ ...PENDIENTE, retiros: () => ({ porRetirar: 1, enCurso: 1 }) });
    expect(await m.fallo(true)).toContain("terminando un retiro");
    expect(m.pasado()).toBe(ESPERA_DE_BAJA_MS);
  });
});

describe("el aviso al empezar a esperar", () => {
  test("una sola vez: la conexión quedó cortada y se espera hasta 3 minutos", async () => {
    const m = montar(PENDIENTE);
    m.mundo.retiros = () => (m.pasado() < 4_000 ? sinEnvio() : {});
    await m.correr();
    expect(m.avisos).toEqual([expect.stringMatching(/ya quedó cortada.*hasta 3 minutos.*\n$/)]);
  });

  test.each([
    ["sin conexión con X", {}],
    ["sin nada que esperar", PENDIENTE],
  ])("%s no avisa", async (_caso, cambios) => {
    const m = montar(cambios);
    await m.correr();
    expect(m.avisos).toEqual([]);
  });
});

describe("un fallo cualquiera", () => {
  const INTERNO = new Error("detalle interno inventado");
  const falla = (cuando: (enBaja: boolean) => boolean) => (enBaja: boolean) => {
    if (cuando(enBaja)) throw INTERNO;
    return {};
  };

  test.each([
    ["en la espera", falla((enBaja) => !enBaja)],
    ["en la baja", falla((enBaja) => enBaja)],
  ])("%s, ya cortada la conexión, lo dice y deja pasar el mismo error", async (_caso, retiros) => {
    const m = montar({ ...PENDIENTE, retiros });
    await expect(m.correr()).rejects.toBe(INTERNO);
    const dicho = m.avisos.join("");
    expect(dicho).toContain("ya quedó cortada");
    expect(dicho).toContain("repetir la baja");
    expect(dicho).not.toContain("interno");
  });

  test("sin conexión que cortar no dice que quedó cortada", async () => {
    const m = montar({ retiros: falla(() => true) });
    await expect(m.correr()).rejects.toBe(INTERNO);
    expect(m.avisos).toEqual([]);
  });

  test("ocupado al mirar cómo quedó lo cortado, no dice que no cambió nada", async () => {
    const mensaje = await montar({ ...PENDIENTE, ocupada: "AS ocupadas" }).fallo();
    expect(mensaje).toContain("ya quedó cortada");
    expect(mensaje).not.toContain("no se cambió nada");
  });
});

describe("el rechazo de la base a un permiso vivo", () => {
  test("se dice como el del comando", async () => {
    const mensaje = await montar({ rechazo: "vs010:x_baja_viva: inventado" }).fallo();
    expect(mensaje).toContain("X lo aceptaba");
    expect(mensaje).toContain("x:borrar-lo-leido");
    expect(mensaje).not.toContain("inventado");
  });
});

test("de la auditoría pide lo distinto, no todo el historial", async () => {
  const m = montar({ cliente: "baja" });
  await m.correr();
  expect(m.pasos.find((s) => s.includes("FROM auditoria"))).toContain("GROUP BY");
});
