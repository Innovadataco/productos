/** Mismas piezas de un cliente, la fila ya cerrada al volver, el aviso de cada corte y el retiro pedido por la persona. */
import { describe, expect, test } from "vitest";
import { atenderConexiones } from "@/conexion-x/atender";
import { empezar } from "@/conexion-x/empezar";
import { identificar } from "@/conexion-x/identificar";
import { retirarConexion } from "@/conexion-x/retirar-conexion";
import { retirarPendientes } from "@/conexion-x/retirar-pendientes";
import { volver } from "@/conexion-x/volver";
import { CODIGO, montar, revocado, tokenNuevo, type Montaje } from "./apoyo/montaje";
import { empezado } from "./apoyo/retorno";

describe("almacén, cifrador y sesión de un mismo cliente, o no se llama a X", () => {
  const ajeno = (m: Montaje) => m.e.agente(m.b.id);

  test("identificar y retirar", async () => {
    const m = montar();
    await m.identificando(1);
    await expect(identificar({ ...m.depsIdentificar(), almacen: ajeno(m) })).rejects.toThrow(/mismo cliente/);
    await expect(retirarPendientes({ ...m.depsAgente(), almacen: ajeno(m) })).rejects.toThrow(/mismo cliente/);
    const contador = { ...m.depsIdentificar().contador, clienteId: m.b.id };
    await expect(identificar({ ...m.depsIdentificar(), contador })).rejects.toThrow(/mismo cliente/);
    expect(m.simulado.peticiones).toEqual([]);
  });

  test.each(["almacen", "sesion"] as const)("la web con %s de otro", async (pieza) => {
    const m = montar();
    const d = m.depsWeb();
    const cambios = pieza === "almacen" ? { almacen: m.e.web(m.b.id, m.b.usuarios[0]) } : { sesion: { ...d.sesion, clienteId: m.b.id } };
    await expect(empezar({ ...d, ...cambios })).rejects.toThrow(/mismo cliente/);
    await expect(retirarConexion({ ...d, ...cambios }, m.a.id)).rejects.toThrow(/mismo cliente/);
    expect(await volver({ ...d, ...cambios }, new URLSearchParams("state=x&code=y"))).toBe("fallo");
  });
});

describe("el retorno cuando la fila ya quedó cerrada", () => {
  test("se trata como sin guardar y se retira lo canjeado", async () => {
    const m = montar({ guion: [tokenNuevo(2), revocado, revocado] });
    const { retorno } = await empezado(m.depsWeb());
    const almacen = {
      ...m.wa,
      guardarCanje: async (): Promise<boolean> => {
        throw new Error("base caída");
      },
      estadoDe: async () => "cerrada" as const,
    };
    expect(await volver(m.depsWeb(almacen), retorno(`code=${CODIGO}`))).toBe("fallo");
    expect(m.enviados("revoke")).toHaveLength(2);
  });
});

describe("el retorno consulta su propia fila", () => {
  test("con una por retirar anterior, ve que la suya quedó cerrada y retira lo canjeado", async () => {
    const m = montar({ guion: [tokenNuevo(2), revocado, revocado] });
    await m.wa.pedirRetiro(await m.conectada(1), "pedido");
    const { retorno } = await empezado(m.depsWeb());
    const almacen = {
      ...m.wa,
      guardarCanje: async (): Promise<boolean> => {
        // Mientras la base no contesta, el canje vence y el agente lo cierra.
        m.avanzar(6 * 60_000);
        await m.ag.apartarVencidas();
        throw new Error("base caída");
      },
    };
    expect(await volver(m.depsWeb(almacen), retorno(`code=${CODIGO}`))).toBe("fallo");
    expect(m.enviados("revoke")).toHaveLength(2);
  });
});

describe("el retiro que pide la persona", () => {
  test.each([
    ["porConfirmar", "rechazada"],
    ["identificando", "pedido"],
    ["conectada", "pedido"],
  ] as const)("en %s lleva el motivo «%s»", async (paso, motivo) => {
    const m = montar();
    const id = await (paso === "conectada" ? m.conectada(1) : m.identificando(1));
    if (paso === "porConfirmar") {
      await m.ag.tomarIdentificacion(id.replace(/1$/, "9"));
      await m.ag.guardarCuenta(id.replace(/1$/, "9"), { id: "1", usuario: "u", nombre: "n" });
    }
    expect(await retirarConexion(m.depsWeb(), id)).toEqual({ estado: "retirando" });
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo });
    expect(await retirarConexion(m.depsWeb(), id)).toEqual({ estado: "no_vale" });
  });

  test("otro id no vale, y sin sesión lo dice", async () => {
    const m = montar();
    const id = await m.conectada(1);
    expect(await retirarConexion(m.depsWeb(), m.a.id)).toEqual({ estado: "no_vale" });
    const d = m.depsWeb();
    const sin = { ...d, sesion: { ...d.sesion, sigue: async () => false } };
    expect(await retirarConexion(sin, id)).toEqual({ estado: "sin_sesion" });
  });
});

describe("cada corte y abandono se avisa, sin datos de la cuenta", () => {
  test("lo que aparta el barrido", async () => {
    const m = montar();
    const id = await m.identificando(1);
    m.avanzar(11 * 60_000);
    await atenderConexiones(m.depsIdentificar());
    const linea = m.lineas.find((l) => l.includes("se cortó"));
    expect(linea).toContain(id);
    expect(linea).toContain("sin_respuesta");
  });

  test("un retiro abandonado", async () => {
    const m = montar({ guion: [{ estado: 400 }, { estado: 400 }] });
    const id = await m.conectada(1);
    await m.wa.pedirRetiro(id, "pedido");
    m.avanzar(8 * 24 * 3_600_000);
    await retirarPendientes(m.depsAgente());
    const linea = m.lineas.find((l) => l.includes("se abandonó"));
    expect(linea).toContain(id);
    expect(linea).not.toContain("cuenta_inventada");
  });
});
