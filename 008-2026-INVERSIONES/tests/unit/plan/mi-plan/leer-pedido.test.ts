// «Mi plan» · R3 · el pedido del POST /api/plan/mi-plan: claves exactas, topes y lectura es-CO como la ficha. Puro. Datos inventados.
import { describe, expect, it } from "vitest";
import { leerPedidoMiPlan, MAX_CUERPO_MI_PLAN, MAX_EXCEPCIONES, MAX_FILAS_TODO } from "@/plan/mi-plan/leer-pedido";
import { reglasDeGenerales } from "@/plan/mi-plan/generales";
import { reglasDeFila } from "@/plan/mi-plan/reglas-de-fila";
import { PREFIJO_EXCEPCION } from "@/plan/mi-plan/textos";

const fila = (c: Record<string, unknown> = {}) => ({ comprar: "SI", vender: "SI", soloSi: null, hasta: "", hastaPorDefinir: false, nota: "", ...c });
const porEspecie = (c: Record<string, unknown> = {}) => ({ versionBase: 3, especie: "esp-a", filas: [fila()], generales: null, ...c });
const porGenerales = (c: Record<string, unknown> = {}) => ({ versionBase: 3, especie: null, filas: [], generales: { minimo: "100.000", excepciones: ["una"], sinTopeDePeso: true }, ...c });
const errores = (v: unknown) => {
  const r = leerPedidoMiPlan(v);
  return r.ok ? [] : r.errores.map((e) => `${e.campo}:${e.codigo}`);
};

describe("leerPedidoMiPlan · por especie", () => {
  it("una fila válida se lee con la especie del pedido y sin enums de la base", () => {
    const r = leerPedidoMiPlan(porEspecie({ filas: [fila({ comprar: "NO", vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "1.250,5", cantidad: "4.613" }, hasta: "2027-09-30", nota: "revisar" })] }));
    expect(r).toEqual({
      ok: true,
      valor: {
        versionBase: 3,
        especie: "esp-a",
        generales: null,
        filas: [{ especieId: "esp-a", comprar: "NO", vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "1250.5", cantidad: "4613" }, hasta: "2027-09-30", hastaPorDefinir: false, nota: "revisar" }],
      },
    });
  });
  it("cantidad vacía o «todas» es todas (nulo); y un solo-si de texto se lee tal cual", () => {
    for (const cantidad of ["", null, "todas"]) {
      const r = leerPedidoMiPlan(porEspecie({ filas: [fila({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "SOBRE", nivel: "900", cantidad } })] }));
      expect(r.ok && r.valor.filas[0]!.soloSi).toEqual({ tipo: "PRECIO", sentido: "SOBRE", nivel: "900", cantidad: null });
    }
    const t = leerPedidoMiPlan(porEspecie({ filas: [fila({ vender: "SOLO_SI", soloSi: { tipo: "TEXTO", texto: "lo decide el comité" } })] }));
    expect(t.ok && t.valor.filas[0]!.soloSi).toEqual({ tipo: "TEXTO", texto: "lo decide el comité" });
  });
  it("«por definir» (nulo) pasa el lector y lo rechaza el núcleo con FILA_POR_DEFINIR", () => {
    const r = leerPedidoMiPlan(porEspecie({ filas: [fila({ comprar: null, hastaPorDefinir: true })] }));
    expect(r.ok).toBe(true);
    const traduccion = r.ok ? reglasDeFila(r.valor.filas[0]!) : null;
    expect(traduccion && !traduccion.ok && traduccion.errores.map((e) => `${e.campo}:${e.codigo}`)).toEqual(["comprar:FILA_POR_DEFINIR", "hasta:FILA_POR_DEFINIR"]);
  });
  it("rechaza lo malo con su campo y su código, nunca el valor", () => {
    expect(errores(porEspecie({ filas: [fila({ comprar: "TAL VEZ" })] }))).toEqual(["filas[0].comprar:FORMATO_INVALIDO"]);
    expect(errores(porEspecie({ filas: [fila({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "1.5", cantidad: "" } })] }))).toEqual(["filas[0].soloSi.nivel:NIVEL_NO_RECONOCIDO"]);
    expect(errores(porEspecie({ filas: [fila({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "", cantidad: "" } })] }))).toEqual(["filas[0].soloSi.nivel:NIVEL_FALTA"]);
    expect(errores(porEspecie({ filas: [fila({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "10", cantidad: "1,5" } })] }))).toEqual(["filas[0].soloSi.cantidad:CANTIDAD_NO_RECONOCIDA"]);
    expect(errores(porEspecie({ filas: [fila({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "ARRIBA", nivel: "10", cantidad: "" } })] }))).toEqual(["filas[0].soloSi.sentido:FORMATO_INVALIDO"]);
    expect(errores(porEspecie({ filas: [fila({ hasta: "2027-02-31" })] }))).toEqual(["filas[0].hasta:FECHA_INVALIDA"]);
    expect(errores(porEspecie({ filas: [fila({ nota: 5 })] }))).toEqual(["filas[0].nota:FORMATO_INVALIDO"]);
    expect(errores(porEspecie({ especie: "ESP A!" }))).toEqual(["especie:ID_INVALIDO"]);
    expect(errores(porEspecie({ versionBase: -1 }))).toEqual(["versionBase:FORMATO_INVALIDO"]);
    expect(errores(porEspecie({ versionBase: "3" }))).toEqual(["versionBase:FORMATO_INVALIDO"]);
  });
  it("la forma del pedido es exacta: ni una clave de más ni de menos, ni dos filas, ni especie con generales", () => {
    expect(errores({ ...porEspecie(), autorId: "otro" })).toEqual(["cuerpo:FORMATO_INVALIDO"]);
    expect(errores({ versionBase: 3, especie: "esp-a", filas: [fila()] })).toEqual(["cuerpo:FORMATO_INVALIDO"]);
    expect(errores(porEspecie({ filas: [{ ...fila(), extra: 1 }] }))).toEqual(["filas[0]:FORMATO_INVALIDO"]);
    expect(errores(porEspecie({ filas: [fila(), fila()] }))).toEqual(["filas:FORMATO_INVALIDO"]);
    expect(errores(porEspecie({ filas: [] }))).toEqual(["filas:FORMATO_INVALIDO"]);
    expect(errores(porEspecie({ generales: { minimo: "", excepciones: [], sinTopeDePeso: false } }))).toEqual(["generales:FORMATO_INVALIDO"]);
    expect(errores(null)).toEqual(["cuerpo:FORMATO_INVALIDO"]);
    expect(errores([])).toEqual(["cuerpo:FORMATO_INVALIDO"]);
    expect(errores("texto")).toEqual(["cuerpo:FORMATO_INVALIDO"]);
  });
});

