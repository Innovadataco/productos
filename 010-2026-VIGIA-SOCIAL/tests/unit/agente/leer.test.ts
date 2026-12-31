/** R25 · a quién le toca leer, con qué plazo y qué pasa cuando uno falla. */
import { describe, expect, test } from "vitest";
import { crearCiclo } from "@/agente/ciclo";
import { crearTareaLeer, FalloAntesDeLeer, type Cadencia } from "@/agente/leer";
import { ErrorMostrable } from "@/errores";
import type { ResultadoCliente } from "@/lectura/leer-cliente";
import { crearRegistro } from "@/registro/log";
import { asentar, crearRelojSimulado } from "./apoyo/reloj-simulado";

const MIN = 60_000;
const BORRADO = { menciones: 0, terceros: 0, huellas: 0, quedan: false };
const con = (resultado: "ocupado" | "sin_permiso"): ResultadoCliente => ({ resultado, borrado: BORRADO });
const SIN_PERMISO = con("sin_permiso");

interface Opciones {
  readonly clientes?: readonly string[];
  readonly cadencia?: (cliente: string) => Cadencia;
  readonly leer?: (cliente: string, senal: AbortSignal) => Promise<ResultadoCliente>;
}

function montar({ clientes = ["a"], cadencia = () => ({ intervaloMs: 5 * MIN, ultimaEn: null }), leer }: Opciones = {}) {
  const simulado = crearRelojSimulado();
  const inicio = simulado.reloj.ahora().getTime();
  const lineas: Array<Record<string, unknown>> = [];
  const lecturas: Array<[string, number]> = [];
  const despues: string[] = [];
  const registro = crearRegistro({ nivel: "info", escribir: (linea) => lineas.push(JSON.parse(linea)) });
  const tarea = crearTareaLeer({
    clientes: async () => clientes,
    cadencia: async (cliente) => cadencia(cliente),
    leer: async (cliente, senal) => {
      lecturas.push([cliente, (simulado.reloj.ahora().getTime() - inicio) / MIN]);
      return leer ? leer(cliente, senal) : SIN_PERMISO;
    },
    trasLeer: async (cliente) => void despues.push(cliente),
    reloj: simulado.reloj,
    registro,
  });
  const corte = new AbortController();
  /** Lanza lo que toque, sin esperar a que acabe. */
  const vistazo = () => tarea(corte.signal);
  /** Un vistazo y sus lecturas hasta el final. */
  const vuelta = async () => {
    await vistazo();
    await tarea.reposo();
  };
  /** Una vuelta por minuto, como si el ciclo despertara cada tanto. */
  const correrMinutos = async (n: number) => {
    for (let i = 0; i <= n; i += 1) {
      await vuelta();
      simulado.saltar(MIN);
    }
  };
  const minutosDe = (cliente: string) => lecturas.filter(([c]) => c === cliente).map(([, t]) => t);
  return { ...simulado, inicio, tarea, registro, vistazo, vuelta, correrMinutos, corte, lineas, lecturas, despues, minutosDe };
}

describe("a quién le toca", () => {
  test("cada cliente va a su propio intervalo", async () => {
    const m = montar({
      clientes: ["a", "b"],
      cadencia: (c) => ({ intervaloMs: (c === "a" ? 5 : 10) * MIN, ultimaEn: null }),
    });
    await m.correrMinutos(10);
    expect(m.lecturas.filter(([c]) => c === "a").map(([, t]) => t)).toEqual([0, 5, 10]);
    expect(m.lecturas.filter(([c]) => c === "b").map(([, t]) => t)).toEqual([0, 10]);
  });

  test("al volver a arrancar espera lo que falte desde la última lectura guardada: no paga otra", async () => {
    const m = montar({ cadencia: () => ({ intervaloMs: 5 * MIN, ultimaEn: new Date(m.inicio - 2 * MIN) }) });
    await m.correrMinutos(4);
    expect(m.lecturas).toEqual([["a", 3]]);
  });

  test("con una última lectura en el futuro lee una vez y sigue a su ritmo", async () => {
    const m = montar({ cadencia: () => ({ intervaloMs: 5 * MIN, ultimaEn: new Date(m.inicio + 900 * MIN) }) });
    await m.correrMinutos(6);
    expect(m.lecturas.map(([, t]) => t)).toEqual([0, 5]);
  });

  test("si el reloj del equipo se atrasa no deja de leer", async () => {
    const m = montar();
    await m.vuelta();
    m.saltar(-600 * MIN);
    await m.vuelta();
    await m.vuelta();
    expect(m.lecturas).toHaveLength(2);
  });

  test("un cambio del intervalo rige desde la vuelta siguiente", async () => {
    let intervalo = 60;
    const m = montar({ cadencia: () => ({ intervaloMs: intervalo * MIN, ultimaEn: null }) });
    await m.correrMinutos(5);
    intervalo = 5;
    await m.vuelta();
    expect(m.lecturas).toHaveLength(2);
  });

  test("si otro proceso tenía el turno, vuelve a probar al minuto y no a los cinco", async () => {
    let veces = 0;
    const m = montar({ leer: async () => con(++veces === 1 ? "ocupado" : "sin_permiso") });
    await m.correrMinutos(3);
    expect(m.lecturas.map(([, t]) => t)).toEqual([0, 1]);
  });
});

