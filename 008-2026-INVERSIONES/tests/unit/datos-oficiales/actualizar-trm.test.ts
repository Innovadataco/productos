// La tarea `trm` del servicio de precios (src/datos-oficiales/fuentes/actualizar-trm.ts), en proceso: la SFC (buscador
// falso), el reloj y el guardado (guardarSeries falso) inyectados. Rango hoy − 35 … hoy + adelanto del catálogo; el
// camino único guardarSeries (nunca un CSV); salida 0 · 3 (descartes, días sin vigencia tras una revisión, fallo de la
// serie en el balance) · 1 (SFC, sin filas, catálogo, base) · 2 (cualquier argumento). Lo impreso: solo conteos,
// códigos y fechas. Todo inventado (marzo de 2027; el 2027-03-16 es martes).
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { ADELANTO_TRM_DIAS } from "@/datos-oficiales/catalogo";
import { MARGEN_TRM_DIAS, correrActualizarTrm, type EntornoActualizarTrm } from "@/datos-oficiales/fuentes/actualizar-trm";
import { FUENTE_TRM } from "@/datos-oficiales/fuentes/trm-sfc";
import type { BalanceSerie, SerieAGuardar } from "@/datos-oficiales/series/guardar";
import { SEMANA_FICTICIA, VALORES_SEMANA, buscarProhibido, buscarQueResponde, dia, fila } from "./trm.ficticio";

const AHORA = new Date("2027-03-16T18:00:00-05:00");
const DB = {} as PrismaClient;

const balance = (extra: Partial<BalanceSerie> = {}): BalanceSerie => ({
  codigo: "TRM", filas: 5, nuevas: 5, revisadas: 0, retiradas: 0, sinCambios: 0, diasDescubiertos: 0, ultimoHasta: dia("2027-03-16"), fallo: null, ...extra,
});

interface Montaje {
  readonly entorno: EntornoActualizarTrm;
  readonly salida: string[];
  readonly errores: string[];
  readonly guardados: { db: PrismaClient; series: readonly SerieAGuardar[] }[];
  readonly todo: () => string;
}

function montar(o: { cuerpo?: unknown; buscar?: EntornoActualizarTrm["buscar"]; balances?: readonly BalanceSerie[]; guardar?: EntornoActualizarTrm["guardar"]; argv?: readonly string[]; ahora?: Date; catalogo?: EntornoActualizarTrm["catalogo"] } = {}): Montaje & { pedidos: { url: string }[] } {
  const salida: string[] = [];
  const errores: string[] = [];
  const guardados: { db: PrismaClient; series: readonly SerieAGuardar[] }[] = [];
  const respuesta = buscarQueResponde(o.cuerpo ?? SEMANA_FICTICIA);
  const entorno: EntornoActualizarTrm = {
    argv: o.argv ?? [],
    ahora: o.ahora ?? AHORA,
    buscar: o.buscar ?? respuesta.buscar,
    db: DB,
    guardar: o.guardar ?? (async (db, series) => {
      guardados.push({ db, series });
      return o.balances ?? [balance()];
    }),
    salida: (linea) => salida.push(linea),
    error: (linea) => errores.push(linea),
    ...(o.catalogo ? { catalogo: o.catalogo } : {}),
  };
  return { entorno, salida, errores, guardados, pedidos: respuesta.pedidos, todo: () => [...salida, ...errores].join("\n") };
}

describe("correrActualizarTrm · el pedido y el guardado", () => {
  it("el margen es de 35 días y el rango va de hoy − 35 a hoy + el adelanto del catálogo (hoy es la fecha de Colombia)", async () => {
    expect(MARGEN_TRM_DIAS).toBe(35);
    expect(ADELANTO_TRM_DIAS).toBe(1);
    const m = montar();
    expect(await correrActualizarTrm(m.entorno)).toBe(0);
    expect(m.pedidos).toHaveLength(1);
    const donde = new URL(m.pedidos[0]!.url).searchParams.get("$where");
    expect(donde).toBe("vigenciahasta >= '2027-02-09T00:00:00' AND vigenciadesde <= '2027-03-17T00:00:00'");
  });

  it("a las 23:59 de Colombia sigue siendo el mismo hoy; a las 00:00 del día siguiente, el rango corre un día", async () => {
    const tarde = montar({ ahora: new Date("2027-03-16T23:59:00-05:00") });
    await correrActualizarTrm(tarde.entorno);
    expect(new URL(tarde.pedidos[0]!.url).searchParams.get("$where")).toContain("'2027-03-17T00:00:00'");
    const amanecer = montar({ ahora: new Date("2027-03-17T00:00:00-05:00") });
    await correrActualizarTrm(amanecer.entorno);
    expect(new URL(amanecer.pedidos[0]!.url).searchParams.get("$where")).toBe("vigenciahasta >= '2027-02-10T00:00:00' AND vigenciadesde <= '2027-03-18T00:00:00'");
  });

  it("guarda por guardarSeries (una sola llamada, la TRM, con la fuente del catálogo y los valores leídos), con la base dada", async () => {
    const m = montar();
    await correrActualizarTrm(m.entorno);
    expect(m.guardados).toHaveLength(1);
    expect(m.guardados[0]!.db).toBe(DB);
    const [serie, ...resto] = m.guardados[0]!.series;
    expect(resto).toEqual([]);
    expect(serie).toMatchObject({ codigo: "TRM", fuente: FUENTE_TRM });
    expect(serie!.valores.map((v) => v.valor)).toEqual([...VALORES_SEMANA]);
    expect(serie!.valores[0]).toMatchObject({ desde: dia("2027-03-10"), hasta: dia("2027-03-10") });
  });
});

