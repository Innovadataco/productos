/**
 * El agente con la conexión con X de verdad (piezas, almacén y permiso cifrado) contra PostgreSQL con sus roles. X y
 * el modelo son de mentira y se inyectan desde fuera, como lo haría quien lo arranque.
 */
import { EventEmitter } from "node:events";
import type { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { correrAgente } from "@/agente/arrancar";
import { relojReal, type Reloj } from "@/agente/reloj";
import { PLAZO_DE_MIRADA_MS } from "@/agente/vigilante-de-clave";
import { clientesActivos, comprobacionesDeClave, purgarAvisos } from "@/db/con-cliente";
import type { Proveedor } from "@/ia/contrato";
import { crearRegistro } from "@/registro/log";
import { crearDependenciasX } from "@/conexion-x/dependencias-x";
import { crearXCronologia } from "../unit/lectura/apoyo/x-cronologia";
import { respuestaToken } from "../unit/x/apoyo/oauth-simulado";
import {
  cargarPersona, cargarTemas, ENTORNO_DE_LLAVES, LLAVERO, permisoGuardado, sembrarAutorizacion, sembrarLlave,
} from "./apoyo/agente";
import { sembrarComprobacion } from "./apoyo/clave";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, comoAgente, ponerParametro, registrarPrevio, sembrarClientes } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { exigirCiParaEncenderElAgente } from "./apoyo/solo-en-ci";

exigirCiParaEncenderElAgente();

const BUENA = '{"postura":"en_contra","tema":"el puente","gravedad":"media","ordenesEscondidas":false}';
const ENTORNO = {
  ...ENTORNO_DE_LLAVES, VIGIA_IA_URL: "http://localhost:11435", VIGIA_CICLO_X_DIA: "1",
};
const CON_APP = { ...ENTORNO, VIGIA_X_ID_CLIENTE: "app-inventada", VIGIA_X_SECRETO_CLIENTE: "secreto-inventado" };
/**
 * Las esperas, cien veces más cortas; la hora, la de verdad. El plazo que el vigilante de la clave le da a la base queda
 * entero: no es una espera, y en una décima de segundo la primera consulta puede no llegar.
 */
const RELOJ: Reloj = {
  ahora: () => new Date(),
  esperar: (ms, senal) => relojReal.esperar(ms === PLAZO_DE_MIRADA_MS ? ms : ms / 100, senal),
};

