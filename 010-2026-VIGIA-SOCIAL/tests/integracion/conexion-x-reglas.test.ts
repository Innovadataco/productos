/** Una regla del disparador por caso, la auditoría con los roles reales y el bloqueo compartido con la baja. */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conMigrador } from "@/db/migrador";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, fabricaEnBase, sembrarConexion, type Roles } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";
import { CON_AUDITORIA } from "./apoyo/permisos";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";
import { bloquearConexion } from "@/conexion-x/base-comun";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { CUENTA, huellas, intento, permiso, uuid, RETIRO } from "../unit/conexion-x/apoyo/escenario";

const [A] = CLIENTES;
const [PRIMERA, SEGUNDA] = A.usuarios;
let roles: Roles;

beforeAll(() => {
  roles = {
    arranque: conectar("ARRANQUE"),
    webs: [conectar("APP", 2), conectar("APP", 2)],
    agentes: [conectar("AGENTE", 1), conectar("AGENTE", 1)],
    migrador: conectar("MIGRADOR", 1),
  };
});

afterAll(async () => {
  if (!roles) return;
  await vaciarBase(roles.arranque);
  await Promise.all([roles.arranque, roles.migrador, ...roles.webs, ...roles.agentes].map((db) => db.$disconnect()));
});

const escenario = () => fabricaEnBase(() => roles)({ ahora: () => new Date(), ajustes: AJUSTES_CONEXION });
type Escenario = Awaited<ReturnType<typeof escenario>>;

/** Conectada o a medias, por los almacenes reales. */
async function hasta(e: Escenario, paso: "identificando" | "por_confirmar" | "vigente") {
  const web = e.web(A.id, PRIMERA);
  const agente = e.agente(A.id);
  await web.guardarIntento(intento(1));
  await web.tomarIntento(huellas(1), true);
  await web.guardarCanje(uuid(1), permiso("p", new Date(Date.now() + 3_600_000)));
  if (paso === "identificando") return { web, agente };
  await agente.tomarIdentificacion(uuid(9001));
  await agente.guardarCuenta(uuid(9001), CUENTA);
  if (paso === "vigente") await web.confirmar(uuid(1));
  return { web, agente };
}

type Rol = "vs010_app" | "vs010_agente" | "vs010_migrador";

/** El rechazo de una sentencia con ese rol y TODAS las columnas: solo queda el disparador. Se deshace. */
async function rechazo(rol: Rol, sql: string, usuario = PRIMERA, preparar: string[] = []): Promise<string> {
  const antes = ["GRANT SELECT, UPDATE ON x_autorizacion, x_cuenta TO vs010_app, vs010_agente", ...preparar];
  return sinDejarRastro(roles.arranque, antes, async (tx: Prisma.TransactionClient) => {
    await pasarARol(tx, rol, { cliente: A.id, usuario });
    return (await intentar(tx, sql)).error;
  });
}

const CONFIRMAR = "UPDATE x_autorizacion SET estado = 'vigente', vence_en = NULL, confirmada_en = now()";
const OTRO_SOBRE = `'{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"otro"}'::jsonb`;

