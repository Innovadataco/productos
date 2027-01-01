/**
 * Un valor guardado que no vale no calla nada: «Ahora» carga, lo dice, y la alerta se decide igual. Con los roles de la
 * web y del agente. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { crearTareaAvisar } from "@/agente/avisar";
import { leerAhora } from "@/ahora/leer-ahora";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { CATALOGO, definicionDe, type ClaveParametro } from "@/parametros/catalogo";
import { leerParametro, VERSIONES_MAXIMAS } from "@/parametros/leer";
import { crearRegistro } from "@/registro/log";
import { AGUA } from "../unit/ahora/apoyo";
import { AHORA, dejarListo, ENTORNO, hace, sembrarMencion } from "./apoyo/ahora";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { ponerDanado, ponerVersion, quitarParametro } from "./apoyo/parametros";
import { conCliente } from "./apoyo/web";

const SEGUNDA_AUTORIZACION = "00000000-0000-4000-8000-0000000000b1";
const AVISAR = { ...ENTORNO, VIGIA_ALERTA_AUTORES: "2" };
const MARCA = "valor-reconocible!8675309";

let arranque: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 4);
});
beforeEach(async () => {
  await sembrarClientes(arranque);
  await dejarListo(arranque, CLIENTE_A);
  await dejarListo(arranque, CLIENTE_B, SEGUNDA_AUTORIZACION);
  for (const cliente of [CLIENTE_A, CLIENTE_B]) {
    for (const autor of ["1", "2"]) {
      await sembrarMencion(arranque, cliente, {
        en: hace(5), autor, estado: "clasificada", enContra: true, tema: AGUA, alta: false,
      });
    }
  }
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), app?.$disconnect(), agente?.$disconnect()]);
});

const comoWeb = <T>(fn: (tx: Transaccion) => Promise<T>, cliente = CLIENTE_A) => conCliente(cliente, USUARIO, fn, app);
const ahora = (cliente = CLIENTE_A) => comoWeb((tx) => leerAhora(tx, { ahora: AHORA, entorno: AVISAR }), cliente);
const ajusteDe = async (cliente = CLIENTE_A): Promise<string | undefined> => {
  const carga = await ahora(cliente);
  return carga.tipo === "datos" ? carga.datos.ajuste : carga.ajuste;
};

async function avisar(): Promise<Array<Record<string, unknown>>> {
  const lineas: Array<Record<string, unknown>> = [];
  const tarea = crearTareaAvisar({
    clientes: async () => [CLIENTE_A, CLIENTE_B],
    enCliente: (cliente) => comoAgente(agente, cliente),
    reloj: { ahora: () => AHORA, esperar: async () => {} },
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    entorno: AVISAR,
  });
  await tarea(new AbortController().signal);
  await tarea(new AbortController().signal);
  return lineas;
}
const alertas = async (cliente = CLIENTE_A): Promise<number> => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM aviso_cola WHERE cliente_id = '${cliente}'`);
  return fila!.n;
};
const ilegibles = (lineas: Array<Record<string, unknown>>) =>
  lineas.filter((l) => l.msg === "un ajuste guardado no se puede leer");

/** Un valor que deja leer y alertar, por clave. */
const BUENOS: Partial<Record<ClaveParametro, unknown>> = {
  intervalo_lectura_min: 5,
  zona_horaria: "America/Bogota",
  retencion_texto_horas: 72,
  tope_x_ciclo_microusd: 22_000_000,
  tope_x_propio_microusd: 12_000_000,
  dudoso_x_dia_microusd: 500_000,
  pausa_x_fallas: 3,
  pausa_x_inicial_min: 30,
  pausa_x_maxima_min: 360,
  alerta_autores: 2,
  alerta_ventana_min: 60,
  retencion_clasificacion_dias: 365,
};
const claves = Object.keys(BUENOS) as ClaveParametro[];
/** El de la retención de la clasificación no cambia nada en pantalla: solo queda en el registro. */
const lineaDe = (clave: ClaveParametro) =>
  clave === "retencion_clasificacion_dias" ? undefined : "con_valor_habitual";