let arranque: PrismaClient;
let agente: PrismaClient;
const enMarcha = new Set<() => Promise<unknown>>();
/** Falla sin tumbar nada: si no se mira, no se nota. */
let purgasFallidas: string[] = [];

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 8);
});
beforeEach(() => sembrarClientes(arranque));
afterEach(async () => {
  // Una prueba que falla a mitad no puede dejar un agente leyendo sobre la base de la siguiente.
  await Promise.all([...enMarcha].map((apagar) => apagar()));
  const fallidas = purgasFallidas;
  purgasFallidas = [];
  expect(fallidas).toEqual([]);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const respuesta = () => new Response(JSON.stringify(respuestaToken()), { status: 200 });

/** X de mentira: las cronologías y, aparte, la renovación, que contesta cuando la prueba quiere. */
function crearX(renovar: () => Promise<Response> = async () => respuesta()) {
  const hace = (min: number) => new Date(Date.now() - min * 60_000);
  const lecturas = crearXCronologia({
    menciones: [{ id: "1001", autorId: "200", creadaEn: hace(50), texto: "@cuenta_ejemplo zarzaparrilla por el puente" }],
    propias: [],
  });
  const renovaciones: URLSearchParams[] = [];
  const credenciales: string[] = [];
  const fetch = (async (entrada: string | URL | Request, opciones: RequestInit = {}) => {
    const url = new URL(String(entrada));
    const cabecera = new Headers(opciones.headers).get("authorization") ?? "";
    if (url.href === "https://api.x.com/2/oauth2/token" && opciones.method === "POST") {
      renovaciones.push(new URLSearchParams(String(opciones.body)));
      return renovar();
    }
    credenciales.push(cabecera);
    return lecturas.fetch(entrada, opciones);
  }) as typeof globalThis.fetch;
  return { fetch, renovaciones, credenciales };
}

const proveedor: Proveedor = {
  nombre: "falso", modelo: "modelo-inventado", costoMaximo: () => 0,
  pedir: async ({ dato }) => {
    // El texto de la sonda no trae más tema que «otro».
    const texto = dato.includes("ventanilla") ? BUENA.replace("el puente", "otro") : BUENA;
    return { respuesta: { terminada: true, texto }, medida: { costo: 0, duracionMs: 1 } };
  },
};

function arrancar(fetch: typeof globalThis.fetch, entorno: Record<string, string> = CON_APP) {
  const proceso = new EventEmitter();
  const lineas: string[] = [];
  let resuelto = false;
  const fin = correrAgente({
    proceso,
    entorno,
    registro: crearRegistro({
      nivel: "info",
      escribir: (l) => {
        lineas.push(l);
        if (l.includes("falló la purga de avisos")) purgasFallidas.push(l);
      },
    }),
    x: { ...crearDependenciasX(), fetch },
    reloj: RELOJ,
    proveedorDe: () => proveedor,
    clientes: () => clientesActivos(agente),
    enCliente: (cliente) => comoAgente(agente, cliente),
    comprobaciones: () => comprobacionesDeClave(agente),
    purgarAvisos: () => purgarAvisos(agente),
  }).finally(() => (resuelto = true));
  const apagar = () => {
    proceso.emit("SIGTERM");
    enMarcha.delete(apagar);
    return fin;
  };
  enMarcha.add(apagar);
  return { proceso, lineas, fin, apagar, resuelto: () => resuelto };
}

async function hasta(cumplido: () => boolean | Promise<boolean>): Promise<void> {
  const limite = Date.now() + 20_000;
  while (!(await cumplido())) {
    if (Date.now() > limite) throw new Error("no se cumplió en 20 s");
    await new Promise((r) => setTimeout(r, 25));
  }
}
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Cliente conectado y con el ciclo de cobro abierto, para que la siguiente lectura llame a X. */
async function preparar(venceEnMin: number) {
  const sobre = await sembrarLlave(arranque, CLIENTE_A);
  await sembrarComprobacion(arranque, LLAVERO);
  await ponerParametro(arranque, CLIENTE_A, "intervalo_lectura_min", 5);
  await sembrarAutorizacion(arranque, CLIENTE_A, sobre, {
    acceso: "acceso-viejo", renovacion: "renovacion-vieja", venceEn: new Date(Date.now() + venceEnMin * 60_000),
  });
  // Sin el gasto previo registrado no se llama a X: este primer arranque solo abre el ciclo de cobro.
  const x = crearX();
  const primero = arrancar(x.fetch);
  await hasta(async () => (await arranque.$queryRaw<unknown[]>`
    SELECT 1 FROM gasto_ciclo WHERE cliente_id = ${CLIENTE_A}::text::uuid`).length === 1);
  await primero.apagar();
  expect([x.renovaciones.length, x.credenciales.length]).toEqual([0, 0]);
  await registrarPrevio(arranque, CLIENTE_A, 0);
  return sobre;
}

test("COMPUERTA · apagar con una renovación en vuelo guarda el permiso nuevo antes de terminar", async () => {
  const sobre = await preparar(5);
  let contestar = (): void => {};
  const retenida = new Promise<Response>((resolver) => (contestar = () => resolver(respuesta())));
  const x = crearX(() => retenida);
  const m = arrancar(x.fetch);
  await hasta(() => x.renovaciones.length === 1);
  const fin = m.apagar();
  await dormir(500);
  const antesDeContestar = m.resuelto();
  contestar();
  await expect(fin).resolves.toBe(0);
  // En cuanto resuelve: un proceso real saldría aquí.
  expect(await permisoGuardado(arranque, CLIENTE_A, sobre)).toEqual({
    estado: "vigente", version: 2, acceso: "acceso-nuevo", renovacion: "renovacion-nueva",
  });
  expect(antesDeContestar).toBe(false);
  expect(x.renovaciones[0]!.get("refresh_token")).toBe("renovacion-vieja");
  expect(m.lineas.join("")).not.toMatch(/acceso-nuevo|renovacion-|secreto-inventado/);
}, 50_000);

describe("de punta a punta con las piezas de verdad", () => {
  const analisis = () => arranque.$queryRaw<Array<{ estado: string }>>`SELECT estado FROM analisis_mencion`;

  async function correrHastaClasificar(entorno: Record<string, string>) {
    const x = crearX();
    const sobre = await preparar(5);
    await cargarPersona(CLIENTE_A, sobre, { alias: ["Evaristo Monteluna"], cuentas: [] });
    await cargarTemas(arranque, CLIENTE_A, ["el puente"]);
    const m = arrancar(x.fetch, entorno);
    await hasta(async () => (await analisis()).some((a) => a.estado === "clasificada"));
    await m.apagar();
    return { x, m, sobre };
  }

  test("renueva porque el acceso está por vencer, lee con el nuevo y clasifica", async () => {
    const { x, m, sobre } = await correrHastaClasificar(CON_APP);
    expect(x.renovaciones).toHaveLength(1);
    expect(new Set(x.credenciales)).toEqual(new Set(["Bearer acceso-nuevo"]));
    expect(await permisoGuardado(arranque, CLIENTE_A, sobre)).toMatchObject({ version: 2, acceso: "acceso-nuevo" });
    expect(m.lineas.join("")).not.toMatch(/zarzaparrilla|acceso-|renovacion-|secreto-inventado/);
  }, 50_000);

  test("sin las llaves de la app avisa una vez y lee con el acceso mientras viva", async () => {
    const { x, m, sobre } = await correrHastaClasificar(ENTORNO);
    expect(x.renovaciones).toEqual([]);
    expect(new Set(x.credenciales)).toEqual(new Set(["Bearer acceso-viejo"]));
    expect(await permisoGuardado(arranque, CLIENTE_A, sobre)).toMatchObject({ version: 1 });
    expect(m.lineas.filter((l) => l.includes("llaves de la app"))).toHaveLength(1);
  }, 50_000);
});
