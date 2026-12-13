// El armador de SIMULACION (frente C, C1): de los cambios de puntos que recalcula el servidor, el paquete `hechos-v2` con
// SOLO los puntos presentes en el después (APARECE, SUBE y BAJA), con su rango y su importancia; un ESPECIE_NOMBRE por
// especie; las presentaciones son las del contrato (`presentar`); `obligatorio` es ALTA; el orden, ALTA, MEDIA y BAJA; tope
// de 20 hechos con sus avisos; sin puntos, null; determinista y resiste la ida y vuelta por JSON. La entrada es SOLO
// `{cambios, nombres, vigencias, hoy}`. Datos inventados.
import { describe, expect, it } from "vitest";
import { CLAVES_PUNTO, VERSION_PUNTOS, type ClavePunto, type PuntoCambio, type Rango, type Importancia } from "@/analisis/puntos/tipos";
import { TRAMOS } from "@/analisis/puntos/rangos";
import { entradaDeCatalogo } from "@/ia/catalogo";
import { VERSION_HECHOS_V2 } from "@/ia/contrato";
import { ErrorArmado } from "@/ia/hechos/errores";
import { MAX_HECHOS_SIMULACION, VERSION_ARMADOR_SIMULACION, armarSimulacion, puntosExplicables } from "@/ia/hechos/simulacion";
import { leerPaquete } from "@/ia/paquete";
import { presentar } from "@/ia/presentar";
import { vistaCiega } from "@/ia/vista-ciega";

const HOY = "2027-03-17";
const ID_A = "inst-ficticio-a";
const ID_B = "inst-ficticio-b";
const NOMBRES = new Map([[ID_A, "FICTICIA-ALFA"], [ID_B, "FICTICIA-BETA"]]);
const especie = (id: string) => ({ tipo: "ESPECIE", instrumentoId: id }) as const;
const orden = (reglaId: string, id: string) => ({ tipo: "ORDEN", reglaId, instrumentoId: id }) as const;

function cambio(clave: ClavePunto, rango: Rango, medido: number, extra: Partial<PuntoCambio> = {}): PuntoCambio {
  const importancia = TRAMOS[clave].find((t) => t.rango === rango)!.importancia;
  const sujeto = clave.startsWith("REGLA_") ? orden("regla-1", ID_A) : clave === "PUNTO_CONCENTRACION" || clave === "PROBABILIDAD_BAJO_APORTADO" ? { tipo: "PORTAFOLIO" as const } : especie(ID_A);
  return { clave, sujeto, cambio: "SUBE", antes: null, despues: { rango, importancia, medido }, importancia, pesoEspecie: 0.4, ...extra };
}
const VIGENCIAS = new Map([["regla-1", "2027-02-03"], ["regla-2", "2026-11-05"], ["regla-3", "2027-01-20"]]);
const entrada = (cambios: readonly PuntoCambio[], hoy = HOY) => ({ cambios, nombres: NOMBRES, vigencias: VIGENCIAS, hoy });

const PESO = cambio("PESO_ESPECIE", "MUY_ELEVADO", 0.4513); // ALTA
const HHI = cambio("PUNTO_CONCENTRACION", "ELEVADA", 0.318); // MEDIA
const CONTRIB = cambio("PUNTO_CONTRIBUCION_RIESGO", "MUY_DESPROPORCIONADA", 2.84); // ALTA
const CAIDA = cambio("PUNTO_EFECTO_CAIDA", "MEDIANO", 0.073); // BAJA
const PROB = cambio("PROBABILIDAD_BAJO_APORTADO", "ELEVADA", 0.314); // MEDIA
const NIVEL = cambio("REGLA_DISTANCIA", "MUY_CERCA", 0.8); // ALTA
const DESAPARECE = cambio("PUNTO_CONCENTRACION", "MODERADA", 0.16, { cambio: "DESAPARECE", antes: { rango: "MODERADA", importancia: "MEDIA", medido: 0.16 }, despues: null });

describe("sin puntos del después: null", () => {
  it.each([["sin cambios", []], ["solo puntos que desaparecen", [DESAPARECE]]])("%s", (_n, cambios) => {
    expect(armarSimulacion(entrada(cambios))).toBeNull();
    expect(puntosExplicables(cambios)).toBe(false);
  });
});

