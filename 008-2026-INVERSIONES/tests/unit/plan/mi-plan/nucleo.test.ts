// «Mi plan» · R1 · núcleo puro: fila ↔ reglas del plan. Datos inventados (FICT*), 2027. Sin base ni reloj.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { estadoDelPlan } from "@/operar/decision/plan";
import { reglasAfectadas } from "@/operar/simulador/reglas";
import type { OperacionSimulada, ReglaSimulada } from "@/operar/simulador/tipos";
import { filaDeReglas } from "@/plan/mi-plan/fila-de-reglas";
import { reglasDeFila } from "@/plan/mi-plan/reglas-de-fila";
import { generalesDeReglas, reglasDeGenerales } from "@/plan/mi-plan/generales";
import { rotuloCondicional } from "@/plan/mi-plan/textos";
import type { FilaEspecie, Generales, SoloSi } from "@/plan/mi-plan/tipos";
import { validarVersionPlan, type DatosRegla } from "@/plan/validar";

const ESPECIE = "FICT-A";
const HOY = new Date("2027-06-09T00:00:00Z");
const base = (c: Partial<FilaEspecie> = {}): FilaEspecie => ({ especieId: ESPECIE, comprar: "SI", vender: "SI", soloSi: null, hasta: null, hastaPorDefinir: false, nota: "", ...c });
const reglas = (f: FilaEspecie): DatosRegla[] => {
  const r = reglasDeFila(f);
  if (!r.ok) throw new Error(`fila inválida: ${JSON.stringify(r.errores)}`);
  return [...r.reglas];
};
const resumen = (rs: readonly DatosRegla[]) => rs.map((r) => [r.accion, r.condicion, r.nivel, r.cantidad === null ? null : String(r.cantidad), r.plazoHasta?.toISOString().slice(0, 10) ?? null]);

