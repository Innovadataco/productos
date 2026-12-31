/**
 * Las funciones del acceso con llave (migración 0019), con los roles reales: qué otorgan, qué rechazan y que un rechazo
 * a mitad no deja nada a medias. El tiempo se siembra. Datos inventados.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { completarEntrada, completarRegistro, leerLlave as leerLlaveDeIngreso } from "@/db/ingreso";
import {
  anotar,
  auditoriaDeCuenta,
  bytesAlAzar,
  crearEnlace,
  DURACION_DE_ENLACE_MIN,
  enMinutos,
  entrar,
  entradaCon,
  fotoDelAcceso,
  leerLlave,
  mirar,
  OTRO_RP_ID,
  registrar,
  registroPara,
  RP_ID,
  sembrarEnlace,
  sembrarLlave,
  sesionesDeAcceso,
  type Entrada,
  type Registro,
  type SiembraDeEnlace,
  type SiembraDeLlave,
} from "./apoyo/acceso";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { conHoraPorDelante, esperaParaNoPartirLaHora } from "./apoyo/reloj";
import { desenlace, huellaAlAzar, sembrarSesion, VIDA_MAXIMA_MIN, type Siembra } from "./apoyo/sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const OTRO_CLIENTE = uuidDe("d");
const CLIENTE_DE_BAJA = uuidDe("e");
const USUARIO = uuidDe("f");
const OTRO = uuidDe("9");
const ADMIN = uuidDe("8");
const DE_BAJA = uuidDe("6");
const RECHAZO = /V1001.*acceso rechazado/;

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;
let ingreso: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
  ingreso = conectar("INGRESO", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Beta Ficticio'), ('${OTRO_CLIENTE}', 'Alfa Ficticio')`,
    `INSERT INTO cliente (id, nombre, estado, baja_en) VALUES ('${CLIENTE_DE_BAJA}', 'Gama Ficticio', 'baja', now())`,
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'uno@ejemplo.example'), ('${OTRO}', 'otro@ejemplo.example'),
       ('${ADMIN}', 'admin@ejemplo.example')`,
    `INSERT INTO usuario (id, correo, estado) VALUES ('${DE_BAJA}', 'baja@ejemplo.example', 'baja')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${USUARIO}', 'ejecutivo'),
       ('${CLIENTE_DE_BAJA}', '${USUARIO}', 'ejecutivo')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente, ingreso].map((db) => db?.$disconnect()));
});

const llave = (cambios: Partial<SiembraDeLlave> = {}) => sembrarLlave(migrador, { usuario: USUARIO, ...cambios });
const enlace = (cambios: Partial<SiembraDeEnlace> = {}) => sembrarEnlace(migrador, { usuario: USUARIO, ...cambios });
const sesion = (cambios: Partial<Siembra> = {}) => sembrarSesion(migrador, { usuario: USUARIO, ...cambios });
const foto = () => fotoDelAcceso(arranque);
const uno = async <T>(sql: Prisma.Sql): Promise<T> => (await arranque.$queryRaw<T[]>(sql))[0]!;

/** Exige el rechazo propio y que nada haya cambiado. */
async function rechazaSinTocar(pedido: () => Promise<unknown>): Promise<void> {
  const antes = await foto();
  await expect(pedido()).rejects.toThrow(RECHAZO);
  expect(await foto()).toBe(antes);
}

/** Los enlaces que no sirven. Todos tienen que responder igual que uno inventado. */
const ENLACES_MALOS: Array<[string, () => Promise<Buffer>]> = [
  ["vencido", async () => (await enlace({ creadoHace: DURACION_DE_ENLACE_MIN + 1 })).huella],
  ["usado", async () => (await enlace({ cierre: "usado" })).huella],
  ["reemplazado", async () => (await enlace({ cierre: "reemplazado" })).huella],
  ["revocado", async () => (await enlace({ cierre: "revocado" })).huella],
  ["de un usuario de baja", async () => (await enlace({ usuario: DE_BAJA })).huella],
  // Con uno vivo en la base: el inventado no puede dar con «cualquiera».
  ["inventado", async () => (await enlace({ usuario: OTRO }), huellaAlAzar())],
];