describe("el paquete", () => {
  const p = armarSimulacion(entrada([PESO, HHI, CONTRIB, CAIDA, PROB, NIVEL, DESAPARECE]))!;
  const por = (clave: string) => p.hechos.filter((h) => h.clave === clave);

  it("es SIMULACION, hechos-v2, con las versiones del cálculo y del armador, y el día de hoy", () => {
    expect(p.tipo).toBe("SIMULACION");
    expect(p.version).toBe(VERSION_HECHOS_V2);
    expect(p.hoy).toBe(HOY);
    expect(p.versionesCalculo).toEqual({ puntos: VERSION_PUNTOS, armador: VERSION_ARMADOR_SIMULACION });
    expect(VERSION_ARMADOR_SIMULACION).toBe("armador-simulacion-v1");
    expect(p.avisos).toEqual([]);
  });

  it("solo los puntos presentes en el después: DESAPARECE no entra", () => {
    const claves = p.hechos.map((h) => h.clave);
    expect(claves.filter((c) => c.startsWith("PUNTO_") || c === "PESO_ESPECIE" || c === "PROBABILIDAD_BAJO_APORTADO")).toHaveLength(6);
    expect(por("PUNTO_CONCENTRACION")).toHaveLength(1);
    expect(por("PUNTO_CONCENTRACION")[0]!.rango).toBe("ELEVADA");
  });

  it("el rango y la importancia son los del DESPUÉS, no los del antes", () => {
    const sube = cambio("PESO_ESPECIE", "MUY_ELEVADO", 0.45, { antes: { rango: "ELEVADO", importancia: "MEDIA", medido: 0.3 } });
    const q = armarSimulacion(entrada([sube]))!;
    expect(q.hechos.find((h) => h.clave === "PESO_ESPECIE")).toMatchObject({ rango: "MUY_ELEVADO", importancia: "ALTA" });
    const baja = cambio("PESO_ESPECIE", "ELEVADO", 0.3, { cambio: "BAJA", antes: { rango: "MUY_ELEVADO", importancia: "ALTA", medido: 0.45 } });
    expect(armarSimulacion(entrada([baja]))!.hechos.find((h) => h.clave === "PESO_ESPECIE")).toMatchObject({ rango: "ELEVADO", importancia: "MEDIA" });
  });

  it("un ESPECIE_NOMBRE por especie, y cada punto de especie lo cita; el portafolio no cita a nadie", () => {
    const nombres = por("ESPECIE_NOMBRE");
    expect(nombres.map((h) => h.valor)).toEqual(["FICTICIA-ALFA"]);
    for (const clave of ["PESO_ESPECIE", "PUNTO_CONTRIBUCION_RIESGO", "PUNTO_EFECTO_CAIDA"]) expect(por(clave)[0]!.sujeto).toBe(nombres[0]!.id);
    expect(por("PUNTO_CONCENTRACION")[0]!.sujeto).toBeUndefined();
    expect(por("PROBABILIDAD_BAJO_APORTADO")[0]!.sujeto).toBeUndefined();
  });

  it("el nivel de la regla cita al ancla REGLA_DEL_PLAN, y el ancla, a la especie", () => {
    const ancla = por("REGLA_DEL_PLAN")[0]!;
    expect(ancla.sujeto).toBe(por("ESPECIE_NOMBRE")[0]!.id);
    expect(ancla.valor).toBe("2027-02-03");
    expect(ancla.valor).not.toBe(HOY);
    expect(por("PUNTO_NIVEL_REGLA")[0]).toMatchObject({ sujeto: ancla.id, rango: "MUY_CERCA", importancia: "ALTA" });
  });

  it("las presentaciones son las de `presentar` con la unidad del catálogo, y las cifras las de la lista del paso 1", () => {
    for (const h of p.hechos) expect(h.presentacion).toBe(presentar(h.valor, entradaDeCatalogo("SIMULACION", h.clave)!.unidad));
    expect(por("PUNTO_CONCENTRACION")[0]!.presentacion).toBe("0,318");
    expect(por("PUNTO_CONTRIBUCION_RIESGO")[0]!.presentacion).toBe("2,84 veces");
    expect(por("PESO_ESPECIE")[0]!.presentacion).toBe("45,1 %");
    expect(por("PROBABILIDAD_BAJO_APORTADO")[0]!.presentacion).toBe("31,4 %");
  });

  it("`obligatorio` es ALTA, y nada más", () => {
    for (const h of p.hechos) expect(h.obligatorio, h.clave).toBe(h.importancia === "ALTA");
  });

  it("los puntos van ALTA, MEDIA y BAJA, después de los nombres y las anclas", () => {
    const puntos = p.hechos.filter((h) => h.importancia !== undefined);
    const rango = { ALTA: 0, MEDIA: 1, BAJA: 2 } as const;
    expect(puntos.map((h) => rango[h.importancia as Importancia])).toEqual([...puntos.map((h) => rango[h.importancia as Importancia])].sort((a, b) => a - b));
    expect(p.hechos.slice(0, p.hechos.length - puntos.length).every((h) => h.importancia === undefined)).toBe(true);
  });

  it("sin dirección ni cercanía: no dice si fue compra o venta", () => {
    for (const h of p.hechos) expect([h.direccion, h.cercania]).toEqual(["NO_APLICA", "NO_APLICA"]);
  });

  it("la vista ciega no lleva nombres ni valores (dos especies y dos reglas de una misma especie)", () => {
    const dos = armarSimulacion(entrada([
      PESO, CONTRIB, cambio("PESO_ESPECIE", "ELEVADO", 0.3, { sujeto: especie(ID_B) }), cambio("REGLA_TOCADA", "TOCADA", 0),
      cambio("REGLA_DISTANCIA", "CERCA", 2.5, { sujeto: orden("regla-2", ID_A) }), cambio("REGLA_EN_EL_NIVEL", "EN_EL_NIVEL", 0, { sujeto: orden("regla-3", ID_B) }),
    ]))!;
    expect(dos.hechos.filter((h) => h.clave === "ESPECIE_NOMBRE").map((h) => h.valor).sort()).toEqual(["FICTICIA-ALFA", "FICTICIA-BETA"]);
    expect(dos.hechos.filter((h) => h.clave === "REGLA_DEL_PLAN")).toHaveLength(3);
    expect(dos.hechos.filter((h) => h.clave === "PUNTO_NIVEL_REGLA")).toHaveLength(3);
    const vista = JSON.stringify(vistaCiega(dos));
    for (const dato of ["FICTICIA", ID_A, ID_B, "regla-", HOY, "0.4513", "45,1", "2.84", "2,84"]) expect(vista).not.toContain(dato);
  });
});

