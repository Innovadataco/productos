/**
 * Lo que la base niega sobre lo leído, control por control: cada prueba debe caer si se quita el suyo. Los dos
 * clientes tienen filas en las siete tablas, o el aislamiento pasaría sin probar nada.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { contarLectura, sembrarLectura, TABLAS_DE_LECTURA } from "./apoyo/lectura";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

let arranque: PrismaClient;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  await sembrarClientes(arranque);
  await sembrarLectura(arranque, CLIENTE_A, { propias: 2, menciones: 2 });
  await sembrarLectura(arranque, CLIENTE_B, { propias: 1, menciones: 2 });
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await arranque?.$disconnect();
});

type Rol = "vs010_agente" | "vs010_app";

const como = <T>(rol: Rol, fn: (tx: Prisma.TransactionClient) => Promise<T>, antes: string[] = []) =>
  sinDejarRastro(arranque, antes, async (tx) => {
    await pasarARol(tx, rol, { cliente: CLIENTE_A, usuario: rol === "vs010_app" ? USUARIO : "" });
    return fn(tx);
  });

const contar = async (tx: Prisma.TransactionClient, desde: string): Promise<number> => {
  const [fila] = await tx.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM ${desde}`);
  return fila!.n;
};

/** La web solo lee dos de estas; en las demás la política es la segunda barrera, y se prueba con el permiso devuelto. */
const DE_LA_WEB = ["publicacion", "publicacion_cifras", "cuenta_seguidores", "lectura_cliente", "lectura_fuente"];
const PARES = [
  ...TABLAS_DE_LECTURA.map((tabla) => ["vs010_agente", tabla] as const),
  ...DE_LA_WEB.map((tabla) => ["vs010_app", tabla] as const),
];

describe("el plazo de un id de tercero", () => {
  const alta = (dias: number) =>
    `INSERT INTO publicacion_tercero (cliente_id, publicacion_id, vence_en)
     SELECT cliente_id, id, now() + interval '${dias} days' FROM publicacion
     WHERE cliente_id = '${CLIENTE_A}' AND x_id = '1000001'`;

  test.each([
    [29, 1, ""],
    [31, 0, "row-level security"],
  ])("el agente pone uno de %i días", async (dias, filas, error) => {
    const r = await como("vs010_agente", (tx) => intentar(tx, alta(dias)));
    expect(r.filas).toBe(filas);
    expect(r.error).toContain(error);
  });
});

describe("aislamiento entre clientes", () => {
  test("la siembra deja filas de los dos en cada tabla", async () => {
    for (const cliente of [CLIENTE_A, CLIENTE_B]) {
      expect(Object.values(await contarLectura(arranque, cliente)).every((n) => n > 0)).toBe(true);
    }
  });

  test.each(PARES)("%s no ve en %s lo del otro cliente", async (rol, tabla) => {
    const [suyas, ajenas] = await como(rol, async (tx) => [
      await contar(tx, `${tabla} WHERE cliente_id = '${CLIENTE_A}'`),
      await contar(tx, `${tabla} WHERE cliente_id = '${CLIENTE_B}'`),
    ], [`GRANT SELECT ON ${tabla} TO ${rol}`]);
    expect(suyas).toBeGreaterThan(0);
    expect(ajenas).toBe(0);
  });

  test.each([...TABLAS_DE_LECTURA])("el agente no escribe en %s a nombre del otro", async (tabla) => {
    const sentencia = `INSERT INTO ${tabla} (cliente_id) VALUES ('${CLIENTE_B}')`;
    const r = await como("vs010_agente", (tx) => intentar(tx, sentencia));
    expect(r.error).toMatch(/row-level security/);
  });

  test.each([
    ["UPDATE lectura_cliente SET turno_id = turno_id", 1],
    ["UPDATE lectura_fuente SET vueltas = vueltas", 2],
  ])("sin filtrar, «%s» solo alcanza lo propio", async (sentencia, filas) => {
    const r = await como("vs010_agente", (tx) => intentar(tx, sentencia));
    expect(r).toEqual({ filas, error: "" });
  });

  test("sin filtrar, el agente solo borra lo vencido suyo", async () => {
    const vencer = ["publicacion_tercero", "publicacion_huella"].map(
      (tabla) => `UPDATE ${tabla} SET vence_en = now() - interval '1 day'`,
    );
    const r = await como(
      "vs010_agente",
      async (tx) => [
        await intentar(tx, "DELETE FROM publicacion"),
        await intentar(tx, "DELETE FROM publicacion_tercero"),
        await intentar(tx, "DELETE FROM publicacion_huella"),
      ],
      vencer,
    );
    expect(r.map((x) => x.filas)).toEqual([1, 2, 2]);
  });
});

