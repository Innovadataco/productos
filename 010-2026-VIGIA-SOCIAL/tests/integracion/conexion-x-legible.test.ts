/**
 * Nada que la web pueda escribir deja una fila que el agente o la baja no puedan leer, ni alarga un plazo. Y si
 * una fila así existiera, no frena a las demás.
 */
import { randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import { bajaEnTransaccion } from "@/comandos/baja";
import { crearAlmacenAgenteBase } from "@/conexion-x/almacen-agente-base";
import { crearAlmacenBajaBase } from "@/conexion-x/baja-base";
import { abrirCifradorDePermiso } from "@/conexion-x/cifrar-permiso";
import { retirarPendientes } from "@/conexion-x/retirar-pendientes";
import { AJUSTES_CONEXION, type EstadoFila } from "@/conexion-x/tipos";
import { conClienteDeAgente } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import { crearContador } from "@/gasto/contador";
import { Secreto } from "@/x/secreto";
import { APP } from "../unit/conexion-x/apoyo/montaje";
import { dependencias, xQueRetira } from "../unit/x/apoyo/x-simulado";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES, sembrarConexion, sembrarFilasX } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const [A] = CLIENTES;
const [QUIEN] = A.usuarios;
const PERMISOS = "ARRAY['tweet.read','users.read','offline.access']";
const SOBRE = `'{"v":1,"kid":"v1","iv":"aXY=","tag":"dGFn","ct":"x"}'::jsonb`;
const EN_UNA_HORA = "now() + interval '1 hour'";

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 1);
});
beforeEach(async () => void (await sembrarConexion(arranque)));
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, agente].map((db) => db?.$disconnect()));
});

const sinDisparadores = (...sentencias: string[]) =>
  arranque.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
    for (const sql of sentencias) await tx.$executeRawUnsafe(sql);
  });

const sembrar = (estado: EstadoFila) => arranque.$transaction(async (tx) => {
  await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
  await sembrarFilasX(tx, A, 0, estado);
});

type Rol = "vs010_app" | "vs010_agente" | "vs010_migrador";

/** El error con los permisos de verdad de ese rol, sin agregar ninguno. Se deshace. */
const como = (rol: Rol, sql: string): Promise<string> =>
  sinDejarRastro(arranque, [], async (tx) => {
    await pasarARol(tx, rol, { cliente: A.id, usuario: QUIEN });
    return (await intentar(tx, sql)).error;
  });

/** Guardar el canje como lo hace la web, con lo que se quiera cambiar. */
function canje(cambios: Partial<Record<string, string>> = {}): string {
  const valores = {
    estado: "'identificando'", permiso_sobre: SOBRE, llave_version: "1", permisos: PERMISOS,
    acceso_vence_en: EN_UNA_HORA, acceso_emitido_en: "now()", vence_en: EN_UNA_HORA, ...cambios,
  };
  return `UPDATE x_autorizacion SET ${Object.entries(valores).map(([c, v]) => `${c} = ${v}`).join(", ")}`;
}

const alta = (creadaEn: string) => `INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, estado, vence_en)
  VALUES ('${randomUUID()}', '${A.id}', '${QUIEN}', ${creadaEn}, 'canjeando', ${EN_UNA_HORA})`;

const intento = (creado: string, vence: string) => `INSERT INTO x_intento (id, cliente_id, usuario_id, state_huella,
  sesion_huella, verificador_sobre, llave_version, creado_en, vence_en) VALUES ('${randomUUID()}', '${A.id}',
  '${QUIEN}', decode(repeat('ab', 32), 'hex'), decode(repeat('ab', 32), 'hex'), ${SOBRE}, 1, ${creado}, ${vence})`;

describe("lo que la web no puede escribir: un valor que después no se pueda leer", () => {
  test("el control: el canje bueno entra", async () => {
    await sembrar("canjeando");
    expect(await como("vs010_app", canje())).toBe("");
  });

  test.each([
    ["x_autorizacion_llave_version", { llave_version: "0" }],
    ["x_autorizacion_sobre_objeto", { permiso_sobre: "'false'::jsonb" }],
    ["x_autorizacion_permisos_lista", { permisos: `ARRAY[${PERMISOS}]` }],
    ["x_autorizacion_acceso_vence_en_legible", { acceso_vence_en: "'infinity'" }],
    ["x_autorizacion_acceso_emitido_en_legible", { acceso_emitido_en: "'-infinity'" }],
    ["x_autorizacion_vence_en_legible", { vence_en: "'294000-01-01'" }],
  ])("en el canje, %s", async (restriccion, cambio) => {
    await sembrar("canjeando");
    expect(await como("vs010_app", canje(cambio))).toContain(restriccion);
  });

  test("al empezar, x_autorizacion_creada_en_legible", async () => {
    await sembrar("cerrada");
    expect(await como("vs010_app", alta("'20000-01-01'"))).toContain("x_autorizacion_creada_en_legible");
  });

  test("al confirmar, x_autorizacion_confirmada_en_legible", async () => {
    await sembrar("por_confirmar");
    const sql = "UPDATE x_autorizacion SET estado = 'vigente', vence_en = NULL, confirmada_en = 'infinity'";
    expect(await como("vs010_app", sql)).toContain("x_autorizacion_confirmada_en_legible");
  });

  // Fuera de un solo límite cada vez: el plazo del intento ya une las dos fechas.
  test.each([
    ["x_intento_creado_en_legible", "'0001-12-31 23:58+00 BC'", "'0001-01-01 00:03+00'"],
    ["x_intento_vence_en_legible", "'9999-12-31 23:58+00'", "'10000-01-01 00:03+00'"],
  ])("en el intento, %s", async (restriccion, creado, vence) => {
    expect(await como("vs010_app", intento(creado, vence))).toContain(restriccion);
  });
});

