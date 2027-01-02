/** Lo que cada rol puede y NO puede sobre lo leído, con las políticas reales y el reloj de la base. */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { contarLectura, LECTURAS_DE_CIFRAS, sembrarLectura } from "./apoyo/lectura";
import { vaciarBase } from "./apoyo/limpieza";
import { DEVOLVER_OLVIDAR } from "./apoyo/olvidar";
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
    ["olvidar por id", "SELECT vs010_olvidar_publicacion('1', sha256('1'::bytea), 'solicitud')"],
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

describe("el permiso de bloqueo, con la conexión real del agente", () => {
  let agente: PrismaClient;
  /** El bloqueo solo alcanza lo vencido: sin un tercero vencido esa tabla no probaría nada. */
  const vencerTerceros = (dias: number) =>
    arranque.$executeRawUnsafe(
      `UPDATE publicacion_tercero SET vence_en = now() + interval '${dias} day' WHERE cliente_id = '${CLIENTE_A}'`,
    );

  beforeAll(async () => {
    agente = conectar("AGENTE");
    await vencerTerceros(-1);
  });
  afterAll(async () => {
    await vencerTerceros(1);
    await agente?.$disconnect();
  });

  const correr = (sentencia: string) => comoAgente(agente, CLIENTE_A)((tx) => tx.$executeRawUnsafe(sentencia));
  const todo = (tabla: string) => arranque.$queryRawUnsafe(`SELECT t::text AS fila FROM ${tabla} AS t ORDER BY 1`);
  const columnas = (tabla: string) =>
    arranque.$queryRawUnsafe<Array<{ c: string }>>(
      `SELECT attname::text AS c FROM pg_attribute
       WHERE attrelid = '${tabla}'::regclass AND attnum > 0 AND NOT attisdropped ORDER BY attnum`,
    );

  test.each(["publicacion", "publicacion_tercero", "publicacion_huella"])(
    "en %s no cambia ningún valor, ni para dejarlo igual",
    async (tabla) => {
      const antes = await todo(tabla);
      for (const { c } of await columnas(tabla)) {
        const motivo = c === "cliente_id" ? /row-level security/ : /permission denied/;
        await expect(correr(`UPDATE ${tabla} SET ${c} = ${c}`), c).rejects.toThrow(motivo);
      }
      const aOtro = `UPDATE ${tabla} SET cliente_id = '${CLIENTE_B}'`;
      await expect(correr(aOtro)).rejects.toThrow(/row-level security/);
      // Lo que no está vencido ni siquiera lo alcanza.
      expect(await correr(`${aOtro} WHERE vence_en IS NULL OR vence_en > now()`)).toBe(0);
      expect(await todo(tabla)).toEqual(antes);
    },
  );
});

describe("la web", () => {
  test.each([
    ["el cursor", "SELECT cursor FROM lectura_fuente"],
    ["el turno", "SELECT turno_id FROM lectura_cliente"],
    ["los ids de terceros", "SELECT * FROM publicacion_tercero"],
    ["las huellas", "SELECT * FROM publicacion_huella"],
    ["las cifras", "SELECT me_gusta FROM publicacion_cifras"],
    ["los seguidores", "SELECT cliente_id FROM cuenta_seguidores"],
    ["el ritmo de lectura", "SELECT hora_dia FROM lectura_cliente"],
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

  test.each(["texto_sobre", "llave_version", "x_id", "tipo", "conversacion_x_id", "responde_a_x_id", "*"])(
    "no lee la columna %s de una publicación",
    async (columna) => {
      const r = await como("vs010_app", (tx) => intentar(tx, `SELECT ${columna} FROM publicacion`));
      expect(r.error).toMatch(/permission denied/);
    },
  );

  test("de una publicación lee lo que usa «Ahora»", async () => {
    const r = await como("vs010_app", (tx) =>
      intentar(tx, "SELECT id, cliente_id, origen, autor_x_id, creada_en, leida_en, vence_en FROM publicacion"));
    expect(r.error).toBe("");
  });

  test("el agente sigue leyendo la publicación entera", async () => {
    const r = await como("vs010_agente", (tx) => intentar(tx, "SELECT * FROM publicacion"));
    expect(r.error).toBe("");
  });

  test("lo vencido deja de verse aunque nadie lo haya borrado; sus cifras, ni con el permiso devuelto", async () => {
    const vistas = await sinDejarRastro(arranque, "GRANT SELECT ON publicacion_cifras TO vs010_app", async (tx) => {
      await pasarARol(tx, "vs010_app", { cliente: CLIENTE_A, usuario: USUARIO });
      return [await contar(tx, "publicacion"), await contar(tx, "publicacion_cifras")];
    });
    expect(vistas).toEqual([3, 3 * LECTURAS_DE_CIFRAS]);
  });
});

describe("la web y los ids ajenos de las menciones", () => {
  test.each(["marca", "desde_id", "candidata", "cursor"])("no puede leer %s", async (columna) => {
    const r = await como("vs010_app", (tx) => intentar(tx, `SELECT ${columna} FROM lectura_fuente`));
    expect(r.error).toMatch(/permission denied/);
  });
});

/** Hoy nadie la ejecuta: se mira lo que haría el agente con el permiso devuelto, y se deshace. */
describe("borrar por id", () => {
  const conElPermiso = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    sinDejarRastro(arranque, DEVOLVER_OLVIDAR, async (tx) => {
      await pasarARol(tx, "vs010_agente", { cliente: CLIENTE_A });
      return fn(tx);
    });
  const olvidar = (xId: string, motivo = "eliminada_en_x") =>
    `SELECT vs010_olvidar_publicacion('${xId}', sha256('${xId}'::bytea), '${motivo}')`;

  test("borra la publicación con sus cifras y terceros y deja la huella, exista o no", async () => {
    const despues = await conElPermiso(async (tx) => {
      await tx.$executeRawUnsafe(olvidar("1"));
      await tx.$executeRawUnsafe(olvidar("777"));
      return [await contar(tx, "publicacion"), await contar(tx, "publicacion_huella")];
    });
    expect(despues).toEqual([3, 4]);
  });

  test("un motivo que no es de borrado se rechaza", async () => {
    const r = await conElPermiso((tx) => intentar(tx, olvidar("1", "leida")));
    expect(r.error).toMatch(/motivo/);
  });

  test("lo del otro cliente sigue entero, aunque tenga una publicación con el mismo id", async () => {
    const [publicaciones, huellas] = await conElPermiso(async (tx) => {
      await tx.$executeRawUnsafe(olvidar("1"));
      // Dentro de la transacción y ya como superusuario: fuera no quedaría nada que mirar.
      await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
      return [
        await contar(tx, `publicacion WHERE cliente_id = '${CLIENTE_B}' AND x_id = '1'`),
        await contar(tx, `publicacion_huella WHERE cliente_id = '${CLIENTE_B}'`),
      ];
    });
    expect([publicaciones, huellas]).toEqual([1, 0]);
  });
});