describe("correrActualizarTrm · salida 0", () => {
  it("un balance con filas nuevas: 0, y lo dice en una línea con conteos y fechas", async () => {
    const m = montar();
    expect(await correrActualizarTrm(m.entorno)).toBe(0);
    expect(m.salida[0]).toContain("✅ TRM");
    expect(m.salida[0]).toContain("nuevas: 5");
    expect(m.salida[0]).toContain("hasta 2027-03-16");
    expect(m.errores).toEqual([]);
  });

  it("un día sin cambios (una vigencia igual no escribe): 0", async () => {
    const m = montar({ balances: [balance({ nuevas: 0, sinCambios: 5 })] });
    expect(await correrActualizarTrm(m.entorno)).toBe(0);
    expect(m.salida[0]).toContain("nuevas: 0");
    expect(m.salida[0]).toContain("sin cambios: 5");
  });

  it("una revisión que reemplaza una vigencia (revisadas y retiradas, sin días descubiertos): 0", async () => {
    const m = montar({ balances: [balance({ nuevas: 0, revisadas: 1, retiradas: 1, sinCambios: 4 })] });
    expect(await correrActualizarTrm(m.entorno)).toBe(0);
  });
});

describe("correrActualizarTrm · salida 3", () => {
  it("filas descartadas por la lectura (valor inválido): 3, con el conteo y el código", async () => {
    const m = montar({ cuerpo: [...SEMANA_FICTICIA.slice(0, 4), fila("2027-03-16", "2027-03-16", "no-es-un-numero")] });
    expect(await correrActualizarTrm(m.entorno)).toBe(3);
    expect(m.todo()).toContain("1 fila(s) descartada(s)");
    expect(m.todo()).toContain("TRM_VALOR_INVALIDO");
    expect(m.guardados[0]!.series[0]!.valores).toHaveLength(4);
  });

  it("días que una revisión dejó sin vigencia (diasDescubiertos > 0): 3, con el conteo", async () => {
    const m = montar({ balances: [balance({ revisadas: 1, retiradas: 1, diasDescubiertos: 2 })] });
    expect(await correrActualizarTrm(m.entorno)).toBe(3);
    expect(m.todo()).toContain("2 día(s)");
  });

  it("un fallo de la serie en el balance (GUARDADO_ERROR): 3, con el código, el detalle sin mensaje y lo que quedó sin guardar", async () => {
    const m = montar({ balances: [balance({ nuevas: 0, fallo: { codigo: "GUARDADO_ERROR", detalle: "PrismaClientKnownRequestError P2028", sinGuardar: 5 } })] });
    expect(await correrActualizarTrm(m.entorno)).toBe(3);
    expect(m.todo()).toContain("GUARDADO_ERROR");
    expect(m.todo()).toContain("PrismaClientKnownRequestError P2028");
    expect(m.todo()).toContain("5 fila(s)");
  });

  it("un fallo BASE_ERROR al leer el último hasta: 3", async () => {
    const m = montar({ balances: [balance({ ultimoHasta: null, fallo: { codigo: "BASE_ERROR", detalle: "Error", sinGuardar: 0 } })] });
    expect(await correrActualizarTrm(m.entorno)).toBe(3);
    expect(m.todo()).toContain("BASE_ERROR");
  });
});