describe("cuando algo sale mal", () => {
  test("a los 4 minutos se cancela esa lectura, sin tocar la señal de los demás", async () => {
    const senales: AbortSignal[] = [];
    const m = montar({
      leer: (_c, senal) => {
        senales.push(senal);
        return new Promise((resolver) => senal.addEventListener("abort", () => resolver(SIN_PERMISO)));
      },
    });
    const vuelta = m.vuelta();
    await m.avanzar(4 * MIN - 1);
    expect(senales[0]!.aborted).toBe(false);
    await m.avanzar(1);
    await vuelta;
    expect([senales[0]!.aborted, m.corte.signal.aborted]).toEqual([true, false]);
    expect(m.pendientes()).toBe(0);
  });

  test("al apagarse la lectura recibe la señal enseguida", async () => {
    const m = montar({
      leer: (_c, senal) => new Promise((resolver) => senal.addEventListener("abort", () => resolver(SIN_PERMISO))),
    });
    const vuelta = m.vuelta();
    await asentar();
    m.corte.abort();
    await vuelta;
    expect(m.pendientes()).toBe(0);
  });

  test("uno que lanza no detiene al otro, se encola lo que alcanzó a guardar y se anota sin su mensaje", async () => {
    const m = montar({
      clientes: ["a", "b"],
      leer: async (c) => {
        if (c === "a") throw new Error("texto ajeno");
        return SIN_PERMISO;
      },
    });
    await m.correrMinutos(1);
    expect(m.lecturas.map(([c]) => c).sort()).toEqual(["a", "b"]);
    expect([...m.despues].sort()).toEqual(["a", "b"]);
    expect(m.lineas).toContainEqual(expect.objectContaining({ nivel: "error", msg: "falló la lectura", cliente: "a" }));
    expect(JSON.stringify(m.lineas)).not.toContain("texto ajeno");
  });

  test("si no se sabe la cadencia se prueba al minuto: ni lee ni llena el registro", async () => {
    const m = montar({
      cadencia: () => {
        throw new Error("parámetro dañado");
      },
    });
    for (let i = 0; i < 12; i += 1) {
      await m.vuelta();
      m.saltar(5_000);
    }
    expect(m.lecturas).toEqual([]);
    expect(m.lineas).toHaveLength(1);
  });

  test("lee a cuatro clientes a la vez, no a cinco", async () => {
    let dentro = 0;
    let maximo = 0;
    const m = montar({
      clientes: ["a", "b", "c", "d", "e", "f"],
      leer: async () => {
        maximo = Math.max(maximo, ++dentro);
        await asentar();
        await asentar();
        dentro -= 1;
        return SIN_PERMISO;
      },
    });
    await m.vuelta();
    expect([maximo, m.lecturas.length]).toEqual([4, 4]);
    await m.vuelta();
    expect([maximo, m.lecturas.length]).toEqual([4, 6]);
  });
});

/** Una lectura que no atiende la señal y acaba solo cuando la prueba lo dice. */
function colgada() {
  const sueltas: Array<() => void> = [];
  const leer = () => new Promise<ResultadoCliente>((resolver) => sueltas.push(() => resolver(SIN_PERMISO)));
  return { leer, soltar: () => sueltas.splice(0).forEach((s) => s()) };
}

