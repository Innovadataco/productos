import { afterEach, describe, expect, test, vi } from "vitest";
import { crearCiclo } from "@/agente/ciclo";
import { relojReal } from "@/agente/reloj";
import { ErrorMostrable } from "@/errores";
import { crearRegistro } from "@/registro/log";
import { asentar, crearRelojSimulado } from "./apoyo/reloj-simulado";

const MINUTO = 60_000;
const SENUELO = "postgresql://nadie:clave-inventada@ejemplo.invalid/x";

function montar(tarea: (senal: AbortSignal, vuelta: number) => Promise<void> | void = () => {}) {
  const simulado = crearRelojSimulado();
  const inicio = simulado.reloj.ahora().getTime();
  const lineas: Array<Record<string, unknown>> = [];
  const registro = crearRegistro({ nivel: "info", escribir: (linea) => lineas.push(JSON.parse(linea)) });
  const arranques: number[] = [];
  const ciclo = crearCiclo({
    nombre: "borrar",
    cadaMs: MINUTO,
    reloj: simulado.reloj,
    registro,
    tarea: async (senal) => {
      arranques.push(simulado.reloj.ahora().getTime() - inicio);
      await tarea(senal, arranques.length);
    },
  });
  const control = new AbortController();
  const correr = () => ciclo.correr(control.signal);
  return { ...simulado, ciclo, control, lineas, arranques, correr };
}

/** Una tarea que la prueba termina a mano. */
function aMano() {
  const soltar: Array<() => void> = [];
  return { tarea: () => new Promise<void>((resolver) => soltar.push(resolver)), soltar: () => soltar.shift()?.() };
}

