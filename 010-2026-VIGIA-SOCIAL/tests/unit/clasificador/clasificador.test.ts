import { inspect } from "node:util";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, test } from "vitest";
import { crearClasificador, type Dependencias, type Resultado } from "@/clasificador/clasificador";
import { esquemaDe } from "@/clasificador/esquema";
import { instruccionesDe, VERSION_INSTRUCCIONES } from "@/clasificador/instrucciones";
import { crearTemas } from "@/clasificador/temas";
import { configDesde } from "@/ia/config";
import { crearContadorEnMemoria, type ContadorGasto } from "@/ia/contador";
import type { Medida, Peticion, Proveedor, Respuesta } from "@/ia/contrato";
import { CODIGOS_FALLO, CODIGOS_REINTENTABLES, ErrorIa } from "@/ia/fallos";
import { crearProveedorLocal } from "@/ia/local";

const TEMAS = crearTemas(["servicio", "precios"]);
const PERSONA = { alias: ["Evaristo Monteluna"], cuentas: ["cuenta_ejemplo"] };
const BUENA = { postura: "en_contra", tema: "servicio", gravedad: "media", ordenesEscondidas: false } as const;
const MAXIMO = 500;
const MEDIDA: Medida = Object.freeze({ duracionMs: 40, costo: 120 });
const SENAL = new AbortController().signal;
const SENUELO = "frase-senuelo-del-proveedor";

interface Guion {
  readonly respuesta?: Respuesta;
  readonly falloCosto?: unknown;
  readonly falloPedir?: { readonly valor: unknown };
  readonly falloReservar?: Error;
  readonly falloLiquidar?: Error;
  readonly tope?: number;
}

function montar(guion: Guion = {}) {
  let reloj = 1_000;
  const senales: AbortSignal[] = [];
  const eventos: string[] = [];
  const peticiones: Peticion[] = [];
  const liquidaciones: Medida[] = [];
  const real = crearContadorEnMemoria({ gasto: guion.tope ?? 10_000 });
  const contador: ContadorGasto = {
    async reservar(maximo) {
      eventos.push(`reservar ${maximo}`);
      reloj += 5;
      if (guion.falloReservar) throw guion.falloReservar;
      return real.reservar(maximo);
    },
    async liquidar(id, medida) {
      eventos.push("liquidar");
      if (guion.falloLiquidar) throw guion.falloLiquidar;
      liquidaciones.push(medida);
      return real.liquidar(id, medida);
    },
  };
  const proveedor: Proveedor = {
    nombre: "falso",
    modelo: "modelo-falso",
    costoMaximo() {
      eventos.push("costoMaximo");
      if (guion.falloCosto) throw guion.falloCosto;
      return MAXIMO;
    },
    async pedir(peticion, senal) {
      eventos.push("pedir");
      reloj += 25;
      senales.push(senal);
      peticiones.push(peticion);
      if (guion.falloPedir) throw guion.falloPedir.valor;
      return { respuesta: guion.respuesta ?? { terminada: true, texto: JSON.stringify(BUENA) }, medida: MEDIDA };
    },
  };
  const dependencias: Dependencias = { proveedor, contador, temas: TEMAS, persona: PERSONA, ahora: () => reloj };
  const clasificador = crearClasificador(dependencias);
  const dato = () => JSON.parse(peticiones[0]!.dato) as Record<string, unknown>;
  return { clasificador, dependencias, senales, eventos, peticiones, liquidaciones, resumen: () => real.resumen(), dato };
}

const COMUN = { versionInstrucciones: VERSION_INSTRUCCIONES, modelo: "modelo-falso", usuariosIniciales: [], duracionMs: 30 };
const clasificar = (m: ReturnType<typeof montar>, texto = "el servicio de [x] es pésimo") =>
  m.clasificador.clasificar({ texto }, SENAL);

