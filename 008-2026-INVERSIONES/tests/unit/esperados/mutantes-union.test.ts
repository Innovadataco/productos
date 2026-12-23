// INV-SPEC-18 · F4 · ROJO: control negativo por mutación de src/esperados/union.ts (el archivo aún no existe: hoy fallan las pruebas que lo leen).
// Cada comparación de `unirConDecreto` (decreto por id, vigente, anulado, clave, especie, tipo, cuota, anuncio, versión, moneda, valor, fechas, monto exacto,
// estado ESPERADO, REVISAR, vencido estricto) se controla por dos caminos:
//   1) TEXTO: el código real (sin comentarios) contiene la comparación (regex tolerantes a nombres de variables y a ayudantes de día).
//   2) MUTACIÓN: un MODELO de referencia (apoyo-union.ts) sin esa regla deja de dar el resultado esperado en el caso de la suite que la ejercita; es decir,
//      el caso de la suite MATA la mutación «quitar la comparación». Eso corre hoy (verde) y fija que los casos son discriminantes.
// Por qué no se muta el archivo real con `new Function`: union.ts importará módulos (@/esperados/planificar, montos, trm) y no existe todavía; evaluar una
// copia exigiría transpilar y reescribir imports sobre un texto que aún no se conoce: más frágil que útil. Si el verde quiere ese refuerzo, que lo pida.
// Con CONTROL POSITIVO de cada regex: un ejemplo escrito a mano la acepta y su versión sin la comparación la rechaza.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dia } from "./apoyo";
import { sinComentarios } from "./apoyo-imports";
import {
  CASOS_DE_MOTIVO, HOY, RUTA_UNION, cargarUnion, decretoBase, decretos, entradaBordeExacto, esperadoDe, modeloUnion, unirEntrada,
  type CasoDeMotivo, type EntradaUnion, type MotivoDescarte, type ReglaQuitable, type ResultadoUnion,
} from "./apoyo-union";

interface Comparacion {
  readonly nombre: string;
  /** Lo que el código real debe contener. */
  readonly texto: RegExp;
  /** Control positivo: un código escrito a mano que la cumple. */
  readonly ejemplo: string;
  /** Control negativo: el mismo código sin la comparación. */
  readonly mutado: string;
  /** La regla que el modelo quita, y el caso de la suite que debe notarlo. */
  readonly quitar: ReglaQuitable;
  readonly caso: () => { readonly entrada: EntradaUnion; readonly esLoEsperado: (r: ResultadoUnion) => boolean };
}

const soloMotivo = (motivo: MotivoDescarte) => (r: ResultadoUnion): boolean => r.unidos.length === 0 && r.descartados.length === 1 && r.descartados[0] === motivo;
const deMotivo = (motivo: MotivoDescarte, nombre: string): Comparacion["caso"] => () => {
  const caso: CasoDeMotivo | undefined = CASOS_DE_MOTIVO.find((c) => c.motivo === motivo && c.nombre.startsWith(nombre));
  if (caso === undefined) throw new Error(`falta el caso de ${motivo}: ${nombre}`);
  return { entrada: caso.armar(), esLoEsperado: soloMotivo(motivo) };
};
const pagoEn = (pago: Date): EntradaUnion => {
  const d = decretoBase({ fechaPago: pago });
  return { esperados: [esperadoDe(d)], decretos: decretos([d]), hoy: HOY };
};