/** Un objeto cuyo texto en la base mide exactamente `bytes`: `{"ct": "…"}` son 10 más el relleno. */
const sobreDe = (bytes: number) => `jsonb_build_object('ct', repeat('x', ${bytes - 10}))`;

describe("el tamaño de lo cifrado que la web puede guardar", () => {
  test("el sobre del permiso: 16.384 bytes entran y uno más no", async () => {
    await sembrar("canjeando");
    expect(await como("vs010_app", canje({ permiso_sobre: sobreDe(16_384) }))).toBe("");
    expect(await como("vs010_app", canje({ permiso_sobre: sobreDe(16_385) }))).toContain("x_autorizacion_sobre_largo");
  });

  test("el sobre del verificador: 512 bytes entran y uno más no", async () => {
    const con = (bytes: number) => intento("now()", "now() + interval '5 minutes'").replace(SOBRE, sobreDe(bytes));
    expect(await como("vs010_app", con(512))).toBe("");
    expect(await como("vs010_app", con(513))).toContain("x_intento_verificador_largo");
  });

  test("los tokens más largos que se aceptan de X, ya cifrados, caben", async () => {
    await sembrar("canjeando");
    const llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
    const { sobre } = generarLlaveCliente(A.id, 1, llavero);
    const cifrador = abrirCifradorDePermiso({ clienteId: A.id, version: 1, sobre, llavero });
    // 4.096 bytes cada uno, el tope de `@/x/oauth`.
    const largo = new Secreto("t".repeat(4_096));
    const cifrado = cifrador.cifrarPermiso(randomUUID(), { acceso: largo, renovacion: largo });
    const verificador = cifrador.cifrarVerificador(randomUUID(), new Secreto("v".repeat(43)));
    expect(await como("vs010_app", canje({ permiso_sobre: `'${JSON.stringify(cifrado)}'::jsonb` }))).toBe("");
    const alta = intento("now()", "now() + interval '5 minutes'")
      .replace(SOBRE, `'${JSON.stringify(verificador)}'::jsonb`);
    expect(await como("vs010_app", alta)).toBe("");
  });
});

describe("plazos y constancias", () => {
  test.each(["canjeando", "identificando", "por_confirmar"] as const)(
    "en %s el plazo se acorta pero no se alarga",
    async (estado) => {
      await sembrar(estado);
      const mover = (cuanto: string) => `UPDATE x_autorizacion SET vence_en = vence_en ${cuanto}`;
      expect(await como("vs010_app", mover("+ interval '1 second'"))).toMatch(/el plazo no se alarga/);
      expect(await como("vs010_app", mover("- interval '1 minute'"))).toBe("");
    },
  );

  test.each(["identificando", "por_confirmar", "por_retirar"] as const)(
    "en %s no se anota una confirmación",
    async (estado) => {
      await sembrar(estado);
      const sql = "UPDATE x_autorizacion SET confirmada_en = now()";
      expect(await como("vs010_app", sql)).toMatch(/la confirmación solo se anota al confirmar/);
    },
  );

  test.each(["vs010_agente", "vs010_migrador"] as const)("%s tampoco cambia la llave sin el permiso", async (rol) => {
    await sembrar("vigente");
    const sql = "UPDATE x_autorizacion SET llave_version = 2";
    expect(await como(rol, sql)).toMatch(/el permiso y sus datos cambian juntos/);
  });
});

const hondo = `{"a":${"[".repeat(200)}${"]".repeat(200)}}`;
/** Cosas que una fila podría traer y que rompían su lectura o su uso. */
const MALAS = [
  ["la llave en 0", "llave_version = 0"],
  ["un sobre que no es un objeto", "permiso_sobre = 'false'::jsonb"],
  ["un número que no cabe", `permiso_sobre = '{"a":1e400}'::jsonb`],
  ["un sobre demasiado hondo", `permiso_sobre = '${hondo}'::jsonb`],
] as const;
const QUITADAS = ["x_autorizacion_llave_version", "x_autorizacion_sobre_objeto"];

