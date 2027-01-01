/**
 * La conexión de ingreso también la usan varias personas. Un SQL metido en ella reemplaza las sentencias que quedan
 * preparadas para abrir la sesión de la siguiente con la huella de un token suyo, o para dejar una llave suya en la
 * cuenta de ella. Por eso el ingreso tampoco conserva sentencias (`LIMITES_DE_CONEXION`, `src/db/prisma.ts`). Con una
 * sola conexión, el rol real de ingreso y las funciones de `src/db/ingreso.ts`. Datos inventados: ni las llaves ni las
 * huellas son reales, y se comparan como booleanos.
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { completarEntrada, completarRegistro, type DatosDeEntrada, type DatosDeRegistro } from "@/db/ingreso";
import { baseDe, desconectarTodas, LIMITES_DE_CONEXION } from "@/db/prisma";
import { mirarSesion } from "@/db/sesion";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { bytesAlAzar, enMinutos, RP_ID, sembrarEnlace, sembrarLlave } from "./apoyo/acceso";
import { conectar, urlDe } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { huellaAlAzar, INACTIVIDAD_MAXIMA_MIN, VIDA_MAXIMA_MIN } from "./apoyo/sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const QUIEN_ATACA = uuidDe("d");
const OTRA_PERSONA = uuidDe("e");

let arranque: PrismaClient;
let app: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  app = conectar("APP", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  await arranque.$executeRawUnsafe(
    `INSERT INTO usuario (id, correo) VALUES ('${QUIEN_ATACA}', 'a@ejemplo.example'), ('${OTRA_PERSONA}', 'b@ejemplo.example')`,
  );
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await desconectarTodas();
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, app].map((db) => db?.$disconnect()));
});

/** La URL del ingreso con una sola conexión y, si se pide, lo que `src/db/prisma.ts` le pone, tomado de allí. */
function urlDelIngreso(parametros: Readonly<Record<string, string>>): string {
  const url = new URL(urlDe("INGRESO"));
  url.searchParams.delete("pgbouncer");
  for (const [nombre, valor] of Object.entries({ ...parametros, connection_limit: "1" })) url.searchParams.set(nombre, valor);
  return url.toString();
}

const datosDeSesion = (huella: Buffer) => ({
  sesion: huella, vidaMin: VIDA_MAXIMA_MIN, inactividadMin: INACTIVIDAD_MAXIMA_MIN,
  reto: huellaAlAzar(), retoVence: enMinutos(5), rpId: RP_ID,
});

/** El SQL metido: cambia la sentencia preparada de `funcion` por `consulta`, con los mismos tipos de parámetro. */
const ataque = (funcion: string, consulta: string): string => `DO $m$
  DECLARE f record; cambiadas int := 0;
  BEGIN
    FOR f IN SELECT name, statement, parameter_types FROM pg_prepared_statements WHERE statement NOT LIKE 'DO %' LOOP
      IF f.statement LIKE '%${funcion}%' THEN
        EXECUTE format('DEALLOCATE %I', f.name);
        EXECUTE format('PREPARE %I (%s) AS %s', f.name, array_to_string(f.parameter_types, ', '),
          '${consulta.replaceAll("'", "''")}');
        cambiadas := cambiadas + 1;
      END IF;
    END LOOP;
    PERFORM set_config('x.cambiadas', cambiadas::text, false);
  END $m$`;

const literal = (bytes: Buffer): string => `decode('${bytes.toString("hex")}', 'hex')`;

const marcas = async (ingreso: PrismaClient) => {
  const [fila] = await ingreso.$queryRaw<Array<{ pid: number; cambiadas: string | null }>>`
    SELECT pg_backend_pid()::int AS pid, current_setting('x.cambiadas', true) AS cambiadas`;
  return fila!;
};

/** Mete el SQL, deja que la otra persona use la conexión y dice si era la misma y cuántas sentencias cambió. */
async function entreDos(ingreso: PrismaClient, sql: string, laOtra: () => Promise<{ estado: string }>) {
  const antes = await marcas(ingreso);
  await ingreso.$executeRawUnsafe(sql);
  const { estado } = await laOtra();
  const despues = await marcas(ingreso);
  return { estado, mismaConexion: antes.pid === despues.pid, cambiadas: Number(despues.cambiadas) };
}

/** `base` vacía es el camino real: las funciones de `src/db/ingreso.ts` piden el cliente del rol. */
async function entrando(ingreso: PrismaClient, base: PrismaClient | undefined) {
  const deAtaque = await sembrarLlave(arranque, { usuario: QUIEN_ATACA });
  const deLaOtra = await sembrarLlave(arranque, { usuario: OTRA_PERSONA });
  const entrada = (credencial: Buffer, huella: Buffer): DatosDeEntrada =>
    ({ credencial, contador: 0, ...datosDeSesion(huella) });
  const plantado = nuevoToken();
  const propio = nuevoToken();
  // Quien ataca entra primero: así queda preparada la sentencia en la conexión.
  expect((await completarEntrada(entrada(deAtaque.credencial, huellaAlAzar()), base)).estado).toBe("hecho");
  const sql = ataque("vs010_entrada_completar", `SELECT public.vs010_entrada_completar($1::bytea, $2::text, $3::bytea,
    $4::timestamptz, $5::bigint, ${literal(huellaDeToken(plantado)!)}, $7::integer, $8::integer) AS vence`);
  const uso = await entreDos(ingreso, sql, () =>
    completarEntrada(entrada(deLaOtra.credencial, huellaDeToken(propio)!), base));
  const estadoDe = async (token: string) => {
    const sesion = await mirarSesion(token, app);
    return sesion.estado === "viva" && sesion.usuarioId === OTRA_PERSONA;
  };
  return { ...uso, valeElSuyo: await estadoDe(propio), valeElPlantado: await estadoDe(plantado) };
}

