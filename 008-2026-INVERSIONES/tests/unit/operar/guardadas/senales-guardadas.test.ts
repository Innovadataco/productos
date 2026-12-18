// D-039 fase 2 · E2' · C1. La fila v5 (veredicto-v5) trae las señales; las v2, v3 y v4 siguen leyéndose como «sin señales», con su huella. ROJO primero. Datos inventados (.ficticio.).
// Lo que fijan estas pruebas (plan §3 D8, §4 y C1):
// - `leerFilaGuardada(fila)` valida según `versiones.veredicto`, recalcula la huella y devuelve `{ veredicto, huella, senales }`; lanza `ErrorFilaSimulacion` FORMA (sin citar lo recibido).
// - `leerSenalesGuardadas(resultado, versiones)` devuelve `{ tipo: "SIN_SENALES" }` o `{ tipo: "CON_SENALES", lista, historia }`. El estado NO se confía a lo guardado: se recalcula desde `valor` y
//   `motivoSinDato` (valor ⇒ INFORMATIVA; sin valor ⇒ SIN_DATO) y el color sale SOLO de `colorDe` (construir.ts, de A). Una v5 guardada con AVISO, con umbral o con una clave de más se rechaza.
// - E2': las señales van en `resultado.senales` (nullable: null si y solo si `degradadas` trae SENALES) y `resultado.tecnica.tipo` es «DUENO» desde la v5 (E2-CONTRATO §3). Corre contra los módulos reales (stubs «sin implementar»).
// - `colorDe` va simulado en este archivo (la función real es de A): aquí solo se prueba que la lectura la usa y no confía en un color guardado.
import { beforeEach, describe, expect, it, vi } from "vitest";

const color = vi.hoisted(() => ({ colorDe: vi.fn((_estado: string) => "NEUTRO") }));
vi.mock("@/operar/senales/construir", async (importarOriginal) => ({ ...(await importarOriginal<object>()), colorDe: color.colorDe }));

import { VERSION_VEREDICTO } from "@/operar/decision/parametros";
import { armarFila, ErrorFilaSimulacion, type CodigoErrorFila } from "@/operar/guardadas/fila";
import { huellaSimulacion } from "@/operar/guardadas/huella";
import { leerFilaGuardada, leerSenalesGuardadas } from "@/operar/guardadas/senales-guardadas";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import type { EntradasGuardadas, PrecioUsado, ResultadoGuardado, VersionesGuardadas } from "@/operar/guardadas/tipos";
import { VERSION_SENALES, VERSION_SENALES_V1 } from "@/operar/senales/version";
import { HUELLA_V4, VERSION_VEREDICTO_V4, simulacionV4Ficticia } from "../../../e2e/apoyo/simulacion-v4.ficticio";
import { HUELLA_V3, VERSION_VEREDICTO_V3, simulacionV3Ficticia } from "../../../e2e/apoyo/simulacion-v3.ficticio";
import { HUELLA_VIEJA, VERSION_VEREDICTO_VIEJA, simulacionViejaFicticia } from "../../../e2e/apoyo/simulacion-vieja.ficticio";

const copia = <T>(x: T): T => JSON.parse(JSON.stringify(x, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v))) as T;
const codigoDe = (f: () => unknown): CodigoErrorFila | "NO_LANZO" => {
  try {
    f();
    return "NO_LANZO";
  } catch (e) {
    if (!(e instanceof ErrorFilaSimulacion)) throw e;
    return e.code;
  }
};
const campoDe = (f: () => unknown): string => {
  try {
    f();
    return "NO_LANZO";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? e.campo : `OTRO:${String(e)}`;
  }
};

