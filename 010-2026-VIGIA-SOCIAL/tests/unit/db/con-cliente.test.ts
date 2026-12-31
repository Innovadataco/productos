/** La envoltura, con una transacción falsa. Contra la base real la prueba tests/integracion/aislamiento.test.ts. */
import { describe, expect, test, vi } from "vitest";
import { conCliente, conClienteDeAgente, ESPERA_MAXIMA_MS, PLAZO_TRANSACCION_MS } from "@/db/con-cliente";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const USUARIO = uuidDe("f");
const FIJA_CLIENTE = `SELECT set_config('app.cliente_id', ?::text, true) <- ${CLIENTE}`;
const FIJA_USUARIO = `SELECT set_config('app.usuario_id', ?::text, true) <- ${USUARIO}`;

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
  test("fija el cliente y el usuario con is_local=true antes de correr la función y devuelve su resultado", async () => {
    const { pasos, tx, db, $transaction } = baseFalsa();

    const resultado = await conCliente(
      CLIENTE,
      USUARIO,
      async (recibida) => {
        pasos.push("función");
        expect(recibida).toBe(tx);
        return "listo";
      },
      db,
    );

    expect(resultado).toBe("listo");
    expect(pasos).toEqual([FIJA_CLIENTE, FIJA_USUARIO, "función"]);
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

    await expect(conCliente(valor, USUARIO, fn, db)).rejects.toThrow(/uuid/);

    expect($transaction).not.toHaveBeenCalled();
    expect(fn).not.toHaveBeenCalled();
  });

  test.each([
    ["vacío", ""],
    ["que no es uuid", "nadie"],
    ["indefinido", undefined as unknown as string],
  ])("rechaza un id de usuario %s sin abrir la transacción", async (_caso, usuario) => {
    const { db, $transaction } = baseFalsa();
    const fn = vi.fn();

    await expect(conCliente(CLIENTE, usuario, fn, db)).rejects.toThrow(/usuario no es un uuid/);

    expect($transaction).not.toHaveBeenCalled();
    expect(fn).not.toHaveBeenCalled();
  });

  test("el error de la función sale tal cual (y con él se deshace la transacción)", async () => {
    const { db } = baseFalsa();
    const fallo = new Error("fallo inventado");

    await expect(conCliente(CLIENTE, USUARIO, async () => Promise.reject(fallo), db)).rejects.toBe(fallo);
  });
});

describe("conClienteDeAgente", () => {
  test("fija solo el cliente: el agente no es un usuario", async () => {
    const { pasos, db } = baseFalsa();

    expect(await conClienteDeAgente(CLIENTE, async () => "listo", db)).toBe("listo");

    expect(pasos).toEqual([FIJA_CLIENTE]);
  });

  test("rechaza un id de cliente que no es uuid sin abrir la transacción", async () => {
    const { db, $transaction } = baseFalsa();

    await expect(conClienteDeAgente("no-es-un-uuid", vi.fn(), db)).rejects.toThrow(/cliente no es un uuid/);

    expect($transaction).not.toHaveBeenCalled();
  });
});
