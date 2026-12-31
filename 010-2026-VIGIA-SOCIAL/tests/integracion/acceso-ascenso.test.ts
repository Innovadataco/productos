/**
 * Lo que se creó antes de volverse administrador de IDC no sirve para entrar como tal (el enlace), y el alta de un
 * cliente con administrador no se interbloquea con `cuenta:alta-admin`. Comandos reales contra la base, con el orden
 * fijado deteniendo cada uno en un punto exacto. Datos inventados.
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { altaEnTransaccion } from "@/comandos/alta";
import { crearAcceso } from "@/comandos/cuenta/acceso";
import { altaAdminEnTransaccion } from "@/comandos/cuenta/alta-admin";
import { ErrorComando } from "@/comandos/errores";
import type { Transaccion } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import {
  auditoriaDeCuenta,
  mirar,
  registrar,
  registroPara,
  sembrarEnlace,
  sembrarLlave,
  sesionesDeAcceso,
} from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { desenlace, hastaBloqueadaOTerminada } from "./apoyo/sesiones";
import { interponer } from "./apoyo/transacciones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const USUARIO = uuidDe("f");
const ADMIN = uuidDe("8");
const CORREO = "uno@ejemplo.example";
const CORREO_ADMIN = "admin@ejemplo.example";
const CORREO_NUEVO = "nueva@ejemplo.example";
const llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const PLAZO = { timeout: 30_000 };

let arranque: PrismaClient;
let migrador: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', '${CORREO}'), ('${ADMIN}', '${CORREO_ADMIN}')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, ingreso].map((db) => db?.$disconnect()));
});

const ascender = (tx: Transaccion) => altaAdminEnTransaccion(tx, { correo: CORREO, operador: CORREO_ADMIN });
const altaDeCliente = (tx: Transaccion, correo: string) =>
  altaEnTransaccion(tx, { nombre: "Cliente Ficticio", correo, rol: "ejecutivo", administrador: true }, llavero);
const enlace = () => sembrarEnlace(migrador, { usuario: USUARIO });
const cierres = () =>
  arranque.$queryRaw<Array<{ cierre: string | null }>>`
    SELECT cierre FROM enlace_acceso WHERE usuario_id = ${USUARIO}::uuid ORDER BY creado_en`;
const cuantas = async (tabla: string): Promise<number> => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM ${tabla}`);
  return fila!.n;
};
const sesionesVivas = async () => (await sesionesDeAcceso(arranque)).filter((s) => s.cerrada === null).length;
const esAdministrador = async (correo: string) =>
  (await cuantas(`administrador_idc a JOIN usuario u ON u.id = a.usuario_id WHERE u.correo = '${correo}'`)) === 1;

describe("un enlace de antes del ascenso", () => {
  test("después del ascenso, el enlace de antes ya no registra una llave", async () => {
    const { huella } = await enlace();
    expect(await mirar(ingreso, huella)).toHaveLength(1);

    await conMigrador(ascender);

    expect(await mirar(ingreso, huella)).toEqual([]);
    await expect(registrar(ingreso, registroPara(huella))).rejects.toThrow(/V1001/);
    expect([await cuantas("llave_acceso"), await cuantas("sesion")]).toEqual([0, 0]);
    expect(await cierres()).toEqual([{ cierre: "revocado" }]);
  });

  test("cliente:alta con administrador no asciende a quien ya existe: su enlace y su cuenta quedan igual", async () => {
    await enlace();
    await expect(conMigrador((tx) => altaDeCliente(tx, CORREO))).rejects.toThrow(/^No se pudo dar el alta\.$/);
    expect(await cierres()).toEqual([{ cierre: null }]);
    expect(await esAdministrador(CORREO)).toBe(false);
  });

  test("cliente:alta con administrador crea uno sin nada de antes y no toca el enlace de otro", async () => {
    await enlace();
    await conMigrador((tx) => altaDeCliente(tx, CORREO_NUEVO));
    expect(await esAdministrador(CORREO_NUEVO)).toBe(true);
    expect(await cierres()).toEqual([{ cierre: null }]);
  });
});

describe("el ascenso a la vez que un registro en curso", () => {
  test("ascenso primero: el registro espera y se niega", PLAZO, async () => {
    const { huella } = await enlace();
    let registro!: ReturnType<typeof desenlace<Date>>;
    await conMigrador(async (tx) => {
      await ascender(tx);
      registro = desenlace(registrar(ingreso, registroPara(huella)));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_ingreso", registro)).toBe("bloqueada");
    });
    expect((await registro).error).toMatch(/V1001/);
    expect([await cuantas("llave_acceso"), await cuantas("sesion")]).toEqual([0, 0]);
    expect(await cierres()).toEqual([{ cierre: "revocado" }]);
  });

  test("registro primero: el ascenso espera, revoca la llave y cierra la sesión recién abierta", PLAZO, async () => {
    const { huella } = await enlace();
    let ascenso!: ReturnType<typeof desenlace<{ usuarioId: string }>>;
    await ingreso.$transaction(async (tx) => {
      await registrar(tx, registroPara(huella));
      ascenso = desenlace(conMigrador(ascender));
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_migrador", ascenso)).toBe("bloqueada");
    });
    expect((await ascenso).error).toBe("");
    expect([await cuantas("llave_acceso WHERE revocada_en IS NULL"), await sesionesVivas()]).toEqual([0, 0]);
    expect(await cierres()).toEqual([{ cierre: "usado" }]);
    expect((await auditoriaDeCuenta(arranque)).map((a) => a.accion)).toContain("SESIONES_CERRADAS_POR_ADMIN");
  });
});

describe("registrarse de nuevo después del ascenso", () => {
  test("el mismo equipo se registra con un enlace nuevo y el mismo identificador", async () => {
    const vieja = await sembrarLlave(migrador, { usuario: USUARIO });
    await conMigrador(ascender);

    const { huella } = await enlace();
    expect(await mirar(ingreso, huella)).toEqual([{ identificador: vieja.identificador, excluidas: [] }]);
    await registrar(ingreso, registroPara(huella, { identificador: vieja.identificador }));
    expect([await cuantas("llave_acceso"), await cuantas("llave_acceso WHERE revocada_en IS NULL")]).toEqual([2, 1]);
  });
});

/** Corre el comando y lo detiene justo después de la sentencia que contiene `tras`, hasta que se llame a `seguir`. */
function detenido<T>(comando: (tx: Transaccion) => Promise<T>, tras: string) {
  let seguir!: () => void;
  let avisar!: () => void;
  const permiso = new Promise<void>((resolver) => (seguir = resolver));
  const llego = new Promise<void>((resolver) => (avisar = resolver));
  const pedido = desenlace(
    conMigrador((tx) =>
      comando(
        interponer(tx, {
          despues: async (sql) => {
            if (!sql.includes(tras)) return;
            avisar();
            await permiso;
          },
        }),
      ),
    ),
  );
  return { pedido, llego, seguir };
}