const COMPARACIONES: readonly Comparacion[] = [
  {
    nombre: "vigente: reemplazadoEn", texto: /reemplazadoEn/, ejemplo: "const v = ds.filter((d) => d.reemplazadoEn === null);", mutado: "const v = ds.filter((d) => d);",
    quitar: "DECRETO_NO_VIGENTE", caso: deMotivo("DECRETO_NO_VIGENTE", "decreto inexistente"),
  },
  {
    nombre: "anulado vigente: la lista de anulados", texto: /\banulados\b/, ejemplo: "const a = new Set(decretos.anulados.map((d) => d.id));", mutado: "const a = new Set();",
    quitar: "DECRETO_ANULADO", caso: deMotivo("DECRETO_ANULADO", "decreto anulado vigente"),
  },
  {
    nombre: "búsqueda del decreto por el decretoId del esperado", texto: /\.decretoId\b/, ejemplo: "const d = porId.get(e.decretoId);", mutado: "const d = porId.get(e.clave);",
    quitar: "DECRETO_NO_VIGENTE", caso: deMotivo("DECRETO_NO_VIGENTE", "decreto retirado"),
  },
  {
    nombre: "clave: e.clave contra claveDeEsperado(e)", texto: /claveDeEsperado\s*\(/, ejemplo: "if (e.clave !== claveDeEsperado(e)) return 'CLAVE_DISTINTA';", mutado: "if (e.clave !== e.clave) return 'CLAVE_DISTINTA';",
    quitar: "CLAVE_DISTINTA", caso: deMotivo("CLAVE_DISTINTA", "clave que no es"),
  },
  {
    nombre: "especie: d.instrumentoId === e.instrumentoId", texto: /instrumentoId\s*(?:===|!==)\s*\w+\??\.instrumentoId/, ejemplo: "d.instrumentoId === e.instrumentoId", mutado: "d.instrumentoId === 'x'",
    quitar: "ESPECIE_DISTINTA", caso: deMotivo("ESPECIE_DISTINTA", "decretoId de un decreto AJENO de otra especie"),
  },
  {
    nombre: "tipo: d.tipo === e.tipoDividendo", texto: /\.tipo\s*(?:===|!==)\s*\w+\.tipoDividendo|\.tipoDividendo\s*(?:===|!==)\s*\w+\.tipo\b/, ejemplo: "d.tipo === e.tipoDividendo", mutado: "d.tipo === 'X'",
    quitar: "TIPO_DISTINTO", caso: deMotivo("TIPO_DISTINTO", "tipo: cambia el decreto"),
  },
  {
    nombre: "cuota: d.cuota === e.cuota", texto: /\.cuota\s*(?:===|!==)\s*\w+\.cuota/, ejemplo: "d.cuota === e.cuota", mutado: "d.cuota === 1",
    quitar: "CUOTA_DISTINTA", caso: deMotivo("CUOTA_DISTINTA", "decretoId de un decreto AJENO de la misma especie"),
  },
  {
    nombre: "anuncio: el mismo día de fechaAnuncio", texto: /fechaAnuncio[^;]*fechaAnuncio/, ejemplo: "diaIso(d.fechaAnuncio) === diaIso(e.fechaAnuncio)", mutado: "diaIso(d.fechaAnuncio) === '2028-02-20'",
    quitar: "ANUNCIO_DISTINTO", caso: deMotivo("ANUNCIO_DISTINTO", "anuncio: cambia el decreto"),
  },
  {
    nombre: "versión: d.version === e.decretoVersion", texto: /\.version\s*(?:===|!==)\s*\w+\.decretoVersion|\.decretoVersion\s*(?:===|!==)\s*\w+\.version\b/, ejemplo: "d.version === e.decretoVersion", mutado: "d.version === 1",
    quitar: "VERSION_DISTINTA", caso: deMotivo("VERSION_DISTINTA", "versión: cambia el decreto"),
  },
  {
    nombre: "moneda: d.moneda === e.monedaDecreto", texto: /\.moneda\s*(?:===|!==)\s*\w+\.monedaDecreto|\.monedaDecreto\s*(?:===|!==)\s*\w+\.moneda\b/, ejemplo: "d.moneda === e.monedaDecreto", mutado: "d.moneda === 'COP'",
    quitar: "MONEDA_DISTINTA", caso: deMotivo("MONEDA_DISTINTA", "moneda: cambia el decreto"),
  },
  {
    nombre: "valor: d.valorPorAccion.eq(e.valorPorAccion)", texto: /valorPorAccion\s*\.\s*(?:eq|equals)\s*\(\s*\w+\.valorPorAccion\s*\)/, ejemplo: "d.valorPorAccion.eq(e.valorPorAccion)", mutado: "d.valorPorAccion.eq(D('1'))",
    quitar: "VALOR_DISTINTO", caso: deMotivo("VALOR_DISTINTO", "valor: cambia el esperado"),
  },
  {
    nombre: "fecha ex: el mismo día de fechaEx y fechaDerecho", texto: /fechaEx[^;]*fechaDerecho|fechaDerecho[^;]*fechaEx/, ejemplo: "diaIso(d.fechaEx) === diaIso(e.fechaDerecho)", mutado: "diaIso(d.fechaEx) === diaIso(d.fechaEx)",
    quitar: "FECHAS_DISTINTAS", caso: deMotivo("FECHAS_DISTINTAS", "fecha ex: cambia el decreto"),
  },
  {
    nombre: "fecha de pago: el mismo día de fechaPago", texto: /fechaPago[^;]*fechaPago/, ejemplo: "diaIso(d.fechaPago) === diaIso(e.fechaPago)", mutado: "diaIso(d.fechaPago) === '2028-03-17'",
    quitar: "FECHAS_DISTINTAS", caso: deMotivo("FECHAS_DISTINTAS", "fecha de pago: cambia el esperado"),
  },
  {
    nombre: "monto: multiplicar(d.valorPorAccion, deCantidad(e.cantidad))", texto: /multiplicar\s*\(\s*\w+\.valorPorAccion\s*,\s*deCantidad\s*\(\s*\w+\.cantidad\s*\)\s*\)/,
    ejemplo: "e.bruto.eq(multiplicar(d.valorPorAccion, deCantidad(e.cantidad)))", mutado: "e.bruto.eq(e.bruto)",
    quitar: "MONTO_INCOHERENTE", caso: deMotivo("MONTO_INCOHERENTE", "bruto distinto"),
  },
  {
    nombre: "monto: comparación exacta con .eq (nunca a centavos ni por Number)", texto: /\.bruto\b[^;]*\.eq\s*\(|\.eq\s*\([^;]*\.bruto\b/,
    ejemplo: "e.bruto.eq(esperadoExacto)", mutado: "e.bruto === esperadoExacto",
    quitar: "MONTO_A_CENTAVOS", caso: deMotivo("MONTO_INCOHERENTE", "borde de 6 decimales: bruto con +1"),
  },
  {
    nombre: "estado: solo las filas ESPERADO se evalúan", texto: /===\s*["']ESPERADO["']|["']ESPERADO["']\s*===|!==\s*["']ESPERADO["']/,
    ejemplo: "if (e.estado !== 'ESPERADO') continue;", mutado: "if (e.estado === undefined) continue;",
    quitar: "SOLO_ESPERADO",
    caso: () => ({ entrada: { esperados: [esperadoDe(decretoBase(), { estado: "SIN_DERECHO" }), esperadoDe(decretoBase(), { estado: "CONFIRMADO" })], decretos: decretos(), hoy: HOY }, esLoEsperado: (r) => r.descartados.length === 0 && r.unidos.length === 0 }),
  },
  {
    nombre: "REVISAR se cuenta en porRevisar", texto: /["']REVISAR["']/, ejemplo: "if (e.estado === 'REVISAR') porRevisar += 1;", mutado: "porRevisar += 0;",
    quitar: "CONTAR_REVISAR",
    caso: () => ({ entrada: { esperados: [esperadoDe(decretoBase(), { estado: "REVISAR" }), esperadoDe(decretoBase(), { estado: "REVISAR" })], decretos: decretos(), hoy: HOY }, esLoEsperado: (r) => r.porRevisar === 2 }),
  },
  {
    nombre: "vencido: fechaPago < hoy, estricto", texto: /fechaPago[^;=]*<[^;=]*\bhoy\b|\bhoy\b[^;=]*>[^;=]*fechaPago/,
    ejemplo: "const vencido = diaIso(e.fechaPago) < diaIso(hoy);", mutado: "const vencido = diaIso(e.fechaPago) <= diaIso(hoy);",
    quitar: "VENCIDO_CON_IGUAL",
    caso: () => ({ entrada: pagoEn(dia("2028-03-20")), esLoEsperado: (r) => r.unidos.length === 1 && r.unidos[0]!.vencido === false }),
  },
];

const textoReal = (): string => {
  if (!existsSync(RUTA_UNION)) throw new Error("F4 rojo: src/esperados/union.ts aún no existe (el verde de la unión es de otra fase).");
  return sinComentarios(readFileSync(RUTA_UNION, "utf8"));
};

describe("TEXTO: el código real de union.ts contiene cada comparación", () => {
  it("el archivo existe y exporta MOTIVOS_DESCARTE (as const) y unirConDecreto", () => {
    const t = textoReal();
    expect(t).toMatch(/export\s+const\s+MOTIVOS_DESCARTE\b[^;]*as\s+const/);
    expect(t).toMatch(/export\s+function\s+unirConDecreto\s*\(/);
  });

  it.each(COMPARACIONES.map((c) => [c.nombre, c] as const))("contiene: %s", (_nombre, c) => {
    expect(textoReal()).toMatch(c.texto);
  });

  it("no pasa el monto por Number, parseFloat ni redondeo (la comparación es exacta)", () => {
    expect(textoReal()).not.toMatch(/\bNumber\s*\(|\bparseFloat\s*\(|\bMath\.round\b|\baCentavos\b|\btoDecimalPlaces\b|\btoFixed\s*\(\s*\d/);
  });

  it("no usa Yahoo ni la lectura de dividendos (el candado sin-yahoo lo ve también, aquí queda a la vista)", () => {
    expect(textoReal()).not.toMatch(/yahoo|dividendos\/(?:leer|controles|captura)/i);
  });
});

describe("control positivo de los regex: el ejemplo escrito a mano pasa y la versión sin la comparación no", () => {
  it.each(COMPARACIONES.map((c) => [c.nombre, c] as const))("%s", (_nombre, c) => {
    expect(c.ejemplo).toMatch(c.texto);
    expect(c.mutado).not.toMatch(c.texto);
  });
});

describe("MUTACIÓN: quitar la comparación del modelo rompe el caso de la suite que la ejercita", () => {
  it.each(COMPARACIONES.map((c) => [c.nombre, c] as const))("%s", (_nombre, c) => {
    const { entrada, esLoEsperado } = c.caso();
    const sana = modeloUnion(entrada.esperados, entrada.decretos, entrada.hoy, new Set(), entrada.trmOficial);
    expect(esLoEsperado(sana), "el modelo sin mutar cumple el caso").toBe(true);
    const mutada = modeloUnion(entrada.esperados, entrada.decretos, entrada.hoy, new Set([c.quitar]), entrada.trmOficial);
    expect(esLoEsperado(mutada), "el modelo mutado ya no lo cumple: el caso mata la mutación").toBe(false);
  });

  it("cada motivo quitado del modelo deja de darse en TODOS sus casos de la suite", () => {
    for (const c of CASOS_DE_MOTIVO) {
      const e = c.armar();
      const mutada = modeloUnion(e.esperados, e.decretos, e.hoy, new Set<ReglaQuitable>([c.motivo]), e.trmOficial);
      expect(mutada.descartados, `${c.motivo} · ${c.nombre}`).not.toEqual([c.motivo]);
    }
  });

  it("el bruto exacto de 6 decimales se une, y la mutación «comparar a centavos» une también el que difiere en el último decimal (por eso hay caso de borde)", () => {
    const exacto = entradaBordeExacto();
    expect(modeloUnion(exacto.esperados, exacto.decretos, exacto.hoy).unidos).toHaveLength(1);
    const desviado = CASOS_DE_MOTIVO.find((c) => c.nombre.startsWith("borde de 6 decimales: bruto con +1"))!.armar();
    expect(modeloUnion(desviado.esperados, desviado.decretos, desviado.hoy).descartados).toEqual(["MONTO_INCOHERENTE"]);
    expect(modeloUnion(desviado.esperados, desviado.decretos, desviado.hoy, new Set<ReglaQuitable>(["MONTO_A_CENTAVOS"])).unidos).toHaveLength(1);
  });
});

describe("el código real da el resultado esperado en cada caso de la tabla de mutaciones", () => {
  it.each(COMPARACIONES.map((c) => [c.nombre, c] as const))("%s", async (_nombre, c) => {
    const { entrada, esLoEsperado } = c.caso();
    const real = unirEntrada(await cargarUnion(), entrada);
    expect(esLoEsperado(real)).toBe(true);
  });

  it("el borde del día: pago hoy no vence, pago ayer vence", async () => {
    const m = await cargarUnion();
    const vencido = (e: EntradaUnion): boolean => m.unirConDecreto(e.esperados, e.decretos, e.hoy).unidos[0]!.vencido;
    expect(vencido(pagoEn(dia("2028-03-20")))).toBe(false);
    expect(vencido(pagoEn(dia("2028-03-19")))).toBe(true);
  });
});