const filaTodo = (especie: unknown, c: Record<string, unknown> = {}) => ({ especie, ...fila(c) });
const porTodo = (c: Record<string, unknown> = {}) => ({ versionBase: 3, especie: null, filas: [filaTodo("esp-a"), filaTodo("esp-b", { comprar: "NO", hasta: "2027-09-30" })], generales: { minimo: "100.000", excepciones: ["una"], sinTopeDePeso: true }, ...c });

describe("leerPedidoMiPlan · «Guardar todo» (especie nula, N filas con su especie y los generales)", () => {
  it("lee todas las filas, cada una con su especie, y los generales; es una sola versión", () => {
    const r = leerPedidoMiPlan(porTodo());
    expect(r.ok && [r.valor.especie, r.valor.filas.map((f) => [f.especieId, f.comprar, f.hasta]), r.valor.generales]).toEqual([
      null,
      [["esp-a", "SI", null], ["esp-b", "NO", "2027-09-30"]],
      { minimo: "100000", excepciones: ["una"], sinTopeDePeso: true },
    ]);
  });
  it("«por definir» pasa el lector y lo rechaza el núcleo; se rechaza lo malo con el índice de la fila", () => {
    expect(errores(porTodo({ filas: [filaTodo("esp-a"), filaTodo("esp-b", { comprar: null })] }))).toEqual([]);
    expect(errores(porTodo({ filas: [filaTodo("esp-a"), filaTodo("esp-b", { vender: "TAL" })] }))).toEqual(["filas[1].vender:FORMATO_INVALIDO"]);
    expect(errores(porTodo({ filas: [filaTodo(3)] }))).toEqual(["filas[0].especie:ID_INVALIDO"]);
  });
  it("una especie repetida, filas de más, la clave de más y los generales nulos se rechazan", () => {
    expect(errores(porTodo({ filas: [filaTodo("esp-a"), filaTodo("esp-a")] }))).toEqual(["filas[1].especie:ESPECIE_REPETIDA"]);
    expect(errores(porTodo({ filas: Array.from({ length: MAX_FILAS_TODO + 1 }, (_, i) => filaTodo(`e${i}`)) }))).toEqual(["filas:REGLAS_DEMASIADAS"]);
    expect(errores(porTodo({ generales: null }))).toEqual(["generales:FORMATO_INVALIDO"]);
    expect(errores(porTodo({ filas: [{ ...filaTodo("esp-a"), extra: 1 }] }))).toEqual(["filas[0]:FORMATO_INVALIDO"]);
  });
  it("el tope del cuerpo cabe el máximo de filas con nota y texto, y los generales máximos", () => {
    expect(MAX_CUERPO_MI_PLAN).toBeGreaterThan((MAX_FILAS_TODO * 2 + MAX_EXCEPCIONES) * 2000 * 4);
  });
});