/** Los retos que la base no admite por su vencimiento. */
const RETOS_MALOS: Array<[string, () => Partial<Registro>]> = [
  ["vencido", () => ({ retoVence: enMinutos(-1) })],
  ["con más de 10 minutos por delante", () => ({ retoVence: enMinutos(11) })],
];

describe("quién ejecuta cada función nueva", () => {
  const H = "decode(repeat('ab', 32), 'hex')";
  const U = `'${USUARIO}'::uuid`;
  const LLAMADAS: Record<string, string> = {
    mirar: `SELECT * FROM vs010_enlace_mirar(${H}, 'x')`,
    registrar: `SELECT vs010_registro_completar(${H}, ${H}, now(), ${H}, ${H}, -7, 0, ${H}, 'x', 'celular', true, ${H}, 1, 1)`,
    leer: `SELECT * FROM vs010_llave_leer(${H}, 'x')`,
    entrar: `SELECT vs010_entrada_completar(${H}, 'x', ${H}, now(), 0, ${H}, 1, 1)`,
    anotar: `SELECT vs010_intento_anotar('entrada', 'contador', ${H}, NULL)`,
    purgar: "SELECT vs010_cuenta_purgar()",
    clientes: `SELECT * FROM vs010_sesion_clientes(${H})`,
    abrir: `SELECT vs010_sesion_abrir(${U}, ${U}, ${H}, 60, 10)`,
    gastar: `SELECT vs010_reto_gastar(${H}, 'entrada', now() + interval '1 minute')::text`,
    crear: `SELECT vs010_enlace_crear(${U}, ${H}, NULL)`,
    revocar: `SELECT * FROM vs010_llaves_revocar(${U}, NULL, NULL)`,
  };

  test.each([
    ["vs010_app", () => app, ["clientes"]],
    ["vs010_agente", () => agente, []],
    ["vs010_ingreso", () => ingreso, ["mirar", "registrar", "leer", "entrar", "anotar", "purgar"]],
  ] as const)("%s: solo ejecuta lo suyo", async (_rol, db, permitidas) => {
    for (const [nombre, sentencia] of Object.entries(LLAMADAS)) {
      const { error } = await desenlace(db().$queryRawUnsafe(sentencia));
      if ((permitidas as readonly string[]).includes(nombre)) expect(error, nombre).not.toMatch(/permission denied/);
      else expect(error, nombre).toMatch(/permission denied/);
    }
  });
});

describe("cómo llega el rechazo a TypeScript", () => {
  test("Prisma lo entrega como P2010 con el código y el mensaje en meta", async () => {
    const error: unknown = await entrar(ingreso, entradaCon(bytesAlAzar())).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect(error).toMatchObject({ code: "P2010", meta: { code: "V1001", message: "ERROR: acceso rechazado" } });
  });
});

describe("vs010_enlace_mirar", () => {
  test("un enlace vivo de quien no tiene llaves: una fila sin identificador y sin excluidas", async () => {
    const { huella } = await enlace();
    expect(await mirar(ingreso, huella)).toEqual([{ identificador: null, excluidas: [] }]);
  });

  test("excluye solo las llaves vivas, suyas y del dominio, y repite su identificador", async () => {
    const identificador = bytesAlAzar();
    const viva = await llave({ identificador });
    const deOtroDominio = await llave({ identificador, rpId: OTRO_RP_ID });
    await llave({ identificador, revocada: true });
    await llave({ usuario: OTRO });
    const { huella } = await enlace();
    const [fila] = await mirar(ingreso, huella);
    expect(fila!.identificador).toEqual(identificador);
    expect(fila!.excluidas).toEqual([viva.credencial]);
    expect((await mirar(ingreso, huella, OTRO_RP_ID))[0]!.excluidas).toEqual([deOtroDominio.credencial]);
  });

  test("con la llave revocada, el identificador se reutiliza", async () => {
    const { identificador } = await llave({ revocada: true });
    const { huella } = await enlace();
    expect(await mirar(ingreso, huella)).toEqual([{ identificador, excluidas: [] }]);
  });

  test.each(ENLACES_MALOS)("un enlace %s: ninguna fila", async (_caso, sembrar) => {
    expect(await mirar(ingreso, await sembrar())).toEqual([]);
  });

  test("mirar varias veces no escribe ni gasta el enlace", async () => {
    const { huella } = await enlace();
    const antes = await foto();
    await mirar(ingreso, huella);
    await mirar(ingreso, huella);
    expect(await foto()).toBe(antes);
    await expect(registrar(ingreso, registroPara(huella))).resolves.toBeInstanceOf(Date);
  });
});