describe("respuesta que sirve", () => {
  test("sale clasificada, con costo, y la llamada queda liquidada una sola vez", async () => {
    const m = montar();
    expect(await clasificar(m)).toStrictEqual({ ...COMUN, estado: "clasificada", clasificacion: BUENA, costo: 120 });
    expect(m.eventos).toEqual(["costoMaximo", "reservar 500", "pedir", "liquidar"]);
    expect(m.liquidaciones).toEqual([MEDIDA]);
    expect(m.resumen()).toMatchObject({ gastado: 120, llamadas: 1 });
  });

  test("la señal de quien llama llega al proveedor", async () => {
    const m = montar();
    await clasificar(m);
    expect(m.senales[0]).toBe(SENAL);
  });

  test("la petición lleva el sistema y el esquema fijos", async () => {
    const m = montar();
    await clasificar(m);
    expect(m.peticiones[0]).toStrictEqual({
      sistema: instruccionesDe(TEMAS),
      dato: JSON.stringify({ texto: "el servicio de [x] es pésimo", mencionan_a_la_persona: false }),
      esquema: { ...esquemaDe(TEMAS) },
    });
  });

  test("limpia el texto y el contexto antes de armar la petición", async () => {
    const m = montar();
    const resultado = await m.clasificador.clasificar(
      {
        texto: "@otra_cuenta Evaristo Monteluna no contesta, pregunte a @tercero",
        contexto: { tipo: "respuesta", autor: "la_persona", texto: "@otra_cuenta vea https://a.example/x @cuenta_ejemplo" },
      },
      SENAL,
    );
    expect(m.dato()).toStrictEqual({
      texto: "[cuenta] [persona] no contesta, pregunte a [cuenta]",
      mencionan_a_la_persona: true,
      contexto: { tipo: "respuesta", autor: "la_persona", texto: "[cuenta] vea [enlace] [persona]" },
    });
    expect(resultado.usuariosIniciales).toEqual(["otra_cuenta"]);
  });

  test("un contexto que queda vacío no va", async () => {
    const m = montar();
    await m.clasificador.clasificar({ texto: "hola", contexto: { tipo: "cita", autor: "otra_cuenta", texto: "@uno " } }, SENAL);
    expect(m.dato()).not.toHaveProperty("contexto");
  });
});

describe("respuesta que no sirve", () => {
  test.each([
    ["cortada", { terminada: false, texto: JSON.stringify(BUENA) }],
    ["fuera_de_esquema", { terminada: true, texto: "no sé" }],
    ["fuera_de_esquema", { terminada: true, texto: "" }],
  ] as const)("sale descartada (%s) y también se liquida", async (motivo, respuesta) => {
    const m = montar({ respuesta });
    expect(await clasificar(m)).toStrictEqual({ ...COMUN, estado: "descartada", motivo, costo: 120 });
    expect(m.liquidaciones).toEqual([MEDIDA]);
    expect(m.peticiones).toHaveLength(1);
  });
});

describe("sin llamada", () => {
  test("sin saldo no sale la llamada", async () => {
    const m = montar({ tope: MAXIMO - 1 });
    expect(await clasificar(m)).toStrictEqual({ ...COMUN, duracionMs: 5, estado: "sin_saldo" });
    expect(m.eventos).toEqual(["costoMaximo", "reservar 500"]);
  });

  test("dos a la vez con saldo para una: solo sale una llamada", async () => {
    const m = montar({ tope: MAXIMO });
    const estados = (await Promise.all([clasificar(m), clasificar(m)])).map((r) => r.estado);
    expect(estados.sort()).toEqual(["clasificada", "sin_saldo"]);
    expect(m.peticiones).toHaveLength(1);
  });

  test.each(["", "   ", "\u200b"])("sin texto tras limpiar (%j): ni reserva ni llamada", async (texto) => {
    const m = montar();
    expect(await clasificar(m, texto)).toMatchObject({ estado: "sin_analizar", motivo: "SIN_TEXTO", siguiente: "ninguno" });
    expect(m.eventos).toEqual([]);
  });

  test("con la señal ya cancelada: ni reserva ni llamada", async () => {
    const m = montar();
    const resultado = await m.clasificador.clasificar({ texto: "hola" }, AbortSignal.abort());
    expect(resultado).toStrictEqual({ ...COMUN, duracionMs: 0, estado: "sin_analizar", motivo: "CANCELADA", siguiente: "ninguno" });
    expect(m.eventos).toEqual(["costoMaximo"]);
    expect(m.resumen()).toMatchObject({ gastado: 0, llamadas: 0 });
  });

  const soloMarcadores = ["@cuenta_ejemplo", "Evaristo Monteluna.", "@otra https://a.example", "@cuenta_ejemplo @x"];

  test.each(soloMarcadores)("solo marcadores y sin contexto (%s): SIN_TEXTO", async (texto) => {
    const m = montar();
    expect(await clasificar(m, texto)).toMatchObject({ estado: "sin_analizar", motivo: "SIN_TEXTO" });
    expect(m.eventos).toEqual([]);
  });

  test.each(soloMarcadores)("solo marcadores con contexto (%s): se envía", async (texto) => {
    const m = montar();
    const contexto = { tipo: "respuesta", autor: "la_persona", texto: "Mañana abrimos." } as const;
    expect(await m.clasificador.clasificar({ texto, contexto }, SENAL)).toMatchObject({ estado: "clasificada" });
    expect(m.peticiones).toHaveLength(1);
  });

  test("un emoji junto a un marcador sí es algo que clasificar", async () => {
    expect(await clasificar(montar(), "@cuenta_ejemplo 👏")).toMatchObject({ estado: "clasificada" });
  });

  const LARGO = "a ".repeat(12_501);
  const contextoLargo = { tipo: "cita", autor: "otra_cuenta", texto: LARGO } as const;

  test.each([
    ["el texto", { texto: `@uno ${LARGO}` }],
    ["el contexto", { texto: "@uno hola", contexto: contextoLargo }],
  ])("más de 25.000 caracteres en %s: no se limpia ni se reserva, y lo revisa una persona", async (_que, mencion) => {
    const m = montar();
    expect(await m.clasificador.clasificar(mencion, SENAL)).toStrictEqual({
      ...COMUN,
      duracionMs: 0,
      estado: "sin_analizar",
      motivo: "PETICION_MUY_LARGA",
      siguiente: "revisar",
    });
    expect(m.eventos).toEqual([]);
  });

  test("justo 25.000 caracteres sí se limpian", async () => {
    const m = montar();
    expect(await clasificar(m, `@uno ${"a".repeat(24_995)}`)).toMatchObject({ usuariosIniciales: ["uno"] });
  });

  test("una lista de temas copiada no sirve para construir", () => {
    const { proveedor, contador, temas, persona } = montar().dependencias;
    expect(() => crearClasificador({ proveedor, contador, temas: { ...temas }, persona })).toThrow(/temas/);
  });

  test("una petición muy larga queda sin analizar y sin reservar", async () => {
    const m = montar({ falloCosto: new ErrorIa("PETICION_MUY_LARGA") });
    expect(await clasificar(m)).toStrictEqual({
      ...COMUN,
      duracionMs: 0,
      estado: "sin_analizar",
      motivo: "PETICION_MUY_LARGA",
      siguiente: "revisar",
    });
    expect(m.eventos).toEqual(["costoMaximo"]);
  });
});