describe("un cliente colgado no frena a los demás", () => {
  test("los otros siguen a su ritmo y a él no se le lee dos veces a la vez", async () => {
    const a = colgada();
    const m = montar({ clientes: ["a", "b", "c"], leer: (c) => (c === "a" ? a.leer() : Promise.resolve(SIN_PERMISO)) });
    for (let i = 0; i <= 10; i += 1) {
      await m.vistazo();
      await m.avanzar(MIN);
    }
    expect([m.minutosDe("a"), m.minutosDe("b"), m.minutosDe("c")]).toEqual([[0], [0, 5, 10], [0, 5, 10]]);
    a.soltar();
    await m.tarea.reposo();
    // Acabada la anterior, vuelve a tocarle.
    await m.vistazo();
    expect(m.minutosDe("a")).toEqual([0, 11]);
  });

  test("vencido el plazo suelta el cupo, pero el cliente sigue en curso hasta que acabe", async () => {
    const trabado = colgada();
    const m = montar({
      clientes: ["a", "b", "c", "d", "e"],
      leer: (c) => (c === "e" ? Promise.resolve(SIN_PERMISO) : trabado.leer()),
    });
    await m.vistazo();
    expect(m.lecturas.map(([c]) => c)).toEqual(["a", "b", "c", "d"]);
    await m.avanzar(4 * MIN);
    await m.vistazo();
    await asentar();
    expect(m.minutosDe("e")).toEqual([4]);
    await m.avanzar(5 * MIN);
    await m.vistazo();
    expect(m.lecturas.filter(([c]) => c !== "e")).toHaveLength(4);
    trabado.soltar();
    await m.tarea.reposo();
    expect(m.despues.sort()).toEqual(["a", "b", "c", "d", "e", "e"]);
  });

  test("el apagado del ciclo espera la lectura en curso aunque no atienda la señal", async () => {
    const a = colgada();
    const m = montar({ leer: () => a.leer() });
    const ciclo = crearCiclo({
      nombre: "leer", cadaMs: 5_000, tarea: m.tarea, reposo: m.tarea.reposo, reloj: m.reloj, registro: m.registro,
    });
    let acabado = false;
    void ciclo.correr(m.corte.signal).then(() => (acabado = true));
    await m.avanzar(10_000);
    m.corte.abort();
    await m.avanzar(1);
    expect(acabado).toBe(false);
    a.soltar();
    await asentar();
    expect(acabado).toBe(true);
    expect(m.despues).toEqual(["a"]);
  });
});

describe("cómo se anota y cuándo se reintenta", () => {
  const rechazaAlCortar = (_c: string, senal: AbortSignal) =>
    new Promise<ResultadoCliente>((_, rechazar) => senal.addEventListener("abort", () => rechazar(new Error("cortada"))));

  test("vencer el plazo tiene su propio aviso y no es una falla de lectura", async () => {
    const m = montar({ leer: rechazaAlCortar });
    await m.vistazo();
    await m.avanzar(4 * MIN);
    await m.tarea.reposo();
    expect(m.lineas).toEqual([
      expect.objectContaining({ nivel: "warn", msg: "venció el plazo de una lectura", cliente: "a" }),
    ]);
  });

  test("lo que se corta por apagarse no se anota", async () => {
    const m = montar({ leer: rechazaAlCortar });
    await m.vistazo();
    m.corte.abort();
    await m.tarea.reposo();
    expect(m.lineas).toEqual([]);
  });

  test("un fallo al preparar, antes de llamar a X, se reintenta al minuto y se anota su causa", async () => {
    let veces = 0;
    const m = montar({
      leer: async () => {
        if (++veces === 1) throw new FalloAntesDeLeer(new ErrorMostrable("causa inventada"));
        return SIN_PERMISO;
      },
    });
    await m.correrMinutos(3);
    expect(m.lecturas.map(([, t]) => t)).toEqual([0, 1]);
    expect(m.lineas[0]).toMatchObject({ msg: "falló la lectura", motivo: "causa inventada", error: "ErrorMostrable" });
  });

  test("manda lo más reciente entre el último intento en memoria y la marca guardada", async () => {
    let marca: Date | null = null;
    const m = montar({ cadencia: () => ({ intervaloMs: 5 * MIN, ultimaEn: marca }) });
    await m.vuelta();
    marca = new Date(m.inicio + 3 * MIN);
    for (let i = 1; i <= 8; i += 1) {
      m.saltar(MIN);
      await m.vuelta();
    }
    expect(m.lecturas.map(([, t]) => t)).toEqual([0, 8]);
  });
});

test("anota cómo quedó cada lectura, sin datos de la mención", async () => {
  const m = montar();
  await m.vuelta();
  expect(m.lineas).toEqual([
    expect.objectContaining({ msg: "lectura terminada", ciclo: "leer", cliente: "a", resultado: "sin_permiso" }),
  ]);
});
