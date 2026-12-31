/**
 * El contador de gasto contra PostgreSQL real, con el rol del agente y varias conexiones: la batería común, carreras,
 * cortes y el estado de la lectura. Reloj inyectado y datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conCliente } from "@/db/con-cliente";
import { leerAjustesDeContador } from "@/gasto/ajustes";
import { crearContador, ErrorReservaNoAbierta } from "@/gasto/contador";
import { crearRepositorioEstado } from "@/gasto/estado";
import type { EstadoCiclo } from "@/gasto/freno";
import { leerGastoParaPantalla } from "@/gasto/pantalla";
import { bloquearGasto, type EnTransaccion } from "@/gasto/transaccion";
import { contratoDelContador, type AjustesDelContrato, type Cuenta } from "../unit/gasto/apoyo/contrato-contador";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, ponerParametro, registrarPrevio, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { hastaBloqueadaOTerminada } from "./apoyo/sesiones";

const CONEXIONES = 5;
const AHORA = new Date("2030-01-02T10:00:00.000Z");
const DIA_DE_CICLO = 7;

let arranque: PrismaClient;
let agente: PrismaClient;
let otroAgente: PrismaClient;
let app: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", CONEXIONES);
  otroAgente = conectar("AGENTE", CONEXIONES);
  app = conectar("APP");
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, agente, otroAgente, app].map((db) => db?.$disconnect()));
});

function cuenta(cliente: string, a: AjustesDelContrato): Cuenta {
  const contador = crearContador({
    clienteId: CLIENTE_A,
    enTransaccion: comoAgente(agente, cliente),
    ahora: a.ahora,
    leerAjustes: async () => ({
      topeMicroUsd: a.topeMicroUsd,
      topePropioMicroUsd: a.topePropioMicroUsd(),
      limiteDudosoMicroUsd: a.limiteDudosoMicroUsd,
      diaDeCiclo: a.diaDeCiclo(),
    }),
  });
  const registrar = async (micro: number) => {
    await contador.cicloDeCobro(a.ahora());
    await registrarPrevio(arranque, cliente, micro);
  };
  return { contador, registrarPrevio: registrar };
}

contratoDelContador("contra PostgreSQL", async (ajustes) => {
  await sembrarClientes(arranque);
  return { ...cuenta(CLIENTE_A, ajustes), otra: cuenta(CLIENTE_B, ajustes) };
});

/** El día de cobro solo llega por la variable de entorno. */
const ENTORNO = { VIGIA_CICLO_X_DIA: String(DIA_DE_CICLO) };

const PAGINA_PROPIA = { porPagina: 20, cuentaPropia: undefined };

/** Con los parámetros de la base y del entorno, como en producción. */
const contadorEn = (enTransaccion: EnTransaccion, ahora: () => Date = () => AHORA) =>
  crearContador({ clienteId: CLIENTE_A, enTransaccion, ahora, leerAjustes: (tx) => leerAjustesDeContador(tx, ENTORNO) });
const contadorDe = (db: PrismaClient, ahora?: () => Date) => contadorEn(comoAgente(db, CLIENTE_A), ahora);

const ciclos = () =>
  arranque.$queryRaw<Array<{ total: bigint; previo: bigint | null }>>`
    SELECT total_micro AS total, previo_micro AS previo FROM gasto_ciclo ORDER BY cliente_id, inicio`;
const estados = () => arranque.$queryRaw<Array<{ estado: string }>>`SELECT estado FROM gasto_reserva`;