describe("leerPedidoMiPlan · generales", () => {
  it("el mínimo se lee como la ficha y vacío es sin mínimo", () => {
    const r = leerPedidoMiPlan(porGenerales());
    expect(r).toEqual({ ok: true, valor: { versionBase: 3, especie: null, filas: [], generales: { minimo: "100000", excepciones: ["una"], sinTopeDePeso: true } } });
    const sin = leerPedidoMiPlan(porGenerales({ generales: { minimo: "", excepciones: [], sinTopeDePeso: false } }));
    expect(sin.ok && sin.valor.generales).toEqual({ minimo: null, excepciones: [], sinTopeDePeso: false });
  });
  it("rechaza un mínimo ilegible, excepciones que no son texto o vacías y demasiadas", () => {
    expect(errores(porGenerales({ generales: { minimo: "1.5", excepciones: [], sinTopeDePeso: false } }))).toEqual(["generales.minimo:NIVEL_NO_RECONOCIDO"]);
    expect(errores(porGenerales({ generales: { minimo: "", excepciones: [3], sinTopeDePeso: false } }))).toEqual(["generales.excepciones[0]:FORMATO_INVALIDO"]);
    expect(errores(porGenerales({ generales: { minimo: "", excepciones: ["  "], sinTopeDePeso: false } }))).toEqual(["generales.excepciones[0]:VACIO"]);
    expect(errores(porGenerales({ generales: { minimo: "", excepciones: [], sinTopeDePeso: "sí" } }))).toEqual(["generales.sinTopeDePeso:FORMATO_INVALIDO"]);
    expect(errores(porGenerales({ generales: { minimo: "", excepciones: Array.from({ length: MAX_EXCEPCIONES + 1 }, () => "x"), sinTopeDePeso: false } }))).toEqual(["generales.excepciones:REGLAS_DEMASIADAS"]);
  });
  it("B4 · el prefijo de la excepción entra en el tope: prefijo + texto ≤ 2000", () => {
    const cabe = 2000 - PREFIJO_EXCEPCION.length;
    expect(errores(porGenerales({ generales: { minimo: "", excepciones: ["x".repeat(cabe)], sinTopeDePeso: false } }))).toEqual([]);
    expect(errores(porGenerales({ generales: { minimo: "", excepciones: ["x".repeat(cabe + 1)], sinTopeDePeso: false } }))).toEqual(["generales.excepciones[0]:DEMASIADO_LARGO"]);
  });
  it("la excepción más larga que cabe se traduce a una regla válida (nunca la rechaza la base por largo)", () => {
    const r = leerPedidoMiPlan(porGenerales({ generales: { minimo: "", excepciones: ["x".repeat(2000 - PREFIJO_EXCEPCION.length)], sinTopeDePeso: false } }));
    expect(r.ok && reglasDeGenerales(r.valor.generales!)[0]!.detalle.length).toBe(2000);
  });
  it("sin especie, una fila sin la clave «especie» no es de «Guardar todo»", () => {
    expect(errores(porGenerales({ filas: [fila()] }))).toEqual(["filas[0]:FORMATO_INVALIDO"]);
    expect(errores(porGenerales({ generales: null }))).toEqual(["generales:FORMATO_INVALIDO"]);
  });
  it("el tope del cuerpo cabe una fila y los generales máximos", () => {
    expect(MAX_CUERPO_MI_PLAN).toBeGreaterThan(MAX_EXCEPCIONES * 2000 * 4);
  });
});
