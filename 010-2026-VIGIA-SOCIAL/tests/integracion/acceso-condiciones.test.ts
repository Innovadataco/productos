/**
 * Las cuatro condiciones del PR 1b: el ingreso no abre sesión con solo un id de usuario, validar se niega fuera de
 * READ COMMITTED, una sesión ya inactiva no se renueva aunque la validación hubiera esperado, y la baja de un cliente
 * falla pronto si no consigue la fila. Roles reales, dos conexiones y datos inventados.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { bajaEnTransaccion } from "@/comandos/baja";
import { ErrorComando } from "@/comandos/errores";
import { conMigrador } from "@/db/migrador";
import {
  bytesAlAzar,
  entrar,
  entradaCon,
  fotoDelAcceso,
  leerLlave,
  mirar,
  registrar,
  registroPara,
  sembrarEnlace,
  sembrarLlave,
} from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import {
  desenlace,
  hastaBloqueadaOTerminada,
  huellaAlAzar,
  sembrarSesion,
  sesionesDe,
  validar,
  type Validacion,
} from "./apoyo/sesiones";
import { interponer } from "./apoyo/transacciones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const USUARIO = uuidDe("f");
const PLAZO_DE_PRUEBA = { timeout: 30_000 };

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio')`,
    `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${CLIENTE}', 1, '{}', 'ficticia')`,
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${USUARIO}', 'ejecutivo')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, ingreso].map((db) => db?.$disconnect()));
});

describe("condición 1: el ingreso no abre una sesión con solo el id de un usuario activo", () => {
  const HUELLA = "decode(repeat('ab', 32), 'hex')";

  test("ni con la firma vieja de vs010_sesion_abrir", async () => {
    const { error } = await desenlace(
      ingreso.$queryRawUnsafe(`SELECT vs010_sesion_abrir('${USUARIO}', ${HUELLA}, 60, 10)`),
    );
    expect(error).toMatch(/42883|does not exist|permission denied/);
    expect(await sesionesDe(arranque, USUARIO)).toEqual([]);
  });

  test("ni con la firma nueva, con o sin llave", async () => {
    const { id } = await sembrarLlave(migrador, { usuario: USUARIO });
    for (const llave of ["NULL", `'${id}'`, `'${USUARIO}'`]) {
      const { error } = await desenlace(
        ingreso.$queryRawUnsafe(`SELECT vs010_sesion_abrir('${USUARIO}', ${llave}::uuid, ${HUELLA}, 60, 10)`),
      );
      expect(error, llave).toMatch(/permission denied/);
    }
    expect(await sesionesDe(arranque, USUARIO)).toEqual([]);
  });

  test("ni por otra función de su lista sin un enlace vivo o una llave viva", async () => {
    const funciones = await arranque.$queryRaw<Array<{ nombre: string }>>`
      SELECT p.proname::text AS nombre FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND has_function_privilege('vs010_ingreso', p.oid, 'EXECUTE') ORDER BY 1`;
    // Lista cerrada: una función nueva del ingreso obliga a probarla aquí.
    expect(funciones.map((f) => f.nombre)).toEqual([
      "vs010_cuenta_purgar",
      "vs010_enlace_mirar",
      "vs010_entrada_completar",
      "vs010_intento_anotar",
      "vs010_llave_leer",
      "vs010_registro_completar",
    ]);

    // Un usuario activo con un enlace que ya no vive y una llave revocada: nada de eso abre.
    const enlaceUsado = await sembrarEnlace(migrador, { usuario: USUARIO, cierre: "usado" });
    const enlaceVencido = await sembrarEnlace(migrador, { usuario: USUARIO, creadoHace: 31 });
    const revocada = await sembrarLlave(migrador, { usuario: USUARIO, revocada: true });
    const antes = await fotoDelAcceso(arranque);

    // El id del usuario como huella de enlace o como credencial, en todo lo que recibe bytes.
    const idComoBytes = Buffer.from(USUARIO.replaceAll("-", ""), "hex");
    for (const enlace of [idComoBytes, huellaAlAzar(), enlaceUsado.huella, enlaceVencido.huella]) {
      expect(await mirar(ingreso, enlace)).toEqual([]);
      // Con el identificador que es suyo: lo único que frena es el enlace.
      const pedido = registroPara(enlace, { identificador: revocada.identificador });
      await expect(registrar(ingreso, pedido)).rejects.toThrow(/V1001/);
    }
    for (const credencial of [idComoBytes, bytesAlAzar(), revocada.credencial]) {
      expect(await leerLlave(ingreso, credencial)).toEqual([]);
      await expect(entrar(ingreso, entradaCon(credencial))).rejects.toThrow(/V1001/);
    }
    await ingreso.$queryRaw`SELECT vs010_intento_anotar('entrada', 'llave', ${idComoBytes}, NULL)`;
    await ingreso.$queryRaw`SELECT vs010_cuenta_purgar()`;
    expect(await sesionesDe(arranque, USUARIO)).toEqual([]);
    expect(await fotoDelAcceso(arranque)).toBe(antes);
  });
});

describe("condición 2: validar solo en READ COMMITTED", () => {
  test.each([
    Prisma.TransactionIsolationLevel.RepeatableRead,
    Prisma.TransactionIsolationLevel.Serializable,
  ])("vs010_sesion_validar se niega en %s y no renueva", async (isolationLevel) => {
    const huella = await sembrarSesion(migrador, { usuario: USUARIO, creadaHace: 10, usoHace: 2 });
    const antes = await sesionesDe(arranque, USUARIO);
    const pedido = app.$transaction((tx) => validar(tx, huella), { isolationLevel });
    await expect(pedido).rejects.toThrow(/una sesión solo se valida en READ COMMITTED/);
    expect(await sesionesDe(arranque, USUARIO)).toEqual(antes);
    expect(await validar(app, huella)).toHaveLength(1);
  });
});

describe("condición 3: una sesión ya inactiva no se renueva aunque la validación hubiera esperado", () => {
  test("cumple su inactividad mientras espera a una transacción que solo tiene la fila", PLAZO_DE_PRUEBA, async () => {
    // Con un tope de un minuto y el último uso hace 50 s: viva al pedir, inactiva 10 s después. La app corta a los 5 s
    // una espera de candado: aquí se le da más, para que el margen no dependa de lo cargada que esté la máquina.
    const huella = await sembrarSesion(migrador, {
      usuario: USUARIO,
      creadaHace: 10,
      usoHace: 50 / 60,
      inactividad: 1,
    });
    const [antes] = await sesionesDe(arranque, USUARIO);
    const cumplida = async (): Promise<boolean> => {
      const [fila] = await arranque.$queryRaw<Array<{ ya: boolean }>>`
        SELECT ultimo_uso + interval '1 minute' < clock_timestamp() AS ya FROM sesion WHERE huella = ${huella}`;
      return fila!.ya;
    };
    let pedido!: ReturnType<typeof desenlace<Validacion[]>>;
    await migrador.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS uno FROM sesion WHERE huella = ${huella} FOR NO KEY UPDATE`;
      pedido = desenlace(
        app.$transaction(
          async (deLaApp) => {
            await deLaApp.$executeRawUnsafe("SET LOCAL lock_timeout = '25s'");
            await deLaApp.$executeRawUnsafe("SET LOCAL statement_timeout = '25s'");
            return validar(deLaApp, huella);
          },
          { timeout: 25_000 },
        ),
      );
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_app", pedido)).toBe("bloqueada");
      expect(await cumplida()).toBe(false);
      while (!(await cumplida())) await new Promise((seguir) => setTimeout(seguir, 100));
    }, PLAZO_DE_PRUEBA);
    expect(await pedido).toEqual({
      valor: [{ motivo: "inactividad", usuario: null, cliente: null, vence: null }],
      error: "",
    });
    const [despues] = await sesionesDe(arranque, USUARIO);
    expect(despues!.uso).toEqual(antes!.uso);
  });
});

describe("condición 4: la baja de un cliente falla pronto si no consigue la fila", () => {
  /** El plazo que pone la baja. Se mira en la base al ir a tocar la fila: no depende del reloj de la prueba. */
  const PLAZO_DE_LA_BAJA = "2s";
  /** Y, con margen para una máquina cargada, menos que el plazo de candado del migrador (10 s). */
  const PRONTO_MS = 8_000;
  const estado = async () => {
    const [fila] = await arranque.$queryRaw<Array<{ estado: string; con_llave: boolean; huellas: number }>>`
      SELECT c.estado, l.sobre IS NOT NULL AS con_llave, (SELECT count(*)::int FROM auditoria) AS huellas
      FROM cliente c JOIN llave_cliente l ON l.cliente_id = c.id`;
    return fila!;
  };
  const plazos: string[] = [];
  const baja = () =>
    conMigrador((tx) =>
      bajaEnTransaccion(
        interponer(tx, {
          antes: async (sql) => {
            if (!sql.startsWith("UPDATE cliente")) return;
            const [fila] = await tx.$queryRaw<Array<{ plazo: string }>>`SELECT current_setting('lock_timeout') AS plazo`;
            plazos.push(fila!.plazo);
          },
        }),
        CLIENTE,
      ),
    );

  test("con la fila ocupada falla con su mensaje, sin nada a medias, y repetida funciona", PLAZO_DE_PRUEBA, async () => {
    let error: unknown;
    let duro = 0;
    await arranque.$transaction(async (tx) => {
      // Lo que retiene quien está eligiendo ese cliente.
      await tx.$queryRaw`SELECT 1 AS uno FROM cliente WHERE id = ${CLIENTE}::uuid FOR SHARE`;
      const inicio = performance.now();
      error = await baja().then(
        () => undefined,
        (e: unknown) => e,
      );
      duro = performance.now() - inicio;
    }, PLAZO_DE_PRUEBA);
    expect(error).toBeInstanceOf(ErrorComando);
    expect((error as Error).message).toBe(
      "La fila del cliente está ocupada por otra operación: no se cambió nada. Repita la baja.",
    );
    expect(duro).toBeLessThan(PRONTO_MS);
    expect(plazos).toEqual([PLAZO_DE_LA_BAJA]);
    expect(await estado()).toEqual({ estado: "activo", con_llave: true, huellas: 0 });

    await expect(baja()).resolves.toEqual({ llavesDestruidas: 1 });
    expect(await estado()).toEqual({ estado: "baja", con_llave: false, huellas: 1 });
  });
});