describe.each(claves)("«%s» dañada", (clave) => {
  test("con una versión anterior que vale: «Ahora» carga y la alerta se decide", async () => {
    await ponerVersion(arranque, CLIENTE_A, clave, BUENOS[clave], USUARIO);
    await ponerDanado(arranque, CLIENTE_A, clave, MARCA, USUARIO);
    expect((await ahora()).tipo).toBe("datos");
    expect(await ajusteDe()).toBe(lineaDe(clave));
    expect(await ajusteDe(CLIENTE_B)).toBeUndefined();
    const lineas = await avisar();
    expect([await alertas(), await alertas(CLIENTE_B)]).toEqual([1, 1]);
    const rige = definicionDe(clave).anteUnDanado === "maximo" ? "maximo" : "version_anterior";
    expect(ilegibles(lineas)).toEqual([expect.objectContaining({ cliente: CLIENTE_A, clave, version: 2, rige })]);
    expect(JSON.stringify(lineas)).not.toContain("8675309");
  });

  test("sin ninguna que valga: rige lo habitual, «Ahora» lo dice y la alerta salta igual", async () => {
    await ponerDanado(arranque, CLIENTE_A, clave, MARCA, USUARIO);
    expect((await ahora()).tipo).toBe("datos");
    expect(await ajusteDe()).toBe(lineaDe(clave));
    await avisar();
    expect(await alertas()).toBe(1);
  });
});

describe("los temas dañados", () => {
  const SIN_VALIDAR = ["x".repeat(41)];

  test("con una versión anterior se sigue analizando", async () => {
    await ponerDanado(arranque, CLIENTE_A, "temas", SIN_VALIDAR, USUARIO);
    expect(await ajusteDe()).toBe("con_valor_habitual");
    await avisar();
    expect(await alertas()).toBe(1);
  });

  test("sin ninguna que valga no hay análisis, y «Ahora» lo dice; el otro cliente, ni se entera", async () => {
    await quitarParametro(arranque, CLIENTE_A, "temas");
    await ponerDanado(arranque, CLIENTE_A, "temas", SIN_VALIDAR, USUARIO);
    expect(await ajusteDe()).toBe("sin_analisis");
    await ponerDanado(arranque, CLIENTE_A, "intervalo_lectura_min", MARCA, USUARIO);
    expect(await ajusteDe()).toBe("sin_analisis");
    // Lo ya analizado sigue sosteniendo la alerta: encenderla no pide temas.
    await avisar();
    expect([await alertas(), await alertas(CLIENTE_B)]).toEqual([1, 1]);
    expect(await ajusteDe(CLIENTE_B)).toBeUndefined();
  });
});

describe("buscar hacia atrás", () => {
  const vigente = () =>
    conClienteDeAgente(CLIENTE_A, (tx) => leerParametro(tx, "intervalo_lectura_min", {}), agente);

  test("con muchas dañadas seguidas encuentra la válida, y pasado el máximo cuenta como que no hay", async () => {
    await ponerVersion(arranque, CLIENTE_A, "intervalo_lectura_min", 9, USUARIO);
    await ponerDanado(arranque, CLIENTE_A, "intervalo_lectura_min", MARCA, USUARIO, VERSIONES_MAXIMAS - 1);
    expect(await vigente()).toMatchObject({ valor: 9, origen: "base", version: 1 });
    await ponerDanado(arranque, CLIENTE_A, "intervalo_lectura_min", MARCA, USUARIO);
    expect(await vigente()).toMatchObject({ valor: 5, origen: "omision" });
  });
});

describe("retención del texto dañada", () => {
  test("rige el menor entre la versión anterior y la omisión", async () => {
    await ponerVersion(arranque, CLIENTE_A, "retencion_texto_horas", 500, USUARIO);
    await ponerDanado(arranque, CLIENTE_A, "retencion_texto_horas", MARCA, USUARIO);
    const vigente = await conClienteDeAgente(CLIENTE_A, (tx) => leerParametro(tx, "retencion_texto_horas", {}), agente);
    expect(vigente.valor).toBe(CATALOGO.retencion_texto_horas.omision);
  });
});

describe("valores válidos que dejan de leer", () => {
  const lectura = async () => {
    const carga = await ahora();
    return carga.tipo === "datos" ? carga.datos.lectura : carga.lectura;
  };

  test("con el tope del ciclo en cero dice que llegó al tope y no promete hora", async () => {
    await ponerVersion(arranque, CLIENTE_A, "tope_x_ciclo_microusd", 0, USUARIO);
    expect(await lectura()).toMatchObject({ tipo: "en_pausa", motivo: "tope_de_gasto", hasta: null });
  });

  test("con el tope de lo propio en cero la lectura no cambia", async () => {
    const antes = await lectura();
    await ponerVersion(arranque, CLIENTE_A, "tope_x_propio_microusd", 0, USUARIO);
    expect(await lectura()).toEqual(antes);
  });
});
