/** La ronda de la conexión con X de un cliente tal como la arma el agente: reposo, llaves que no abren y fallos. */
import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { crearConexion } from "@/agente/conexion";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { abrirCifradorDePermiso } from "@/conexion-x/cifrar-permiso";
import { crearRegistro } from "@/registro/log";
import { Secreto } from "@/x/secreto";
import { uuid } from "../conexion-x/apoyo/escenario";
import { caido, revocado } from "../conexion-x/apoyo/montaje";
import { crearXSimulado, dependencias, type Paso } from "../x/apoyo/x-simulado";
import { crearBaseConexion, type OpcionesBaseConexion } from "./apoyo/base-conexion";

const CLIENTE = uuid(501);
const AHORA = new Date("2030-01-02T00:00:00.000Z");
const HORA = 3_600_000;
const DIA = 24 * HORA;
const llaveroDe = (kid: string): LlaveroVigente =>
  ({ activa: kid, claves: new Map([[kid, randomBytes(32)]]), tandas: new Map([[kid, 1]]) });
const LLAVERO = llaveroDe("v1");
const SIN_CLAVES: LlaveroVigente = { activa: "", claves: new Map(), tandas: new Map() };
const SOBRE = generarLlaveCliente(CLIENTE, 1, LLAVERO).sobre;
const APP = { VIGIA_X_ID_CLIENTE: "app-inventada", VIGIA_X_SECRETO_CLIENTE: "secreto-inventado" };
/** De otro cliente: el sobre no se puede autenticar, como uno dañado. */
const DANADO = { version: 1, sobre: generarLlaveCliente(uuid(502), 1, LLAVERO).sobre, kidMaestra: "v1" };
const PROPIA = { version: 1, sobre: SOBRE, kidMaestra: "v1" };

function porRetirar(pedidaHaceMs = 0) {
  const cifrador = abrirCifradorDePermiso({ clienteId: CLIENTE, version: 1, sobre: SOBRE, llavero: LLAVERO });
  const tokens = { acceso: new Secreto("senuelo-acceso"), renovacion: new Secreto("senuelo-renovacion") };
  return {
    id: uuid(2), estado: "por_retirar", motivo: "pedido", permisoSobre: cifrador.cifrarPermiso(uuid(2), tokens),
    llaveVersion: 1, permisos: ["tweet.read", "users.read", "offline.access"],
    accesoVenceEn: new Date(AHORA.getTime() + 2 * HORA), accesoEmitidoEn: AHORA, tokenVersion: 1, cuentaId: null,
    cuentaUsuario: null, cuentaNombre: null, venceEn: null, turnoId: null, turnoVenceEn: null, turnoAplicado: null,
    renovacionEnvios: 0, renovacionRechazos: 0, intentos: 0, proximoEn: null,
    retiroPedidoEn: new Date(AHORA.getTime() - pedidaHaceMs), retirosEnviados: 0, permisoSobrante: false,
    revisarEnX: false, esDuena: false,
    retiroRenovacionEn: null, retiroRenovacionEstado: null, retiroRenovacionError: null, retiroAccesoEn: null,
    retiroAccesoEstado: null, retiroAccesoError: null, retiroComprobacionEn: null, retiroComprobacionEstado: null,
  };
}

interface Opciones extends Partial<OpcionesBaseConexion> {
  readonly llavero?: LlaveroVigente;
  readonly entorno?: Record<string, string>;
  readonly guion?: readonly Paso[];
  /** Se espera antes de que X conteste. */
  readonly retener?: Promise<void>;
}

function montar(o: Opciones = {}) {
  let reloj = AHORA;
  const base = crearBaseConexion({
    clienteId: CLIENTE,
    filas: o.filas ?? [porRetirar()],
    llave: o.llave === undefined ? PROPIA : o.llave,
  });
  const simulado = crearXSimulado(o.guion ?? [revocado, revocado, caido]);
  const fetch = (async (...args: Parameters<typeof globalThis.fetch>) => {
    const respuesta = simulado.fetch(...args);
    await o.retener;
    return respuesta;
  }) as typeof globalThis.fetch;
  const lineas: Array<Record<string, unknown>> = [];
  const conexion = crearConexion({
    enCliente: base.enCliente,
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    entorno: o.entorno ?? APP,
    llavero: () => o.llavero ?? LLAVERO,
    x: dependencias(fetch, { ahora: () => reloj }).d,
  });
  const atender = (senal = new AbortController().signal) => conexion.atender(CLIENTE, senal);
  const avanzar = (ms: number) => void (reloj = new Date(reloj.getTime() + ms));
  const dichas = (trozo: string) => lineas.filter((l) => String(l.msg).includes(trozo));
  return { base, conexion, simulado, lineas, atender, avanzar, dichas };
}