describe("correrActualizarTrm · salida 1", () => {
  for (const [caso, cuerpo, codigo] of [
    ["la SFC no respondió un arreglo", { error: "mantenimiento" }, "TRM_FORMATO"],
    ["una vigencia que no viene en COP", [fila("2027-03-16", "2027-03-16", "4127.39", "USD")], "TRM_UNIDAD"],
    ["una respuesta sin filas", [], "SIN_FILAS"],
  ] as const) {
    it(`${caso}: 1 con ${codigo}, sin guardar nada`, async () => {
      const m = montar({ cuerpo });
      expect(await correrActualizarTrm(m.entorno)).toBe(1);
      expect(m.todo()).toContain(codigo);
      expect(m.guardados).toEqual([]);
    });
  }

  it("la red falla (el buscador lanza): 1 con TRM_RED, sin repetir el mensaje del error ni la URL", async () => {
    const m = montar({ buscar: async () => { throw new Error("clave-ficticia-4613 https://www.datos.gov.co/resource/32sa-8pi3.json"); } });
    expect(await correrActualizarTrm(m.entorno)).toBe(1);
    expect(m.todo()).toContain("TRM_RED");
    expect(m.todo()).not.toContain("clave-ficticia-4613");
    expect(m.todo()).not.toContain("datos.gov.co");
    expect(m.guardados).toEqual([]);
  });

  it("la SFC responde un error HTTP: 1 con TRM_HTTP_<estado>", async () => {
    const m = montar({ buscar: async () => new Response("caído", { status: 503 }) });
    expect(await correrActualizarTrm(m.entorno)).toBe(1);
    expect(m.todo()).toContain("TRM_HTTP_503");
  });

  it("todas las filas se descartan (ninguna con valor válido): 1 con SIN_FILAS y cuántas se descartaron", async () => {
    const m = montar({ cuerpo: [fila("2027-03-16", "2027-03-16", "abc")] });
    expect(await correrActualizarTrm(m.entorno)).toBe(1);
    expect(m.todo()).toContain("SIN_FILAS");
    expect(m.todo()).toContain("1 fila(s) descartada(s)");
    expect(m.guardados).toEqual([]);
  });

  it("el catálogo sin la TRM: 1 con TRM_CATALOGO, sin pedir nada a la SFC", async () => {
    const prohibido = buscarProhibido();
    const m = montar({ buscar: prohibido.buscar, catalogo: [] });
    expect(await correrActualizarTrm(m.entorno)).toBe(1);
    expect(m.todo()).toContain("TRM_CATALOGO");
    expect(prohibido.llamado()).toBe(false);
  });

  it("la base lanza al guardar: 1 con ERROR_BASE y solo el nombre del error, nunca su mensaje", async () => {
    const m = montar({ guardar: async () => { throw Object.assign(new Error("postgresql://u:clave-ficticia-4613@inv-008-db/x"), { name: "PrismaClientInitializationError" }); } });
    expect(await correrActualizarTrm(m.entorno)).toBe(1);
    expect(m.todo()).toContain("ERROR_BASE");
    // El fallo es de la base, no de la SFC: la línea no puede decir «fuente» ni caer al texto por omisión.
    expect(m.todo()).toContain("la base de datos falló al guardar");
    expect(m.todo()).not.toMatch(/fuente/i);
    expect(m.todo()).not.toContain("SFC");
    expect(m.todo()).toContain("PrismaClientInitializationError");
    expect(m.todo()).not.toContain("clave-ficticia-4613");
    expect(m.todo()).not.toContain("postgresql://");
  });

  it("guardarSeries no devuelve el balance de la TRM: 1 con SIN_BALANCE", async () => {
    const m = montar({ balances: [] });
    expect(await correrActualizarTrm(m.entorno)).toBe(1);
    expect(m.todo()).toContain("SIN_BALANCE");
  });
});

describe("correrActualizarTrm · salida 2 (uso)", () => {
  for (const argv of [["--desde", "2027-03-01"], ["--ayuda"], ["2027-03-01"], ["--desde=2027-03-01"]]) {
    it(`con el argumento «${argv.join(" ")}»: 2, el uso, y no pide ni guarda nada ni repite lo que llegó`, async () => {
      const prohibido = buscarProhibido();
      const m = montar({ argv, buscar: prohibido.buscar });
      expect(await correrActualizarTrm(m.entorno)).toBe(2);
      expect(m.errores.join("\n")).toContain("Uso:");
      for (const parte of argv) expect(m.todo()).not.toContain(parte);
      expect(prohibido.llamado()).toBe(false);
      expect(m.guardados).toEqual([]);
    });
  }
});

describe("correrActualizarTrm · lo impreso", () => {
  it("nunca trae un valor de la TRM, la URL de la SFC ni el texto «repita» de la vía B, ni en el éxito ni en los avisos", async () => {
    const m = montar({ balances: [balance({ revisadas: 1, retiradas: 1, diasDescubiertos: 1 })] });
    await correrActualizarTrm(m.entorno);
    const texto = m.todo();
    for (const valor of [...VALORES_SEMANA, "4127", "4131"]) expect(texto, valor).not.toContain(valor);
    expect(texto).not.toContain("datos.gov.co/resource");
    expect(texto).not.toMatch(/repita/i);
  });
});