/** Las 6 señales de E2' tal como las guarda la v5: sin `color`, con `umbral` siempre null. Un valor con cifras inventadas. */
const LISTA_V5 = [
  { clave: "dividendo", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_DECRETO" },
  { clave: "comision", estado: "INFORMATIVA", valor: { total: "330.0000", pct: "0.3000" }, umbral: null, motivoSinDato: null },
  { clave: "no-perder", estado: "INFORMATIVA", valor: { precio: "2207", distanciaPct: "0.3000" }, umbral: null, motivoSinDato: null },
  { clave: "ganancia-real", estado: "INFORMATIVA", valor: { aplica: false, nota: "NO_APLICA_EN_COMPRA" }, umbral: null, motivoSinDato: null },
  { clave: "tendencia", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "HISTORIA_INSUFICIENTE" },
  { clave: "puntas", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "PUNTAS_NO_ESCRITAS" },
] as const;
const SENALES_V5 = { version: VERSION_SENALES_V1, lista: LISTA_V5, historia: { usados: 0, noVerificados: 0 } } as const;

/** Una fila v5 válida: la v4 de la fixture con la versión nueva, `versiones.senales` y `resultado.senales`; la huella es la que recalcularía el sistema desde sus partes. */
function filaV5(cambios: { versiones?: Record<string, unknown>; resultado?: Record<string, unknown>; huella?: string } = {}) {
  const f = copia(simulacionV4Ficticia("u-ficticio")) as unknown as Record<string, any>;
  f.versiones = { ...f.versiones, veredicto: "veredicto-v5", senales: VERSION_SENALES_V1, ...cambios.versiones };
  f.resultado = { ...f.resultado, tecnica: { ...f.resultado.tecnica, tipo: "DUENO" }, senales: copia(SENALES_V5), ...cambios.resultado };
  f.huella = cambios.huella ?? huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: f.versiones });
  return f;
}
const sinClave = <T extends Record<string, unknown>>(o: T, clave: string): Record<string, unknown> => Object.fromEntries(Object.entries(o).filter(([k]) => k !== clave));
const conLista = (lista: unknown) => filaV5({ resultado: { senales: { ...copia(SENALES_V5), lista } } });
const conElemento = (i: number, cambios: Record<string, unknown>) => conLista(LISTA_V5.map((s, j) => (j === i ? { ...copia(s), ...cambios } : copia(s))));

beforeEach(() => {
  color.colorDe.mockClear();
  color.colorDe.mockImplementation(() => "NEUTRO");
});

