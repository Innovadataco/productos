/** Lo que cada rol puede y NO puede sobre lo leído, con las políticas reales y el reloj de la base. */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { contarLectura, LECTURAS_DE_CIFRAS, sembrarLectura } from "./apoyo/lectura";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

let arranque: PrismaClient;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  await sembrarClientes(arranque);
  await sembrarLectura(arranque, CLIENTE_A, { propias: 2, menciones: 2 });
  await sembrarLectura(arranque, CLIENTE_B, { propias: 1, menciones: 0 });
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await arranque?.$disconnect();
});

const como = <T>(rol: "vs010_agente" | "vs010_app", fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
  sinDejarRastro(arranque, [], async (tx) => {
    await pasarARol(tx, rol, { cliente: CLIENTE_A, usuario: rol === "vs010_app" ? USUARIO : "" });
    return fn(tx);
  });

const contar = async (tx: Prisma.TransactionClient, desde: string): Promise<number> => {
  const [fila] = await tx.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM ${desde}`);
  return fila!.n;
};

describe("el agente", () => {
  test.each([
    ["cambiar un vencimiento", "UPDATE publicacion SET vence_en = now()"],
    ["cambiar una huella", "UPDATE publicacion_huella SET vence_en = now()"],
    ["escribir la hora de lectura", "INSERT INTO publicacion (leida_en) VALUES (now())"],
    ["borrar cifras", "DELETE FROM publicacion_cifras"],
    ["borrar seguidores", "DELETE FROM cuenta_seguidores"],
    ["borrar su turno", "DELETE FROM lectura_cliente"],
    ["borrar todo lo leído", `SELECT vs010_borrar_lo_leido('${CLIENTE_A}')`],
  ])("no puede %s", async (_caso, sentencia) => {
    const r = await como("vs010_agente", (tx) => intentar(tx, sentencia));
    expect(r.error).toMatch(/permission denied/);
  });

  test("borra solo menciones vencidas: ni propias, ni vigentes, ni lo de otro cliente", async () => {
    const r = await como("vs010_agente", async (tx) => [
      await intentar(tx, "DELETE FROM publicacion"),
      await intentar(tx, "DELETE FROM publicacion_tercero"),
      await intentar(tx, "DELETE FROM publicacion_huella"),
    ]);
    expect(r.map((x) => x.filas)).toEqual([1, 0, 1]);
  });

  test("el permiso de bloqueo no le deja cambiar nada", async () => {
    const r = await como("vs010_agente", (tx) => intentar(tx, "UPDATE publicacion SET cliente_id = cliente_id"));
    expect(r.error).toMatch(/row-level security/);
  });

  test("no ve ni puede escribir lo de otro cliente", async () => {
    const [vistas, ajena] = await como("vs010_agente", async (tx) => [
      await contar(tx, "publicacion"),
      await intentar(tx, `INSERT INTO cuenta_seguidores VALUES ('${CLIENTE_B}', '2030-01-01', 1, now())`),
    ]);
    expect(vistas).toBe(4);
    expect((ajena as { error: string }).error).toMatch(/row-level security/);
  });
});

describe("la web", () => {
  test.each([
    ["el cursor", "SELECT cursor FROM lectura_fuente"],
    ["el turno", "SELECT turno_id FROM lectura_cliente"],
    ["los ids de terceros", "SELECT * FROM publicacion_tercero"],
    ["las huellas", "SELECT * FROM publicacion_huella"],
  ])("no lee %s", async (_caso, sentencia) => {
    const r = await como("vs010_app", (tx) => intentar(tx, sentencia));
    expect(r.error).toMatch(/permission denied/);
  });

  test.each([
    ["insertar publicaciones", "INSERT INTO publicacion (x_id) VALUES ('1')"],
    ["borrarlas", "DELETE FROM publicacion"],
    ["olvidar por id", "SELECT vs010_olvidar_publicacion('1', decode(repeat('00', 32), 'hex'), 'solicitud')"],
  ])("no puede %s", async (_caso, sentencia) => {
    const r = await como("vs010_app", (tx) => intentar(tx, sentencia));
    expect(r.error).toMatch(/permission denied/);
  });

  test("lo vencido deja de verse aunque nadie lo haya borrado, con sus cifras", async () => {
    const vistas = await como("vs010_app", async (tx) => [
      await contar(tx, "publicacion"),
      await contar(tx, "publicacion_cifras"),
    ]);
    expect(vistas).toEqual([3, 3 * LECTURAS_DE_CIFRAS]);
  });
});

describe("borrar por id", () => {
  const olvidar = (xId: string, motivo = "eliminada_en_x") =>
    `SELECT vs010_olvidar_publicacion('${xId}', sha256('${xId}'::bytea), '${motivo}')`;

  test("borra la publicación con sus cifras y terceros y deja la huella, exista o no", async () => {
    const despues = await como("vs010_agente", async (tx) => {
      await tx.$executeRawUnsafe(olvidar("1"));
      await tx.$executeRawUnsafe(olvidar("777"));
      return [await contar(tx, "publicacion"), await contar(tx, "publicacion_huella")];
    });
    expect(despues).toEqual([3, 4]);
  });

  test("un motivo que no es de borrado se rechaza", async () => {
    const r = await como("vs010_agente", (tx) => intentar(tx, olvidar("1", "leida")));
    expect(r.error).toMatch(/motivo/);
  });

  test("lo del otro cliente sigue entero", async () => {
    expect((await contarLectura(arranque, CLIENTE_B)).publicacion).toBe(1);
  });
});
