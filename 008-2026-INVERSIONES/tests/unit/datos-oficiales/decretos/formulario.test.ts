// El formulario de decretos (D1, R1): cada cuota pasa por las MISMAS reglas del CSV (interpretarFila), así que el
// formulario y el archivo dan el mismo DecretoLeido; el valor se escribe como en la ficha (es-CO); el crudo lleva las
// 12 columnas como texto; los hallazgos nombran el campo del formulario y nunca el valor. Datos inventados (2027).
import { describe, expect, it } from "vitest";
import { ENCABEZADO_DECRETOS, leerCsvDecretos } from "@/datos-oficiales/decretos/csv";
import { COLUMNAS } from "@/datos-oficiales/decretos/filas";
import { camposDeHallazgos, leerFormulario, sha256Pedido, type CuotaPedido, type PedidoDecreto } from "@/datos-oficiales/decretos/formulario";
import { fechaEnBogota } from "@/precios/horario";

const HOY = new Date("2027-06-23T00:00:00Z");
const CUOTA: CuotaPedido = { cuota: 1, valorPorAccion: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 0, anulada: false, nota: null };
const PEDIDO: PedidoDecreto = {
  especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-000001", nota: null,
  cuotas: [CUOTA, { ...CUOTA, cuota: 2, valorPorAccion: "$ 48", fechaEx: "2027-12-14", fechaPago: "2027-12-28" }],
};
const con = (c: Partial<PedidoDecreto>, ...cuotas: Partial<CuotaPedido>[]): PedidoDecreto => ({
  ...PEDIDO, ...c, ...(cuotas.length > 0 ? { cuotas: cuotas.map((x) => ({ ...CUOTA, ...x })) } : {}),
});
const hallazgos = (p: PedidoDecreto, hoy = HOY) => {
  const r = leerFormulario(p, hoy);
  return r.ok ? [] : r.hallazgos.map((h) => `${h.linea}:${h.columna}:${h.codigo}`);
};