describe("vs010_registro_completar", () => {
  test("gasta enlace y reto, guarda la llave, abre la sesión y audita", async () => {
    const { id: enlaceId, huella } = await enlace();
    const pedido = registroPara(huella, { contador: 7, equipo: "computador" });
    const vence = await registrar(ingreso, pedido);

    const guardada = await uno<Record<string, unknown>>(Prisma.sql`
      SELECT id::text AS id, usuario_id::text AS usuario, credencial, clave_publica, algoritmo, contador, identificador,
             rp_id, equipo, sincronizable, revocada_en FROM llave_acceso`);
    expect(guardada).toMatchObject({
      usuario: USUARIO,
      credencial: pedido.credencial,
      clave_publica: pedido.clavePublica,
      algoritmo: pedido.algoritmo,
      contador: 7n,
      identificador: pedido.identificador,
      rp_id: RP_ID,
      equipo: "computador",
      sincronizable: true,
      revocada_en: null,
    });
    const cerrado = await uno<{ cierre: string; con_hora: boolean }>(
      Prisma.sql`SELECT cierre, cerrado_en IS NOT NULL AS con_hora FROM enlace_acceso`,
    );
    expect(cerrado).toEqual({ cierre: "usado", con_hora: true });
    const reto = await uno<{ huella: Buffer; proposito: string }>(Prisma.sql`SELECT huella, proposito FROM reto_gastado`);
    expect(reto).toEqual({ huella: pedido.reto, proposito: "registro" });
    expect(await sesionesDeAcceso(arranque)).toEqual([
      { usuario: USUARIO, llave: guardada.id, huella: pedido.sesion, cerrada: null },
    ]);
    const creada = await uno<{ vence: Date }>(Prisma.sql`SELECT vence_en AS vence FROM sesion`);
    expect(vence).toEqual(creada.vence);
    expect(await auditoriaDeCuenta(arranque)).toEqual(
      expect.arrayContaining([
        { usuario: USUARIO, actor: null, llave: guardada.id, enlace: enlaceId, accion: "LLAVE_REGISTRADA" },
        { usuario: USUARIO, actor: null, llave: guardada.id, enlace: null, accion: "SESION_ABIERTA" },
      ]),
    );
    expect(await auditoriaDeCuenta(arranque)).toHaveLength(2);
  });

  test.each(ENLACES_MALOS)("con un enlace %s rechaza igual y no toca nada", async (_caso, sembrar) => {
    const huella = await sembrar();
    await rechazaSinTocar(() => registrar(ingreso, registroPara(huella)));
  });

  test.each(RETOS_MALOS)("con un reto %s rechaza y el enlace sigue vivo", async (_caso, cambios) => {
    const { huella } = await enlace();
    await rechazaSinTocar(() => registrar(ingreso, registroPara(huella, cambios())));
    await expect(registrar(ingreso, registroPara(huella))).resolves.toBeInstanceOf(Date);
  });

  test("un reto ya gastado rechaza y el enlace sigue vivo", async () => {
    const primero = registroPara((await enlace()).huella);
    await registrar(ingreso, primero);
    const { huella } = await enlace({ usuario: OTRO });
    await rechazaSinTocar(() => registrar(ingreso, registroPara(huella, { reto: primero.reto })));
    await expect(registrar(ingreso, registroPara(huella))).resolves.toBeInstanceOf(Date);
  });

  test("una credencial que ya existe rechaza y el enlace sigue vivo", async () => {
    const { credencial } = await llave({ usuario: OTRO });
    const { huella } = await enlace();
    await rechazaSinTocar(() => registrar(ingreso, registroPara(huella, { credencial })));
  });

  test("el identificador de otra persona no se admite", async () => {
    const { identificador } = await llave({ usuario: OTRO });
    const { huella } = await enlace();
    await rechazaSinTocar(() => registrar(ingreso, registroPara(huella, { identificador })));
  });

  test("quien ya tiene llaves registra con su mismo identificador, y con otro no", async () => {
    const { identificador } = await llave();
    const { huella } = await enlace();
    await rechazaSinTocar(() => registrar(ingreso, registroPara(huella)));
    await expect(registrar(ingreso, registroPara(huella, { identificador }))).resolves.toBeInstanceOf(Date);
  });

  test("con la llave y el enlace de otra persona en la base, solo toca lo suyo", async () => {
    await llave({ usuario: OTRO });
    const ajeno = await enlace({ usuario: OTRO });
    const { huella } = await enlace();
    await registrar(ingreso, registroPara(huella));
    const abiertos = await arranque.$queryRaw<Array<{ id: string }>>`
      SELECT id::text AS id FROM enlace_acceso WHERE cerrado_en IS NULL`;
    expect(abiertos).toEqual([{ id: ajeno.id }]);
  });

  // Fallos que no son un rechazo previsto (un dato que la base no admite): tampoco dejan nada a medias.
  test.each([
    ["una sesión de más de 8 horas", { vida: VIDA_MAXIMA_MIN + 1 }, /sesion_vida_tope/],
    ["un algoritmo fuera de la lista", { algoritmo: -35 }, /llave_acceso_algoritmo_lista/],
  ])("con %s falla a mitad y todo queda como estaba", async (_caso, cambios, motivo) => {
    const { huella } = await enlace();
    const antes = await foto();
    await expect(registrar(ingreso, registroPara(huella, cambios))).rejects.toThrow(motivo);
    expect(await foto()).toBe(antes);
  });
});

