/** Mismas piezas de un cliente, la fila ya cerrada al volver, el aviso de cada corte y el retiro pedido por la persona. */
import { describe, expect, test } from "vitest";
import { atenderConexiones } from "@/conexion-x/atender";
import { confirmarConexion } from "@/conexion-x/confirmar";
import { empezar } from "@/conexion-x/empezar";
import { identificar } from "@/conexion-x/identificar";
import { desconectarConexion, rechazarConexion } from "@/conexion-x/retirar-conexion";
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
    for (const caso of [confirmarConexion, rechazarConexion, desconectarConexion]) {
      await expect(caso({ ...d, ...cambios }, m.a.id)).rejects.toThrow(/mismo cliente/);
    }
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

type Paso = "identificando" | "porConfirmar" | "conectada";

async function enPaso(m: Montaje, paso: Paso): Promise<string> {
  if (paso === "conectada") return m.conectada(1);
  const id = await m.identificando(1);
  if (paso === "porConfirmar") {
    await m.ag.tomarIdentificacion(id.replace(/1$/, "9"));
    await m.ag.guardarCuenta(id.replace(/1$/, "9"), { id: "1", usuario: "u", nombre: "n" });
  }
  return id;
}

/** Sin cifrador ni llaves de la app: desconectar y rechazar no los necesitan. */
const persona = (m: Montaje, almacen = m.wa) => ({ almacen, sesion: m.sesion });
const deOtro = (m: Montaje) => persona(m, m.e.web(m.a.id, m.a.usuarios[1]));
const sinSesion = (m: Montaje) => ({ ...persona(m), sesion: { ...m.sesion, sigue: async () => false } });

describe("confirmar", () => {
  test("quien empezó la deja conectada, una sola vez", async () => {
    const m = montar();
    const id = await enPaso(m, "porConfirmar");
    expect(await confirmarConexion(persona(m), id)).toEqual({ estado: "conectada" });
    expect(await confirmarConexion(persona(m), id)).toEqual({ estado: "no_vale" });
    expect((await m.fila()).estado).toBe("vigente");
  });

  test("otro usuario no, y sin sesión lo dice sin tocar nada", async () => {
    const m = montar();
    const id = await enPaso(m, "porConfirmar");
    expect(await confirmarConexion(deOtro(m), id)).toEqual({ estado: "no_vale" });
    expect(await confirmarConexion(sinSesion(m), id)).toEqual({ estado: "sin_sesion" });
    expect((await m.fila()).estado).toBe("por_confirmar");
  });
});

describe("rechazar lo que está a medias", () => {
  test.each([
    ["porConfirmar", "rechazada"],
    ["identificando", "pedido"],
  ] as const)("en %s lleva el motivo «%s»; otro usuario no puede", async (paso, motivo) => {
    const m = montar();
    const id = await enPaso(m, paso);
    expect(await rechazarConexion(deOtro(m), id)).toEqual({ estado: "no_vale" });
    expect(await rechazarConexion(persona(m), id)).toEqual({ estado: "retirando" });
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo });
    expect(await rechazarConexion(persona(m), id)).toEqual({ estado: "no_vale" });
  });

  test("uno tardío no desconecta una cuenta ya confirmada", async () => {
    const m = montar();
    const id = await enPaso(m, "conectada");
    expect(await rechazarConexion(persona(m), id)).toEqual({ estado: "no_vale" });
    expect((await m.fila()).estado).toBe("vigente");
  });

  test("sin sesión lo dice", async () => {
    const m = montar();
    const id = await enPaso(m, "identificando");
    expect(await rechazarConexion(sinSesion(m), id)).toEqual({ estado: "sin_sesion" });
    expect((await m.fila()).estado).toBe("identificando");
  });
});

describe("desconectar una vigente", () => {
  test("cualquier usuario del cliente, una sola vez", async () => {
    const m = montar();
    const id = await enPaso(m, "conectada");
    expect(await desconectarConexion(deOtro(m), id)).toEqual({ estado: "retirando" });
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "pedido" });
    expect(await desconectarConexion(persona(m), id)).toEqual({ estado: "no_vale" });
  });

  test.each(["identificando", "porConfirmar"] as const)("en %s no vale: eso es rechazar", async (paso) => {
    const m = montar();
    const id = await enPaso(m, paso);
    const antes = await m.fila();
    expect(await desconectarConexion(persona(m), id)).toEqual({ estado: "no_vale" });
    expect(await m.fila()).toEqual(antes);
  });

  test("otro id u otro cliente no valen, y sin sesión lo dice", async () => {
    const m = montar();
    const id = await enPaso(m, "conectada");
    const ajeno = { almacen: m.e.web(m.b.id, m.b.usuarios[0]), sesion: { ...m.sesion, clienteId: m.b.id } };
    expect(await desconectarConexion(persona(m), m.a.id)).toEqual({ estado: "no_vale" });
    expect(await desconectarConexion(ajeno, id)).toEqual({ estado: "no_vale" });
    expect(await desconectarConexion(sinSesion(m), id)).toEqual({ estado: "sin_sesion" });
    expect((await m.fila()).estado).toBe("vigente");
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
