/** Leer y clasificar sin la clave comprobada: no llaman ni toman nada, y lo dicen por cliente de hora en hora. */
import { describe, expect, test } from "vitest";
import { crearTareaLeer, FalloAntesDeLeer } from "@/agente/leer";
import { ErrorClaveMaestraAusente } from "@/cifrado/errores";
import { crearRegistro } from "@/registro/log";
import { crearBanco } from "./apoyo/banco-clasificar";
import { asentar, crearRelojSimulado } from "./apoyo/reloj-simulado";

const MIN = 60_000;
const BORRADO = { menciones: 0, terceros: 0, huellas: 0, quedan: false };

describe("leer", () => {
  test("reintenta cada minuto y avisa por cliente solo de hora en hora", async () => {
    const simulado = crearRelojSimulado();
    const lineas: Array<Record<string, unknown>> = [];
    let intentos = 0;
    const tarea = crearTareaLeer({
      clientes: async () => ["a", "b"],
      cadencia: async () => ({ intervaloMs: 5 * MIN, ultimaEn: null }),
      leer: async () => {
        intentos += 1;
        throw new FalloAntesDeLeer(new ErrorClaveMaestraAusente("La clave maestra v1 no está cargada."));
      },
      trasLeer: async () => {},
      reloj: simulado.reloj,
      registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    });
    const senal = new AbortController().signal;
    const vistazo = async (ms: number) => {
      simulado.saltar(ms);
      await tarea(senal);
      await asentar();
    };
    await vistazo(0);
    for (let n = 0; n < 59; n += 1) await vistazo(MIN);
    expect(intentos).toBe(120);
    const dichas = () => lineas.filter((l) => l.msg === "falló la lectura").map((l) => l.cliente);
    expect(dichas().sort()).toEqual(["a", "b"]);
    await vistazo(MIN);
    expect(dichas()).toHaveLength(4);
    expect(lineas[0]).toMatchObject({ motivo: expect.stringContaining("comprobada") });
  });

  test("otro fallo se sigue anotando cada vez", async () => {
    const simulado = crearRelojSimulado();
    const lineas: string[] = [];
    const tarea = crearTareaLeer({
      clientes: async () => ["a"],
      cadencia: async () => ({ intervaloMs: 5 * MIN, ultimaEn: null }),
      leer: async () => ({ resultado: "ocupado", borrado: BORRADO }),
      trasLeer: async () => {
        throw new TypeError("otra cosa");
      },
      reloj: simulado.reloj,
      registro: crearRegistro({ nivel: "error", escribir: (l) => lineas.push(l) }),
    });
    for (let n = 0; n < 2; n += 1) {
      simulado.saltar(MIN);
      await tarea(new AbortController().signal);
      await tarea.reposo();
    }
    expect(lineas).toHaveLength(2);
  });
});

describe("clasificar", () => {
  test("no toma menciones, y avisa por cliente solo de hora en hora", async () => {
    const banco = crearBanco({
      clientes: ["cliente-a"],
      preparaConError: () => new ErrorClaveMaestraAusente("La clave maestra v1 no está cargada."),
      hayClave: () => false,
    });
    for (let n = 0; n < 60; n += 1) await banco.vuelta();
    expect(banco.peticiones).toEqual([]);
    const dichas = () => banco.lineas.filter((l) => l.includes("falló un cliente al clasificar"));
    expect(dichas().length).toBeGreaterThanOrEqual(1);
    expect(dichas().length).toBeLessThanOrEqual(2);
  });

  test("si la clave se comprueba a mitad de la ronda, esa ronda no toma nada y la siguiente sí", async () => {
    let miradas = 0;
    // Sin clave al empezar la ronda; preparar al cliente ya funciona, como si acabara de comprobarse.
    const banco = crearBanco({ hayClave: () => ++miradas > 1 });
    banco.sembrar("una mención inventada");
    await banco.vuelta();
    expect(miradas).toBe(1);
    expect(banco.peticiones).toEqual([]);
    await banco.vuelta();
    expect(banco.peticiones.length).toBeGreaterThan(0);
  });
});