describe("vs010_llave_leer", () => {
  test("la llave viva, del dominio y de un usuario activo: clave, contador e identificador", async () => {
    const sembrada = await llave({ contador: 3 });
    expect(await leerLlave(ingreso, sembrada.credencial)).toEqual([
      { clave_publica: sembrada.clavePublica, contador: 3n, identificador: sembrada.identificador },
    ]);
  });

  test.each([
    ["revocada", { revocada: true }, RP_ID],
    ["de otro dominio", { rpId: OTRO_RP_ID }, RP_ID],
    ["de un usuario de baja", { usuario: DE_BAJA }, RP_ID],
    ["pedida para otro dominio", {}, OTRO_RP_ID],
  ])("una llave %s: ninguna fila", async (_caso, cambios, rpId) => {
    const { credencial } = await llave(cambios);
    expect(await leerLlave(ingreso, credencial, rpId)).toEqual([]);
  });

  test("una credencial inventada: ninguna fila", async () => {
    await llave();
    expect(await leerLlave(ingreso, bytesAlAzar())).toEqual([]);
  });
});

describe("vs010_entrada_completar", () => {
  const estado = () =>
    uno<{ contador: bigint; usada: boolean }>(
      Prisma.sql`SELECT contador, ultimo_uso IS NOT NULL AS usada FROM llave_acceso`,
    );

  test("avanza el contador, gasta el reto, abre la sesión de esa llave y audita", async () => {
    const { id, credencial } = await llave({ contador: 3 });
    const pedido = entradaCon(credencial, { contador: 4 });
    const vence = await entrar(ingreso, pedido);
    expect(await estado()).toEqual({ contador: 4n, usada: true });
    const reto = await uno<{ huella: Buffer; proposito: string }>(Prisma.sql`SELECT huella, proposito FROM reto_gastado`);
    expect(reto).toEqual({ huella: pedido.reto, proposito: "entrada" });
    expect(await sesionesDeAcceso(arranque)).toEqual([{ usuario: USUARIO, llave: id, huella: pedido.sesion, cerrada: null }]);
    const creada = await uno<{ vence: Date }>(Prisma.sql`SELECT vence_en AS vence FROM sesion`);
    expect(vence).toEqual(creada.vence);
    expect(await auditoriaDeCuenta(arranque)).toEqual([
      { usuario: USUARIO, actor: null, llave: id, enlace: null, accion: "SESION_ABIERTA" },
    ]);
  });

  test("avanza solo la llave presentada, no las demás", async () => {
    const otraSuya = await llave({ contador: 1 });
    const ajena = await llave({ usuario: OTRO, contador: 1 });
    const { id, credencial } = await llave({ contador: 1 });
    await entrar(ingreso, entradaCon(credencial, { contador: 9 }));
    const contadores = await arranque.$queryRaw<Array<{ id: string; contador: bigint }>>`
      SELECT id::text AS id, contador FROM llave_acceso`;
    expect(Object.fromEntries(contadores.map((l) => [l.id, l.contador]))).toEqual({
      [otraSuya.id]: 1n,
      [ajena.id]: 1n,
      [id]: 9n,
    });
    expect((await sesionesDeAcceso(arranque)).map((s) => s.llave)).toEqual([id]);
  });

  test("un contador que se queda en 0 pasa siempre", async () => {
    const { credencial } = await llave();
    await entrar(ingreso, entradaCon(credencial));
    await entrar(ingreso, entradaCon(credencial));
    expect(await sesionesDeAcceso(arranque)).toHaveLength(2);
  });

  test.each([
    ["que se repite", 5, 5],
    ["que retrocede", 5, 4],
    ["que vuelve a 0", 5, 0],
    ["ausente", 0, null],
  ])("un contador %s rechaza, no toca nada y la llave sigue viva", async (_caso, guardado, contador) => {
    const { credencial } = await llave({ contador: guardado });
    await rechazaSinTocar(() => entrar(ingreso, entradaCon(credencial, { contador })));
    expect(await leerLlave(ingreso, credencial)).toHaveLength(1);
  });

  test.each([
    ["revocada", { revocada: true }, {}],
    ["de otro dominio", { rpId: OTRO_RP_ID }, {}],
    ["de un usuario de baja", { usuario: DE_BAJA }, {}],
    ["pedida para otro dominio", {}, { rpId: OTRO_RP_ID }],
    ["que no es la del pedido", {}, { credencial: bytesAlAzar() }],
  ] as Array<[string, Partial<SiembraDeLlave>, Partial<Entrada>]>)(
    "una llave %s rechaza y no toca nada",
    async (_caso, siembra, cambios) => {
      const { credencial } = await llave(siembra);
      await rechazaSinTocar(() => entrar(ingreso, entradaCon(credencial, cambios)));
    },
  );

  test.each(RETOS_MALOS)("con un reto %s rechaza y el contador no avanza", async (_caso, cambios) => {
    const { credencial } = await llave({ contador: 1 });
    await rechazaSinTocar(() => entrar(ingreso, entradaCon(credencial, { contador: 2, ...cambios() })));
  });

  test("un reto ya gastado rechaza y el contador no avanza", async () => {
    const { credencial } = await llave({ contador: 1 });
    const primera = entradaCon(credencial, { contador: 2 });
    await entrar(ingreso, primera);
    await rechazaSinTocar(() => entrar(ingreso, entradaCon(credencial, { contador: 3, reto: primera.reto })));
  });
});