describe("con los parámetros de la base", () => {
  beforeEach(() => sembrarClientes(arranque));

  const listo = async () => {
    await contadorDe(agente).cicloDeCobro(AHORA);
    await registrarPrevio(arranque, CLIENTE_A, 0);
  };

  test("dos que abren el primer ciclo a la vez dejan uno", async () => {
    const [uno, otro] = await Promise.all([agente, otroAgente].map((db) => contadorDe(db).cicloDeCobro(AHORA)));
    expect(uno).toEqual(otro);
    expect(await ciclos()).toEqual([{ total: 0n, previo: null }]);
  });

  test("una reserva espera al candado del cliente y lee después lo que se confirmó", async () => {
    await ponerParametro(arranque, CLIENTE_A, "tope_x_ciclo_microusd", 100);
    await listo();
    let soltar = () => {};
    const suelta = new Promise<void>((seguir) => (soltar = seguir));
    let tomado = () => {};
    const conCandado = new Promise<void>((seguir) => (tomado = seguir));
    const otra = comoAgente(otroAgente, CLIENTE_A)(async (tx) => {
      await bloquearGasto(tx);
      await tx.$executeRaw`UPDATE gasto_ciclo SET total_micro = 100`;
      tomado();
      await suelta;
    });
    await conCandado;
    const de = contadorDe(agente).para("normal");
    const pedido = de.reservar(1, "menciones");
    expect(await hastaBloqueadaOTerminada(arranque, "vs010_agente", pedido)).toBe("bloqueada");
    soltar();
    await otra;
    expect(await pedido).toBeNull();
    expect(de.negadaPor()).toBe("tope");
  });

  test("dos reservas a la vez en el límite: solo pasa una", async () => {
    await ponerParametro(arranque, CLIENTE_A, "tope_x_ciclo_microusd", 100);
    await listo();
    const pedidas = await Promise.all([agente, otroAgente].map((db) => contadorDe(db).para("normal").reservar(100, "menciones")));
    expect(pedidas.filter((r) => r !== null)).toHaveLength(1);
    expect(await ciclos()).toEqual([{ total: 100n, previo: 0n }]);
  });

  test("el proceso muere con la reserva abierta: sigue contando y es dudosa", async () => {
    await listo();
    const efimero = conectar("AGENTE");
    await contadorDe(efimero).para("normal").reservar(70, "menciones");
    await efimero.$disconnect();
    expect(await contadorDe(otroAgente).dudosoDelDia(AHORA)).toBe(70);
    expect(await ciclos()).toEqual([{ total: 70n, previo: 0n }]);
  });

  test("si el cierre no se confirma, la reserva queda abierta", async () => {
    await listo();
    let cortar = false;
    const conCorte: EnTransaccion = (fn) =>
      comoAgente(agente, CLIENTE_A)(async (tx) => {
        const valor = await fn(tx);
        if (cortar) throw new Error("corte inventado");
        return valor;
      });
    const reserva = await contadorEn(conCorte).para("normal").reservar(70, "menciones");
    cortar = true;
    await expect(reserva!.confirmar(1)).rejects.toThrow("corte inventado");
    expect(await estados()).toEqual([{ estado: "abierta" }]);
    expect(await ciclos()).toEqual([{ total: 70n, previo: 0n }]);
  });

  test("dos cierres a la vez: entra uno solo y el total cambia una vez", async () => {
    await listo();
    const reserva = await contadorDe(agente).para("normal").reservar(70, "menciones");
    const cierres = await Promise.allSettled([reserva!.confirmar(5), reserva!.confirmar(5)]);
    expect(cierres.map((c) => c.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(cierres.find((c) => c.status === "rejected")).toMatchObject({ reason: expect.any(ErrorReservaNoAbierta) });
    expect(await ciclos()).toEqual([{ total: 5n, previo: 0n }]);
  });

  test("lo cerrado en el ciclo siguiente ajusta el total del ciclo de la reserva", async () => {
    await listo();
    let ahora = AHORA;
    const contador = contadorDe(agente, () => ahora);
    const reserva = await contador.para("normal").reservar(70, "menciones");
    ahora = new Date("2030-01-08T00:00:00.000Z");
    await contador.para("normal").reservar(30, "menciones");
    await reserva!.confirmar(4);
    expect(await ciclos()).toEqual([
      { total: 4n, previo: 0n },
      { total: 30n, previo: 0n },
    ]);
  });

  test("un tope que baja a mitad de ciclo rige desde la siguiente reserva", async () => {
    await listo();
    const de = contadorDe(agente).para("normal");
    expect(await de.reservar(50, "menciones")).not.toBeNull();
    await ponerParametro(arranque, CLIENTE_A, "tope_x_ciclo_microusd", 50);
    expect(await de.reservar(1, "menciones")).toBeNull();
    expect(de.negadaPor()).toBe("tope");
  });

  test("la web lee el estado para la pantalla con sus permisos", async () => {
    await contadorDe(agente).cicloDeCobro(AHORA);
    await registrarPrevio(arranque, CLIENTE_A, 900);
    await contadorDe(agente).para("normal").reservar(100, "menciones");
    const visto = await conCliente(
      CLIENTE_A,
      USUARIO,
      (tx) => leerGastoParaPantalla(tx, { ahora: AHORA, entorno: ENTORNO, lecturaPropia: PAGINA_PROPIA, lecturaMinimaMicroUsd: 10_000 }),
      app,
    );
    expect(visto).toMatchObject({
      ciclo: { totalMicroUsd: 1_000, previoMicroUsd: 900 },
      propio: { gastadoMicroUsd: 0, detenido: null },
      frenoPuesto: false,
    });
  });

  test("a la vez y con varias conexiones, ninguna clase pasa su tope ni el total", async () => {
    await ponerParametro(arranque, CLIENTE_A, "tope_x_ciclo_microusd", 1_000);
    await ponerParametro(arranque, CLIENTE_A, "tope_x_propio_microusd", 300);
    await listo();
    const contadores = [agente, otroAgente].map((db) => contadorDe(db).para("sondeo"));
    const pedidas = await Promise.all(
      Array.from({ length: 24 }, async (_, i) => {
        const clase = i % 4 < 2 ? "propio" : "menciones";
        return { clase, paso: (await contadores[i % 2]!.reservar(100, clase)) !== null };
      }),
    );
    const pasaron = (clase: string) => pedidas.filter((p) => p.paso && p.clase === clase).length;
    expect(pasaron("propio")).toBeLessThanOrEqual(3);
    expect(pasaron("propio") + pasaron("menciones")).toBe(10);
    expect(await ciclos()).toEqual([{ total: 1_000n, previo: 0n }]);
  });
});

const LLENO: EstadoCiclo = {
  pausa: { fallas: 3, hasta: new Date("2030-01-02T11:00:00.000Z"), motivo: "caida" },
  freno: { dia: "2030-01-02", sondeos: 1, proximo: new Date("2030-01-02T12:00:00.000Z") },
};

describe("el estado de la lectura", () => {
  beforeEach(() => sembrarClientes(arranque));

  const repositorio = (db: PrismaClient, cliente = CLIENTE_A) => crearRepositorioEstado(comoAgente(db, cliente));

  test("sobrevive a otra conexión, se sobrescribe y es de su cliente", async () => {
    await repositorio(agente).guardar(LLENO);
    expect(await repositorio(otroAgente).leer()).toEqual(LLENO);
    expect((await repositorio(otroAgente, CLIENTE_B).leer()).pausa.fallas).toBe(0);
    const limpio: EstadoCiclo = { pausa: { fallas: 0, hasta: null, motivo: null }, freno: null };
    await repositorio(otroAgente).guardar(limpio);
    expect(await repositorio(agente).leer()).toEqual(limpio);
  });
});
