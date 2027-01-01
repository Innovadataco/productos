/** `x:duena`, `x:cambiar-cuenta` y `x:borrar-lo-leido` con una base falsa. Contra la real: integración. */
import { describe, expect, test } from "vitest";
import { borrarLoLeidoEnTransaccion } from "@/comandos/x/borrar-lo-leido";
import { cambiarCuentaEnTransaccion } from "@/comandos/x/cambiar-cuenta";
import { duenaEnTransaccion } from "@/comandos/x/duena";
import { CLIENTE, crearMundo, filaDe, uuidDe } from "./apoyo/tx-comandos";

const CONFIRMADO = { clienteId: CLIENTE, confirmar: CLIENTE };
const ABIERTOS = ["canjeando", "identificando", "por_confirmar", "vigente"];
const APP = { actual: "vs010_app", sesion: "vs010_app", rolsuper: false, rolbypassrls: false };
const candados = (pasos: string[]) => pasos.flatMap((s) => /vs010:(lectura|analisis|conexion-x):/.exec(s)?.[1] ?? []);
const auditadas = (m: ReturnType<typeof crearMundo>) =>
  m.escrituras.filter((e) => e.sql.startsWith("INSERT INTO auditoria")).flatMap((e) => e.valores)
    .filter((v) => String(v).startsWith("X_"))
    .concat(m.escritas().flatMap((s) => /'(X_[A-Z_]+)'/.exec(s)?.[1] ?? []));

describe.each([
  ["x:cambiar-cuenta", cambiarCuentaEnTransaccion],
  ["x:borrar-lo-leido", borrarLoLeidoEnTransaccion],
] as const)("%s", (_nombre, comando) => {
  test("sin confirmar solo dice qué borraría", async () => {
    const m = crearMundo();
    const { resultado, aviso } = await comando(m.tx, { clienteId: CLIENTE });
    const borraria = { publicaciones: 3, analisis: 2, totales: 1, seguidores: 8, fuentes: 2 };
    expect(resultado).toMatchObject({ borraria });
    expect(aviso).toContain(`--confirmar ${CLIENTE}`);
    expect(aviso).toContain("Quedan");
    expect(m.escritas()).toEqual([]);
  });

  test("confirmar otro id no borra nada", async () => {
    const m = crearMundo();
    await expect(comando(m.tx, { clienteId: CLIENTE, confirmar: uuidDe("d") })).rejects.toThrow(/no coincide/);
    expect(m.escritas()).toEqual([]);
  });

  test("toma lectura, análisis y conexión, en ese orden, antes de escribir", async () => {
    const m = crearMundo();
    await comando(m.tx, CONFIRMADO);
    expect(candados(m.pasos).slice(0, 3)).toEqual(["lectura", "analisis", "conexion-x"]);
    const tercero = m.pasos.findIndex((s) => s.includes("vs010:conexion-x"));
    expect(m.pasos.findIndex((s) => s.includes("vs010_borrar_lo_leido"))).toBeGreaterThan(tercero);
  });

  test.each([
    ["un cliente de baja", { cliente: "baja" as const }, /cliente activo/],
    ["un cliente que no existe", { cliente: null }, /cliente activo/],
    ["otro rol", { rol: APP }, /vs010_migrador/],
    ["el cliente ocupado", { ocupada: "vs010:lectura" }, /no se cambió nada/],
  ])("con %s no escribe", async (_caso, cambios, motivo) => {
    const m = crearMundo(cambios);
    await expect(comando(m.tx, CONFIRMADO)).rejects.toThrow(motivo);
    expect(m.escritas()).toEqual([]);
  });

  test("con un id que no es uuid no toca la base", async () => {
    const m = crearMundo();
    await expect(comando(m.tx, { clienteId: "todos" })).rejects.toThrow(/uuid/);
    expect(m.pasos).toEqual([]);
  });
});

describe("cambiar de cuenta", () => {
  test("borra lo leído, los intentos y la cuenta fija, manda a retirar la abierta y lo audita", async () => {
    const m = crearMundo({ abierta: filaDe("vigente"), cuenta: { esDuena: true } });
    const { resultado, aviso } = await cambiarCuentaEnTransaccion(m.tx, CONFIRMADO);
    const escritas = m.escritas().join("\n");
    expect(escritas).toContain("vs010_borrar_lo_leido");
    expect(escritas).toContain("DELETE FROM x_intento");
    expect(escritas).toContain("DELETE FROM x_cuenta");
    const corte = m.escrituras.find((e) => e.sql.startsWith("UPDATE x_autorizacion SET estado"));
    expect(corte?.valores).toEqual(expect.arrayContaining(["por_retirar", "pedido"]));
    expect(auditadas(m)).toContain("X_CUENTA_CAMBIADA");
    expect(resultado).toMatchObject({ borrado: { publicaciones: 3, conexionesPorRetirar: 1, marcaDeDuena: true } });
    expect(aviso).toContain("marca de dueña");
    expect(aviso).toContain("nombres vigilados");
    expect(aviso).toContain("Quedan");
  });

  test("sin marca de dueña no la nombra", async () => {
    const { aviso } = await cambiarCuentaEnTransaccion(crearMundo().tx, CONFIRMADO);
    expect(aviso).not.toContain("marca de dueña");
  });
});