describe("reglasDeFila · las formas canónicas", () => {
  it("Comprar No · Vender Sí → NO_COMPRAR", () => {
    expect(resumen(reglas(base({ comprar: "NO" })))).toEqual([["NO_COMPRAR", "NINGUNA", null, null, null]]);
  });
  it("Comprar Sí · Vender No, con plazo → NO_VENDER con plazoHasta", () => {
    expect(resumen(reglas(base({ vender: "NO", hasta: "2027-08-01" })))).toEqual([["NO_VENDER", "NINGUNA", null, null, "2027-08-01"]]);
  });
  it("Comprar No · Vender No → NO_TOCAR", () => {
    expect(resumen(reglas(base({ comprar: "NO", vender: "NO" })))).toEqual([["NO_TOCAR", "NINGUNA", null, null, null]]);
  });
  it("Vender solo si el precio baja de $ X, con cantidad y plazo → NO_VENDER + VENDER·CIERRE_BAJO con el mismo plazo", () => {
    const soloSi: SoloSi = { tipo: "PRECIO", sentido: "BAJO", nivel: "1250.5", cantidad: "300" };
    expect(resumen(reglas(base({ vender: "SOLO_SI", soloSi, hasta: "2027-09-30" })))).toEqual([
      ["NO_VENDER", "NINGUNA", null, null, "2027-09-30"],
      ["VENDER", "CIERRE_BAJO", "1250.5", "300", "2027-09-30"],
    ]);
  });
  it("con Comprar No, la condicional se apoya en NO_TOCAR; en CIERRE_SOBRE la condición es SOBRE", () => {
    const soloSi: SoloSi = { tipo: "PRECIO", sentido: "SOBRE", nivel: "900", cantidad: null };
    expect(resumen(reglas(base({ comprar: "NO", vender: "SOLO_SI", soloSi })))).toEqual([
      ["NO_TOCAR", "NINGUNA", null, null, null],
      ["VENDER", "CIERRE_SOBRE", "900", null, null],
    ]);
  });
  it("un «solo si» con texto se guarda como VENDER·LIBRE «Solo si: …» y no frena nada", () => {
    const [r] = reglas(base({ vender: "SOLO_SI", soloSi: { tipo: "TEXTO", texto: "lo decide el comité" } }));
    expect([r!.accion, r!.condicion, r!.detalle]).toEqual(["VENDER", "LIBRE", "Solo si: lo decide el comité"]);
  });
  it("la nota corta es NO_ACTUAR·LIBRE con el texto de la nota", () => {
    const rs = reglas(base({ nota: "revisar en junio" }));
    expect(rs).toHaveLength(1);
    expect([rs[0]!.accion, rs[0]!.condicion, rs[0]!.detalle, rs[0]!.instrumentoId]).toEqual(["NO_ACTUAR", "LIBRE", "revisar en junio", ESPECIE]);
  });
  it("Sí · Sí sin nivel ni nota no genera ninguna regla", () => {
    expect(reglas(base())).toEqual([]);
  });
  it("«por definir» no se traduce: la fila vuelve con su campo", () => {
    const r = reglasDeFila(base({ comprar: null, hastaPorDefinir: true }));
    expect(r.ok).toBe(false);
    expect(r.ok ? [] : r.errores.map((e) => `${e.campo}:${e.codigo}`)).toEqual(["comprar:FILA_POR_DEFINIR", "hasta:FILA_POR_DEFINIR"]);
  });
  it("rechaza lo malo con su campo y su código, nunca el valor", () => {
    const codigos = (f: FilaEspecie) => {
      const r = reglasDeFila(f);
      return r.ok ? [] : r.errores.map((e) => `${e.campo}:${e.codigo}`);
    };
    const precio = (nivel: string, cantidad: string | null): SoloSi => ({ tipo: "PRECIO", sentido: "BAJO", nivel, cantidad });
    expect(codigos(base({ vender: "SOLO_SI", soloSi: null }))).toEqual(["soloSi:VACIO"]);
    expect(codigos(base({ vender: "SOLO_SI", soloSi: precio("0", null) }))).toEqual(["soloSi.nivel:NIVEL_INVALIDO"]);
    expect(codigos(base({ vender: "SOLO_SI", soloSi: precio("1,5", null) }))).toEqual(["soloSi.nivel:NIVEL_INVALIDO"]);
    expect(codigos(base({ vender: "SOLO_SI", soloSi: precio("10", "0") }))).toEqual(["soloSi.cantidad:CANTIDAD_INVALIDA"]);
    expect(codigos(base({ vender: "SOLO_SI", soloSi: precio("10", "99999999999999999999") }))).toEqual(["soloSi.cantidad:CANTIDAD_INVALIDA"]);
    expect(codigos(base({ vender: "SOLO_SI", soloSi: { tipo: "TEXTO", texto: "  " } }))).toEqual(["soloSi.texto:VACIO"]);
    expect(codigos(base({ vender: "NO", soloSi: precio("10", null) }))).toEqual(["soloSi:FORMATO_INVALIDO"]);
    expect(codigos(base({ vender: "NO", hasta: "2027-02-31" }))).toEqual(["hasta:FECHA_INVALIDA"]);
    expect(codigos(base({ vender: "NO", hasta: "01/08/2027" }))).toEqual(["hasta:FECHA_INVALIDA"]);
    expect(codigos(base({ nota: "x".repeat(2001) }))).toEqual(["nota:DEMASIADO_LARGO"]);
  });
});

const NIVELES = ["1", "1250.5", "99999999999999.999999"];
const CANTIDADES: (string | null)[] = [null, "1", "4613", "9223372036854775807"];
const HASTAS: (string | null)[] = [null, "2027-07-15"];
const NOTAS = ["", "revisar en junio", "con tilde, ñ y emoji 🙂 y 'comillas' ; DROP TABLE"];

function todasLasFilas(): FilaEspecie[] {
  const salida: FilaEspecie[] = [];
  for (const comprar of ["SI", "NO"] as const) {
    for (const hasta of HASTAS) {
      for (const nota of NOTAS) {
        salida.push(base({ comprar, vender: "SI", nota, hasta: comprar === "NO" ? hasta : null }));
        salida.push(base({ comprar, vender: "NO", nota, hasta }));
        for (const sentido of ["BAJO", "SOBRE"] as const) {
          for (const nivel of NIVELES) for (const cantidad of CANTIDADES) salida.push(base({ comprar, vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido, nivel, cantidad }, nota, hasta }));
        }
        salida.push(base({ comprar, vender: "SOLO_SI", soloSi: { tipo: "TEXTO", texto: "el comité lo aprueba" }, nota, hasta }));
      }
    }
  }
  return salida;
}