describe("la llamada falla", () => {
  // El radicado pide registrar también el tiempo de la llamada que falla: se liquida con el máximo reservado como costo
  // (sigue cobrada entera) y la duración medida aquí, porque del proveedor no llega medida.
  test.each(CODIGOS_FALLO)("%s: sin analizar, cobrada entera con su tiempo y sin reintento", async (codigo) => {
    const m = montar({ falloPedir: { valor: new ErrorIa(codigo) } });
    expect(await clasificar(m)).toStrictEqual({
      ...COMUN,
      estado: "sin_analizar",
      motivo: codigo,
      siguiente: CODIGOS_REINTENTABLES.includes(codigo) ? "reintentar" : codigo === "CANCELADA" ? "ninguno" : "revisar",
    });
    expect(m.eventos).toEqual(["costoMaximo", "reservar 500", "pedir", "liquidar"]);
    expect(m.liquidaciones).toEqual([{ costo: MAXIMO, duracionMs: 25 }]);
    expect(m.resumen()).toEqual({ gastado: MAXIMO, llamadas: 1, duracionMs: 25 });
  });

  test.each([new Error(SENUELO), SENUELO, { cuerpo: SENUELO }, undefined])(
    "un fallo que no es ErrorIa sale como RESPUESTA_INVALIDA sin nada del original: %s",
    async (valor) => {
      for (const guion of [{ falloPedir: { valor } }, ...(valor ? [{ falloCosto: valor }] : [])]) {
        const m = montar(guion);
        const error: unknown = await clasificar(m).then(() => null, (e: unknown) => e);
        expect(error).toBeInstanceOf(ErrorIa);
        expect(error).toMatchObject({ codigo: "RESPUESTA_INVALIDA" });
        expect((error as Error).cause).toBeUndefined();
        expect(inspect(error, { depth: 5, showHidden: true })).not.toContain(SENUELO);
        expect(m.liquidaciones).toEqual("falloPedir" in guion ? [{ costo: MAXIMO, duracionMs: 25 }] : []);
      }
    },
  );
});

