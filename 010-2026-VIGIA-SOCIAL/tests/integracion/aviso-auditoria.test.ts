/** El rastro en la auditoría del cliente: quién y cuándo apagó o confirmó, sin dejar ver ni deducir otros clientes. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { ponerHorario } from "@/avisos/web";
import {
  A, ADMIN, AJENA, apagar, B, comoAgente, comoPersona, conectarRoles, confirmar, consultar, contar, cruzar, DOBLE,
  DOBLE_EN_A, escribir, evaluar, forzar, OTRA, pedirYEmitir, type Quien, type Roles, sembrarAvisos, soltarRoles, uuid,
  vaciarAvisos,
} from "./apoyo/avisos";
import { conectar } from "./apoyo/conexiones";
import { CON_AUDITORIA } from "./apoyo/permisos";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const DOBLE_EN_B: Quien = { cliente: B.id, usuario: DOBLE };
const OTRA_EN_A: Quien = { cliente: A.id, usuario: OTRA };

let roles: Roles;
const migrador = conectar("MIGRADOR");

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(async () => {
  await vaciarAvisos(roles.arranque);
  await forzar(roles.arranque, "UPDATE cliente SET estado = 'activo', baja_en = NULL");
});
afterAll(async () => {
  await migrador.$disconnect();
  await soltarRoles(roles);
});

/** La fila entera, menos lo que siempre cambia. */
const filas = async (cliente?: string) =>
  (await consultar<{ f: Record<string, unknown> }>(roles.arranque,
    `SELECT to_jsonb(x) - 'id' - 'en' AS f FROM auditoria AS x
     WHERE ${cliente ? `x.cliente_id = '${cliente}'` : "true"} ORDER BY x.en, x.id`)).map((r) => r.f);

const fila = (accion: string, cliente: string = A.id, actor: string = DOBLE) =>
  ({ cliente_id: cliente, actor_id: actor, accion, detalle: null });

/** Las de la cuenta: la acción y lo que lleve además de la persona. */
const deLaCuenta = () => consultar<{ accion: string; mas: Record<string, unknown> }>(roles.arranque,
  `SELECT accion, jsonb_strip_nulls(to_jsonb(x) - 'id' - 'en' - 'usuario_id' - 'accion') AS mas
   FROM auditoria_cuenta AS x ORDER BY x.en, x.id`);

const limpiar = () => forzar(roles.arranque, "DELETE FROM auditoria");

describe("apagar deja una fila en el cliente activo, y en los demás nada", () => {
  test("con avisos en dos clientes", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await confirmar(roles, DOBLE_EN_B, 13);
    await limpiar();
    await apagar(roles, DOBLE_EN_A);
    expect(await filas()).toEqual([fila("AVISOS_APAGADOS")]);
  });

  test.each([
    ["con avisos ahí", [DOBLE_EN_A]],
    ["con avisos solo en otro cliente", [DOBLE_EN_B]],
    ["sin avisos en ninguno", []],
  ])("%s, la misma fila", async (_caso, encendidos) => {
    for (const quien of encendidos) await confirmar(roles, quien, 12);
    await limpiar();
    await apagar(roles, DOBLE_EN_A);
    expect(await filas()).toEqual([fila("AVISOS_APAGADOS")]);
  });

  test("un administrador de IDC que no es miembro también deja la suya", async () => {
    await apagar(roles, { cliente: A.id, usuario: ADMIN });
    expect(await filas()).toEqual([fila("AVISOS_APAGADOS", A.id, ADMIN)]);
  });
});

test("encender, cambiar y repetir: iguales para el cliente, distintos para la cuenta", async () => {
  await confirmar(roles, DOBLE_EN_A, 12);
  await confirmar(roles, DOBLE_EN_A, 13);
  await confirmar(roles, DOBLE_EN_A, 13);
  const igual = fila("AVISO_CONFIRMADO");
  expect(await filas()).toEqual([igual, igual, igual]);
  expect(await deLaCuenta()).toEqual(
    ["AVISOS_ENCENDIDOS", "AVISO_NUMERO_CAMBIADO", "AVISO_CONFIRMADO"].map((accion) => ({ accion, mas: {} })));
});

test("cada confirmación queda solo en su cliente; la de la cuenta mira si allí ya había número", async () => {
  await confirmar(roles, DOBLE_EN_A, 12);
  await confirmar(roles, DOBLE_EN_B, 13);
  expect(await filas(A.id)).toEqual([fila("AVISO_CONFIRMADO")]);
  expect(await filas(B.id)).toEqual([fila("AVISO_CONFIRMADO", B.id)]);
  expect((await deLaCuenta()).map((f) => f.accion)).toEqual(["AVISOS_ENCENDIDOS", "AVISOS_ENCENDIDOS"]);
});