describe("cada regla del disparador", () => {
  let e: Escenario;
  beforeEach(async () => void (e = await escenario()));

  test.each([
    ["id", `'${uuid(77)}'`],
    ["cliente_id", `'${CLIENTES[1].id}'`],
    ["iniciada_por", `'${SEGUNDA}'`],
    ["creada_en", "creada_en - interval '1 hour'"],
    ["orden", "orden + 1"],
  ])("«%s» no cambia", async (columna, valor) => {
    await hasta(e, "vigente");
    const sql = `UPDATE x_autorizacion SET ${columna} = ${valor}`;
    expect(await rechazo("vs010_agente", sql)).toMatch(/ese dato de la autorización no cambia/);
  });

  test("sin cambiar de estado no cambia el motivo", async () => {
    await (await hasta(e, "vigente")).web.pedirRetiro(uuid(1), "pedido");
    const sql = "UPDATE x_autorizacion SET motivo = 'sin_saldo'";
    expect(await rechazo("vs010_agente", sql)).toMatch(/sin cambiar de estado/);
  });

  test("una fila cerrada no se toca", async () => {
    const { web, agente } = await hasta(e, "vigente");
    await web.pedirRetiro(uuid(1), "pedido");
    await agente.tomarRetiro(uuid(4));
    await agente.terminarRetiro(uuid(4), RETIRO.hecho(new Date()));
    const sql = "UPDATE x_autorizacion SET intentos = intentos + 1";
    expect(await rechazo("vs010_agente", sql)).toMatch(/sin cambiar de estado/);
  });

  test("al confirmar no se cambia la cuenta en el mismo paso", async () => {
    await hasta(e, "por_confirmar");
    const fija = [`INSERT INTO x_cuenta (cliente_id, cuenta_x_id) VALUES ('${A.id}', '${CUENTA.id}')`];
    const sql = `${CONFIRMAR}, cuenta_usuario = 'otra_inventada'`;
    expect(await rechazo("vs010_app", sql, PRIMERA, fija)).toMatch(/no es la cuenta fija/);
  });

  test("el agente no sube la versión fuera de vigente o por retirar", async () => {
    await hasta(e, "identificando");
    const sql = "UPDATE x_autorizacion SET token_version = token_version + 1";
    expect(await rechazo("vs010_agente", sql)).toMatch(/la versión del permiso/);
  });

  const nueva = (estado: string, extra: [string, string] = ["vence_en", "now() + interval '1 minute'"], quien = PRIMERA) =>
    `INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, estado, ${extra[0]})
     VALUES ('${uuid(88)}', '${A.id}', '${quien}', now(), '${estado}', ${extra[1]})`;
  const permisoDeAntemano = "GRANT INSERT ON x_autorizacion TO vs010_app";

  test.each([
    ["en otro estado", nueva("identificando")],
    ["con motivo", nueva("canjeando", ["motivo", "'pedido'"])],
    ["con permiso", nueva("canjeando", ["permiso_sobre", OTRO_SOBRE])],
  ])("no nace %s", async (_caso, sql) => {
    expect(await rechazo("vs010_app", sql, PRIMERA, [permisoDeAntemano])).toMatch(/nace canjeando y sin permiso/);
  });

  test("la web solo firma con el usuario activo", async () => {
    const sql = nueva("canjeando", undefined, SEGUNDA);
    expect(await rechazo("vs010_app", sql)).toMatch(/solo se firma con el usuario activo/);
  });

  test("solo confirma quien empezó", async () => {
    await hasta(e, "por_confirmar");
    const fija = [`INSERT INTO x_cuenta (cliente_id, cuenta_x_id) VALUES ('${A.id}', '${CUENTA.id}')`];
    expect(await rechazo("vs010_app", CONFIRMAR, SEGUNDA, fija)).toMatch(/solo confirma quien empezó/);
  });

  test("al confirmar, la cuenta tiene que ser la fija", async () => {
    await hasta(e, "por_confirmar");
    expect(await rechazo("vs010_app", CONFIRMAR)).toMatch(/no es la cuenta fija/);
  });

  // Con una hora futura, una web comprometida callaría para siempre los avisos de corte.
  test.each(["'9999-01-01'", "'infinity'", "now() - interval '1 year'"])(
    "la hora de confirmar la pone la base, aunque la web escriba %s", async (hora) => {
      await hasta(e, "por_confirmar");
      const preparar = ["GRANT SELECT, UPDATE ON x_autorizacion, x_cuenta TO vs010_app",
        `INSERT INTO x_cuenta (cliente_id, cuenta_x_id) VALUES ('${A.id}', '${CUENTA.id}')`];
      const [fila] = await sinDejarRastro(roles.arranque, preparar, async (tx: Prisma.TransactionClient) => {
        await pasarARol(tx, "vs010_app", { cliente: A.id, usuario: PRIMERA });
        return tx.$queryRawUnsafe<Array<{ de_ahora: boolean }>>(`UPDATE x_autorizacion
          SET estado = 'vigente', vence_en = NULL, confirmada_en = ${hora}
          RETURNING abs(extract(epoch FROM confirmada_en - clock_timestamp())) < 5 AS de_ahora`);
      });
      expect(fila).toEqual({ de_ahora: true });
    });

  test("la cuenta por confirmar no cambia", async () => {
    await hasta(e, "por_confirmar");
    const sql = "UPDATE x_autorizacion SET cuenta_x_id = '5'";
    expect(await rechazo("vs010_agente", sql)).toMatch(/la cuenta que se va a confirmar no cambia/);
  });

  test("el permiso guardado no se reescribe, y la versión solo la sube el agente de a uno", async () => {
    await hasta(e, "vigente");
    const reescribir = `UPDATE x_autorizacion SET permiso_sobre = ${OTRO_SOBRE}`;
    expect(await rechazo("vs010_agente", reescribir)).toMatch(/no se reescribe/);
    const saltar = "UPDATE x_autorizacion SET token_version = token_version + 2";
    expect(await rechazo("vs010_agente", saltar)).toMatch(/la versión del permiso/);
    const web = "UPDATE x_autorizacion SET token_version = token_version + 1";
    expect(await rechazo("vs010_app", web)).toMatch(/la versión del permiso/);
  });

  test("los retiros se cuentan de a uno", async () => {
    await (await hasta(e, "vigente")).web.pedirRetiro(uuid(1), "pedido");
    const sql = "UPDATE x_autorizacion SET retiros_enviados = retiros_enviados + 2";
    expect(await rechazo("vs010_agente", sql)).toMatch(/de a uno/);
  });

  test("las constancias no se borran", async () => {
    await hasta(e, "vigente");
    expect(await rechazo("vs010_agente", "UPDATE x_autorizacion SET confirmada_en = now() + interval '1 day'"))
      .toMatch(/esa constancia no se borra/);
    const marcada = ["UPDATE x_autorizacion SET revisar_en_x = true, permiso_sobrante = true"];
    for (const columna of ["revisar_en_x", "permiso_sobrante"]) {
      const sql = `UPDATE x_autorizacion SET ${columna} = false`;
      expect(await rechazo("vs010_agente", sql, PRIMERA, marcada), columna).toMatch(/esa constancia no se borra/);
    }
  });

  test("el migrador no cierra un retiro que nunca salió", async () => {
    await (await hasta(e, "vigente")).web.pedirRetiro(uuid(1), "pedido");
    const sql = "UPDATE x_autorizacion SET estado = 'cerrada'";
    expect(await rechazo("vs010_migrador", sql)).toMatch(/ese paso/);
  });

  describe("lo que X contestó al retiro", () => {
    const pedido = async () => void (await (await hasta(e, "vigente")).web.pedirRetiro(uuid(1), "pedido"));
    const LAS_DOS = `retiro_renovacion_en = now(), retiro_renovacion_estado = 200,
      retiro_acceso_en = now(), retiro_acceso_estado = 200`;
    const NINGUNA = "retiro_renovacion_en = NULL, retiro_acceso_en = NULL";
    const comprobada = (estado: number, hora = "now()") =>
      `retiro_comprobacion_en = ${hora}, retiro_comprobacion_estado = ${estado}`;
    const poner = (cambios: string) => `UPDATE x_autorizacion SET ${cambios}`;
    /** Lo de antes lo escribe el mismo agente: el disparador no deja a otro. */
    const trasConfirmar = (sql: string, antes = LAS_DOS) =>
      sinDejarRastro(roles.arranque, [], async (tx) => {
        await pasarARol(tx, "vs010_agente", { cliente: A.id, usuario: PRIMERA });
        await tx.$executeRawUnsafe(poner(antes));
        return intentar(tx, sql);
      });

    test.each(["vs010_app", "vs010_migrador"] as const)("%s no lo anota", async (rol) => {
      await pedido();
      expect(await rechazo(rol, poner(LAS_DOS))).toMatch(/solo lo anota el agente/);
    });

    test("fuera de por retirar tampoco lo anota el agente", async () => {
      await hasta(e, "vigente");
      expect(await rechazo("vs010_agente", poner(LAS_DOS))).toMatch(/solo lo anota el agente/);
    });

    test.each([
      ["sin comprobación", NINGUNA],
      ["con un 401", `${NINGUNA}, ${comprobada(401)}`],
      ["con un 503", `${NINGUNA}, ${comprobada(503)}`],
      ["solo una de las dos", `retiro_acceso_en = NULL, ${comprobada(200)}`],
      ["por otra hora", "retiro_renovacion_en = now() + interval '1 hour'"],
      ["por otro estado", "retiro_acceso_estado = 204"],
      ["subiendo solo la versión", `${NINGUNA}, token_version = token_version + 1`],
    ])("lo confirmado no se borra %s", async (_caso, cambios) => {
      await pedido();
      expect((await trasConfirmar(poner(cambios))).error).toMatch(/un retiro confirmado no se borra/);
    });

    test("un 2xx en la comprobación anula las dos", async () => {
      await pedido();
      expect(await trasConfirmar(poner(`${NINGUNA}, ${comprobada(200)}`))).toEqual({ filas: 1, error: "" });
    });

    test("un 2xx no se anota sin anular lo confirmado", async () => {
      await pedido();
      expect((await trasConfirmar(poner(comprobada(200)))).error).toMatch(/lo confirmado no vale/);
    });

    test("subir solo la versión no borra lo confirmado; guardar otro permiso, sí", async () => {
      await pedido();
      const quedan = (cambios: string) =>
        sinDejarRastro(roles.arranque, [], async (tx) => {
          await pasarARol(tx, "vs010_agente", { cliente: A.id, usuario: PRIMERA });
          await tx.$executeRawUnsafe(poner(LAS_DOS));
          await tx.$executeRawUnsafe(poner(cambios));
          const [f] = await tx.$queryRawUnsafe<Array<{ n: number }>>(
            "SELECT num_nonnulls(retiro_renovacion_en, retiro_acceso_en) AS n FROM x_autorizacion",
          );
          return f!.n;
        });
      expect(await quedan("token_version = token_version + 1")).toBe(2);
      expect(await quedan(`token_version = token_version + 1, permiso_sobre = ${OTRO_SOBRE}`)).toBe(0);
    });

    test.each([
      ["sin comprobar", ""],
      ["con un 200", `, ${NINGUNA}, ${comprobada(200)}`],
      ["con un 403", `, ${comprobada(403)}`],
      ["comprobado antes de confirmar", `, ${comprobada(401, "now() - interval '1 minute'")}`],
      ["comprobado sin margen", `, ${comprobada(401, "acceso_vence_en - interval '299 seconds'")}`],
      ["sin margen y moviendo el vencimiento",
        `, ${comprobada(401, "acceso_vence_en - interval '299 seconds'")}, acceso_vence_en = now() + interval '9 days'`],
    ])("%s no se cierra, salvo a revisar en X", async (_caso, cambios) => {
      await pedido();
      const cerrar = poner(`estado = 'cerrada'${cambios}`);
      expect((await trasConfirmar(cerrar)).error).toMatch(/se cierra a revisar en X/);
      expect(await trasConfirmar(`${cerrar}, revisar_en_x = true`)).toEqual({ filas: 1, error: "" });
    });

    test("con una sola confirmada el 401 no basta; con las dos y margen, sí", async () => {
      await pedido();
      const cerrar = poner(`estado = 'cerrada', ${comprobada(401, "acceso_vence_en - interval '5 minutes'")}`);
      const una = "retiro_renovacion_en = now(), retiro_renovacion_estado = 200";
      expect((await trasConfirmar(cerrar, una)).error).toMatch(/se cierra a revisar en X/);
      expect(await trasConfirmar(cerrar)).toEqual({ filas: 1, error: "" });
    });

    test("ni el migrador cierra sin comprobar y sin dejar la duda", async () => {
      await pedido();
      const enviado = ["UPDATE x_autorizacion SET retiros_enviados = 1"];
      const cerrar = "UPDATE x_autorizacion SET estado = 'cerrada'";
      expect(await rechazo("vs010_migrador", cerrar, PRIMERA, enviado)).toMatch(/se cierra a revisar en X/);
      expect(await rechazo("vs010_migrador", `${cerrar}, revisar_en_x = true`, PRIMERA, enviado)).toBe("");
    });

    test.each([
      ["una confirmación sin 2xx", "retiro_renovacion_en = now(), retiro_renovacion_estado = 400", /x_autorizacion_retiro_renovacion/],
      ["una confirmación sin estado", "retiro_acceso_en = now()", /x_autorizacion_retiro_acceso/],
      ["un error que no es un nombre", "retiro_acceso_estado = 400, retiro_acceso_error = 'Texto de X'", /x_autorizacion_retiro_acceso/],
      ["un estado imposible", "retiro_renovacion_estado = 700", /x_autorizacion_retiro_renovacion/],
      ["una comprobación sin hora", "retiro_comprobacion_estado = 401", /x_autorizacion_retiro_comprobacion/],
      ["una hora infinita", "retiro_comprobacion_en = 'infinity'", /x_autorizacion_retiro_legible/],
    ])("no entra %s", async (_caso, cambios, check) => {
      await pedido();
      expect(await rechazo("vs010_agente", poner(cambios))).toMatch(check);
    });
  });

  test("la hora del retiro la pone la base, mande lo que mande quien pueda escribirla", async () => {
    const { web } = await hasta(e, "vigente");
    for (const hora of ["now() - interval '8 days'", "now() + interval '30 days'"]) {
      await sinDejarRastro(roles.arranque, ["GRANT SELECT, UPDATE ON x_autorizacion TO vs010_app"], async (tx) => {
        await pasarARol(tx, "vs010_app", { cliente: A.id, usuario: PRIMERA });
        await tx.$executeRawUnsafe(`UPDATE x_autorizacion SET retiro_pedido_en = ${hora}`);
        await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
        const [antes] = await tx.$queryRawUnsafe<Array<{ hora: Date | null }>>(
          "SELECT retiro_pedido_en AS hora FROM x_autorizacion",
        );
        expect(antes!.hora, "fuera de por_retirar es nula").toBeNull();
        await pasarARol(tx, "vs010_app", { cliente: A.id, usuario: PRIMERA });
        await tx.$executeRawUnsafe(
          `UPDATE x_autorizacion SET estado = 'por_retirar', motivo = 'pedido', retiro_pedido_en = ${hora}`,
        );
        await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
        const [f] = await tx.$queryRawUnsafe<Array<{ deAhora: boolean }>>(
          `SELECT retiro_pedido_en BETWEEN now() - interval '1 minute' AND clock_timestamp() AS "deAhora"
           FROM x_autorizacion`,
        );
        expect(f!.deAhora, hora).toBe(true);
      });
    }
    await web.pedirRetiro(uuid(1), "pedido");
    const despues = "UPDATE x_autorizacion SET retiro_pedido_en = now() + interval '1 day'";
    expect(await rechazo("vs010_app", despues)).toMatch(/la hora del retiro no cambia/);
  });

  /** Con los permisos de verdad de la web, sin agregar ninguno. */
  const comoWeb = (sql: string): Promise<string> =>
    sinDejarRastro(roles.arranque, [], async (tx) => {
      await pasarARol(tx, "vs010_app", { cliente: A.id, usuario: PRIMERA });
      return (await intentar(tx, sql)).error;
    });

  const DATOS_DEL_PERMISO = [
    ["llave_version", "2"],
    ["permisos", "ARRAY['offline.access','users.read','tweet.read']"],
    ["acceso_vence_en", "now() + interval '30 days'"],
    ["acceso_emitido_en", "now() + interval '1 day'"],
  ] as const;

  describe.each(["vigente", "por_retirar"] as const)("la web en «%s»", (estado) => {
    test.each(DATOS_DEL_PERMISO)("no cambia «%s» sin cambiar el permiso", async (columna, valor) => {
      const { web } = await hasta(e, "vigente");
      if (estado === "por_retirar") await web.pedirRetiro(uuid(1), "pedido");
      const sql = `UPDATE x_autorizacion SET ${columna} = ${valor}`;
      expect(await comoWeb(sql)).toMatch(/el permiso y sus datos cambian juntos/);
    });
  });

  test("la web no escribe la hora del retiro", async () => {
    await hasta(e, "vigente");
    const sql = `UPDATE x_autorizacion SET estado = 'por_retirar', motivo = 'pedido',
      retiro_pedido_en = now() + interval '30 days'`;
    expect(await comoWeb(sql)).toMatch(/permission denied/);
  });

  test("la cuenta fija no cambia de id: cambiar es borrar e insertar, sin heredar la marca de dueña", async () => {
    await hasta(e, "vigente");
    await e.marcarDuena(A.id);
    const sql = "UPDATE x_cuenta SET cuenta_x_id = '5'";
    expect(await rechazo("vs010_migrador", sql)).toMatch(/la cuenta fija no cambia/);
    await e.fijarCuenta(A.id, "5");
    const [c] = await roles.arranque.$queryRawUnsafe<Array<{ duena: boolean }>>(
      `SELECT es_duena AS duena FROM x_cuenta WHERE cliente_id = '${A.id}'`,
    );
    expect(c!.duena).toBe(false);
  });
});