describe("el contador falla", () => {
  test("al liquidar una llamada fallida: también se propaga", async () => {
    const fallo = new ErrorIa("RESERVA_DESCONOCIDA");
    const m = montar({ falloPedir: { valor: new ErrorIa("SIN_CONEXION") }, falloLiquidar: fallo });
    await expect(clasificar(m)).rejects.toBe(fallo);
  });

  test("al reservar: se propaga y no sale la llamada", async () => {
    const fallo = new Error("base caída");
    const m = montar({ falloReservar: fallo });
    await expect(clasificar(m)).rejects.toBe(fallo);
    expect(m.peticiones).toEqual([]);
  });

  test("al liquidar: se propaga, sin segunda llamada ni segunda liquidación", async () => {
    const fallo = new ErrorIa("RESERVA_DESCONOCIDA");
    const m = montar({ falloLiquidar: fallo });
    await expect(clasificar(m)).rejects.toBe(fallo);
    expect(m.eventos).toEqual(["costoMaximo", "reservar 500", "pedir", "liquidar"]);
  });

  test("sin contador no compila y además lanza al construir", () => {
    const { proveedor, temas, persona } = montar().dependencias;
    // @ts-expect-error falta el contador
    expect(() => crearClasificador({ proveedor, temas, persona })).toThrow(/contador/);
    const manco = { reservar: async () => ({ ok: false }) } as unknown as ContadorGasto;
    expect(() => crearClasificador({ proveedor, temas, persona, contador: manco })).toThrow(/contador/);
  });
});

describe("el resultado", () => {
  test.each([
    ["clasificada", {}],
    ["descartada", { respuesta: { terminada: false, texto: "" } }],
    ["sin_saldo", { tope: 0 }],
    ["sin_analizar", { falloPedir: { valor: new ErrorIa("SIN_CONEXION") } }],
  ] as const)("%s: va congelado y trae versión, modelo, usuarios y duración", async (estado, guion) => {
    const resultado = await clasificar(montar(guion), "@uno hola");
    const { modelo, versionInstrucciones } = COMUN;
    expect(resultado).toMatchObject({ estado, modelo, versionInstrucciones, usuariosIniciales: ["uno"] });
    expect(Object.isFrozen(resultado)).toBe(true);
  });

  test("sin reloj inyectado, la duración es un entero no negativo", async () => {
    const { proveedor, contador, temas, persona } = montar().dependencias;
    const { duracionMs } = await crearClasificador({ proveedor, contador, temas, persona }).clasificar({ texto: "hola" }, SENAL);
    expect(Number.isSafeInteger(duracionMs) && duracionMs >= 0).toBe(true);
  });

  // Lo comprueba `tsc`: si el tipo admitiera una etiqueta en lo no clasificado, la directiva sobraría y fallaría.
  test("lo no clasificado no puede llevar postura, gravedad ni clasificación", () => {
    const comun = { ...COMUN, estado: "sin_analizar", motivo: "SIN_TEXTO", siguiente: "ninguno" } as const;
    const conClasificacion = { ...comun, clasificacion: BUENA };
    const conPostura = { ...comun, postura: "sin_postura" } as const;
    const conGravedad = { ...comun, gravedad: "baja" } as const;
    // @ts-expect-error sin clasificación
    const uno: Resultado = conClasificacion;
    // @ts-expect-error sin postura
    const dos: Resultado = conPostura;
    // @ts-expect-error sin gravedad
    const tres: Resultado = conGravedad;
    expect([uno, dos, tres]).toHaveLength(3);
  });
});

describe("con el proveedor de verdad contra un servidor que cambia de protocolo", () => {
  test("la llamada termina y la reserva queda liquidada", { timeout: 4_000 }, async () => {
    const servidor = createServer((p) => {
      p.socket.end("HTTP/1.1 101 Switching Protocols\r\nUpgrade: x\r\nConnection: Upgrade\r\n\r\n");
    });
    await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
    const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
    const liquidadas: string[] = [];
    const real = crearContadorEnMemoria({ gasto: 10_000 });
    const contador: ContadorGasto = {
      reservar: (maximo) => real.reservar(maximo),
      liquidar: (id, medida) => (liquidadas.push(id), real.liquidar(id, medida)),
    };
    const proveedor = crearProveedorLocal(configDesde({ VIGIA_IA_URL: url }));
    const clasificador = crearClasificador({ proveedor, contador, temas: TEMAS, persona: PERSONA });
    const resultado = await clasificador.clasificar({ texto: "el servicio es pésimo" }, SENAL);
    servidor.closeAllConnections();
    servidor.close();
    expect(resultado).toMatchObject({ estado: "sin_analizar", motivo: "SIN_CONEXION" });
    expect(liquidadas).toHaveLength(1);
    expect(real.resumen().llamadas).toBe(1);
  });
});