describe("formulario de decretos · espejo de las reglas del CSV", () => {
  it("un pedido válido da una fila por cuota con el decreto canónico (línea = renglón del CSV equivalente)", () => {
    const r = leerFormulario(PEDIDO, HOY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.filas.map((f) => f.decreto)).toEqual([
      { linea: 2, especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: new Date("2027-01-12T00:00:00Z"), cuota: 1, valorPorAccion: "44", moneda: "COP", fechaEx: new Date("2027-03-15T00:00:00Z"), fechaPago: new Date("2027-03-29T00:00:00Z"), referencia: "sfc:ficticio-000001", anulada: false, nota: null },
      { linea: 3, especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: new Date("2027-01-12T00:00:00Z"), cuota: 2, valorPorAccion: "48", moneda: "COP", fechaEx: new Date("2027-12-14T00:00:00Z"), fechaPago: new Date("2027-12-28T00:00:00Z"), referencia: "sfc:ficticio-000001", anulada: false, nota: null },
    ]);
  });

  it("las filas del formulario y las del CSV con lo mismo dan el mismo DecretoLeido", () => {
    const csv = `${ENCABEZADO_DECRETOS.join(",")}\nFICTICIAA,ORDINARIO,2027-01-12,1,44,COP,DINERO,2027-03-15,2027-03-29,sfc:ficticio-000001,NO,\nFICTICIAA,ORDINARIO,2027-01-12,2,48,COP,DINERO,2027-12-14,2027-12-28,sfc:ficticio-000001,NO,\n`;
    const archivo = leerCsvDecretos(new TextEncoder().encode(csv), HOY);
    const formulario = leerFormulario(PEDIDO, HOY);
    expect(archivo.ok && formulario.ok).toBe(true);
    if (!archivo.ok || !formulario.ok) return;
    expect(formulario.filas.map((f) => f.decreto)).toEqual(archivo.filas.map((f) => f.decreto));
  });

  it("el crudo lleva las 12 columnas, todas como texto", () => {
    const r = leerFormulario(PEDIDO, HOY);
    if (!r.ok) throw new Error("debía ser válido");
    expect(Object.keys(r.filas[0]!.crudo)).toEqual([...COLUMNAS]);
    expect(Object.values(r.filas[0]!.crudo).every((v) => typeof v === "string")).toBe(true);
    expect(r.filas[0]!.crudo["forma"]).toBe("DINERO");
    expect(r.filas[0]!.crudo["valor_por_accion"]).toBe("44");
  });

  it("el valor se lee como en la ficha: «44», «$ 44», «44,5», «1.234,5»; «44.5» no se adivina", () => {
    const valor = (v: string) => {
      const r = leerFormulario(con({}, { valorPorAccion: v }), HOY);
      return r.ok ? r.filas[0]!.decreto.valorPorAccion : r.hallazgos.map((h) => h.codigo);
    };
    expect(valor("44")).toBe("44");
    expect(valor("$ 44")).toBe("44");
    expect(valor("44,5")).toBe("44.5");
    expect(valor("1.234,5")).toBe("1234.5");
    expect(valor("44.5")).toEqual(["NUMERO_FORMATO"]);
    expect(valor("")).toEqual(["NUMERO_FORMATO"]);
    expect(valor("abc")).toEqual(["NUMERO_FORMATO"]);
    expect(valor("0")).toEqual(["VALOR_NO_POSITIVO"]);
    expect(valor("1,1234567")).toEqual(["NUMERO_FORMATO"]);
  });

  it("moneda distinta de COP y USD, fechas, referencia y nota: los mismos códigos del CSV", () => {
    expect(hallazgos(con({ moneda: "EUR" }))).toEqual(["2:moneda:MONEDA_NO_ADMITIDA", "3:moneda:MONEDA_NO_ADMITIDA"]);
    // La cuota 2 del pedido de prueba lleva «$ 48»: en pesos vale; en dólares no (el «$» es del peso).
    expect(hallazgos(con({ moneda: "USD" }))).toEqual(["3:valor_por_accion:NUMERO_FORMATO"]);
    expect(hallazgos(con({ moneda: "USD" }, { valorPorAccion: "44" }, { cuota: 2, valorPorAccion: "48", fechaEx: "2027-12-14", fechaPago: "2027-12-28" }))).toEqual([]);
    expect(hallazgos(con({}, { fechaEx: "2027-01-01" }))).toEqual(["2:fecha_ex:FECHAS_INCOHERENTES"]);
    expect(hallazgos(con({}, { fechaPago: "15-ene-2027" }))).toEqual(["2:fecha_pago:FECHA_FORMATO"]);
    expect(hallazgos(con({ fechaAnuncio: "2027-02-30" }))).toEqual(["2:fecha_anuncio:FECHA_INVALIDA", "3:fecha_anuncio:FECHA_INVALIDA"]);
    expect(hallazgos(con({ referencia: "http://ejemplo.invalid/x" }))).toEqual(["2:referencia:REFERENCIA_NO_OFICIAL", "3:referencia:REFERENCIA_NO_OFICIAL"]);
    expect(hallazgos(con({ nota: "x".repeat(501) }))).toEqual(["2:nota:NOTA_LARGA", "3:nota:NOTA_LARGA"]);
    expect(hallazgos(con({ especie: "a b" }))).toEqual(["2:especie:NEMOTECNICO_FORMATO", "3:especie:NEMOTECNICO_FORMATO"]);
    expect(hallazgos(con({ tipo: "OTRO" as never }))).toEqual(["2:tipo:TIPO_DESCONOCIDO", "3:tipo:TIPO_DESCONOCIDO"]);
  });

  it("un anuncio posterior a hoy en Bogotá se rechaza, con el borde de la medianoche", () => {
    const p = con({ fechaAnuncio: "2027-03-01" }, { fechaEx: "2027-03-15" });
    const antes = new Date("2027-03-01T04:59:59Z"); // 28-feb 23:59 en Bogotá
    const despues = new Date("2027-03-01T05:00:00Z"); // 1-mar 00:00 en Bogotá
    expect(hallazgos(p, fechaEnBogota(antes))).toEqual(["2:fecha_anuncio:FECHA_ANUNCIO_FUTURA"]);
    expect(hallazgos(p, fechaEnBogota(despues))).toEqual([]);
  });

  it("anular exige la nota propia de la cuota; con nota, la fila va anulada con esa nota (no la del decreto)", () => {
    expect(hallazgos(con({ nota: "del decreto" }, { anulada: true, nota: null }))).toEqual(["2:nota:NOTA_OBLIGATORIA"]);
    expect(hallazgos(con({ nota: "del decreto" }, { anulada: true, nota: "   " }))).toEqual(["2:nota:NOTA_OBLIGATORIA"]);
    const r = leerFormulario(con({ nota: "del decreto" }, { anulada: true, nota: "duplicado" }, { cuota: 2 }), HOY);
    if (!r.ok) throw new Error("debía ser válido");
    expect(r.filas.map((f) => [f.decreto.anulada, f.decreto.nota])).toEqual([[true, "duplicado"], [false, "del decreto"]]);
    expect(r.filas[0]!.crudo["anulada"]).toBe("SI");
  });

  it("los hallazgos no repiten ningún valor escrito", () => {
    const r = leerFormulario(con({ referencia: "http://secreto-4613.invalid/x" }, { valorPorAccion: "valor-secreto-4613" }), HOY);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("4613");
  });

  it("D-042 · la referencia: el formulario exige solo el FORMATO (como el CSV); el https de un emisor pasa aquí y la comparación con el dominio de la especie la hace el camino único", () => {
    const hallazgosDe = (referencia: string) => {
      const r = leerFormulario(con({ referencia }), HOY);
      return r.ok ? [] : r.hallazgos.map((h) => `${h.linea}:${h.columna}:${h.codigo}`);
    };
    for (const buena of ["https://emisor-ficticio.test/ir/aviso", "https://ir.emisor-ficticio.test/x", "https://otro-emisor-ficticio.test/x", "https://www.bvc.com.co/ficticio/x", "sfc:FICT-9"]) {
      expect(hallazgosDe(buena), buena).toEqual([]);
    }
    for (const mala of ["https://usuario@emisor-ficticio.test/x", "https://emisor-ficticio.test:8443/x", "https://EMISOR-FICTICIO.TEST/x", "https://emisor-ficticio.test./x", "https://192.0.2.10/x", "https://[2001:db8::1]/x", "http://emisor-ficticio.test/x", "https://emisor-ficticio.test\\@otro.test/x", "https://emisor-ficticio.test/x\ty"]) {
      expect(hallazgosDe(mala), mala).toEqual(["2:referencia:REFERENCIA_NO_OFICIAL", "3:referencia:REFERENCIA_NO_OFICIAL"]);
    }
  });
});