const lineas = () =>
  roles.arranque.$queryRawUnsafe<Array<{ accion: string; actor: string | null; motivo: string | null }>>(
    `SELECT accion, actor_id::text AS actor, detalle->>'motivo' AS motivo FROM auditoria
     WHERE accion LIKE 'X\\_%' ORDER BY en, accion`,
  );

describe("la auditoría", () => {
  let e: Escenario;
  beforeEach(async () => void (e = await escenario()));

  test("conectar, pedir el retiro, sobrante y cerrar: acción y actor", async () => {
    const { web, agente } = await hasta(e, "vigente");
    await agente.tomarRenovacion(uuid(2), uuid(1), 1);
    await agente.terminarRenovacion(uuid(2), { clase: "incierta" });
    await roles.arranque.$executeRawUnsafe("UPDATE x_autorizacion SET proximo_en = NULL");
    await agente.tomarRenovacion(uuid(3), uuid(1), 1);
    await agente.guardarRenovacion(uuid(3), permiso("q", new Date(Date.now() + 3_600_000)));
    await web.pedirRetiro(uuid(1), "pedido");
    await agente.tomarRetiro(uuid(4));
    await agente.terminarRetiro(uuid(4), RETIRO.hecho(new Date()));
    expect((await lineas()).map((l) => [l.accion, l.actor])).toEqual([
      ["X_CONECTADA", PRIMERA],
      ["X_PERMISO_SOBRANTE", null],
      ["X_RETIRO_PEDIDO", PRIMERA],
      ["X_CERRADA", null],
      ["X_REVISAR_EN_X", null],
    ]);
  });

  test("lo vencido no se atribuye a quien pasaba por ahí", async () => {
    await hasta(e, "identificando");
    await roles.arranque.$executeRawUnsafe("UPDATE x_autorizacion SET vence_en = now() - interval '1 second'");
    await e.web(A.id, SEGUNDA).guardarIntento(intento(2));
    expect(await lineas()).toEqual([{ accion: "X_RETIRO_PEDIDO", actor: null, motivo: "sin_respuesta" }]);
  });

  test("un canje vencido tampoco tiene autor", async () => {
    const web = e.web(A.id, PRIMERA);
    await web.guardarIntento(intento(1));
    await web.tomarIntento(huellas(1), true);
    await roles.arranque.$executeRawUnsafe("UPDATE x_autorizacion SET vence_en = now() - interval '1 second'");
    await e.web(A.id, SEGUNDA).guardarIntento(intento(2));
    expect((await lineas()).map((l) => [l.accion, l.actor, l.motivo])).toEqual([
      ["X_CERRADA", null, "canje_incierto"],
      ["X_REVISAR_EN_X", null, "canje_incierto"],
    ]);
  });

  test.each(["vs010_app", "vs010_agente"] as const)("%s no podría escribir una línea X_ a mano ni con el permiso devuelto", async (rol) => {
    const acciones = ["X_CONECTADA", "X_RETIRO_PEDIDO", "X_CERRADA", "X_REVISAR_EN_X", "X_PERMISO_SOBRANTE"];
    await sinDejarRastro(roles.arranque, [...CON_AUDITORIA], async (tx) => {
      await pasarARol(tx, rol, { cliente: A.id, usuario: PRIMERA });
      for (const accion of acciones) {
        const actor = rol === "vs010_app" ? `'${PRIMERA}'` : "NULL";
        const sql = `INSERT INTO auditoria (cliente_id, actor_id, accion) VALUES ('${A.id}', ${actor}, '${accion}')`;
        expect((await intentar(tx, sql)).error, accion).toMatch(/row-level security/);
      }
    });
  });
});