describe("las filas viejas (v2, v3 y v4) se leen como «sin señales» y conservan su huella", () => {
  const viejas = [
    ["v2", () => simulacionViejaFicticia("u-ficticio"), "veredicto-v2", HUELLA_VIEJA],
    ["v3", () => simulacionV3Ficticia("u-ficticio"), "veredicto-v3", HUELLA_V3],
    ["v4", () => simulacionV4Ficticia("u-ficticio"), "veredicto-v4", HUELLA_V4],
  ] as const;

  it("las constantes de las fixtures dicen la versión que dicen (la v4 es la de E1, generada con el código de entonces)", () => {
    expect([VERSION_VEREDICTO_VIEJA, VERSION_VEREDICTO_V3, VERSION_VEREDICTO_V4]).toEqual(["veredicto-v2", "veredicto-v3", "veredicto-v4"]);
  });

  it.each(viejas)("%s · leerFilaGuardada la acepta, conserva la huella guardada y da SIN_SENALES", (_n, fabricar, veredicto, huella) => {
    const fila = fabricar();
    const leida = leerFilaGuardada(fila);
    expect(leida.veredicto).toBe(veredicto);
    expect(leida.huella).toBe(huella);
    expect(fila.huella).toBe(huella);
    expect(leida.senales).toEqual({ tipo: "SIN_SENALES" });
  });

  it("v2 y v3 pasan además por `armarFila` (la validación de siempre) con la misma huella", () => {
    const v2 = simulacionViejaFicticia("u-ficticio");
    const v3 = simulacionV3Ficticia("u-ficticio");
    const partes = (f: { entradas: unknown; precio: unknown; versiones: unknown; resultado: unknown }) => copia(f) as unknown as { entradas: EntradasGuardadas; precio: PrecioUsado; versiones: VersionesGuardadas; resultado: ResultadoGuardado };
    expect(armarFila(partes(v2)).huella).toBe(HUELLA_VIEJA);
    expect(armarFila(partes(v3)).huella).toBe(HUELLA_V3);
  });

  it("la v4 NO pasa por `armarFila` (rechaza NO_APLICA por diseño, fila.ts:404) y sí por `leerFilaGuardada`", () => {
    const v4 = simulacionV4Ficticia("u-ficticio");
    expect(codigoDe(() => armarFila(copia(v4) as never))).toBe("FORMA");
    expect(() => leerFilaGuardada(v4)).not.toThrow();
  });

  it.each(viejas)("%s · si la huella guardada no es la que se recalcula desde las partes, FORMA en «huella»", (_n, fabricar) => {
    const fila = { ...fabricar(), huella: "0".repeat(64) };
    expect(codigoDe(() => leerFilaGuardada(fila))).toBe("FORMA");
    expect(campoDe(() => leerFilaGuardada(fila))).toBe("huella");
  });

  it("una fila vieja (v2, v3 o v4) con `senales` en las versiones o en el resultado se rechaza", () => {
    for (const fabricar of [() => simulacionViejaFicticia("u-ficticio"), () => simulacionV3Ficticia("u-ficticio"), () => simulacionV4Ficticia("u-ficticio")]) {
      const f = copia(fabricar()) as unknown as Record<string, any>;
      const conVersiones = { ...f, versiones: { ...f.versiones, senales: VERSION_SENALES_V1 } };
      const conResultado = { ...f, resultado: { ...f.resultado, senales: copia(SENALES_V5) } };
      expect(codigoDe(() => leerFilaGuardada(conVersiones)), "versiones.senales en una fila vieja").toBe("FORMA");
      expect(codigoDe(() => leerFilaGuardada(conResultado)), "resultado.senales en una fila vieja").toBe("FORMA");
    }
  });

  it("`leerSenalesGuardadas` de una fila vieja da SIN_SENALES sin llamar a `colorDe`", () => {
    const v4 = simulacionV4Ficticia("u-ficticio");
    expect(leerSenalesGuardadas(v4.resultado, v4.versiones)).toEqual({ tipo: "SIN_SENALES" });
    expect(color.colorDe).not.toHaveBeenCalled();
  });
});

describe("la fila v5: forma obligatoria", () => {
  it("CONTROL POSITIVO: la v5 armada de la v4 pasa, trae las 6 señales en su orden y la huella recalculada", () => {
    const fila = filaV5();
    const leida = leerFilaGuardada(fila);
    expect(leida.veredicto).toBe("veredicto-v5");
    expect(leida.huella).toBe(fila.huella);
    expect(leida.senales.tipo).toBe("CON_SENALES");
    if (leida.senales.tipo !== "CON_SENALES") throw new Error("esperaba CON_SENALES");
    expect(leida.senales.lista.map((s) => s.clave)).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"]);
    expect(leida.senales.historia).toEqual({ usados: 0, noVerificados: 0 });
  });

  it("la huella de la v5 cubre `versiones.senales`: quitarlo o cambiarlo da otra huella", () => {
    const f = filaV5();
    const huella = (versiones: unknown) => huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: versiones as VersionesGuardadas });
    expect(huella(sinClave(f.versiones, "senales"))).not.toBe(f.huella);
    expect(huella({ ...f.versiones, senales: "senales-v2" })).not.toBe(f.huella);
    expect(codigoDe(() => leerFilaGuardada({ ...f, versiones: sinClave(f.versiones, "senales") }))).toBe("FORMA");
  });

  it("una v5 sin `versiones.senales` da FORMA (aunque la huella se recalcule a su nueva forma)", () => {
    const versiones = sinClave(filaV5().versiones, "senales");
    const f = filaV5();
    const sin = { ...f, versiones, huella: huellaSimulacion({ formato: f.formato, entradas: f.entradas, precio: f.precio, versiones: versiones as never }) };
    expect(codigoDe(() => leerFilaGuardada(sin))).toBe("FORMA");
    expect(campoDe(() => leerFilaGuardada(sin))).toBe("versiones.senales");
  });

  it("una v5 sin `resultado.senales` da FORMA en «resultado.senales»", () => {
    const f = filaV5();
    const sin = { ...f, resultado: sinClave(f.resultado, "senales") };
    expect(codigoDe(() => leerFilaGuardada(sin))).toBe("FORMA");
    expect(campoDe(() => leerFilaGuardada(sin))).toBe("resultado.senales");
  });

  it("una v5 con otra versión de las señales (no «senales-v1») da FORMA", () => {
    const f = filaV5({ versiones: { senales: "senales-v9" } });
    expect(codigoDe(() => leerFilaGuardada(f))).toBe("FORMA");
    const g = filaV5({ resultado: { senales: { ...copia(SENALES_V5), version: "senales-v9" } } });
    expect(codigoDe(() => leerFilaGuardada(g))).toBe("FORMA");
  });

  it("`leerSenalesGuardadas` de una v5 válida da CON_SENALES con la lista y la historia", () => {
    const f = filaV5();
    const r = leerSenalesGuardadas(f.resultado, f.versiones);
    expect(r.tipo).toBe("CON_SENALES");
  });
});