describe("formulario de decretos · en USD (DIV-USD)", () => {
  const usd = (valor: string, c: Partial<PedidoDecreto> = {}) => con({ moneda: "USD", ...c }, { valorPorAccion: valor });

  it("un decreto en USD da la fila con moneda USD, el valor como decimal exacto y el crudo con la columna moneda=USD y forma=DINERO", () => {
    const r = leerFormulario(usd("0,2"), HOY);
    if (!r.ok) throw new Error("debía ser válido");
    expect(r.filas[0]!.decreto).toMatchObject({ moneda: "USD", valorPorAccion: "0.2" });
    expect(r.filas[0]!.crudo["moneda"]).toBe("USD");
    expect(r.filas[0]!.crudo["forma"]).toBe("DINERO");
  });

  it("en COP la fila lleva moneda COP", () => {
    const r = leerFormulario(PEDIDO, HOY);
    if (!r.ok) throw new Error("debía ser válido");
    expect(r.filas.map((f) => f.decreto.moneda)).toEqual(["COP", "COP"]);
  });

  it("hasta 6 decimales en USD; con 7 no se adivina ni se redondea", () => {
    const valor = (v: string) => {
      const r = leerFormulario(usd(v), HOY);
      return r.ok ? r.filas[0]!.decreto.valorPorAccion : r.hallazgos.map((h) => h.codigo);
    };
    expect(valor("0,123456")).toBe("0.123456");
    expect(valor("0,1234567")).toEqual(["NUMERO_FORMATO"]);
    expect(valor("0")).toEqual(["VALOR_NO_POSITIVO"]);
  });

  it("en USD el valor no lleva «$» ni el sufijo «M»: NUMERO_FORMATO (un dólar no es un peso ni son millones de pesos); en COP siguen valiendo", () => {
    for (const v of ["$ 0,2", "$0,2", "0,2 M", "0,2M", "$ 0,2 M"]) {
      expect(hallazgos(usd(v)), v).toEqual(["2:valor_por_accion:NUMERO_FORMATO"]);
      expect(hallazgos(con({ moneda: "COP" }, { valorPorAccion: v })), `COP ${v}`).toEqual([]);
    }
    expect(hallazgos(usd("0,2"))).toEqual([]);
    expect(hallazgos(usd("1.234,5"))).toEqual([]);
  });

  it("pedir lo mismo por el formulario y por el CSV en USD da el mismo DecretoLeido", () => {
    const csv = `${ENCABEZADO_DECRETOS.join(",")}\nFICTICIAA,ORDINARIO,2027-01-12,1,0.2,USD,DINERO,2027-03-15,2027-03-29,sfc:ficticio-000001,NO,\n`;
    const archivo = leerCsvDecretos(new TextEncoder().encode(csv), HOY);
    const formulario = leerFormulario(usd("0,2", { cuotas: [CUOTA] }), HOY);
    const f = leerFormulario(con({ moneda: "USD" }, { valorPorAccion: "0,2" }), HOY);
    expect(archivo.ok && formulario.ok && f.ok).toBe(true);
    if (!archivo.ok || !f.ok) return;
    expect(f.filas.map((x) => x.decreto)).toEqual(archivo.filas.map((x) => x.decreto));
  });

  it("la huella del pedido cambia con la moneda", () => {
    expect(sha256Pedido(con({ moneda: "USD" }))).not.toBe(sha256Pedido(con({ moneda: "COP" })));
  });
});

