/** `cuenta:baja` contra la base real: nada de antes sirve, no hay vuelta y siempre queda un administrador. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { AVISO_DE_BAJA } from "@/comandos/cuenta/baja";
import { ErrorComando } from "@/comandos/errores";
import { conMigrador } from "@/db/migrador";
import { auditoriaDeCuenta, entrar, entradaCon, mirar, registrar, registroPara, sembrarEnlace } from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import {
  comando,
  cuantas,
  foto,
  llaveConSesion,
  NADA_VIVO,
  NADIE,
  OPERADORA,
  PERSONA,
  proceso,
  sembrarCuentas,
  sobre,
  vivo,
  type EnTransaccion,
} from "./apoyo/cuentas";
import { vaciarBase } from "./apoyo/limpieza";
import { desenlace, hastaBloqueadaOTerminada, validar } from "./apoyo/sesiones";
import { interponer } from "./apoyo/transacciones";

const SIN_CUENTA_ACTIVA = "No hay una cuenta activa con ese correo: no se cambió nada.";
const A_SI_MISMO = "No puede darse de baja a sí mismo: pídaselo a otro administrador.";
const PLAZO = { timeout: 30_000 };

let arranque: PrismaClient;
let migrador: PrismaClient;
let ingreso: PrismaClient;
let app: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  ingreso = conectar("INGRESO", 1);
  app = conectar("APP", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  await sembrarCuentas(migrador);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, ingreso, app].map((db) => db?.$disconnect()));
});

const baja = (correo: string) => comando(sobre("baja-cuenta", correo));

describe("cuenta:baja", () => {
  test("el enlace ya enviado no registra, la llave no entra y la sesión muere", async () => {
    const llave = await llaveConSesion(migrador, ingreso);
    const { huella } = await sembrarEnlace(migrador, { usuario: PERSONA.id });
    expect(await mirar(ingreso, huella, "localhost")).toHaveLength(1);

    const r = await baja(PERSONA.correo);

    expect([r.resultado, r.avisos]).toEqual([{ usuarioId: PERSONA.id }, `${AVISO_DE_BAJA}\n`]);
    await expect(registrar(ingreso, registroPara(huella))).rejects.toThrow(/V1001/);
    await expect(entrar(ingreso, entradaCon(llave.credencial))).rejects.toThrow(/V1001/);
    expect(await validar(app, llave.sesion)).toEqual([]);
    expect(await vivo(arranque)).toEqual(NADA_VIVO);
    const lineas = (await auditoriaDeCuenta(arranque)).filter((a) => a.accion === "USUARIO_BAJA");
    expect(lineas.map((a) => [a.usuario, a.actor])).toEqual([[PERSONA.id, OPERADORA.id]]);
  });

  test("repetida, o con un correo desconocido: mensaje, código 1 y nada cambia", async () => {
    await baja(PERSONA.correo);
    const antes = await foto(arranque);
    for (const correo of [PERSONA.correo, NADIE]) {
      expect(proceso(sobre("baja-cuenta", correo))).toEqual({ codigo: 1, salida: "", error: `${SIN_CUENTA_ACTIVA}\n` });
    }
    expect(await foto(arranque)).toBe(antes);
  });

  test("nadie se da de baja a sí mismo", async () => {
    await llaveConSesion(migrador, ingreso, OPERADORA.id);
    const antes = await foto(arranque);
    await expect(baja(OPERADORA.correo)).rejects.toThrow(A_SI_MISMO);
    expect(await foto(arranque)).toBe(antes);
  });

  test("dos administradores que se dan de baja a la vez: queda uno activo", PLAZO, async () => {
    await comando(sobre("alta-admin", PERSONA.correo));
    let otra!: ReturnType<typeof desenlace<unknown>>;
    // La primera se detiene ya con su operador tomado; la segunda llega entonces.
    const detenida: EnTransaccion = (fn) =>
      conMigrador((tx) =>
        fn(
          interponer(tx, {
            despues: async (sql) => {
              if (!sql.includes("FOR SHARE OF u")) return;
              otra = desenlace<unknown>(
                comando(["baja-cuenta", "--correo", OPERADORA.correo, "--operador", PERSONA.correo]),
              );
              expect(await hastaBloqueadaOTerminada(arranque, "vs010_migrador", otra)).toBe("bloqueada");
            },
          }),
        ),
      );

    const primera = await desenlace(comando(sobre("baja-cuenta", PERSONA.correo), detenida));

    expect(primera.error).toBe("");
    expect((await otra).error).toBe(
      String(new ErrorComando("El --operador tiene que ser un administrador de IDC activo.")),
    );
    expect(
      await cuantas(arranque, "administrador_idc a JOIN usuario u ON u.id = a.usuario_id WHERE u.estado = 'activo'"),
    ).toBe(1);
  });
});
