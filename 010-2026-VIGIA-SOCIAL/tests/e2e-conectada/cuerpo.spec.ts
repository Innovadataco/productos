/**
 * Un cuerpo de más de 32 KB en la versión compilada: se rechaza y no cambia nada, lo declare o no quien lo manda. Se
 * inflan con espacios los bytes de un registro de verdad; al final, ese mismo registro sin inflar sí se completa.
 */
import { request as pedir } from "node:http";
import { setTimeout as esperar } from "node:timers/promises";
import { expect } from "@playwright/test";
import { Prisma, PrismaClient } from "@prisma/client";
import * as t from "../../src/pantallas/entrada/textos";
import { crearEnlace, crearPersona } from "./apoyo/cuentas";
import { ORIGEN, urlDeRol } from "./apoyo/entorno";
import { type Navegador, test } from "./apoyo/navegador";
import { EQUIPO, hastaRegistrar } from "./apoyo/pasos";

const db = new PrismaClient({ datasourceUrl: urlDeRol("migrador") });
test.afterAll(() => db.$disconnect());

/** Cuántas filas hay en cada tabla y cuántos intentos van anotados. */
async function estadoDeLaBase(): Promise<unknown> {
  const tablas = Prisma.dmmf.datamodel.models.map((modelo) => modelo.dbName!);
  const partes = tablas.map((tabla) => `SELECT '${tabla}' AS que, count(*)::int AS cuantos FROM ${tabla}`);
  partes.push("SELECT 'intentos', coalesce(sum(cantidad), 0)::int FROM intento_acceso");
  return db.$queryRawUnsafe(partes.join(" UNION ALL "));
}

interface Capturado {
  readonly cuerpo: string;
  readonly cookie: string;
}

/** Hace el registro con la llave del equipo y detiene el último pedido antes de que salga. */
async function registroSinMandar(nav: Navegador): Promise<Capturado> {
  await hastaRegistrar(nav, await crearEnlace(await crearPersona()));
  const capturado = new Promise<Capturado>((listo) => {
    void nav.page.route("**/api/acceso/registro/terminar", async (ruta) => {
      listo({ cuerpo: ruta.request().postData()!, cookie: (await ruta.request().allHeaders()).cookie! });
      await ruta.abort();
    });
  });
  await nav.tocar(t.BOTONES.registrar(EQUIPO));
  return capturado;
}

/** Manda cada trozo por separado. Sin `declarar`, va sin Content-Length. */
function mandar(trozos: readonly string[], cookie: string, declarar: boolean): Promise<{ codigo: number; texto: string }> {
  const largo = trozos.reduce((suma, trozo) => suma + Buffer.byteLength(trozo), 0);
  const headers = {
    "content-type": "application/json",
    origin: ORIGEN,
    cookie,
    ...(declarar ? { "content-length": largo } : { "transfer-encoding": "chunked" }),
  };
  return new Promise((listo, fallo) => {
    const pedido = pedir(`${ORIGEN}/api/acceso/registro/terminar`, { method: "POST", headers }, (respuesta) => {
      let texto = "";
      respuesta.setEncoding("utf8").on("data", (parte: string) => (texto += parte));
      respuesta.on("end", () => listo({ codigo: respuesta.statusCode!, texto }));
    });
    pedido.on("error", fallo);
    void (async () => {
      for (const trozo of trozos) {
        pedido.write(trozo);
        // Una pausa, para que cada trozo llegue solo.
        await esperar(50);
      }
      pedido.end();
    })();
  });
}

const espacios = (kb: number) => " ".repeat(kb * 1024);

test("un registro inflado se rechaza sin gastar nada, y sin inflar se completa", async ({ nav }) => {
  const { cuerpo, cookie } = await registroSinMandar(nav);
  const antes = await estadoDeLaBase();

  for (const [caso, trozos, declarar] of [
    ["declarado, de 40 KB", [espacios(40), cuerpo], true],
    ["declarado, de 80 KB", [espacios(80), cuerpo], true],
    ["sin declarar, de 40 KB", [espacios(40), cuerpo], false],
    ["sin declarar, primero un trozo grande", [espacios(80), cuerpo], false],
    ["sin declarar, primero un trozo chico", [espacios(20), espacios(60), cuerpo], false],
  ] as const) {
    expect([caso, (await mandar(trozos, cookie, declarar)).codigo]).toEqual([caso, 400]);
    expect([caso, await estadoDeLaBase()]).toEqual([caso, antes]);
  }

  const corto = await mandar([cuerpo], cookie, false);
  expect([corto.codigo, JSON.parse(corto.texto)]).toEqual([200, expect.objectContaining({ estado: "registrado" })]);
  expect(await estadoDeLaBase()).not.toEqual(antes);
});
