/** El ciclo de las conexiones: tope de simultáneos entre vueltas, sin esperar a los colgados ni duplicarlos. */
import { describe, expect, test, vi } from "vitest";
import { crearTareaConexiones } from "@/agente/conexiones";
import { crearRegistro } from "@/registro/log";
import { asentar } from "./apoyo/reloj-simulado";

const CLIENTES = Array.from({ length: 10 }, (_, n) => `cliente-${n}`);
const senal = () => new AbortController().signal;

function montar(atender: (cliente: string, senal: AbortSignal) => Promise<void>, clientes = CLIENTES) {
  const lineas: Array<Record<string, unknown>> = [];
  const registro = crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) });
  let ahora = 0;
  const reloj = { ahora: () => new Date(ahora) };
  const tarea = crearTareaConexiones({ clientes: async () => clientes, atender, registro, reloj });
  return { lineas, tarea, avanzar: (ms: number) => void (ahora += ms) };
}

/** Cada petición queda colgada hasta que la prueba la suelte. */
function colgables() {
  const pedidos: string[] = [];
  const sueltas = new Map<string, () => void>();
  const atender = (cliente: string) => {
    pedidos.push(cliente);
    return new Promise<void>((r) => void sueltas.set(cliente, r));
  };
  const soltar = (...clientes: string[]) => clientes.forEach((c) => sueltas.get(c)!());
  return { pedidos, atender, soltar };
}

describe("el ciclo de las conexiones", () => {
  test("un cliente colgado no frena a los demás ni se toma dos veces", async () => {
    const pedidos: string[] = [];
    const m = montar(async (cliente) => {
      pedidos.push(cliente);
      if (cliente === "cliente-0") await new Promise<never>(() => {});
    }, ["cliente-0", "cliente-1"]);
    for (let vuelta = 0; vuelta < 3; vuelta += 1) {
      await m.tarea(senal());
      await asentar();
    }
    expect(pedidos.filter((c) => c === "cliente-0")).toHaveLength(1);
    expect(pedidos.filter((c) => c === "cliente-1")).toHaveLength(3);
  });

  test("nunca más de cuatro en curso, aunque pasen las vueltas", async () => {
    const c = colgables();
    const m = montar(c.atender);
    await m.tarea(senal());
    await m.tarea(senal());
    expect(c.pedidos).toHaveLength(4);
    c.soltar(c.pedidos[0]!);
    await asentar();
    await m.tarea(senal());
    expect(c.pedidos).toHaveLength(5);
    expect(new Set(c.pedidos).size).toBe(5);
  });

  test("con más clientes que cupos, las vueltas siguientes siguen donde iban: nadie se queda atrás", async () => {
    const atendidos: string[] = [];
    const m = montar(async (cliente) => void atendidos.push(cliente));
    for (let vuelta = 0; vuelta < 3; vuelta += 1) {
      await m.tarea(senal());
      await asentar();
    }
    expect(new Set(atendidos)).toEqual(new Set(CLIENTES));
  });

  test("reposo() espera a los que siguen en curso", async () => {
    const c = colgables();
    const m = montar(c.atender, ["cliente-0"]);
    await m.tarea(senal());
    let enReposo = false;
    const reposo = m.tarea.reposo().then(() => void (enReposo = true));
    await asentar();
    expect(enReposo).toBe(false);
    c.soltar("cliente-0");
    await reposo;
  });

  test("uno que falla no corta a los demás, no hace rechazar el reposo y se anota sin su mensaje", async () => {
    const atendidos: string[] = [];
    const m = montar(async (cliente) => {
      if (cliente === "cliente-0") throw new TypeError("senuelo");
      atendidos.push(cliente);
    }, CLIENTES.slice(0, 3));
    await m.tarea(senal());
    await expect(m.tarea.reposo()).resolves.toBeUndefined();
    expect(atendidos).toHaveLength(2);
    expect(m.lineas).toEqual([expect.objectContaining({ nivel: "error", cliente: "cliente-0" })]);
    expect(JSON.stringify(m.lineas)).not.toContain("senuelo");
  });

  test("cortada la señal no toma más clientes", async () => {
    const corte = new AbortController();
    const atendidos: string[] = [];
    let cortada = false;
    const m = montar(async (cliente, recibida) => {
      atendidos.push(cliente);
      corte.abort();
      cortada = recibida.aborted;
    });
    await m.tarea(corte.signal);
    expect(atendidos).toHaveLength(1);
    expect(cortada).toBe(true);
  });

  test("tras una ronda que falla deja en paz a ese cliente 60 s", async () => {
    const pedidos: string[] = [];
    const m = montar(async (cliente) => {
      pedidos.push(cliente);
      throw new TypeError("senuelo");
    }, ["cliente-0"]);
    const vistazo = async () => {
      await m.tarea(senal());
      await asentar();
    };
    await vistazo();
    m.avanzar(59_999);
    await vistazo();
    expect(pedidos).toHaveLength(1);
    expect(m.lineas).toHaveLength(1);
    m.avanzar(1);
    await vistazo();
    expect(pedidos).toHaveLength(2);
  });

  test("cada ronda tiene 60 s: agotados, no sigue tomando y el cupo queda libre, sin que el agente se apague", async () => {
    const presupuestos: AbortController[] = [];
    const espia = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      presupuestos.push(new AbortController());
      return presupuestos.at(-1)!.signal;
    });
    const filas: number[] = [];
    let rondas = 0;
    const agente = new AbortController();
    // Como la cola de retiros: mira la señal entre filas.
    const m = montar(async (_, recibida) => {
      rondas += 1;
      for (let fila = 0; fila < 10 && !recibida.aborted; fila += 1) {
        filas.push(fila);
        presupuestos.at(-1)!.abort();
        await Promise.resolve();
      }
    }, ["cliente-0"]);
    try {
      await m.tarea(agente.signal);
      await asentar();
      await m.tarea(agente.signal);
      await asentar();
      expect(espia).toHaveBeenCalledWith(60_000);
    } finally {
      espia.mockRestore();
    }
    expect(filas).toEqual([0, 0]);
    expect(rondas).toBe(2);
    expect(agente.signal.aborted).toBe(false);
  });
});
