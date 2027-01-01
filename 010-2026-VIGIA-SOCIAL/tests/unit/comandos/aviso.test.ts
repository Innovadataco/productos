/** `aviso:cargar`: el número nunca va en los argumentos y se lee antes de abrir la transacción. */
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { normalizarNumero } from "@/avisos/numero";
import { leerArgumentos } from "@/comandos/argumentos";
import { cargarAvisoEnTransaccion } from "@/comandos/aviso/cargar";
import { leerNumero } from "@/comandos/aviso/leer-numero";
import { AVISO_DE_CARGA, despachar } from "@/comandos/despacho";
import { nacionalDePrueba, REGLA_DE_PRUEBA } from "../../apoyo/numeros";

vi.mock("@/comandos/aviso/cargar", () => ({ cargarAvisoEnTransaccion: vi.fn() }));

const CLIENTE = "00000000-0000-4000-8000-000000000001";
const ARGS = ["aviso-cargar", "--cliente", CLIENTE, "--correo", "a@ejemplo.example", "--operador", "b@ejemplo.example"];
const N = nacionalDePrueba(12);

beforeEach(() => vi.resetAllMocks());

describe("los argumentos", () => {
  test("cliente, correo y operador", () => {
    expect(leerArgumentos(ARGS)).toEqual({
      comando: "aviso-cargar",
      datos: { clienteId: CLIENTE, correo: "a@ejemplo.example", operador: "b@ejemplo.example" },
    });
  });

  test.each([
    ["con el número como opción", [...ARGS, "--numero", N]],
    ["con el número suelto", [...ARGS, N]],
    ["sin operador", ARGS.slice(0, 5)],
  ])("%s, se rechaza sin repetirlo", (_caso, args) => {
    expect(() => leerArgumentos(args)).toThrow(/^Uso:/);
    expect(() => leerArgumentos(args)).not.toThrow(N);
  });
});

test("el número se lee antes de abrir la transacción", async () => {
  const pasos: string[] = [];
  const salida: string[] = [];
  vi.mocked(cargarAvisoEnTransaccion).mockResolvedValue({ usuarioId: "u", terminaEn: "12" });
  await despachar(leerArgumentos(ARGS), {
    env: {},
    transaccion: (async (fn: (tx: never) => unknown) => {
      pasos.push("transaccion");
      return fn(undefined as never);
    }) as never,
    llavero: () => ({ activa: "v1", claves: new Map() }),
    leerNumero: async () => {
      pasos.push("numero");
      return N;
    },
    escribir: (texto) => salida.push(texto),
    avisar: (texto) => salida.push(texto),
  });
  expect(pasos).toEqual(["numero", "transaccion"]);
  expect(salida).toEqual(['{"usuarioId":"u","terminaEn":"12"}\n', `${AVISO_DE_CARGA}\n`]);
});

function flujos(terminal: boolean) {
  const entrada = Object.assign(new PassThrough(), { isTTY: terminal });
  const salida = new PassThrough();
  const visto: string[] = [];
  salida.on("data", (parte) => visto.push(String(parte)));
  return { entrada, salida, visto };
}

describe("leer el número", () => {
  test("por la entrada estándar, sin el salto final", async () => {
    const { entrada, salida, visto } = flujos(false);
    const leido = leerNumero(entrada, salida);
    entrada.end(`${N}\n`);
    expect(await leido).toBe(N);
    expect(visto).toEqual([]);
  });

  test("varias líneas por una tubería no son un número", async () => {
    const { entrada, salida } = flujos(false);
    const leido = leerNumero(entrada, salida);
    entrada.end(`${N}\n${N}\n`);
    expect(await leido).toBe(`${N}\n${N}`);
    const texto = await leido;
    expect(() => normalizarNumero(texto, REGLA_DE_PRUEBA)).toThrow(/no es un celular/);
  });

  test("en una terminal pregunta y no muestra lo escrito", async () => {
    const { entrada, salida, visto } = flujos(true);
    const leido = leerNumero(entrada, salida);
    entrada.write(`${N}\r`);
    expect(await leido).toBe(N);
    expect(visto.join("")).toMatch(/Número/);
    expect(visto.join("")).not.toContain(N.slice(-4));
  });

  test("si se cierra sin escribir, no queda esperando", async () => {
    const { entrada, salida } = flujos(true);
    const leido = leerNumero(entrada, salida);
    entrada.end();
    expect(await leido).toBe("");
  });
});