test.each(["AVISOS_APAGADOS", "AVISO_CONFIRMADO", "AVISO_HORARIO_CAMBIADO"])("ni con el permiso devuelto podrían la web o el agente escribir %s", async (accion) => {
  const linea = (actor: string) =>
    `INSERT INTO auditoria (cliente_id, actor_id, accion) VALUES ('${A.id}', ${actor}, '${accion}')`;
  await sinDejarRastro(roles.arranque, [...CON_AUDITORIA], async (tx) => {
    await pasarARol(tx, "vs010_app", { cliente: A.id, usuario: DOBLE });
    expect((await intentar(tx, linea(`'${DOBLE}'`))).error).toMatch(/row-level security/);
    await pasarARol(tx, "vs010_agente", { cliente: A.id });
    for (const actor of ["NULL", `'${DOBLE}'`]) {
      expect((await intentar(tx, linea(actor))).error).toMatch(/row-level security/);
    }
  });
});

const sinRastro = async () => {
  expect(await filas()).toEqual([]);
  expect(await contar(roles.arranque, "auditoria_cuenta", "accion = 'AVISOS_APAGADOS'")).toBe(0);
};

describe("apagar sin un cliente en el que la persona pueda estar", () => {
  test.each([
    ["sin cliente activo", { cliente: uuid(88), usuario: OTRA }],
    ["desde un cliente ajeno", { cliente: B.id, usuario: OTRA }],
    ["desde el cliente de otra persona", { cliente: A.id, usuario: AJENA }],
  ])("%s falla y no toca ni deja nada", async (_caso, quien) => {
    await confirmar(roles, OTRA_EN_A, 14);
    await limpiar();
    await expect(apagar(roles, quien)).rejects.toThrow(/no hay un cliente activo/);
    await sinRastro();
    expect(await contar(roles.arranque, "aviso_destino")).toBe(1);
  });

  test("con la baja del cliente en curso, la espera y falla", async () => {
    let motivo = "";
    const espero = await cruzar(
      (sostener) => migrador.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${B.id}'`);
        await sostener();
      }),
      () => apagar(roles, DOBLE_EN_B).catch((e) => (motivo = String(e))),
    );
    expect(espero).toBe(true);
    expect(motivo).toMatch(/no hay un cliente activo/);
    await sinRastro();
  });
});

describe("cada cambio de horario deja su fila, escrita por la base", () => {
  const poner = (horario: { desde: string; hasta: string } | null) =>
    comoPersona(roles, DOBLE_EN_A, (tx) => ponerHorario(tx, horario));

  test("al ponerlo, cambiarlo y quitarlo; repetir el mismo no deja nada", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await limpiar();
    await poner({ desde: "06:00", hasta: "12:00" });
    await poner({ desde: "06:00", hasta: "12:00" });
    await poner({ desde: "07:00", hasta: "12:00" });
    await poner(null);
    await poner(null);
    expect(await filas()).toEqual(Array(3).fill(fila("AVISO_HORARIO_CAMBIADO")));
  });

  test("confirmar otro número no es un cambio de horario", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await poner({ desde: "06:00", hasta: "12:00" });
    await limpiar();
    await confirmar(roles, DOBLE_EN_A, 13);
    expect(await filas()).toEqual([fila("AVISO_CONFIRMADO")]);
  });
});

const deshecha = new Error("deshecha");

describe("si la transacción se deshace, no queda fila", () => {
  test("al apagar", async () => {
    await expect(comoPersona(roles, DOBLE_EN_A, async (tx) => {
      await tx.$executeRawUnsafe("SELECT public.vs010_aviso_apagar()");
      throw deshecha;
    })).rejects.toBe(deshecha);
    await sinRastro();
  });

  test("al confirmar", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    await expect(comoAgente(roles, A.id, async (tx) => {
      await tx.$queryRawUnsafe("SELECT public.vs010_aviso_evaluar()");
      throw deshecha;
    })).rejects.toBe(deshecha);
    expect(await filas()).toEqual([]);
    expect(await deLaCuenta()).toEqual([]);
    await evaluar(roles, A.id);
    expect(await filas()).toEqual([fila("AVISO_CONFIRMADO")]);
  });
});