describe("la fila v5: lo que se rechaza", () => {
  it.each([
    ["una señal en AVISO", () => conElemento(1, { estado: "AVISO" })],
    ["una señal SIN_AVISO", () => conElemento(1, { estado: "SIN_AVISO" })],
    ["un umbral distinto de null (objeto)", () => conElemento(1, { umbral: { clave: "comision", valor: "1", unidad: "%" } })],
    ["un umbral distinto de null (texto)", () => conElemento(1, { umbral: "1" })],
    ["una clave de más en una señal", () => conElemento(1, { extra: "x" })],
    ["un `color` guardado (la v5 no lo guarda)", () => conElemento(1, { color: "NEUTRO" })],
    ["una señal sin la clave `motivoSinDato`", () => conLista(LISTA_V5.map((s, j) => (j === 1 ? sinClave(copia(s), "motivoSinDato") : copia(s))))],
    ["un estado que no es de la lista", () => conElemento(1, { estado: "ROJO" })],
    ["un motivo que no es de su señal", () => conElemento(0, { motivoSinDato: "TARIFA" })],
    ["una señal con valor Y motivo", () => conElemento(1, { motivoSinDato: "TARIFA" })],
    ["una señal sin valor ni motivo", () => conElemento(1, { valor: null })],
    ["una clave que no es de las 6 de E2' (la 5, historia)", () => conElemento(4, { clave: "historia" })],
    ["una clave repetida", () => conElemento(5, { clave: "comision" })],
    ["las claves fuera de orden", () => conLista([copia(LISTA_V5[1]), copia(LISTA_V5[0]), ...LISTA_V5.slice(2).map(copia)])],
    ["una lista de 5", () => conLista(LISTA_V5.slice(0, 5).map(copia))],
    ["una lista de 7", () => conLista([...LISTA_V5.map(copia), copia(LISTA_V5[0])])],
    ["una lista que no es un arreglo", () => conLista({ 0: copia(LISTA_V5[0]) })],
    ["una clave de más en `senales`", () => filaV5({ resultado: { senales: { ...copia(SENALES_V5), otra: 1 } } })],
    ["una clave de más en la historia", () => filaV5({ resultado: { senales: { ...copia(SENALES_V5), historia: { usados: 0, noVerificados: 0, otra: 1 } } } })],
    ["una historia con negativos", () => filaV5({ resultado: { senales: { ...copia(SENALES_V5), historia: { usados: -1, noVerificados: 0 } } } })],
    ["una historia con decimales", () => filaV5({ resultado: { senales: { ...copia(SENALES_V5), historia: { usados: 1.5, noVerificados: 0 } } } })],
    ["una historia con más no verificados que usados", () => filaV5({ resultado: { senales: { ...copia(SENALES_V5), historia: { usados: 1, noVerificados: 2 } } } })],
    ["una historia con texto", () => filaV5({ resultado: { senales: { ...copia(SENALES_V5), historia: { usados: "1", noVerificados: 0 } } } })],
    ["`senales` que no es un objeto", () => filaV5({ resultado: { senales: null } })],
  ] as const)("%s da FORMA", (_n, fabricar) => {
    expect(codigoDe(() => leerFilaGuardada(fabricar()))).toBe("FORMA");
  });

  it("el error no cita lo recibido", () => {
    try {
      leerFilaGuardada(conElemento(1, { extra: "SECRETO-FICTICIO-7" }));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ErrorFilaSimulacion);
      expect(String((e as Error).message)).not.toContain("SECRETO-FICTICIO-7");
    }
  });
});