const clave = (id: string) => `vs010:conexion-x:${id}`;

/** Cuántos esperan ESE bloqueo, no cualquiera. */
async function esperando(id: string): Promise<number> {
  const [n] = await roles.arranque.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND objsubid = 1
       AND ((classid::bigint << 32) | objid::bigint) = hashtextextended('${clave(id)}', 0)`,
  );
  return n!.n;
}

async function hastaQueEspere(id: string): Promise<void> {
  for (let i = 0; i < 300; i += 1) {
    if ((await esperando(id)) > 0) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("nadie quedó esperando el bloqueo");
}

/** Toma el bloqueo desde otra conexión y mira que la operación se quede esperándolo. */
async function seDetiene(operacion: () => Promise<unknown>, id: string = A.id): Promise<void> {
  let pendiente: Promise<unknown> | undefined;
  await roles.arranque.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtextextended('${clave(id)}', 0))`);
      pendiente = operacion();
      pendiente.catch(() => {});
      await hastaQueEspere(id);
    },
    { timeout: 15_000 },
  );
  await pendiente;
}

describe("el bloqueo del cliente", () => {
  let e: Escenario;
  beforeEach(async () => void (e = await escenario()));

  test("empezar lo espera", async () => {
    await seDetiene(() => e.web(A.id, PRIMERA).guardarIntento(intento(1)));
  });

  test("sin cliente no se toma: lanza antes de llegar a la base", async () => {
    const toma = roles.arranque.$transaction((tx) => bloquearConexion(tx, ""));
    await expect(toma).rejects.toThrow(/Falta el cliente/);
  });

  test("un id escrito en mayúsculas toma el mismo bloqueo", async () => {
    const id = "abcdefab-0000-4000-8000-000000000001";
    await seDetiene(() => roles.agentes[0]!.$transaction((tx) => bloquearConexion(tx, id.toUpperCase())), id);
  });

  test("la baja del cliente también", async () => {
    await sembrarConexion(roles.arranque);
    await roles.arranque.$executeRawUnsafe(
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${A.id}', 1, '{}', 'ficticia')`,
    );
    await seDetiene(() => conMigrador((tx) => bajaEnTransaccion(tx, A.id)));
  });
});