describe("cliente:alta con administrador y cuenta:alta-admin con el mismo correo nuevo", () => {
  const alta = (tx: Transaccion) => altaDeCliente(tx, CORREO_NUEVO);
  const altaAdmin = (tx: Transaccion) => altaAdminEnTransaccion(tx, { correo: CORREO_NUEVO, operador: CORREO_ADMIN });

  async function cruzar<A, B>(
    primero: (tx: Transaccion) => Promise<A>,
    tras: string,
    segundo: (tx: Transaccion) => Promise<B>,
  ) {
    const uno = detenido(primero, tras);
    await uno.llego;
    const dos = desenlace(conMigrador(segundo));
    expect(await hastaBloqueadaOTerminada(arranque, "vs010_migrador", dos)).toBe("bloqueada");
    uno.seguir();
    return [await uno.pedido, await dos] as const;
  }

  test("el alta de cliente va primero: las dos terminan, sin interbloqueo", PLAZO, async () => {
    const [deCliente, deCuenta] = await cruzar(alta, "INSERT INTO usuario (", altaAdmin);
    expect([deCliente.error, deCuenta.error]).toEqual(["", ""]);
    expect(deCuenta.valor).toEqual({ usuarioId: deCliente.valor!.usuarioId });
    expect(await esAdministrador(CORREO_NUEVO)).toBe(true);
  });

  test("cuenta:alta-admin va primero: el alta de cliente espera y se niega, sin interbloqueo", PLAZO, async () => {
    const [deCuenta, deCliente] = await cruzar(altaAdmin, "LOCK TABLE", alta);
    expect(deCuenta.error).toBe("");
    expect(deCliente.error).toBe(String(new ErrorComando("No se pudo dar el alta.")));
    expect([await esAdministrador(CORREO_NUEVO), await cuantas("cliente")]).toEqual([true, 0]);
  });
});

describe("cuenta:acceso a la vez que la baja de esa persona", () => {
  const crear = () =>
    crearAcceso(
      { correo: CORREO, operador: CORREO_ADMIN },
      { env: { VIGIA_RP_ID: "localhost", VIGIA_ORIGEN: "http://localhost:5011" }, transaccion: conMigrador, escribir: () => {} },
    );

  test("la baja va primero: el comando espera y da su mensaje de siempre, sin enlace", PLAZO, async () => {
    let pedido!: Promise<unknown>;
    let resultado!: Promise<unknown>;
    await arranque.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`UPDATE usuario SET estado = 'baja' WHERE id = '${USUARIO}'`);
      pedido = crear();
      resultado = pedido.then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(await hastaBloqueadaOTerminada(arranque, "vs010_migrador", resultado)).toBe("bloqueada");
    });
    const error = await resultado;
    expect(error).toBeInstanceOf(ErrorComando);
    expect((error as Error).message).toBe("No se pudo crear el enlace.");
    expect(await cuantas("enlace_acceso")).toBe(0);
  });
});
