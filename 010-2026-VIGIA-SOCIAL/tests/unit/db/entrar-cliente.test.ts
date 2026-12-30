/** La entrada a un cliente, con una base falsa. Contra la base real la prueba tests/integracion/auditoria.test.ts. */
import { describe, expect, test, vi } from "vitest";
import { entrarCliente } from "@/db/entrar-cliente";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const USUARIO = uuidDe("f");

function baseFalsa() {
  const pasos: string[] = [];
  const tx = {
    $executeRaw: vi.fn(async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      pasos.push(`${partes.join("?")} <- ${valores.join(",")}`);
      return 1;
    }),
  };
  const $transaction = vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => {
    await fn(tx);
    pasos.push("COMMIT");
  });
  return { pasos, db: { $transaction } as never, $transaction };
}

describe("entrarCliente", () => {
  test("fija el usuario solo para su propia transacción, llama a la función y vuelve cuando ya está confirmada", async () => {
    const { pasos, db } = baseFalsa();
    await entrarCliente(CLIENTE, USUARIO, db);
    expect(pasos).toEqual([
      `SELECT set_config('app.usuario_id', ?::text, true) <- ${USUARIO}`,
      `SELECT public.vs010_entrar_cliente(?::uuid, ?::uuid) <- ${CLIENTE},${USUARIO}`,
      "COMMIT",
    ]);
  });

  test.each([
    ["el cliente", "no-es-uuid", USUARIO],
    ["el usuario", CLIENTE, "'; DROP TABLE auditoria; --"],
  ])("no abre la transacción si %s no es un uuid", async (_caso, cliente, usuario) => {
    const { db, $transaction } = baseFalsa();
    await expect(entrarCliente(cliente, usuario, db)).rejects.toThrow(/uuid/);
    expect($transaction).not.toHaveBeenCalled();
  });
});
