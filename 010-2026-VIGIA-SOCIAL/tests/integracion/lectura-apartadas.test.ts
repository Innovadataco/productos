/** Las condiciones del código y las de la base no se separan: lo que `armarLote` deja pasar, la base lo acepta. */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { crearAlmacenBase } from "@/lectura/almacen-base";
import { armarLote, type DepsLote } from "@/lectura/armar-lote";
import { estadoInicial } from "@/lectura/recorrido";
import type { Fuente } from "@/lectura/tipos";
import type { PublicacionX } from "@/x/esquema";
import { AJUSTES } from "../unit/lectura/apoyo/ajustes";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, comoAgente, sembrarClientes } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 2);
});
beforeEach(async () => {
  await vaciarBase(arranque);
  await sembrarClientes(arranque);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const CUENTA = "7";
const MAXIMO = "9223372036854775807";
const publicacion = (cambios: Partial<PublicacionX>): PublicacionX => ({
  id: "1", autorId: "200", autor: null, conversacionId: null, creadaEn: new Date(), tipo: "original",
  respondeA: null, texto: "inventado", textoSinDestinatarios: "inventado", destinatarios: [], cifras: null,
  ...cambios,
});
const propia = (cambios: Partial<PublicacionX>) => publicacion({ autorId: CUENTA, ...cambios });
const TOPE = Number.MAX_SAFE_INTEGER;
const CIFRAS = { vistas: TOPE, meGusta: 0, reposts: TOPE, citas: 0, respuestas: TOPE };

async function guardar(fuente: Fuente, p: PublicacionX) {
  const almacen = crearAlmacenBase({ clienteId: CLIENTE_A, enTransaccion: comoAgente(agente, CLIENTE_A), ahora: () => new Date(), turnoMs: 300_000 });
  const turno = randomUUID();
  expect(await almacen.tomarTurno(turno)).toBe(true);
  const d: DepsLote = {
    almacen,
    ajustes: AJUSTES,
    nuevoId: randomUUID,
    cifrador: { clienteId: CLIENTE_A, version: 1, cifrarTexto: () => ({ v: 1, kid: "v1", iv: "", tag: "", ct: "" }), huella: () => Buffer.alloc(32, 1) },
  };
  const { apartadas, ...lote } = await armarLote(d, { fuente, cuentaId: CUENTA, ahora: new Date() }, [p]);
  await almacen.guardarPagina(turno, { ...lote, estado: { ...estadoInicial(fuente), apartadas: apartadas.length } });
  const [filas] = await arranque.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM publicacion`;
  return { apartadas, filas: filas!.n, contadas: (await almacen.leerEstado(fuente)).apartadas };
}

describe("lo que el código deja pasar, la base lo acepta", () => {
  test.each<[string, Fuente, PublicacionX]>([
    ["una mención", "menciones", publicacion({})],
    ["con los ids más grandes", "menciones", publicacion({ id: MAXIMO, autorId: MAXIMO, respondeA: MAXIMO })],
    ["una republicación ajena que menciona", "menciones", publicacion({ tipo: "republicacion" })],
    ["una mención sin texto", "menciones", publicacion({ texto: "" })],
    ["una republicación propia", "propias", propia({ tipo: "republicacion" })],
    ["una respuesta propia a otro", "propias", propia({ tipo: "respuesta", respondeA: "5", conversacionId: "4" })],
    ["una cita propia del año 1", "propias", propia({ tipo: "cita", creadaEn: new Date("0001-01-01T00:00:00Z") })],
    ["una propia del año 9998", "propias", propia({ creadaEn: new Date("9998-12-31T23:59:59Z") })],
    ["cifras enormes", "propias", propia({ cifras: CIFRAS })],
  ])("%s", async (_caso, fuente, p) => {
    expect(await guardar(fuente, p)).toEqual({ apartadas: [], filas: 1, contadas: 0 });
  });

  test.each<[string, Fuente, PublicacionX]>([
    ["un id de 20 dígitos", "menciones", publicacion({ id: "1".repeat(20) })],
    ["una propia del año cero", "propias", propia({ creadaEn: new Date("0000-06-01T00:00:00Z") })],
    ["una mención cuya huella vencería en el año 10000", "menciones", publicacion({ creadaEn: new Date("9999-12-31T00:00:00Z") })],
  ])("%s se aparta y queda contada", async (_caso, fuente, p) => {
    expect(await guardar(fuente, p)).toMatchObject({ filas: 0, contadas: 1 });
  });
});
