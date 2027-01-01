/** Qué ciclos corren según lo configurado: el de borrar, siempre; los otros quedan apagados y se dice por qué. */
import { describe, expect, test } from "vitest";
import { crearCiclos, type PiezasDeConexion } from "@/agente/ciclos";
import { crearRegistro } from "@/registro/log";
import { asentar, crearRelojSimulado } from "./apoyo/reloj-simulado";

const CLAVE = Buffer.alloc(32, 7).toString("base64");
const COMPLETO = {
  VIGIA_CLAVE_MAESTRA_ACTIVA: "v1",
  VIGIA_CLAVE_MAESTRA_V1: CLAVE,
  VIGIA_IA_URL: "http://localhost:11435",
  VIGIA_CICLO_X_DIA: "1",
  VIGIA_AVISO_CANAL: "simulado",
  VIGIA_ENTORNO: "desarrollo",
  VIGIA_LLAVE_AVISO_NUMERO: CLAVE,
};
const CONEXION = {} as PiezasDeConexion;

function montar(entorno: Record<string, string>, conexion: PiezasDeConexion | null = CONEXION) {
  const lineas: Array<Record<string, unknown>> = [];
  const ciclos = crearCiclos({
    clientes: async () => [],
    purgarAvisos: async () => 0,
    enCliente: () => () => Promise.reject(new Error("aquí no se usa la base")),
    reloj: crearRelojSimulado().reloj,
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    entorno,
    llavero: () => ({ activa: "", claves: new Map(), tandas: new Map() }),
    conexion,
  });
  const apagados = lineas.filter((l) => l.msg === "ciclo apagado").map((l) => [l.ciclo, l.motivo]);
  return { nombres: ciclos.map((c) => c.nombre), apagados, lineas };
}

const sin = (...claves: (keyof typeof COMPLETO)[]) =>
  Object.fromEntries(Object.entries(COMPLETO).filter(([k]) => !(claves as string[]).includes(k)));

describe("crearCiclos", () => {
  test("con todo, los siete y sin ninguno apagado", () => {
    expect(montar(COMPLETO)).toMatchObject({
      nombres: ["borrar", "leer", "clasificar", "conexiones", "avisar", "enviar", "confirmar"], apagados: [],
    });
  });

  test("con el canal simulado, los dos que envían dicen que no se avisa a nadie", () => {
    const dicen = ({ lineas }: ReturnType<typeof montar>) =>
      lineas.filter((l) => l.msg === "canal simulado: no se avisa a nadie").map((l) => [l.nivel, l.ciclo]);
    expect(dicen(montar(COMPLETO))).toEqual([["warn", "enviar"], ["warn", "confirmar"]]);
    expect(dicen(montar(sin("VIGIA_AVISO_CANAL")))).toEqual([]);
  });

  test("sin nada configurado se borra y se encola igual, y dice qué falta en cada uno", () => {
    const { nombres, apagados } = montar({}, null);
    expect(nombres).toEqual(["borrar", "avisar"]);
    expect(apagados).toEqual([
      ["leer", expect.stringContaining("conexión con X")],
      ["clasificar", expect.stringContaining("conexión con X")],
      ["conexiones", expect.stringContaining("conexión con X")],
      ["enviar", expect.stringContaining("VIGIA_AVISO_CANAL")],
      ["confirmar", expect.stringContaining("VIGIA_AVISO_CANAL")],
    ]);
  });

  test.each<[string, Record<string, string>, string[], string]>([
    ["sin la dirección del modelo no clasifica, aunque haya una por omisión", sin("VIGIA_IA_URL"), ["borrar", "leer", "conexiones", "avisar", "enviar", "confirmar"], "VIGIA_IA_URL"],
    ["sin el día del ciclo de cobro no lee", sin("VIGIA_CICLO_X_DIA"), ["borrar", "clasificar", "conexiones", "avisar", "enviar", "confirmar"], "VIGIA_CICLO_X_DIA"],
    ["con un modelo no admitido no clasifica", { ...COMPLETO, VIGIA_IA_MODELO: "otro" }, ["borrar", "leer", "conexiones", "avisar", "enviar", "confirmar"], "VIGIA_IA_MODELO"],
    ["con la dirección de fuera no clasifica", { ...COMPLETO, VIGIA_IA_URL: "https://modelo.example" }, ["borrar", "leer", "conexiones", "avisar", "enviar", "confirmar"], "VIGIA_IA_URL"],
  ])("%s", (_nombre, entorno, nombres, falta) => {
    const m = montar(entorno);
    expect(m.nombres).toEqual(nombres);
    expect(m.apagados).toEqual([[expect.any(String), expect.stringContaining(falta)]]);
  });

  test.each([
    "VIGIA_ALERTA_AUTORES", "VIGIA_ALERTA_VENTANA_MIN", "VIGIA_AVISO_CIERRE_PICO_MIN", "VIGIA_AVISO_CALMA_MIN",
    "VIGIA_ZONA_HORARIA", "VIGIA_INTERVALO_LECTURA_MIN", "VIGIA_RETENCION_TEXTO_HORAS", "VIGIA_TOPE_X_CICLO_MICROUSD",
    "VIGIA_TOPE_X_PROPIO_MICROUSD", "VIGIA_DUDOSO_X_DIA_MICROUSD", "VIGIA_PAUSA_X_FALLAS", "VIGIA_PAUSA_X_INICIAL_MIN",
    "VIGIA_PAUSA_X_MAXIMA_MIN",
  ])("con %s mal puesta dice que «avisar» está apagado, sin repetir el valor", (variable) => {
    const m = montar({ ...COMPLETO, [variable]: "Marte/99999" });
    expect(m.apagados).toEqual([["avisar", expect.stringContaining(variable)]]);
    expect(JSON.stringify(m.lineas)).not.toContain("99999");
  });

  test("VIGIA_TEMAS no apaga «avisar»: da error a propósito en quien no tiene temas", () => {
    expect(montar({ ...COMPLETO, VIGIA_TEMAS: "de otro" }).apagados).toEqual([]);
  });

  test.each([
    ["falta", sin("VIGIA_CLAVE_MAESTRA_V1")],
    ["no sirve", { ...COMPLETO, VIGIA_CLAVE_MAESTRA_V1: "clave-que-no-sirve" }],
  ])("si la clave maestra %s solo se borra, y el registro no la muestra", (_nombre, entorno) => {
    const m = montar(entorno);
    expect(m.nombres).toEqual(["borrar", "avisar"]);
    expect(m.apagados).toHaveLength(5);
    expect(JSON.stringify(m.lineas)).not.toContain("clave-que-no-sirve");
  });
});