// 4 294 967 295 es lo más que cabe en el contador de WebAuthn: más allá, la base no lo guarda y la web ve un fallo.
describe("un contador mayor que el de WebAuthn", () => {
  const MAXIMO = 4_294_967_295;
  const deSesion = () => ({ sesion: huellaAlAzar(), vidaMin: 60, inactividadMin: 10 });
  const delReto = () => ({ reto: huellaAlAzar(), retoVence: enMinutos(5), rpId: RP_ID });

  test("al entrar: fallo, no rechazo; la llave sigue como estaba y sirve", async () => {
    const { credencial } = await llave({ contador: 3 });
    const antes = await foto();
    const pedido = { ...deSesion(), ...delReto(), credencial, contador: MAXIMO + 1 };
    expect(await completarEntrada(pedido, ingreso)).toMatchObject({ estado: "fallo" });
    expect(await foto()).toBe(antes);
    expect(await leerLlaveDeIngreso(credencial, RP_ID, ingreso)).toMatchObject({ estado: "hecho", valor: { contador: 3 } });
  });

  test("al registrar: fallo, sin llave, y el enlace sigue vivo", async () => {
    const { huella } = await enlace();
    const { sesion, vida, inactividad, ...datos } = registroPara(huella, { contador: MAXIMO + 1 });
    const antes = await foto();
    const pedido = { ...datos, equipo: "celular" as const, sesion, vidaMin: vida, inactividadMin: inactividad };
    expect(await completarRegistro(pedido, ingreso)).toMatchObject({ estado: "fallo" });
    expect(await foto()).toBe(antes);
  });

  test("el máximo entra y la llave se sigue leyendo", async () => {
    const { credencial } = await llave({ contador: 3 });
    await entrar(ingreso, entradaCon(credencial, { contador: MAXIMO }));
    expect(await leerLlaveDeIngreso(credencial, RP_ID, ingreso)).toMatchObject({ valor: { contador: MAXIMO } });
  });
});