/** Sin los CHECK mientras dura la prueba, para sembrar la fila que ellos impiden. */
async function sinSusCheck(prueba: () => Promise<void>): Promise<void> {
  const puestas = await arranque.$queryRaw<Array<{ nombre: string; def: string }>>`
    SELECT conname::text AS nombre, pg_get_constraintdef(oid) AS def FROM pg_constraint
    WHERE conrelid = 'public.x_autorizacion'::regclass AND conname = ANY(string_to_array(${QUITADAS.join(",")}, ','))`;
  for (const c of puestas) await arranque.$executeRawUnsafe(`ALTER TABLE x_autorizacion DROP CONSTRAINT ${c.nombre}`);
  try {
    await prueba();
  } finally {
    await vaciarBase(arranque);
    for (const c of puestas) {
      await arranque.$executeRawUnsafe(`ALTER TABLE x_autorizacion ADD CONSTRAINT ${c.nombre} ${c.def}`);
    }
  }
}

const colaEn = (ahora: () => Date) =>
  crearAlmacenAgenteBase({
    clienteId: A.id, ahora, ajustes: AJUSTES_CONEXION,
    enTransaccion: (fn) => conClienteDeAgente(A.id, fn, agente),
  });

describe("una fila que no se puede usar", () => {
  test.each(MALAS)("con %s delante, la buena se retira; la mala se abandona y la baja pasa", (_caso, mal) =>
    sinSusCheck(async () => {
      await sembrar("por_retirar");
      await arranque.$executeRawUnsafe(
        `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${A.id}', 1, '{}', 'ficticia')`,
      );
      const llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
      const { sobre } = generarLlaveCliente(A.id, 1, llavero);
      const cifrador = abrirCifradorDePermiso({ clienteId: A.id, version: 1, sobre, llavero });
      const buena = randomUUID();
      const tokens = { acceso: new Secreto("acceso-inventado"), renovacion: new Secreto("renovacion-inventada") };
      await sinDisparadores(
        `UPDATE x_autorizacion SET ${mal} WHERE cliente_id = '${A.id}'`,
        `INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden, estado, motivo, permiso_sobre,
           llave_version, permisos, acceso_vence_en, acceso_emitido_en, retiro_pedido_en)
         VALUES ('${buena}', '${A.id}', '${QUIEN}', now(), 2, 'por_retirar', 'pedido',
           '${JSON.stringify(cifrador.cifrarPermiso(buena, tokens))}'::jsonb, 1, ${PERMISOS}, ${EN_UNA_HORA}, now(), now())`,
      );
      let ahora = new Date();
      const fetch = xQueRetira();
      const contador = crearContador({
        clienteId: A.id, ahora: () => ahora, enTransaccion: (fn) => conClienteDeAgente(A.id, fn, agente),
      });
      const ronda = () =>
        retirarPendientes({
          almacen: colaEn(() => ahora), cifrador, app: APP, ajustes: AJUSTES_CONEXION, nuevoId: randomUUID,
          x: dependencias(fetch, { ahora: () => ahora }).d,
          registro: { warn: () => {}, error: () => {} }, contador,
        });
      const estados = () =>
        arranque.$queryRawUnsafe<Array<{ estado: string; revisar: boolean }>>(
          `SELECT estado, revisar_en_x AS revisar FROM x_autorizacion WHERE cliente_id = '${A.id}' ORDER BY orden`,
        );
      const baja = () => conMigrador((tx) => bajaEnTransaccion(tx, A.id));
      await ronda();
      expect(await estados()).toEqual([{ estado: "por_retirar", revisar: false }, { estado: "cerrada", revisar: false }]);
      await expect(baja()).rejects.toThrow(/conexión con X sin retirar/);
      ahora = new Date(ahora.getTime() + AJUSTES_CONEXION.abandonoRetiroMs + 60_000);
      await ronda();
      expect((await estados())[0]).toEqual({ estado: "cerrada", revisar: true });
      await baja();
    }),
  );

  test.each(MALAS)("con %s, identificar, leer, renovar y el corte de la baja no lanzan", (_caso, mal) =>
    sinSusCheck(async () => {
      const cola = colaEn(() => new Date());
      await sembrar("identificando");
      await sinDisparadores(`UPDATE x_autorizacion SET ${mal}`);
      await expect(cola.tomarIdentificacion(randomUUID())).resolves.not.toBeNull();
      await vaciarBase(arranque);
      await sembrarConexion(arranque);
      await sembrar("vigente");
      await sinDisparadores(`UPDATE x_autorizacion SET ${mal}`);
      const vigente = await cola.vigente();
      expect(vigente).not.toBeNull();
      await expect(cola.tomarRenovacion(randomUUID(), vigente!.id, vigente!.version)).resolves.not.toThrow();
      const corte = crearAlmacenBajaBase({ clienteId: A.id, ahora: () => new Date(), enTransaccion: (fn) => conMigrador(fn) });
      await expect(corte.cortar()).resolves.toHaveLength(1);
    }),
  );
});