describe("el nivel de la regla", () => {
  it("varios puntos de la misma regla dan UNO, el más grave (tocada antes que distancia)", () => {
    const q = armarSimulacion(entrada([cambio("REGLA_DISTANCIA", "CERCA", 2.5), cambio("REGLA_TOCADA", "TOCADA", 0)]))!;
    const niveles = q.hechos.filter((h) => h.clave === "PUNTO_NIVEL_REGLA");
    expect(niveles).toHaveLength(1);
    expect(niveles[0]).toMatchObject({ rango: "TOCADA", importancia: "ALTA" });
  });
});

describe("la vigencia de la regla (el ancla no lleva la fecha de hoy)", () => {
  it("el valor del ancla es la vigencia REAL de su regla, y su presentación es esa fecha", () => {
    const q = armarSimulacion(entrada([NIVEL]))!;
    const ancla = q.hechos.find((h) => h.clave === "REGLA_DEL_PLAN")!;
    expect(ancla.valor).toBe("2027-02-03");
    expect(ancla.presentacion).toBe(presentar("2027-02-03", "FECHA"));
    expect(ancla.valor).not.toBe(HOY);
  });

  it("dos reglas con vigencias distintas: cada ancla trae la de su regla", () => {
    const q = armarSimulacion(entrada([NIVEL, cambio("REGLA_TOCADA", "TOCADA", 0, { sujeto: orden("regla-2", ID_B) })]))!;
    const anclas = q.hechos.filter((h) => h.clave === "REGLA_DEL_PLAN");
    expect(anclas.map((h) => h.valor).sort()).toEqual(["2026-11-05", "2027-02-03"]);
    const niveles = q.hechos.filter((h) => h.clave === "PUNTO_NIVEL_REGLA");
    const valorDelAncla = (id: string | undefined) => anclas.find((a) => a.id === id)!.valor;
    expect(niveles.map((n) => [n.rango, valorDelAncla(n.sujeto)]).sort()).toEqual([["MUY_CERCA", "2027-02-03"], ["TOCADA", "2026-11-05"]]);
  });

  it("sin vigencia de una regla, su punto queda fuera con el aviso (nunca con la fecha de hoy); los demás siguen", () => {
    const sin = { ...entrada([PESO, NIVEL]), vigencias: new Map<string, string>() };
    const q = armarSimulacion(sin)!;
    expect(q.hechos.some((h) => h.clave === "PUNTO_NIVEL_REGLA" || h.clave === "REGLA_DEL_PLAN")).toBe(false);
    expect(q.hechos.some((h) => h.clave === "PESO_ESPECIE")).toBe(true);
    expect(q.avisos).toContain("REGLA_SIN_VIGENCIA");
    expect(JSON.stringify(q.hechos)).not.toContain('"valor":"2027-03-17"');
  });

  it("si solo había el nivel de esa regla, no hay paquete (null)", () => {
    expect(armarSimulacion({ ...entrada([NIVEL]), vigencias: new Map() })).toBeNull();
  });

  it.each([["una fecha que no existe", "2027-02-30"], ["otro formato", "03/02/2027"], ["una posterior a hoy", "2027-03-18"], ["texto vacío", ""]])("una vigencia inválida (%s) cuenta como faltante", (_n, v) => {
    const q = armarSimulacion({ ...entrada([PESO, NIVEL]), vigencias: new Map([["regla-1", v]]) })!;
    expect(q.hechos.some((h) => h.clave === "PUNTO_NIVEL_REGLA")).toBe(false);
    expect(q.avisos).toContain("REGLA_SIN_VIGENCIA");
  });

  it("las vigencias de reglas que no entran no cambian el hash (son datos del plan, solo cuenta la de la regla usada)", () => {
    const a = armarSimulacion(entrada([PESO, NIVEL]))!.hash;
    expect(armarSimulacion({ ...entrada([PESO, NIVEL]), vigencias: new Map([...VIGENCIAS, ["regla-9", "2020-01-01"]]) })!.hash).toBe(a);
    expect(armarSimulacion({ ...entrada([PESO, NIVEL]), vigencias: new Map([...VIGENCIAS, ["regla-1", "2027-02-04"]]) })!.hash).not.toBe(a);
  });
});