describe("internas", () => {
  const abrir = (usuario: string, llaveId: string | null) =>
    migrador.$queryRaw`SELECT public.vs010_sesion_abrir(${usuario}::uuid, ${llaveId}::uuid, ${huellaAlAzar()}, 60, 10) AS vence`;

  test("abrir sesión exige una llave de ese usuario y un usuario activo", async () => {
    const propia = await llave();
    const ajena = await llave({ usuario: OTRO });
    const deBaja = await llave({ usuario: DE_BAJA });
    await rechazaSinTocar(() => abrir(USUARIO, ajena.id));
    await rechazaSinTocar(() => abrir(USUARIO, null));
    await rechazaSinTocar(() => abrir(DE_BAJA, deBaja.id));
    await expect(abrir(USUARIO, propia.id)).resolves.toHaveLength(1);
  });

  const gastar = (huella: Buffer, vence: Date | null) =>
    migrador.$executeRaw`SELECT public.vs010_reto_gastar(${huella}, 'entrada', ${vence}::timestamptz)`;

  test("gastar un reto: una vez, sin vencer y sin demasiado por delante", async () => {
    const huella = huellaAlAzar();
    await rechazaSinTocar(() => gastar(huella, null));
    await rechazaSinTocar(() => gastar(huella, enMinutos(-0.1)));
    await rechazaSinTocar(() => gastar(huella, enMinutos(10.5)));
    await gastar(huella, enMinutos(9.5));
    await rechazaSinTocar(() => gastar(huella, enMinutos(5)));
  });
});

describe("vs010_intento_anotar", () => {
  const filas = () =>
    arranque.$queryRaw<Array<{ operacion: string; motivo: string; llave: boolean; enlace: boolean; cantidad: number }>>`
      SELECT operacion, motivo, llave_id IS NOT NULL AS llave, enlace_id IS NOT NULL AS enlace, cantidad
      FROM intento_acceso ORDER BY motivo, cantidad`;

  test("200 intentos con lo que no existe no escriben ni una fila", async () => {
    // Con una llave y un enlace en la base: lo inventado no puede dar con ellos.
    await llave();
    await enlace();
    for (let i = 0; i < 100; i += 1) {
      expect(await anotar(ingreso, "entrada", "llave", bytesAlAzar(), null)).toBe(false);
      expect(await anotar(ingreso, "registro", "enlace", null, bytesAlAzar())).toBe(false);
    }
    expect(await filas()).toEqual([]);
  });

  test("solo se espera el cambio de hora si no queda el margen", () => {
    expect(esperaParaNoPartirLaHora(15, 15)).toBe(0);
    expect(esperaParaNoPartirLaHora(3600, 15)).toBe(0);
    expect(esperaParaNoPartirLaHora(14, 15)).toBe(14_500);
    expect(esperaParaNoPartirLaHora(0.0001, 15)).toBe(501);
  });

  test("con una llave conocida suma en una fila por hora, operación y motivo, y no bloquea nada", { timeout: 45_000 }, async () => {
    const { credencial } = await llave();
    await conHoraPorDelante(arranque, 15);
    for (let i = 0; i < 100; i += 1) expect(await anotar(ingreso, "entrada", "firma_no_valida", credencial, null)).toBe(true);
    await anotar(ingreso, "entrada", "contador", credencial, null);
    expect(await filas()).toEqual([
      { operacion: "entrada", motivo: "contador", llave: true, enlace: false, cantidad: 1 },
      { operacion: "entrada", motivo: "firma_no_valida", llave: true, enlace: false, cantidad: 100 },
    ]);
    await expect(entrar(ingreso, entradaCon(credencial))).resolves.toBeInstanceOf(Date);
  });

  test("un enlace conocido cuenta aunque ya esté cerrado; la hora anterior no se toca", async () => {
    const { id, huella } = await enlace({ cierre: "usado" });
    await migrador.$executeRawUnsafe(`INSERT INTO intento_acceso (hora, operacion, motivo, enlace_id, cantidad)
      VALUES (date_trunc('hour', now() - interval '1 hour'), 'registro', 'enlace', '${id}', 4)`);
    expect(await anotar(ingreso, "registro", "enlace", null, huella)).toBe(true);
    expect((await filas()).map((f) => f.cantidad)).toEqual([1, 4]);
    const hora = await uno<{ redonda: boolean }>(
      Prisma.sql`SELECT bool_and(hora = date_trunc('hour', hora)) AS redonda FROM intento_acceso`,
    );
    expect(hora.redonda).toBe(true);
  });

  test("con los dos objetos o con ninguno no anota", async () => {
    const { credencial } = await llave();
    const { huella } = await enlace();
    expect(await anotar(ingreso, "entrada", "contador", credencial, huella)).toBe(false);
    expect(await anotar(ingreso, "entrada", "contador", null, null)).toBe(false);
    expect(await filas()).toEqual([]);
  });
});