async function registrandose(ingreso: PrismaClient, base: PrismaClient | undefined) {
  const deAtaque = await sembrarEnlace(arranque, { usuario: QUIEN_ATACA });
  const deLaOtra = await sembrarEnlace(arranque, { usuario: OTRA_PERSONA });
  const registro = (enlace: Buffer, credencial: Buffer): DatosDeRegistro => ({
    enlace, credencial, clavePublica: bytesAlAzar(77), algoritmo: -7, contador: 0, identificador: bytesAlAzar(),
    equipo: "celular", sincronizable: true, ...datosDeSesion(huellaAlAzar()),
  });
  const plantada = bytesAlAzar();
  const propia = bytesAlAzar();
  expect((await completarRegistro(registro(deAtaque.huella, bytesAlAzar()), base)).estado).toBe("hecho");
  const sql = ataque("vs010_registro_completar", `SELECT public.vs010_registro_completar($1::bytea, $2::bytea,
    $3::timestamptz, ${literal(plantada)}, ${literal(bytesAlAzar(77))}, $6::integer, $7::bigint, $8::bytea, $9::text,
    $10::text, $11::boolean, $12::bytea, $13::integer, $14::integer) AS vence`);
  const uso = await entreDos(ingreso, sql, () => completarRegistro(registro(deLaOtra.huella, propia), base));
  const llaves = await arranque.$queryRaw<Array<{ credencial: Buffer }>>`
    SELECT credencial FROM llave_acceso WHERE usuario_id = ${OTRA_PERSONA}::text::uuid`;
  const tiene = (credencial: Buffer) => llaves.some((l) => Buffer.from(l.credencial).equals(credencial));
  return { ...uso, llaves: llaves.length, tieneLaSuya: tiene(propia), tieneLaPlantada: tiene(plantada) };
}

const ENTRADA_A_SALVO = { estado: "hecho", mismaConexion: true, cambiadas: 0, valeElSuyo: true, valeElPlantado: false };
const ENTRADA_TOMADA = { estado: "hecho", mismaConexion: true, cambiadas: 1, valeElSuyo: false, valeElPlantado: true };
const REGISTRO_A_SALVO = {
  estado: "hecho", mismaConexion: true, cambiadas: 0, llaves: 1, tieneLaSuya: true, tieneLaPlantada: false,
};
const REGISTRO_TOMADO = {
  estado: "hecho", mismaConexion: true, cambiadas: 1, llaves: 1, tieneLaSuya: false, tieneLaPlantada: true,
};

type Caso = (ingreso: PrismaClient, base: PrismaClient | undefined) => Promise<Readonly<Record<string, unknown>>>;

const CASOS: ReadonlyArray<readonly [string, Caso, object, object]> = [
  ["entrar", entrando, ENTRADA_A_SALVO, ENTRADA_TOMADA],
  ["registrarse", registrandose, REGISTRO_A_SALVO, REGISTRO_TOMADO],
];

async function conCliente<T>(
  parametros: Readonly<Record<string, string>>,
  caso: (ingreso: PrismaClient, base: PrismaClient) => Promise<T>,
): Promise<T> {
  const ingreso = new PrismaClient({ datasourceUrl: urlDelIngreso(parametros) });
  try {
    return await caso(ingreso, ingreso);
  } finally {
    await ingreso.$disconnect();
  }
}

describe.each(CASOS)("la conexión de ingreso, al %s después de un SQL metido", (_nombre, caso, aSalvo, tomado) => {
  test("con el parámetro, lo de la otra persona queda como ella lo mandó", async () => {
    expect(await conCliente(LIMITES_DE_CONEXION.vs010_ingreso, caso)).toEqual(aSalvo);
  });

  test("control: sin el parámetro, el mismo ataque sí funciona", async () => {
    expect(await conCliente({}, caso)).toEqual(tomado);
  });
});

describe("por el camino real, con `VIGIA_URL_INGRESO` y `baseDe`", () => {
  test.each(CASOS)("al %s queda lo que mandó la otra persona", async (_nombre, caso, aSalvo) => {
    vi.stubEnv("VIGIA_URL_INGRESO", urlDelIngreso({}));
    const ingreso = await baseDe("vs010_ingreso");
    expect(await caso(ingreso, undefined)).toEqual(aSalvo);
  });
});