describe("contrato §3 · senales null con la degradada SENALES, y `tecnica.tipo`", () => {
  const degradada = [{ parte: "SENALES", error: "ErrorFicticio" }];
  const nula = (cambios: Record<string, unknown> = {}) => filaV5({ resultado: { senales: null, degradadas: degradada, ...cambios } });

  it("v5 con `senales` null y la degradada SENALES: se lee y da SIN_SENALES (sin llamar a `colorDe`)", () => {
    const leida = leerFilaGuardada(nula());
    expect(leida.veredicto).toBe("veredicto-v5");
    expect(leida.senales).toEqual({ tipo: "SIN_SENALES" });
    expect(color.colorDe).not.toHaveBeenCalled();
  });
  it("v5 con `senales` null SIN la degradada da FORMA en «resultado.senales»", () => {
    const f = nula({ degradadas: [] });
    expect(codigoDe(() => leerFilaGuardada(f))).toBe("FORMA");
    expect(campoDe(() => leerFilaGuardada(f))).toBe("resultado.senales");
  });
  it("v5 con la degradada SENALES y `senales` NO nulas da FORMA en «resultado.degradadas»", () => {
    const f = filaV5({ resultado: { degradadas: degradada } });
    expect(codigoDe(() => leerFilaGuardada(f))).toBe("FORMA");
    expect(campoDe(() => leerFilaGuardada(f))).toBe("resultado.degradadas");
  });
  it("otra degradada (no SENALES) con `senales` nulas es válida; con `senales` null y solo esa, FORMA", () => {
    const otra = [{ parte: "CALENDARIO", error: "ErrorFicticio" }];
    expect(() => leerFilaGuardada(filaV5({ resultado: { degradadas: otra } }))).not.toThrow();
    expect(codigoDe(() => leerFilaGuardada(filaV5({ resultado: { senales: null, degradadas: otra } })))).toBe("FORMA");
  });
  it("v5 con `tecnica.tipo` «DUENO» se lee", () => {
    expect(() => leerFilaGuardada(filaV5())).not.toThrow();
    expect(filaV5().resultado.tecnica.tipo).toBe("DUENO");
  });
  it("v5 sin `tecnica.tipo`, o con otro valor, da FORMA en «resultado.tecnica.tipo»", () => {
    const f = filaV5();
    const sin = { ...f, resultado: { ...f.resultado, tecnica: sinClave(f.resultado.tecnica, "tipo") } };
    expect(codigoDe(() => leerFilaGuardada(sin))).toBe("FORMA");
    expect(campoDe(() => leerFilaGuardada(sin))).toBe("resultado.tecnica.tipo");
    expect(codigoDe(() => leerFilaGuardada({ ...f, resultado: { ...f.resultado, tecnica: { ...f.resultado.tecnica, tipo: "FAMILIA" } } }))).toBe("FORMA");
  });
  it("la v4 NO trae `tipo` en `tecnica` y se lee igual (las v2, v3 y v4 se leen como están)", () => {
    const v4 = simulacionV4Ficticia("u-ficticio");
    expect(v4.resultado.tecnica).not.toHaveProperty("tipo");
    expect(leerFilaGuardada(v4).senales).toEqual({ tipo: "SIN_SENALES" });
  });
});

