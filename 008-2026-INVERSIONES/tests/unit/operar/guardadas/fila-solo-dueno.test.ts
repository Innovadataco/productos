// D-039 fase 2 · E1 · ronda Z (type-design MEDIO, security N-1). La marca de los productos de `copiar*` se comprueba en EJECUCIÓN (no solo en tipos), la fila del dueño solo se arma
// por `armarFilaDueno` y el dueño tiene exactamente una especie, la simulada. Rojo primero. Datos inventados.
import { describe, expect, it } from "vitest";
import { armarFila, armarFilaDueno, ErrorFilaSimulacion, type CodigoErrorFila } from "@/operar/guardadas/fila";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarVistaDueno, copiarVersionesDueno, salioDeCopiar, type PartesDeLaFilaDueno } from "@/operar/guardadas/dto-dueno";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import type { VersionesGuardadas } from "@/operar/guardadas/tipos";
import { entradasFicticias, precioFicticio, senalesDuenoFicticias } from "./apoyo/fila.ficticio";

const codigoDe = (f: () => unknown): CodigoErrorFila | "NO_LANZO" => {
  try {
    f();
    return "NO_LANZO";
  } catch (e) {
    if (!(e instanceof ErrorFilaSimulacion)) throw e;
    return e.code;
  }
};

const especie = (nemotecnico: string) => ({ nemotecnico, cantidadAntes: "1", cantidadDespues: "2" });
const tecnica = (especies = [especie("FICTICIA-A")]) =>
  copiarVistaDueno({ especies, valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "NO_CALCULADA" }, condiciones: "c" } as never);
const versiones = () => versionesDeDueno({ instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 }, null);
const resultado = (especies?: ReturnType<typeof especie>[]) => copiarResultadoDueno({ tecnica: tecnica(especies), decisionEnviada: true, decisionNoEnviada: null, degradadas: [], senales: senalesDuenoFicticias() });
const partes = (cambios: Record<string, unknown> = {}): PartesDeLaFilaDueno =>
  ({ entradas: copiarEntradasDueno(entradasFicticias(null), null), precio: copiarPrecioDueno(precioFicticio()), versiones: versiones(), resultado: resultado(), ...cambios }) as PartesDeLaFilaDueno;

describe("la marca de `copiar*` se comprueba en ejecución", () => {
  it("control: las cuatro partes copiadas se arman, y `salioDeCopiar` las reconoce", () => {
    const p = partes();
    expect(armarFilaDueno(p).versiones.fuenteCaja).toBe("NO_APLICA");
    for (const parte of [p.entradas, p.precio, p.versiones, p.resultado]) expect(salioDeCopiar(parte)).toBe(true);
  });
  it("`salioDeCopiar` rechaza un spread, un literal, null y lo que no es objeto", () => {
    const p = partes();
    for (const x of [{ ...p.precio }, { ...p.entradas }, {}, null, undefined, "x", 3]) expect(salioDeCopiar(x)).toBe(false);
  });
  it.each(["entradas", "precio", "versiones", "resultado"] as const)("un spread de `%s` da FORMA (hoy se aceptaba)", (parte) => {
    const p = partes();
    expect(codigoDe(() => armarFilaDueno({ ...p, [parte]: { ...p[parte] } } as never))).toBe("FORMA");
  });
  it("un literal con `as` en lugar de copiar da FORMA", () => {
    const p = partes();
    const literal = { ...p.precio } as unknown as PartesDeLaFilaDueno["precio"];
    expect(codigoDe(() => armarFilaDueno({ ...p, precio: literal }))).toBe("FORMA");
  });
  it("el error no cita lo recibido", () => {
    const p = partes();
    try {
      armarFilaDueno({ ...p, precio: { ...p.precio, fuente: "SECRETO-FICTICIO-9" } } as never);
      expect.unreachable();
    } catch (e) {
      expect(String((e as Error).message)).not.toContain("SECRETO-FICTICIO-9");
    }
  });
});

describe("`armarFila` (la ancha) rechaza la fila del dueño", () => {
  it("partes NO_APLICA copiadas dan FORMA en `armarFila` (hoy se aceptaba)", () => {
    expect(codigoDe(() => armarFila(partes() as never))).toBe("FORMA");
  });
  it("también con versiones NO_APLICA a mano", () => {
    const p = partes();
    expect(codigoDe(() => armarFila({ ...p, versiones: { ...copiarVersionesDueno(p.versiones as unknown as VersionesGuardadas, null) } } as never))).toBe("FORMA");
  });
});

describe("N-1 · el dueño tiene exactamente una especie, y es la simulada", () => {
  it("dos especies dan FORMA (hoy se aceptaba)", () => {
    expect(codigoDe(() => armarFilaDueno(partes({ resultado: resultado([especie("FICTICIA-A"), especie("FICTICIA-B")]) })))).toBe("FORMA");
  });
  it("una especie con otro nemotécnico da FORMA (hoy se aceptaba)", () => {
    expect(codigoDe(() => armarFilaDueno(partes({ resultado: resultado([especie("FICTICIA-B")]) })))).toBe("FORMA");
  });
  it("ninguna especie da FORMA", () => {
    expect(codigoDe(() => armarFilaDueno(partes({ resultado: resultado([]) })))).toBe("FORMA");
  });
  it("control: una especie con el nemotécnico de las entradas se arma", () => {
    expect(codigoDe(() => armarFilaDueno(partes({ resultado: resultado([especie("FICTICIA-A")]) })))).toBe("NO_LANZO");
  });
});

describe("Z2 · partes marcadas pero MUTADAS después: la fila del dueño sigue exigiendo NO_APLICA y su esquema", () => {
  it("versiones mutada a ESCRITA y saldo \"1\" en entradas da FORMA (hoy se aceptaba)", () => {
    const p = partes();
    Object.assign(p.versiones, { fuenteCaja: "ESCRITA" });
    Object.assign(p.entradas, { saldo: "1" });
    expect(codigoDe(() => armarFilaDueno(p))).toBe("FORMA");
  });
  it("solo `fuenteCaja` \"AV\" (sin saldo) da FORMA (control: hoy ya lo frena validarVersiones)", () => {
    const p = partes();
    Object.assign(p.versiones, { fuenteCaja: "AV" });
    expect(codigoDe(() => armarFilaDueno(p))).toBe("FORMA");
  });
  it("con la caja mutada, una clave de más y dos especies tampoco se cuelan (control)", () => {
    const p = partes({ resultado: resultado([especie("FICTICIA-A"), especie("FICTICIA-B")]) });
    Object.assign(p.versiones, { fuenteCaja: "AV" });
    expect(codigoDe(() => armarFilaDueno(p))).toBe("FORMA");
  });
  it("el error no cita el valor mutado", () => {
    const p = partes();
    Object.assign(p.versiones, { fuenteCaja: "VALOR-FICTICIO-77" });
    try {
      armarFilaDueno(p);
      expect.unreachable();
    } catch (e) {
      expect(String((e as Error).message)).not.toContain("VALOR-FICTICIO-77");
    }
  });
});