describe("el tope de 20 hechos", () => {
  const ids = Array.from({ length: 30 }, (_, i) => `inst-${i}`);
  const nombres = new Map(ids.map((id, i) => [id, `FICTICIA-${String.fromCharCode(65 + (i % 26))}${i}`]));
  const muchas = ids.map((id) => cambio("PESO_ESPECIE", "MUY_ELEVADO", 0.45, { sujeto: especie(id) }));
  const q = armarSimulacion({ cambios: muchas, nombres, vigencias: VIGENCIAS, hoy: HOY })!;

  it("nunca pasa de 20 y avisa: HECHOS_RECORTADOS y, como se quedaron ALTA fuera, OBLIGATORIOS_RECORTADOS", () => {
    expect(MAX_HECHOS_SIMULACION).toBe(20);
    expect(q.hechos.length).toBeLessThanOrEqual(20);
    expect(q.avisos).toEqual(expect.arrayContaining(["HECHOS_RECORTADOS", "OBLIGATORIOS_RECORTADOS"]));
  });

  it("como mucho 6 obligatorios (4 frases y 2 ítems); los demás ALTA quedan, sin obligación", () => {
    expect(q.hechos.filter((h) => h.obligatorio)).toHaveLength(6);
    expect(q.hechos.filter((h) => h.importancia === "ALTA").length).toBeGreaterThan(6);
  });

  it("si todo cabe, no hay avisos", () => {
    expect(armarSimulacion(entrada([PESO, HHI]))!.avisos).toEqual([]);
  });

  it("recortar por tope deja las ALTA primero: lo que se queda fuera es de menor importancia", () => {
    const mezcla = [...ids.slice(0, 12).map((id) => cambio("PESO_ESPECIE", "ELEVADO", 0.3, { sujeto: especie(id) })), cambio("PUNTO_CONTRIBUCION_RIESGO", "MUY_DESPROPORCIONADA", 3, { sujeto: especie(ids[20]!) })];
    const r = armarSimulacion({ cambios: mezcla, nombres, vigencias: VIGENCIAS, hoy: HOY })!;
    expect(r.hechos.some((h) => h.clave === "PUNTO_CONTRIBUCION_RIESGO")).toBe(true);
    expect(r.avisos).toContain("HECHOS_RECORTADOS");
    expect(r.avisos).not.toContain("OBLIGATORIOS_RECORTADOS");
  });
});