describe("el estado se recalcula y el color sale de `colorDe`", () => {
  const lectura = (f: ReturnType<typeof filaV5>) => {
    const r = leerFilaGuardada(f).senales;
    if (r.tipo !== "CON_SENALES") throw new Error("esperaba CON_SENALES");
    return r;
  };

  it("con valor da INFORMATIVA y sin valor da SIN_DATO (el estado sale de `valor` y `motivoSinDato`)", () => {
    const r = lectura(filaV5());
    expect(r.lista.map((s) => s.estado)).toEqual(["SIN_DATO", "INFORMATIVA", "INFORMATIVA", "INFORMATIVA", "SIN_DATO", "SIN_DATO"]);
    expect(r.lista[0]).toMatchObject({ clave: "dividendo", valor: null, umbral: null, motivoSinDato: "SIN_DECRETO" });
    expect(r.lista[1]).toMatchObject({ clave: "comision", valor: { total: "330.0000", pct: "0.3000" }, umbral: null, motivoSinDato: null });
  });

  it("un estado guardado que contradice `valor` o `motivoSinDato` (INFORMATIVA sin valor; SIN_DATO con valor) se rechaza, no se lee tal cual", () => {
    expect(codigoDe(() => leerFilaGuardada(conElemento(0, { estado: "INFORMATIVA" })))).toBe("FORMA");
    expect(codigoDe(() => leerFilaGuardada(conElemento(1, { estado: "SIN_DATO" })))).toBe("FORMA");
  });

  it("el color de cada línea es lo que devuelve `colorDe` con el estado RECALCULADO (una vez por línea)", () => {
    color.colorDe.mockImplementation((estado: string) => `COLOR-DE-${estado}`);
    const r = lectura(filaV5());
    expect(color.colorDe).toHaveBeenCalledTimes(6);
    expect(color.colorDe.mock.calls.map((c) => c[0])).toEqual(["SIN_DATO", "INFORMATIVA", "INFORMATIVA", "INFORMATIVA", "SIN_DATO", "SIN_DATO"]);
    expect((r.lista as readonly { color: unknown }[]).map((s) => s.color)).toEqual(["COLOR-DE-SIN_DATO", "COLOR-DE-INFORMATIVA", "COLOR-DE-INFORMATIVA", "COLOR-DE-INFORMATIVA", "COLOR-DE-SIN_DATO", "COLOR-DE-SIN_DATO"]);
  });

  it("lo guardado no trae color y aun así la lectura lo trae: es derivado, no confiado (la fila guardada no lo tiene en ninguna señal)", () => {
    const f = filaV5();
    expect(JSON.stringify(f.resultado.senales)).not.toContain("color");
    expect(lectura(f).lista.every((s) => "color" in s)).toBe(true);
  });

  it("la lectura no comparte objetos con la fila (un cambio posterior a la fila no la altera)", () => {
    const f = filaV5();
    const r = lectura(f);
    expect(r.lista[1]).not.toBe(f.resultado.senales.lista[1]);
    (f.resultado.senales.lista[1] as { valor: { total: string } }).valor.total = "9";
    expect((r.lista[1]!.valor as unknown as { total: string }).total).toBe("330.0000");
  });
});

describe("las versiones que escribe el dueño", () => {
  it("`versionesDeDueno` da «veredicto-v7» y «senales-v3» (E3b (a))", () => {
    const v = versionesDeDueno({ instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 }, null) as unknown as Record<string, unknown>;
    expect(v.veredicto).toBe("veredicto-v7");
    expect(v.senales).toBe("senales-v3");
    expect(v.senales).toBe(VERSION_SENALES);
  });

  it("`VERSION_VEREDICTO` es «veredicto-v7» (D8; E3b (a))", () => {
    expect(VERSION_VEREDICTO).toBe("veredicto-v7");
  });
});