describe("cambiar de cuenta: lo que queda en X", () => {
  const cambiar = async (cambios: Parameters<typeof crearMundo>[0]) => {
    const { resultado, aviso } = await cambiarCuentaEnTransaccion(crearMundo(cambios).tx, CONFIRMADO);
    return { borrado: (resultado as { borrado: object }).borrado, aviso };
  };

  test("un canje a medias se avisa como «Revisar en X», sin nombrar al agente", async () => {
    const { borrado, aviso } = await cambiar({ abierta: filaDe("canjeando") });
    expect(borrado).toMatchObject({ conexionesPorRetirar: 0 });
    expect(aviso).toContain("Revisar en X");
    expect(aviso).toContain("https://");
    expect(aviso).not.toContain("agente");
  });

  test("un canje a medias con un retiro anterior pendiente nombra las dos cosas", async () => {
    const { borrado, aviso } = await cambiar({ abierta: filaDe("canjeando"), pendientes: 1 });
    expect(borrado).toMatchObject({ conexionesPorRetirar: 1 });
    expect(aviso).toContain("Revisar en X");
    expect(aviso).toContain("agente");
  });

  test.each([
    ["una abierta", { abierta: filaDe("vigente") }, 1],
    ["dos por retirar de antes", { pendientes: 2 }, 2],
    ["una abierta y una de antes", { abierta: filaDe("vigente"), pendientes: 1 }, 2],
  ] as const)("con %s cuenta lo que falta y nombra al agente", async (_caso, cambios, faltan) => {
    const { borrado, aviso } = await cambiar(cambios);
    expect(borrado).toMatchObject({ conexionesPorRetirar: faltan });
    expect(aviso).toContain("agente");
    expect(aviso).not.toContain("Revisar en X");
  });

  test("sin conexión, ni agente ni «Revisar en X»", async () => {
    const { borrado, aviso } = await cambiar({ cuenta: null });
    expect(borrado).toMatchObject({ conexionesPorRetirar: 0 });
    expect(aviso).not.toMatch(/agente|Revisar en X/);
  });
});

describe("borrar lo leído", () => {
  test.each(ABIERTOS)("con la conexión en %s se niega", async (estado) => {
    const m = crearMundo({ abierta: filaDe(estado) });
    await expect(borrarLoLeidoEnTransaccion(m.tx, CONFIRMADO)).rejects.toThrow(/conectada o a medias/);
    expect(m.escritas()).toEqual([]);
  });

  test("con retiros pendientes corre, deja la cuenta fija y lo audita", async () => {
    const m = crearMundo({ retiros: () => ({ porRetirar: 1, vivas: 1 }) });
    const { resultado, aviso } = await borrarLoLeidoEnTransaccion(m.tx, CONFIRMADO);
    expect(resultado).toMatchObject({ borrado: { publicaciones: 3 } });
    expect(m.escritas().join("\n")).toContain("vs010_borrar_lo_leido");
    expect(m.escritas().join("\n")).not.toMatch(/x_cuenta|x_autorizacion/);
    expect(auditadas(m)).toContain("X_LEIDO_BORRADO");
    expect(aviso).toContain("cuenta fija");
  });
});

describe("marcar dueña", () => {
  const marcar = (m: ReturnType<typeof crearMundo>, usuario = "cuenta_inventada") =>
    duenaEnTransaccion(m.tx, { clienteId: CLIENTE, usuario });

  test.each(["Cuenta_Inventada", "cuenta_inventada", "@cuenta_inventada"])("con %s marca y audita", async (usuario) => {
    const m = crearMundo({ abierta: filaDe("vigente") });
    expect((await marcar(m, usuario)).resultado).toEqual({ duena: true, yaEstaba: false });
    expect(m.escritas().join("\n")).toContain("UPDATE x_cuenta SET es_duena = true");
    expect(auditadas(m)).toContain("X_DUENA_MARCADA");
  });

  test.each([
    ["sin conexión", {}],
    ["a medias", { abierta: filaDe("por_confirmar") }],
  ])("%s no marca nada", async (_caso, cambios) => {
    const m = crearMundo(cambios);
    await expect(marcar(m)).rejects.toThrow(/vigente/);
    expect(m.escritas()).toEqual([]);
  });

  test.each(["otra_cuenta", "", "cuenta_inventada "])("con el usuario «%s» no marca nada", async (usuario) => {
    const m = crearMundo({ abierta: filaDe("vigente") });
    await expect(marcar(m, usuario)).rejects.toThrow(/no coincide/);
    expect(m.escritas()).toEqual([]);
  });

  test("ya marcada, no la vuelve a escribir", async () => {
    const m = crearMundo({ abierta: filaDe("vigente", { esDuena: true }) });
    expect((await marcar(m)).resultado).toEqual({ duena: true, yaEstaba: true });
    expect(m.escritas()).toEqual([]);
  });
});