describe("determinista, y resiste la ida y vuelta por JSON", () => {
  const cambios = [PESO, HHI, CONTRIB, CAIDA, PROB, NIVEL];

  it("las mismas entradas dan el mismo hash, también en otro orden de los cambios", () => {
    const a = armarSimulacion(entrada(cambios))!;
    expect(armarSimulacion(entrada([...cambios]))!.hash).toBe(a.hash);
    expect(armarSimulacion(entrada([...cambios].reverse()))!.hash).toBe(a.hash);
    expect(armarSimulacion(entrada(JSON.parse(JSON.stringify(cambios))))!.hash).toBe(a.hash);
  });

  it("el paquete guardado vuelve a entrar con `leerPaquete` igual", () => {
    const a = armarSimulacion(entrada(cambios))!;
    expect(leerPaquete(JSON.parse(JSON.stringify(a)))).toEqual(a);
  });

  it("cambiar la cifra, el rango o el día cambia el hash", () => {
    const a = armarSimulacion(entrada(cambios))!.hash;
    expect(armarSimulacion(entrada([cambio("PESO_ESPECIE", "MUY_ELEVADO", 0.46), HHI, CONTRIB, CAIDA, PROB, NIVEL]))!.hash).not.toBe(a);
    expect(armarSimulacion(entrada(cambios, "2027-03-18"))!.hash).not.toBe(a);
  });

  it("un campo ajeno a `cambios` (lado, cantidad, precio límite, caja, comisión) no cambia el hash del paquete", () => {
    const a = armarSimulacion(entrada(cambios))!.hash;
    const ajeno = { ...entrada(cambios), lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", caja: "37911", comision: "50", reglaId: "x", otro: 7 };
    expect(armarSimulacion(ajeno)!.hash).toBe(a);
    const ajeno2 = { ...entrada(cambios), lado: "VENDER", cantidad: "9999", precioLimite: "1", caja: "1", comision: "1" };
    expect(armarSimulacion(ajeno2)!.hash).toBe(a);
  });
});

describe("lo que no cuadra cierra en fallo", () => {
  it("una especie sin nombre: ErrorArmado, sin repetir el id", () => {
    let error: unknown;
    try {
      armarSimulacion({ cambios: [PESO], nombres: new Map(), vigencias: VIGENCIAS, hoy: HOY });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorArmado);
    expect(String((error as Error).message)).not.toContain(ID_A);
  });

  it("un nombre que no es un nombre de especie: ErrorArmado", () => {
    expect(() => armarSimulacion({ cambios: [PESO], nombres: new Map([[ID_A, "tiene\nsalto"]]), vigencias: VIGENCIAS, hoy: HOY })).toThrow(ErrorArmado);
  });
});

describe("`puntosExplicables` y el armador están de acuerdo", () => {
  /** Un generador sencillo y fijo (sin azar): recorre combinaciones de clave, tipo de cambio y rango. */
  function combinaciones(): PuntoCambio[][] {
    const tipos = ["APARECE", "DESAPARECE", "SUBE", "BAJA"] as const;
    const salida: PuntoCambio[][] = [[]];
    for (const clave of CLAVES_PUNTO) {
      for (const t of TRAMOS[clave]) {
        for (const tipo of tipos) {
          const base = cambio(clave, t.rango, t.limite);
          const c: PuntoCambio = tipo === "DESAPARECE" ? { ...base, cambio: tipo, antes: base.despues, despues: null } : { ...base, cambio: tipo };
          salida.push([c], [c, DESAPARECE], [DESAPARECE, c, PESO]);
        }
      }
    }
    // Un sujeto que no es el de su clave no se puede explicar (ni armar).
    salida.push([cambio("PESO_ESPECIE", "ELEVADO", 0.3, { sujeto: { tipo: "PORTAFOLIO" } })], [cambio("PUNTO_CONCENTRACION", "ELEVADA", 0.3, { sujeto: especie(ID_A) })]);
    return salida;
  }

  it("para cualquier lista de cambios: puedeExplicar === (armarSimulacion(...) !== null)", () => {
    const listas = combinaciones();
    expect(listas.length).toBeGreaterThan(100);
    for (const cambios of listas) expect(puntosExplicables(cambios), JSON.stringify(cambios).slice(0, 80)).toBe(armarSimulacion(entrada(cambios)) !== null);
  });
});

describe("la entrada es SOLO {cambios, nombres, vigencias, hoy}", () => {
  it("el armador recibe un solo parámetro", () => {
    expect(armarSimulacion.length).toBe(1);
  });
});