describe("formulario de decretos · campos y huella", () => {
  it("cada hallazgo se vuelve el campo del formulario, sin repetidos (cuota N para lo de cada cuota)", () => {
    const p = con({ moneda: "EUR", referencia: "x" }, { valorPorAccion: "0" }, { cuota: 2, fechaEx: "2027-01-01" });
    const r = leerFormulario(p, HOY);
    if (r.ok) throw new Error("debía fallar");
    expect(camposDeHallazgos(r.hallazgos, p)).toEqual([
      { campo: "moneda", codigo: "MONEDA_NO_ADMITIDA" },
      { campo: "referencia", codigo: "REFERENCIA_NO_OFICIAL" },
      { campo: "cuota1.valorPorAccion", codigo: "VALOR_NO_POSITIVO" },
      { campo: "cuota2.fechaEx", codigo: "FECHAS_INCOHERENTES" },
    ]);
  });

  it("la nota de una cuota anulada es el campo de esa cuota", () => {
    const p = con({}, { anulada: true, nota: null });
    const r = leerFormulario(p, HOY);
    if (r.ok) throw new Error("debía fallar");
    expect(camposDeHallazgos(r.hallazgos, p)).toEqual([{ campo: "cuota1.nota", codigo: "NOTA_OBLIGATORIA" }]);
  });

  it("la huella es sha256 de un JSON canónico: no depende del orden de las claves y cambia con el contenido", () => {
    const h = sha256Pedido(PEDIDO);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    const reordenado = { cuotas: PEDIDO.cuotas.map((c) => ({ nota: c.nota, anulada: c.anulada, versionBase: c.versionBase, fechaPago: c.fechaPago, fechaEx: c.fechaEx, valorPorAccion: c.valorPorAccion, cuota: c.cuota })), nota: null, referencia: PEDIDO.referencia, moneda: "COP", fechaAnuncio: PEDIDO.fechaAnuncio, tipo: PEDIDO.tipo, especie: PEDIDO.especie } as PedidoDecreto;
    expect(sha256Pedido(reordenado)).toBe(h);
    expect(sha256Pedido(con({ nota: "otra" }))).not.toBe(h);
  });
});