const unRato = () => new Promise((r) => setTimeout(r, 20));
async function hasta(cumplido: () => boolean): Promise<void> {
  for (let n = 0; n < 100 && !cumplido(); n += 1) await new Promise((r) => setTimeout(r, 5));
  expect(cumplido()).toBe(true);
}

describe("apagar con un retiro en vuelo", () => {
  test("reposo() no se resuelve hasta que lo que X contestó queda anotado", async () => {
    let soltar = (): void => {};
    const m = montar({ retener: new Promise<void>((r) => void (soltar = r)) });
    const corte = new AbortController();
    const ronda = m.atender(corte.signal);
    await hasta(() => m.simulado.peticiones.length === 1);
    corte.abort();
    let enReposo = false;
    const reposo = m.conexion.reposo().then(() => void (enReposo = true));
    await unRato();
    expect(enReposo).toBe(false);
    soltar();
    await reposo;
    expect(m.base.fila()).toMatchObject({ estado: "cerrada", revisarEnX: false });
    await ronda;
  });

  test("una ronda que falla no hace rechazar el reposo", async () => {
    const conexion = crearConexion({
      enCliente: () => () => Promise.reject(new TypeError("base caída")),
      registro: crearRegistro({ nivel: "info", escribir: () => {} }),
      entorno: APP,
      llavero: () => LLAVERO,
      x: dependencias(() => Promise.reject(new Error("no se llama"))).d,
    });
    const ronda = conexion.atender(CLIENTE, new AbortController().signal);
    const reposo = conexion.reposo();
    // Un fallo de la base al leer la llave no es «no abre»: se propaga.
    await expect(ronda).rejects.toThrow("base caída");
    await expect(reposo).resolves.toBeUndefined();
  });

  test("ya cortada la señal no empieza nada", async () => {
    const m = montar();
    await m.atender(AbortSignal.abort());
    expect(m.simulado.peticiones).toEqual([]);
    expect(m.base.escrito).toEqual([]);
  });
});

/** Una clave que se dio por comprobada y no abre: para el cifrador es igual que un sobre dañado. */
const MAESTRA_ERRADA = llaveroDe("v1");
const noRetira = { estado: 400 };

