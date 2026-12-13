// D-038 A1 · el único escritor solo acepta la fila que salió de `armarFila`: una instancia de la clase privada de fila.ts (campo privado `#marca`).
// TypeScript quita los miembros `#` del tipo de un spread, y en ejecución `#marca in x` es falso para un spread, un literal o un structuredClone.
// D-038 ALTO-1 · `insertarSimulacion(db, …)` no compila (la tx lleva una marca de tipo) y en ejecución se rechaza si el cliente trae `$transaction` (el tx de Prisma no la tiene).
// Cada `@ts-expect-error` va con su aserción en ejecución. Datos inventados.
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { insertarSimulacion } from "@/operar/guardadas/guardar";
import { armarFila, ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import type { TxGuardado } from "@/operar/guardadas/transaccion";
import type { FilaSimulacion } from "@/operar/guardadas/tipos";
import { partesFicticias } from "./apoyo/fila.ficticio";

const CREADA = new Date("2027-03-17T20:26:00.000Z");
function txFalso() {
  const create = vi.fn().mockResolvedValue({ numero: 7n, creadaEn: CREADA });
  return { create, tx: { simulacionGuardada: { create } } as unknown as TxGuardado };
}

/** Rechazo esperado: ErrorFilaSimulacion, código FORMA, campo «fila», y la base sin tocar. */
async function seRechaza(promesa: Promise<unknown>, create: ReturnType<typeof vi.fn>): Promise<void> {
  const error = await promesa.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ErrorFilaSimulacion);
  expect((error as ErrorFilaSimulacion).code).toBe("FORMA");
  expect((error as ErrorFilaSimulacion).campo).toBe("fila");
  expect(create).not.toHaveBeenCalled();
}

describe("insertarSimulacion · solo la fila de armarFila", () => {
  it("el spread con otro resultado ({ ...fila, resultado }) no compila y se rechaza sin tocar la base", async () => {
    const { create, tx } = txFalso();
    const otro = partesFicticias().resultado;
    const mezclada = { ...armarFila(partesFicticias()), resultado: otro };
    // @ts-expect-error el spread pierde el miembro privado #marca: ya no es FilaValidada
    await seRechaza(insertarSimulacion(tx, mezclada, "u-dueno"), create);
  });

  it("{ ...fila } sin cambios tampoco compila y se rechaza", async () => {
    const { create, tx } = txFalso();
    const copia = { ...armarFila(partesFicticias()) };
    // @ts-expect-error la copia con spread no es FilaValidada
    await seRechaza(insertarSimulacion(tx, copia, "u-dueno"), create);
  });

  it("un objeto literal con la misma forma, propiedad por propiedad, no compila y se rechaza", async () => {
    const { create, tx } = txFalso();
    const f = armarFila(partesFicticias());
    const literal = {
      instrumentoId: f.instrumentoId, nemotecnico: f.nemotecnico, lado: f.lado, cantidad: f.cantidad, precioLimite: f.precioLimite, comisionista: f.comisionista,
      saldo: f.saldo, fuentePrecio: f.fuentePrecio, precioUsado: f.precioUsado, semilla: f.semilla, trayectorias: f.trayectorias, huella: f.huella, formato: f.formato,
      entradas: f.entradas, precio: f.precio, versiones: f.versiones, resultado: f.resultado,
    };
    // @ts-expect-error un literal con la misma forma no es FilaValidada
    await seRechaza(insertarSimulacion(tx, literal, "u-dueno"), create);
  });

  it("un valor tipado como FilaSimulacion (la forma pública) no compila y se rechaza", async () => {
    const { create, tx } = txFalso();
    const comoForma: FilaSimulacion = armarFila(partesFicticias());
    const copia: FilaSimulacion = { ...comoForma };
    // @ts-expect-error FilaSimulacion no es FilaValidada
    await seRechaza(insertarSimulacion(tx, copia, "u-dueno"), create);
  });

  it("structuredClone(fila): TypeScript lo tipa como T y COMPILA (el tipo no lo ve); solo la ejecución lo rechaza", async () => {
    const { create, tx } = txFalso();
    const clon = structuredClone(armarFila(partesFicticias()));
    await seRechaza(insertarSimulacion(tx, clon, "u-dueno"), create);
  });

  it("Object.assign({}, fila, { resultado }): TypeScript lo tipa como intersección con la clase y COMPILA; solo la ejecución lo rechaza", async () => {
    const { create, tx } = txFalso();
    const mezclada = Object.assign({}, armarFila(partesFicticias()), { resultado: partesFicticias().resultado });
    await seRechaza(insertarSimulacion(tx, mezclada, "u-dueno"), create);
  });

  it("Object.create(fila): hereda las propiedades y COMPILA; solo la ejecución lo rechaza (el prototipo no basta para `#marca in x`)", async () => {
    const { create, tx } = txFalso();
    const heredada = Object.create(armarFila(partesFicticias())) as ReturnType<typeof armarFila>;
    await seRechaza(insertarSimulacion(tx, heredada, "u-dueno"), create);
  });

  it("una fila hecha a mano ({}) se rechaza igual", async () => {
    const { create, tx } = txFalso();
    await seRechaza(insertarSimulacion(tx, {} as never, "u-dueno"), create);
  });

  it("control positivo: la instancia de armarFila pasa y create se llama una vez con los datos de la fila y el usuario", async () => {
    const { create, tx } = txFalso();
    const fila = armarFila(partesFicticias());
    const r = await insertarSimulacion(tx, fila, "u-dueno");
    expect(r).toEqual({ numero: 7n, creadaEn: CREADA });
    expect(create).toHaveBeenCalledTimes(1);
    const arg = create.mock.calls[0]![0] as { data: Record<string, unknown>; select: unknown };
    expect(arg.data).toMatchObject({ usuarioId: "u-dueno", instrumentoId: fila.instrumentoId, nemotecnico: fila.nemotecnico, cantidad: fila.cantidad, huella: fila.huella, formato: fila.formato });
    expect(arg.select).toEqual({ numero: true, creadaEn: true });
  });

  it("la fila de armarFila está congelada (primer nivel)", () => {
    const fila = armarFila(partesFicticias());
    expect(Object.isFrozen(fila)).toBe(true);
    expect(() => {
      (fila as { huella: string }).huella = "otra";
    }).toThrow(TypeError);
  });

  it("no se fabrica una fila con el constructor de la instancia: sin la llave del módulo lanza", () => {
    const fila = armarFila(partesFicticias());
    const Constructor = fila.constructor as new (llave: symbol, datos: FilaSimulacion) => unknown;
    let error: unknown = null;
    try {
      new Constructor(Symbol("x"), { ...fila });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorFilaSimulacion);
    expect((error as ErrorFilaSimulacion).code).toBe("FORMA");
    expect((error as ErrorFilaSimulacion).campo).toBe("fila");
  });
});

