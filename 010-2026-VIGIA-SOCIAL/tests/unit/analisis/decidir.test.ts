import { describe, expect, test } from "vitest";
import type { MotivoSinAnalizar, Resultado } from "@/clasificador/clasificador";
import { decidir, MAXIMO_FALLOS_PROPIOS, trasSonda } from "@/analisis/decidir";
import { MOTIVOS_ANALISIS } from "@/analisis/motivos";
import { CODIGOS_FALLO } from "@/ia/fallos";

const AHORA = new Date("2030-05-10T12:00:00.000Z");
const COMUN = { versionInstrucciones: "v-ficticia", modelo: "modelo-ficticio", usuariosIniciales: [], duracionMs: 10 };
const agotado: Resultado = { ...COMUN, estado: "sin_analizar", motivo: "TIEMPO_AGOTADO", siguiente: "reintentar" };

describe("un mensaje no frena la cola", () => {
  test.each([
    ["viva", true, "seguir"],
    ["caída", false, "parar"],
  ])("tiempo agotado con dos fallos previos y la sonda %s: a revisión", (_, modeloVivo, ciclo) => {
    expect(decidir(agotado, false)).toEqual({ tipo: "sondear", codigo: "TIEMPO_AGOTADO" });
    expect(trasSonda(modeloVivo, 2, AHORA)).toEqual({
      mencion: { estado: "por_revisar", fallosPropios: 3, motivo: "falla_con_este_texto" },
      ciclo,
    });
  });
});

const fallo = (motivo: MotivoSinAnalizar): Resultado => ({
  ...COMUN,
  estado: "sin_analizar",
  motivo,
  siguiente: "revisar",
});

const clasificada = (ordenesEscondidas: boolean): Resultado => ({
  ...COMUN,
  usuariosIniciales: ["cuenta_ficticia"],
  estado: "clasificada",
  clasificacion: { postura: "en_contra", tema: "servicio", gravedad: "alta", ordenesEscondidas },
  costo: 0,
});

/** Cada fila de C3, por código: sin contexto y con él. */
const ESPERADO: Readonly<Record<MotivoSinAnalizar, readonly [object, object]>> = (() => {
  const igual = (d: object) => [d, d] as const;
  const sondear = (codigo: MotivoSinAnalizar) => igual({ tipo: "sondear", codigo });
  const detener = (codigo: MotivoSinAnalizar) => igual({ tipo: "detener", codigo });
  return {
    TIEMPO_AGOTADO: sondear("TIEMPO_AGOTADO"),
    ERROR_DEL_SERVIDOR: sondear("ERROR_DEL_SERVIDOR"),
    SIN_CONEXION: sondear("SIN_CONEXION"),
    PEDIDO_RECHAZADO: sondear("PEDIDO_RECHAZADO"),
    RESPUESTA_INVALIDA: sondear("RESPUESTA_INVALIDA"),
    RESPUESTA_DEMASIADO_GRANDE: sondear("RESPUESTA_DEMASIADO_GRANDE"),
    PETICION_MUY_LARGA: [{ tipo: "revisar", motivo: "muy_larga" }, { tipo: "sin_contexto" }],
    SIN_TEXTO: igual({ tipo: "sin_texto" }),
    CANCELADA: igual({ tipo: "soltar" }),
    MODELO_NO_ENCONTRADO: detener("MODELO_NO_ENCONTRADO"),
    CONFIG_INVALIDA: detener("CONFIG_INVALIDA"),
    DIRECCION_NO_PERMITIDA: detener("DIRECCION_NO_PERMITIDA"),
    MONTO_INVALIDO: detener("MONTO_INVALIDO"),
    RESERVA_DESCONOCIDA: detener("RESERVA_DESCONOCIDA"),
  };
})();

describe("decidir", () => {
  test.each([...CODIGOS_FALLO, "SIN_TEXTO" as const])("%s, sin contexto y con él", (codigo) => {
    const [sin, con] = ESPERADO[codigo];
    expect(decidir(fallo(codigo), false)).toEqual(sin);
    expect(decidir(fallo(codigo), true)).toEqual(con);
  });

  test.each(["cortada", "fuera_de_esquema"] as const)("una respuesta descartada (%s) se sondea", (motivo) => {
    const r: Resultado = { ...COMUN, estado: "descartada", motivo, costo: 0 };
    expect(decidir(r, false)).toEqual({ tipo: "sondear", codigo: motivo });
  });

  test("una excepción no prevista se sondea", () => {
    expect(decidir("excepcion", true)).toEqual({ tipo: "sondear", codigo: "excepcion" });
  });

  test("sin saldo detiene el ciclo", () => {
    expect(decidir({ ...COMUN, estado: "sin_saldo" }, false)).toEqual({ tipo: "detener", codigo: "sin_saldo" });
  });

  test("clasificada: guarda solo las tres etiquetas", () => {
    expect(decidir(clasificada(false), false)).toStrictEqual({
      tipo: "guardar",
      etiquetas: { postura: "en_contra", tema: "servicio", gravedad: "alta" },
    });
  });

  test("con órdenes escondidas va a revisión y no devuelve etiquetas", () => {
    expect(decidir(clasificada(true), false)).toStrictEqual({ tipo: "revisar", motivo: "ordenes_escondidas" });
  });

  test("la decisión no se puede cambiar", () => {
    const decision = decidir(clasificada(false), false);
    expect(Object.isFrozen(decision)).toBe(true);
    expect(decision.tipo === "guardar" && Object.isFrozen(decision.etiquetas)).toBe(true);
    expect(Object.isFrozen(decidir("excepcion", false))).toBe(true);
  });
});

describe("tras la sonda", () => {
  test.each([
    [0, 1, 60_000],
    [1, 2, 240_000],
  ])("con %i fallos previos queda pendiente y paga, viva o no", (previos, total, espera) => {
    const ahora = new Date(AHORA);
    const mencion = { estado: "pendiente", fallosPropios: total, proximoEn: new Date(AHORA.getTime() + espera) };
    expect(trasSonda(true, previos, ahora)).toEqual({ mencion, ciclo: "seguir" });
    expect(trasSonda(false, previos, ahora)).toEqual({ mencion, ciclo: "parar" });
    expect(ahora).toEqual(AHORA);
  });

  test("el tope es de tres fallos", () => {
    expect(MAXIMO_FALLOS_PROPIOS).toBe(3);
  });

  test.each([-1, 3, 4, 0.5, Number.NaN, Number.POSITIVE_INFINITY, undefined, null, "1"])(
    "un conteo que no es entero de 0 a 2 (%s) lanza",
    (conteo) => {
      expect(() => trasSonda(true, conteo as number, AHORA)).toThrow(RangeError);
    },
  );

  test("el desenlace no se puede cambiar", () => {
    const desenlace = trasSonda(true, 0, AHORA);
    expect(Object.isFrozen(desenlace)).toBe(true);
    expect(Object.isFrozen(desenlace.mencion)).toBe(true);
  });
});

test("los motivos son una lista cerrada y congelada", () => {
  expect(MOTIVOS_ANALISIS).toEqual([
    "modelo_no_responde",
    "sin_saldo",
    "muy_larga",
    "falla_con_este_texto",
    "ordenes_escondidas",
    "ilegible",
  ]);
  expect(Object.isFrozen(MOTIVOS_ANALISIS)).toBe(true);
});