describe("los ciclos de avisos", () => {
  const SIN_ELLOS = ["borrar", "leer", "clasificar", "conexiones", "avisar"];

  test("sin la llave de los números las alertas salen igual: solo se apaga «confirmar»", () => {
    const m = montar(sin("VIGIA_LLAVE_AVISO_NUMERO"));
    expect(m.nombres).toEqual([...SIN_ELLOS, "enviar"]);
    expect(m.apagados).toEqual([["confirmar", expect.stringContaining("VIGIA_LLAVE_AVISO_NUMERO")]]);
  });

  test.each<[string, Record<string, string>, string]>([
    ["sin canal", sin("VIGIA_AVISO_CANAL"), "VIGIA_AVISO_CANAL"],
    ["con el simulado fuera de desarrollo", sin("VIGIA_ENTORNO"), "VIGIA_ENTORNO=desarrollo"],
  ])("%s no corren «enviar» ni «confirmar», y lo dicen", (_, entorno, falta) => {
    const m = montar(entorno);
    expect(m.nombres).toEqual(SIN_ELLOS);
    expect(m.apagados).toEqual([
      ["enviar", expect.stringContaining(falta)], ["confirmar", expect.stringContaining(falta)],
    ]);
  });

  test("un tope inválido no deja arrancar «enviar», sin repetir el valor", () => {
    const m = montar({ ...COMPLETO, VIGIA_AVISO_TOPE_CORTE: "99999" });
    expect(m.nombres).toEqual([...SIN_ELLOS, "confirmar"]);
    expect(m.apagados).toEqual([["enviar", expect.stringContaining("VIGIA_AVISO_TOPE_CORTE")]]);
    expect(JSON.stringify(m.lineas)).not.toContain("99999");
  });
});

test("al apagarse, el ciclo de las conexiones espera las rondas en curso", async () => {
  let soltar = (): void => {};
  let pedidas = 0;
  const atender = () => {
    pedidas += 1;
    return new Promise<void>((r) => void (soltar = r));
  };
  const ciclo = crearCiclos({
    clientes: async () => ["cliente-0"],
    purgarAvisos: async () => 0,
    enCliente: () => () => Promise.reject(new Error("aquí no se usa la base")),
    reloj: crearRelojSimulado().reloj,
    registro: crearRegistro({ nivel: "info", escribir: () => {} }),
    entorno: COMPLETO,
    llavero: () => ({ activa: "", claves: new Map(), tandas: new Map() }),
    conexion: { atender } as unknown as PiezasDeConexion,
  }).find((c) => c.nombre === "conexiones")!;
  const corte = new AbortController();
  let terminado = false;
  const marcha = ciclo.correr(corte.signal).then(() => void (terminado = true));
  await asentar();
  expect(pedidas).toBe(1);
  corte.abort();
  await asentar();
  expect(terminado).toBe(false);
  soltar();
  await marcha;
});
