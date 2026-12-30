/** La envoltura, con una transacción falsa. Contra la base real la prueba tests/integracion/aislamiento.test.ts. */
import { describe, expect, test, vi } from "vitest";
import { conCliente, ESPERA_MAXIMA_MS, PLAZO_TRANSACCION_MS } from "@/db/con-cliente";

const CLIENTE = [8, 4, 4, 4, 12].map((largo) => "c".repeat(largo)).join("-");

function baseFalsa() {
  const pasos: string[] = [];
  const tx = {
    $executeRaw: vi.fn(async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      pasos.push(`${partes.join("?")} <- ${valores.join(",")}`);
      return 1;
    }),
  };
  const $transaction = vi.fn(async (fn: (t: typeof tx) => Promise<unknown>, _opciones?: unknown) => fn(tx));
  return { pasos, tx, db: { $transaction } as never, $transaction };
}

describe("conCliente", () => {
  test("fija el cliente con is_local=true antes de correr la función y devuelve su resultado", async () => {
    const { pasos, tx, db, $transaction } = baseFalsa();

    const resultado = await conCliente(
      CLIENTE,
      async (recibida) => {
        pasos.push("función");
        expect(recibida).toBe(tx);
        return "listo";
      },
      db,
    );

    expect(resultado).toBe("listo");
    expect(pasos).toEqual([`SELECT set_config('app.cliente_id', ?::text, true) <- ${CLIENTE}`, "función"]);
    expect($transaction).toHaveBeenCalledWith(expect.any(Function), {
      maxWait: ESPERA_MAXIMA_MS,
      timeout: PLAZO_TRANSACCION_MS,
    });
  });

  test.each([
    ["vacío", ""],
    ["que no es uuid", "no-es-un-uuid"],
    ["con SQL", "'; DROP TABLE cliente; --"],
    ["con un uuid seguido de un espacio", `${CLIENTE} `],
    ["nulo", null as unknown as string],
    ["indefinido", undefined as unknown as string],
    ["que es un arreglo con un uuid", [CLIENTE] as unknown as string],
  ])("rechaza un id de cliente %s sin abrir la transacción", async (_caso, valor) => {
    const { db, $transaction } = baseFalsa();
    const fn = vi.fn();

    await expect(conCliente(valor, fn, db)).rejects.toThrow(/uuid/);

    expect($transaction).not.toHaveBeenCalled();
    expect(fn).not.toHaveBeenCalled();
  });

  test("el error de la función sale tal cual (y con él se deshace la transacción)", async () => {
    const { db } = baseFalsa();
    const fallo = new Error("fallo inventado");

    await expect(conCliente(CLIENTE, async () => Promise.reject(fallo), db)).rejects.toBe(fallo);
  });
});
