/**
 * `cuenta:purgar` con una base simulada: cada tanda es una transacción y solo lo confirmado cuenta. El turno de cuentas
 * (plazo, candado y operador) se prueba con los demás comandos; aquí se sustituye.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";
import { enTurnoDeCuentas } from "@/comandos/cuenta/operador";
import { purgarCuentas, TOPE_DE_TANDAS } from "@/comandos/cuenta/purgar";
import { ErrorComando } from "@/comandos/errores";
import type { Transaccion } from "@/db/con-cliente";

vi.mock("@/comandos/cuenta/operador", () => ({ enTurnoDeCuentas: vi.fn() }));

const ACTOR = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const DATOS = { operador: "operadora@ejemplo.example" };
const turno = vi.mocked(enTurnoDeCuentas);

beforeEach(() => {
  turno.mockReset();
  turno.mockImplementation((_tx, _operador, trabajo) => trabajo(ACTOR));
});

type Linea = { sql: string; valores: unknown[] };
type Fallos = { alPurgar?: number; alAuditar?: number; alConfirmar?: number; error?: Error };

/** `respuestas` da lo que devuelve la función en cada tanda (desde 1). */
function baseSimulada(respuestas: (tanda: number) => unknown, fallos: Fallos = {}) {
  const { error = new Error("fallo inventado") } = fallos;
  const auditoria: Linea[] = [];
  let tandas = 0;
  const texto = (partes: TemplateStringsArray) => partes.join("?").replace(/\s+/g, " ").trim();

  async function transaccion<T>(fn: (tx: Transaccion) => Promise<T>): Promise<T> {
    const tanda = ++tandas;
    const pendientes: Linea[] = [];
    const tx = {
      $queryRaw: async (partes: TemplateStringsArray) => {
        const sql = texto(partes);
        if (!sql.includes("public.vs010_cuenta_purgar()")) throw new Error(`consulta no prevista: ${sql}`);
        if (fallos.alPurgar === tanda) throw error;
        return [{ borradas: respuestas(tanda) }];
      },
      $executeRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
        if (fallos.alAuditar === tanda) throw error;
        pendientes.push({ sql: texto(partes), valores });
        return 1;
      },
    } as unknown as Transaccion;
    const resultado = await fn(tx);
    if (fallos.alConfirmar === tanda) throw error;
    auditoria.push(...pendientes);
    return resultado;
  }
  return { transaccion, auditoria, tandas: () => tandas };
}

const enOrden = (...valores: unknown[]) => (tanda: number) => valores[tanda - 1];

describe("tandas", () => {
  test("repite hasta una tanda en 0 y audita cada una que borró", async () => {
    const base = baseSimulada(enOrden(500, 1, 0));

    await expect(purgarCuentas(DATOS, base.transaccion)).resolves.toEqual({ borradas: 501, quedan: false });

    expect(base.tandas()).toBe(3);
    expect(base.auditoria).toHaveLength(2);
    for (const linea of base.auditoria) {
      expect(linea.sql).toBe("INSERT INTO auditoria_cuenta (usuario_id, actor_id, accion) VALUES (?::uuid, ?::uuid, 'PURGA')");
      expect(linea.valores).toEqual([ACTOR, ACTOR]);
    }
  });

  test("sin nada vencido: una tanda, 0 y ninguna línea", async () => {
    const base = baseSimulada(enOrden(0));

    await expect(purgarCuentas(DATOS, base.transaccion)).resolves.toEqual({ borradas: 0, quedan: false });

    expect(base.tandas()).toBe(1);
    expect(base.auditoria).toEqual([]);
  });

  test("para en el tope y avisa que quedan", async () => {
    const base = baseSimulada(() => 2);

    await expect(purgarCuentas(DATOS, base.transaccion)).resolves.toEqual({
      borradas: 2 * TOPE_DE_TANDAS,
      quedan: true,
    });

    expect(TOPE_DE_TANDAS).toBe(200);
    expect(base.tandas()).toBe(TOPE_DE_TANDAS);
  });

  test("si la última tanda permitida da 0, no quedan", async () => {
    const base = baseSimulada((tanda) => (tanda < TOPE_DE_TANDAS ? 1 : 0));

    await expect(purgarCuentas(DATOS, base.transaccion)).resolves.toEqual({
      borradas: TOPE_DE_TANDAS - 1,
      quedan: false,
    });
  });

  test("cada tanda pide el turno en su transacción, con el operador normalizado", async () => {
    const base = baseSimulada(enOrden(3, 0));

    await purgarCuentas({ operador: "  Operadora@Ejemplo.Example " }, base.transaccion);

    expect(turno.mock.calls.map(([, operador]) => operador)).toEqual([DATOS.operador, DATOS.operador]);
    expect(turno.mock.calls[0]![0]).not.toBe(turno.mock.calls[1]![0]);
  });
});

describe("fallos", () => {
  test.each<[string, Fallos]>([
    ["al pedir el turno o purgar", { alPurgar: 1 }],
    ["al auditar", { alAuditar: 1 }],
    ["al confirmar", { alConfirmar: 1 }],
  ])("en la primera tanda, %s: pasa el error original", async (_caso, fallos) => {
    const error = new ErrorComando("mensaje propio");
    const base = baseSimulada(() => 5, { ...fallos, error });

    await expect(purgarCuentas(DATOS, base.transaccion)).rejects.toBe(error);

    expect(base.auditoria).toEqual([]);
  });

  test.each<[string, Fallos]>([
    ["al purgar", { alPurgar: 3 }],
    ["al auditar", { alAuditar: 3 }],
    ["al confirmar", { alConfirmar: 3 }],
  ])("después de borrar, %s: dice cuántas quedaron borradas y conserva sus líneas", async (_caso, fallos) => {
    const base = baseSimulada(() => 500, fallos);

    const fallo = purgarCuentas(DATOS, base.transaccion);

    await expect(fallo).rejects.toBeInstanceOf(ErrorComando);
    await expect(fallo).rejects.toThrow("Se borraron 1000 filas y se detuvo. Repita el comando.");
    expect(base.auditoria).toHaveLength(2);
  });

  test.each([null, undefined, "5", -1, 1.5, Number.NaN, 5n])("no acepta %s como cuenta de filas", async (valor) => {
    const base = baseSimulada(() => valor);

    await expect(purgarCuentas(DATOS, base.transaccion)).rejects.toThrow("La base no devolvió cuántas filas borró.");

    expect(base.tandas()).toBe(1);
    expect(base.auditoria).toEqual([]);
  });
});