const PROPIA = "UPDATE publicacion SET %s WHERE cliente_id = '" + CLIENTE_A + "' AND x_id = '1'";
const propia = (cambio: string) => PROPIA.replace("%s", cambio);
const mencion = (cambio: string) => propia(cambio).replace("x_id = '1'", "x_id = '1000001'");
const fuente = (cambio: string) =>
  `UPDATE lectura_fuente SET ${cambio} WHERE cliente_id = '${CLIENTE_A}' AND fuente = 'propias'`;
const huella = (cambio: string) =>
  `UPDATE publicacion_huella SET ${cambio} WHERE cliente_id = '${CLIENTE_A}' AND huella = sha256('1000001'::bytea)`;

/** Una fila del otro cliente colgada de una mención de este. */
const ajena = (tabla: string, columnas: string, valores: string) =>
  `INSERT INTO ${tabla} (cliente_id, publicacion_id, ${columnas})
   SELECT '${CLIENTE_B}', id, ${valores} FROM publicacion WHERE cliente_id = '${CLIENTE_A}' AND x_id = '1000001'`;

describe("lo que la base no admite, tampoco al superusuario", () => {
  test.each([
    [propia("x_id = 'a'"), "publicacion_x_id_valido"],
    // El error de unicidad llega con las columnas de la clave, sin su nombre.
    [propia("x_id = '2'"), "Key (cliente_id, x_id)"],
    [propia("origen = 'otra'"), "publicacion_origen_valido"],
    [propia("tipo = 'otro'"), "publicacion_tipo_valido"],
    [propia("autor_x_id = '9'"), "publicacion_propia_sin_terceros"],
    [propia("vence_en = now()"), "publicacion_propia_sin_terceros"],
    [propia("responde_a_x_id = '9'"), "publicacion_propia_sin_terceros"],
    [propia("conversacion_x_id = '9'"), "publicacion_propia_sin_terceros"],
    [propia("texto_sobre = NULL"), "publicacion_texto_segun_tipo"],
    [propia("llave_version = 0"), "publicacion_llave_version_valida"],
    [mencion("autor_x_id = NULL"), "publicacion_mencion_con_plazo"],
    [mencion("vence_en = NULL"), "publicacion_mencion_con_plazo"],
    [mencion("vence_en = leida_en"), "publicacion_mencion_con_plazo"],
    [mencion("vence_en = leida_en + interval '31 days'"), "publicacion_mencion_con_plazo"],
    [
      `UPDATE publicacion_tercero SET vence_en = 'infinity' WHERE cliente_id = '${CLIENTE_A}'`,
      "publicacion_tercero_vence_en_finito",
    ],
    [ajena("publicacion_tercero", "vence_en", "now()"), "publicacion_tercero_cliente_id_publicacion_id_fkey"],
    [
      ajena("publicacion_cifras", "leida_en, vistas, me_gusta, reposts, citas, respuestas", "now(), 1, 1, 1, 1, 1"),
      "publicacion_cifras_cliente_id_publicacion_id_fkey",
    ],
    [huella("huella = decode('00', 'hex')"), "publicacion_huella_largo"],
    [huella("motivo = 'otra'"), "publicacion_huella_motivo_valido"],
    ["UPDATE lectura_cliente SET turno_id = gen_random_uuid(), turno_vence_en = NULL", "lectura_cliente_turno_entero"],
    ["UPDATE lectura_cliente SET propio_fallas = -1", "lectura_cliente_propio_fallas_validas"],
    ["UPDATE lectura_cliente SET propio_motivo = 'limite', propio_hasta = now()", "lectura_cliente_propio_motivo_valido"],
    ["UPDATE lectura_cliente SET propio_hasta = now()", "lectura_cliente_propio_espera_entera"],
    [fuente("fuente = 'otra'"), "lectura_fuente_fuente_valida"],
    [fuente("recibidas = 1"), "lectura_fuente_recorrido_entero"],
    [
      fuente("por_pagina = 5, recibidas = 0, iniciado_en = now(), desde_id = '1', cursor = repeat('a', 2049)"),
      "lectura_fuente_cursor_acotado",
    ],
    [fuente("vueltas = -1"), "lectura_fuente_cuentas_validas"],
    ["UPDATE publicacion_cifras SET respuestas = -1", "publicacion_cifras_no_negativas"],
    ["UPDATE cuenta_seguidores SET seguidores = -1", "cuenta_seguidores_no_negativos"],
  ])("%s", async (sentencia, restriccion) => {
    const r = await sinDejarRastro(arranque, [], (tx) => intentar(tx, sentencia));
    expect(r.error).toContain(restriccion);
  });
});