describe("la llave del cliente no abre: no se toca nada hasta 24 h seguidas", () => {
  test("con la maestra errada, una fila de más de 7 días sigue intacta antes de las 24 h y se cierra después", async () => {
    const m = montar({ llavero: MAESTRA_ERRADA, filas: [porRetirar(8 * DIA)] });
    await m.atender();
    m.avanzar(DIA - 1);
    await m.atender();
    expect(m.base.escrito).toEqual([]);
    m.avanzar(1);
    await m.atender();
    expect(m.base.fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
    expect(m.simulado.peticiones).toEqual([]);
  });

  test("si vuelve a abrir, el conteo empieza de nuevo", async () => {
    const m = montar({ llave: DANADO, guion: [noRetira, noRetira] });
    await m.atender();
    m.avanzar(23 * HORA);
    m.base.ponerLlave(PROPIA);
    await m.atender();
    const escritas = m.base.escrito.length;
    expect(escritas).toBeGreaterThan(0);
    m.base.ponerLlave(DANADO);
    await m.atender();
    m.avanzar(2 * HORA);
    await m.atender();
    expect(m.base.escrito).toHaveLength(escritas);
    m.avanzar(22 * HORA);
    await m.atender();
    expect(m.base.escrito.length).toBeGreaterThan(escritas);
  });

  test("el aviso dice desde el principio la causa, el margen y qué pasa después, sin datos sensibles", async () => {
    const m = montar({ llave: DANADO });
    await m.atender();
    const [aviso] = m.dichas("la llave del cliente no abre");
    for (const trozo of ["dañada", "clave maestra comprobada", "24 h", "a los 7 días", "revisar en X"]) {
      expect(aviso!.msg).toContain(trozo);
    }
    expect(JSON.stringify(m.lineas)).not.toMatch(/senuelo|secreto-inventado/);
  });

  test("lo avisa una vez por hora, no en cada vuelta", async () => {
    const m = montar({ llave: DANADO });
    for (let n = 0; n < 5; n += 1) await m.atender();
    expect(m.dichas("la llave del cliente no abre")).toHaveLength(1);
    m.avanzar(HORA);
    await m.atender();
    expect(m.dichas("la llave del cliente no abre")).toHaveLength(2);
  });
});

describe("no hay llave vigente: no hay duda de configuración", () => {
  test("la cola corre de inmediato, sin llamar a X, y a los 7 días cierra a revisar", async () => {
    const m = montar({ llave: null });
    await m.atender();
    expect(m.base.fila()).toMatchObject({ estado: "por_retirar", intentos: 1, turnoId: null, retirosEnviados: 0 });
    m.avanzar(8 * DIA);
    await m.atender();
    expect(m.base.fila()).toMatchObject({ estado: "cerrada", revisarEnX: true });
    expect(m.simulado.peticiones).toEqual([]);
    expect(m.dichas("no tiene una llave vigente")).not.toHaveLength(0);
    expect(m.dichas("la clave maestra")).toEqual([]);
  });
});

describe("falta la clave MAESTRA: no se toca ninguna fila", () => {
  test.each([
    ["el sobre pide una versión que no está cargada", llaveroDe("v2"), PROPIA],
    ["el llavero está vacío", SIN_CLAVES, PROPIA],
    ["el llavero está vacío y no hay llave vigente", SIN_CLAVES, null],
  ] as const)("si %s, no escribe ni llama, ni pasados los 7 días, y lo dice sin repetirlo", async (_, llavero, llave) => {
    const m = montar({ llavero, llave, filas: [porRetirar(8 * DIA)] });
    await m.atender();
    await m.atender();
    expect(m.base.escrito).toEqual([]);
    expect(m.simulado.peticiones).toEqual([]);
    expect(m.dichas("falta la clave maestra")).toHaveLength(1);
  });
});

describe("lo que no hace falta para retirar", () => {
  test("sin el día del ciclo de cobro se retira igual", async () => {
    const m = montar();
    await m.atender();
    expect(m.base.fila()).toMatchObject({ estado: "cerrada" });
  });

  test("sin las llaves de la app no se llama a X y el aviso es solo el del arranque", async () => {
    const m = montar({ entorno: {} });
    await m.atender();
    await m.atender();
    expect(m.simulado.peticiones).toEqual([]);
    expect(m.dichas("llaves de la app")).toHaveLength(1);
  });
});

describe("un parámetro de gasto inválido no frena los retiros", () => {
  test("con un día de ciclo imposible se retira igual y se avisa una vez por hora", async () => {
    const m = montar({ entorno: { ...APP, VIGIA_CICLO_X_DIA: "40" } });
    await m.atender();
    await m.atender();
    expect(m.base.fila()).toMatchObject({ estado: "cerrada", revisarEnX: false });
    expect(m.dichas("VIGIA_CICLO_X_DIA")).toHaveLength(1);
  });

  test("con un tope ilegible, también", async () => {
    const m = montar({ entorno: { ...APP, VIGIA_CICLO_X_DIA: "1", VIGIA_TOPE_X_CICLO_MICROUSD: "mucho" } });
    await m.atender();
    expect(m.base.fila()).toMatchObject({ estado: "cerrada", revisarEnX: false });
  });
});

describe("un paso que falla en cada vuelta", () => {
  const fallos = (m: ReturnType<typeof montar>) => m.dichas("falló un paso").map((l) => [l.paso, l.error]);

  test("se anota una vez por hora; uno distinto no se esconde", async () => {
    const m = montar({ filas: [] });
    m.base.fallarApartar(new TypeError("senuelo"));
    for (let n = 0; n < 3; n += 1) await m.atender();
    expect(fallos(m)).toEqual([["apartar", "TypeError"]]);
    m.base.fallarApartar(new RangeError("senuelo"));
    await m.atender();
    expect(fallos(m)).toEqual([["apartar", "TypeError"], ["apartar", "RangeError"]]);
    m.avanzar(HORA);
    await m.atender();
    expect(fallos(m)).toHaveLength(3);
    expect(JSON.stringify(m.lineas)).not.toContain("senuelo");
  });
});