describe("crearCiclo", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test("corre enseguida y luego cada cadaMs", async () => {
    const m = montar();
    void m.correr();
    await m.avanzar(2 * MINUTO);
    expect(m.arranques).toEqual([0, MINUTO, 2 * MINUTO]);
  });

  test("cuenta desde el inicio de la vuelta: lo que tardó se descuenta", async () => {
    const m = montar(async (senal) => m.reloj.esperar(40_000, senal));
    void m.correr();
    await m.avanzar(2 * MINUTO);
    expect(m.arranques).toEqual([0, MINUTO, 2 * MINUTO]);
  });

  test("si tardó más que cadaMs, sigue de inmediato y sin solaparse", async () => {
    let dentro = 0;
    let maximo = 0;
    const m = montar(async (senal) => {
      maximo = Math.max(maximo, (dentro += 1));
      await m.reloj.esperar(90_000, senal);
      dentro -= 1;
    });
    void m.correr();
    await m.avanzar(180_000);
    expect(m.arranques).toEqual([0, 90_000, 180_000]);
    expect(maximo).toBe(1);
  });

  test("si el reloj salta atrás, no espera más de cadaMs", async () => {
    const m = montar((_senal, vuelta) => {
      if (vuelta === 1) m.saltar(-60 * MINUTO);
    });
    void m.correr();
    await m.avanzar(MINUTO);
    expect(m.arranques).toHaveLength(2);
  });

  test("si la tarea lanza, lo registra sin el mensaje ajeno y sigue a su ritmo", async () => {
    const m = montar(() => {
      throw new TypeError(SENUELO);
    });
    void m.correr();
    await m.avanzar(MINUTO);
    expect(m.arranques).toEqual([0, MINUTO]);
    expect(m.lineas).toHaveLength(2);
    expect(m.lineas[0]).toMatchObject({ nivel: "error", ciclo: "borrar", error: "error no previsto (TypeError)" });
    expect(JSON.stringify(m.lineas)).not.toContain("clave-inventada");
  });

  test("de un error propio sí escribe el mensaje", async () => {
    const m = montar(() => Promise.reject(new ErrorMostrable("sin datos inventados")));
    void m.correr();
    await asentar();
    expect(m.lineas[0]).toMatchObject({ error: "sin datos inventados" });
  });

  test("si el propio registro lanza, avisa por stderr y el ciclo no muere", async () => {
    const simulado = crearRelojSimulado();
    const avisos = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    let vueltas = 0;
    const ciclo = crearCiclo({
      nombre: "leer",
      cadaMs: MINUTO,
      reloj: simulado.reloj,
      registro: crearRegistro({
        nivel: "info",
        escribir: () => {
          throw new Error(SENUELO);
        },
      }),
      tarea: async () => {
        vueltas += 1;
        throw new Error(SENUELO);
      },
    });
    void ciclo.correr(new AbortController().signal);
    await simulado.avanzar(MINUTO);
    expect(vueltas).toBe(2);
    expect(avisos).toHaveBeenCalled();
    expect(String(avisos.mock.calls)).not.toContain("clave-inventada");
  });

  test("despertar corta la espera y la cadencia se cuenta desde la nueva vuelta", async () => {
    const m = montar();
    void m.correr();
    await m.avanzar(10_000);
    m.ciclo.despertar();
    await m.avanzar(0);
    expect(m.arranques).toEqual([0, 10_000]);
    await m.avanzar(MINUTO);
    expect(m.arranques).toEqual([0, 10_000, 10_000 + MINUTO]);
  });

  test("varios despertar durante la tarea valen por una sola vuelta, al acabar", async () => {
    const mano = aMano();
    const m = montar(mano.tarea);
    void m.correr();
    m.ciclo.despertar();
    m.ciclo.despertar();
    m.ciclo.despertar();
    await m.avanzar(0);
    expect(m.arranques).toHaveLength(1);
    mano.soltar();
    await m.avanzar(0);
    expect(m.arranques).toHaveLength(2);
    mano.soltar();
    await m.avanzar(0);
    expect(m.arranques).toHaveLength(2);
  });

  test("un despertar anterior a correr no añade una vuelta", async () => {
    const m = montar();
    m.ciclo.despertar();
    void m.correr();
    await m.avanzar(0);
    expect(m.arranques).toHaveLength(1);
  });

  test("al abortar durante la espera resuelve y no deja esperas", async () => {
    const m = montar();
    const fin = m.correr();
    await asentar();
    expect(m.pendientes()).toBe(1);
    m.control.abort();
    await expect(fin).resolves.toBeUndefined();
    expect(m.pendientes()).toBe(0);
    expect(m.arranques).toHaveLength(1);
  });

  test("al abortar durante la tarea espera a que acabe y no empieza otra, aunque la despierten", async () => {
    const mano = aMano();
    const m = montar(mano.tarea);
    let acabado = false;
    void m.correr().then(() => (acabado = true));
    await asentar();
    m.ciclo.despertar();
    m.control.abort();
    await m.avanzar(MINUTO);
    expect(acabado).toBe(false);
    mano.soltar();
    await asentar();
    expect(acabado).toBe(true);
    expect(m.arranques).toHaveLength(1);
    expect(m.pendientes()).toBe(0);
  });

  test("con la señal ya abortada no corre ninguna vuelta", async () => {
    const m = montar();
    m.control.abort();
    await expect(m.correr()).resolves.toBeUndefined();
    expect(m.arranques).toEqual([]);
  });

  test("la tarea recibe la señal del ciclo", async () => {
    let recibida: AbortSignal | undefined;
    const m = montar((senal) => void (recibida = senal));
    void m.correr();
    await asentar();
    expect(recibida).toBe(m.control.signal);
  });

  test("con el reloj real no deja temporizadores vivos", async () => {
    vi.useFakeTimers();
    let vueltas = 0;
    const ciclo = crearCiclo({
      nombre: "borrar",
      cadaMs: MINUTO,
      reloj: relojReal,
      registro: crearRegistro({ nivel: "info", escribir: () => {} }),
      tarea: async () => void (vueltas += 1),
    });
    const control = new AbortController();
    const fin = ciclo.correr(control.signal);
    await vi.advanceTimersByTimeAsync(MINUTO);
    ciclo.despertar();
    await vi.advanceTimersByTimeAsync(0);
    expect(vueltas).toBe(3);
    control.abort();
    await fin;
    expect(vi.getTimerCount()).toBe(0);
  });
});