describe("ida y vuelta · fila → reglas → fila", () => {
  const filas = todasLasFilas();

  it("recorre varios cientos de filas válidas", () => {
    expect(filas.length).toBeGreaterThan(300);
  });

  it("cada fila vuelve idéntica y no deja reglas sin reconocer", () => {
    for (const f of filas) {
      const rs = reglas(f);
      const v = filaDeReglas(ESPECIE, rs);
      expect(v.fila).toEqual(f);
      expect(v.conservadas).toEqual([]);
      expect(v.reclamadas).toHaveLength(rs.length);
    }
  });

  it("cada versión armada con esas reglas pasa validarVersionPlan", () => {
    for (const f of filas) {
      const rs = reglas(f);
      if (rs.length === 0) continue;
      expect(validarVersionPlan({ vigenteDesde: HOY, motivo: "Mi plan", reglas: rs }, HOY), JSON.stringify(f)).toEqual([]);
    }
  });

  it("una regla de otra especie o de portafolio no entra en la fila", () => {
    const ajena = reglas(base({ especieId: "FICT-B", comprar: "NO" }));
    const v = filaDeReglas(ESPECIE, ajena);
    expect(v.fila).toEqual(base());
    expect(v.reclamadas).toEqual([]);
    expect(v.conservadas).toEqual([]);
  });

  it("lo que no encaja en una forma conocida queda conservado, no se pierde", () => {
    const rara: DatosRegla = { instrumentoId: ESPECIE, condicion: "MONTO_ORDEN_BAJO", nivel: "50000", accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "mínimo propio" };
    const suelta: DatosRegla = { instrumentoId: ESPECIE, condicion: "CIERRE_BAJO", nivel: "10", accion: "VENDER", cantidad: null, plazoHasta: null, detalle: "nivel suelto" };
    const v = filaDeReglas(ESPECIE, [rara, suelta, ...reglas(base({ comprar: "NO" }))]);
    expect(v.fila.comprar).toBe("NO");
    expect(v.conservadas).toEqual([rara, suelta]);
  });

  it("la condicional con otro plazo que la prohibición no se reconoce (queda conservada)", () => {
    const [no, cond] = reglas(base({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "10", cantidad: null }, hasta: "2027-08-01" }));
    const v = filaDeReglas(ESPECIE, [no!, { ...cond!, plazoHasta: null }]);
    expect(v.fila.vender).toBe("NO");
    expect(v.conservadas).toHaveLength(1);
  });
});

describe("rótulo de la condicional · «precio de su orden», nunca «cierra»", () => {
  it("dice «menor o igual que» en BAJO y «mayor o igual que» en SOBRE (el motor cumple también EN el nivel), con $ y miles", () => {
    expect(rotuloCondicional("BAJO", "1250.5")).toBe("si el precio de su orden es menor o igual que $ 1.250,5");
    expect(rotuloCondicional("SOBRE", "900")).toBe("si el precio de su orden es mayor o igual que $ 900");
  });
  it("ningún texto que el núcleo escribe en las reglas dice «cierra»", () => {
    for (const f of todasLasFilas()) for (const r of reglas(f)) expect(r.detalle.toLowerCase(), r.detalle).not.toMatch(/cierra|cierre/);
  });
});