describe("insertarSimulacion · solo la transacción de enFotoYGuardar (D-038 ALTO-1)", () => {
  /** Un `db` falso: un cliente completo trae `$transaction` (el cliente de transacción interactiva de Prisma, no). */
  function dbFalso() {
    const create = vi.fn().mockResolvedValue({ numero: 7n, creadaEn: CREADA });
    const db = { simulacionGuardada: { create }, $transaction: vi.fn() } as unknown as PrismaClient;
    return { create, db };
  }

  it("insertarSimulacion(db, …) no compila y se rechaza en ejecución sin tocar la base", async () => {
    const { create, db } = dbFalso();
    const fila = armarFila(partesFicticias());
    // @ts-expect-error el cliente completo no es TxGuardado: solo la tx que entrega enFotoYGuardar
    const error = await insertarSimulacion(db, fila, "u-dueno").then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(TypeError);
    expect((error as TypeError).message).toBe("insertarSimulacion solo escribe con la transacción de enFotoYGuardar, nunca con un cliente de base.");
    expect(create).not.toHaveBeenCalled();
  });

  it("la guarda va ANTES del chequeo de la fila: un db con una fila inválida también se rechaza como cliente", async () => {
    const { create, db } = dbFalso();
    // El orden de las guardas: gana la del cliente (TypeError) sobre la de la fila (FORMA). El `@ts-expect-error` cubre solo `db`: `{} as never` no da error de tipo.
    // @ts-expect-error db no es TxGuardado
    await expect(insertarSimulacion(db, {} as never, "u-dueno")).rejects.toBeInstanceOf(TypeError);
    expect(create).not.toHaveBeenCalled();
  });

  it("control positivo: el tx falso SIN $transaction (como el de Prisma) pasa", async () => {
    const { create, tx } = txFalso();
    expect("$transaction" in tx).toBe(false);
    await insertarSimulacion(tx, armarFila(partesFicticias()), "u-dueno");
    expect(create).toHaveBeenCalledTimes(1);
  });
});