describe("vs010_enlace_crear", () => {
  test("crea uno de 30 minutos, cierra el anterior y audita con el actor", async () => {
    const anterior = await enlace();
    const ajeno = await enlace({ usuario: OTRO });
    const huella = huellaAlAzar();
    const vence = await crearEnlace(migrador, USUARIO, huella, ADMIN);
    const enlaces = await arranque.$queryRaw<
      Array<{ id: string; huella: Buffer; cierre: string | null; vence: Date; minutos: number }>
    >`SELECT id::text AS id, huella, cierre, vence_en AS vence, (extract(epoch FROM vence_en - creado_en) / 60)::float8 AS minutos
      FROM enlace_acceso ORDER BY creado_en, id`;
    const porHuella = (h: Buffer) => enlaces.find((e) => e.huella.equals(h))!;
    expect(porHuella(anterior.huella).cierre).toBe("reemplazado");
    expect(porHuella(ajeno.huella).cierre).toBeNull();
    expect(porHuella(huella)).toMatchObject({ cierre: null, vence, minutos: DURACION_DE_ENLACE_MIN });
    expect(await auditoriaDeCuenta(arranque)).toEqual([
      { usuario: USUARIO, actor: ADMIN, llave: null, enlace: porHuella(huella).id, accion: "ENLACE_CREADO" },
    ]);
  });

  test.each([
    ["de baja", DE_BAJA],
    ["que no existe", uuidDe("1")],
  ])("para un usuario %s rechaza y no toca nada", async (_caso, usuario) => {
    await rechazaSinTocar(() => crearEnlace(migrador, usuario, huellaAlAzar(), ADMIN));
  });
});

describe("vs010_sesion_clientes", () => {
  const clientes = (huella: Buffer) =>
    app.$queryRaw<Array<{ cliente: string; nombre_cliente: string }>>`
      SELECT cliente::text AS cliente, nombre_cliente FROM public.vs010_sesion_clientes(${huella})`;

  test("un miembro ve los suyos activos; un administrador, todos los activos, por nombre", async () => {
    expect(await clientes(await sesion())).toEqual([{ cliente: CLIENTE, nombre_cliente: "Beta Ficticio" }]);
    expect(await clientes(await sesion({ usuario: ADMIN }))).toEqual([
      { cliente: OTRO_CLIENTE, nombre_cliente: "Alfa Ficticio" },
      { cliente: CLIENTE, nombre_cliente: "Beta Ficticio" },
    ]);
    expect(await clientes(await sesion({ usuario: OTRO }))).toEqual([]);
  });

  test.each([
    ["inactiva", { creadaHace: 60, usoHace: 31 }],
    ["cerrada", { cerrada: true }],
    ["vencida", { creadaHace: VIDA_MAXIMA_MIN + 1, usoHace: 1 }],
    ["de un usuario de baja", { usuario: DE_BAJA }],
  ])("una sesión %s: ninguna fila", async (_caso, cambios) => {
    expect(await clientes(await sesion(cambios))).toEqual([]);
  });

  test("una huella inventada: ninguna fila", async () => {
    expect(await clientes(huellaAlAzar())).toEqual([]);
  });
});