describe("el motor del plan lee las reglas como la fila lo dice", () => {
  const dec = (v: string) => new Prisma.Decimal(v);
  const simular = (rs: readonly DatosRegla[]): ReglaSimulada[] =>
    rs.map((r, i) => ({ id: `r${i}`, instrumentoId: r.instrumentoId, condicion: r.condicion, nivel: r.nivel === null ? null : dec(r.nivel), accion: r.accion, cantidad: r.cantidad, plazoHasta: r.plazoHasta, detalle: r.detalle }));
  const estado = (rs: readonly DatosRegla[], op: Partial<OperacionSimulada>) => {
    const orden: OperacionSimulada = { instrumentoId: ESPECIE, lado: "VENDER", cantidad: 10n, precioLimite: dec("1000"), ...op };
    const sim = simular(rs);
    return estadoDelPlan({ reglasAfectadas: reglasAfectadas(sim, orden, orden.precioLimite.mul("10"), HOY) }, sim, orden, HOY).estado;
  };

  it("No comprar frena la compra y deja vender", () => {
    const rs = reglas(base({ comprar: "NO" }));
    expect(estado(rs, { lado: "COMPRAR" })).toBe("PLAN_PROHIBE");
    expect(estado(rs, { lado: "VENDER" })).toBe("EN_REGLA");
  });
  it("No vender frena la venta; con plazo vencido ya no rige", () => {
    expect(estado(reglas(base({ vender: "NO" })), { lado: "VENDER" })).toBe("PLAN_PROHIBE");
    expect(estado(reglas(base({ vender: "NO", hasta: "2027-06-08" })), { lado: "VENDER" })).toBe("SIN_REGLA");
    expect(estado(reglas(base({ vender: "NO", hasta: "2027-06-09" })), { lado: "VENDER" })).toBe("PLAN_PROHIBE");
  });
  it("vender solo si el precio de su orden es menor que $ X: frena arriba, deja pasar en X o por debajo", () => {
    const rs = reglas(base({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "1000", cantidad: null } }));
    expect(estado(rs, { precioLimite: dec("1001") })).toBe("PLAN_PROHIBE");
    expect(estado(rs, { precioLimite: dec("1000") })).not.toBe("PLAN_PROHIBE");
    expect(estado(rs, { precioLimite: dec("999") })).not.toBe("PLAN_PROHIBE");
  });
  it("la condicional de venta también da NO a una compra a ese precio o por debajo", () => {
    const rs = reglas(base({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "1000", cantidad: null } }));
    expect(estado(rs, { lado: "COMPRAR", precioLimite: dec("900") })).toBe("REGLA_CONTRARIA_TOCADA");
  });
  it("un «solo si» con texto no frena ni permite nada", () => {
    const rs = reglas(base({ vender: "SOLO_SI", soloSi: { tipo: "TEXTO", texto: "lo decide el comité" } }));
    expect(estado(rs, { lado: "VENDER" })).toBe("SIN_REGLA");
  });
});

describe("generales · el mínimo, las excepciones y «sin tope de peso»", () => {
  const todas: Generales = { minimo: "100000", excepciones: ["si es una venta total", "con aviso del dueño"], sinTopeDePeso: true };

  it("el mínimo es NO_ACTUAR·MONTO_ORDEN_BAJO; cada excepción y el «sin tope», NO_ACTUAR·LIBRE de portafolio", () => {
    const rs = reglasDeGenerales(todas);
    expect(rs.map((r) => [r.accion, r.condicion, r.instrumentoId, r.nivel])).toEqual([
      ["NO_ACTUAR", "MONTO_ORDEN_BAJO", null, "100000"],
      ["NO_ACTUAR", "LIBRE", null, null],
      ["NO_ACTUAR", "LIBRE", null, null],
      ["NO_ACTUAR", "LIBRE", null, null],
    ]);
    expect(validarVersionPlan({ vigenteDesde: HOY, motivo: "Mi plan", reglas: rs }, HOY)).toEqual([]);
  });
  it("ida y vuelta de las combinaciones y sin generales no hay reglas", () => {
    for (const minimo of [null, "100000", "7300000.5"]) {
      for (const excepciones of [[], ["una"], ["una", "dos"]]) {
        for (const sinTopeDePeso of [false, true]) {
          const g: Generales = { minimo, excepciones, sinTopeDePeso };
          const v = generalesDeReglas(reglasDeGenerales(g));
          expect(v.generales).toEqual(g);
          expect(v.conservadas).toEqual([]);
        }
      }
    }
    expect(reglasDeGenerales({ minimo: null, excepciones: [], sinTopeDePeso: false })).toEqual([]);
  });
  it("las otras reglas LIBRE y de portafolio se conservan, y las de una especie no cuentan", () => {
    const otra: DatosRegla = { instrumentoId: null, condicion: "LIBRE", nivel: null, accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "criterio general del dueño" };
    const deEspecie: DatosRegla = { ...otra, instrumentoId: ESPECIE, detalle: "nota de la especie" };
    const v = generalesDeReglas([otra, deEspecie, ...reglasDeGenerales(todas)]);
    expect(v.generales).toEqual(todas);
    expect(v.conservadas).toEqual([otra]);
  });
  it("un segundo mínimo no se pierde: queda conservado", () => {
    const [m1, m2] = [...reglasDeGenerales({ ...todas, excepciones: [], sinTopeDePeso: false }), ...reglasDeGenerales({ ...todas, minimo: "5", excepciones: [], sinTopeDePeso: false })];
    const v = generalesDeReglas([m1!, m2!]);
    expect(v.generales.minimo).toBe("100000");
    expect(v.conservadas).toEqual([m2]);
  });
});
