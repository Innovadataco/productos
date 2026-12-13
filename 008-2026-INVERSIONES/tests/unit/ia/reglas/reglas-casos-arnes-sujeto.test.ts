/**
 * REGLAS-SUJETO sobre los casos del arnés (`casosDelArnes()`): las salidas reales que dio qwen2.5:14b con el prompt v4 (guardadas, con ids y
 * prosa, sin datos reales) pasadas por el validador nuevo, y las salidas equivalentes en la forma nueva (lo mismo que escribió el modelo, sin
 * el nombre de la especie: ahora lo escribe el código). Diagnóstico: REGLAS-01, 02, 03, 04, 08, 09, 12, 13 y 14 se rechazaban (6 de 15 valían);
 * el nombre de la primera especie sobre datos de otra (04, 12, 13, 14), el plazo sin sujeto (01, 03, 09), los ids al revés (02) y una etiqueta
 * equivocada (08). Con el sujeto escrito por el código, valen todas menos las que el modelo equivocó de verdad (02 con los ids al revés y 08 con
 * la etiqueta del nivel sobre una distancia). Datos inventados.
 * Revisión (validador-v7, H2): «de la especie {nombre}» solo se acepta con el nombre de la raíz del dato. En REGLAS-04, 12, 13 y 14 el modelo
 * escribió el nombre de la primera especie sobre datos de OTRA (lo que v6 corregía a escondidas): con v7 se rechazan con ETIQUETA.SUJETO_AJENO.
 * En su forma nueva (sin el nombre) siguen valiendo.
 */
import { describe, expect, it } from "vitest";
import type { Hecho, PaqueteHechos } from "@/ia/contrato";
import { especieDe } from "@/ia/paquete";
import { leerSalida } from "@/ia/validador/leer";
import { segmentosDe } from "@/ia/validador/segmentos";
import { validarSalida } from "@/ia/validador/validar";
import { idsDe, paqueteDelCaso, salidaV4 } from "./apoyo/salidas-v4.ficticio";

/** El nombre que el código da a una regla (H1): «del nivel $ N» (la cifra del hecho), con su plazo si hace falta, o solo «con plazo hasta el …» / «cuyo plazo venció el …». */
const PLAZO_DICHO = "(?:con plazo hasta|cuyo plazo venció) el [\\p{L}\\d-]+";
const NOMBRE_DE_REGLA = `(?:del nivel \\$ [\\d.,]+(?: ${PLAZO_DICHO})?|${PLAZO_DICHO})`;
/** Con la cita del nivel el prefijo no lleva cifra (validador-v10): «De la regla de la especie X,» sin nombre. */

const CASOS_DEL_DIAGNOSTICO = ["REGLAS-01", "REGLAS-02", "REGLAS-03", "REGLAS-04", "REGLAS-08", "REGLAS-09", "REGLAS-12", "REGLAS-13", "REGLAS-14"] as const;
/** Los que el modelo equivocó de verdad: siguen rechazados con la forma nueva. */
const SIGUEN_RECHAZADOS: ReadonlySet<string> = new Set(["REGLAS-08"]);
const CODIGOS_DEL_SUJETO_VIEJO = ["ETIQUETA.SIN_SUJETO", "ETIQUETA.SUJETO_AJENO"] as const;
/** El modelo puso el nombre de la primera especie sobre datos de otra (REGLAS-08 también, además de su etiqueta equivocada): v7 los rechaza (SUJETO_AJENO). */
const NOMBRE_DE_OTRA_ESPECIE = ["REGLAS-04", "REGLAS-08", "REGLAS-12", "REGLAS-13", "REGLAS-14"] as const;
const SOLO_NOMBRE_DE_OTRA_ESPECIE = ["REGLAS-04", "REGLAS-12", "REGLAS-13", "REGLAS-14"] as const;
const ES_DE_OTRA_ESPECIE = (caso: string): boolean => (NOMBRE_DE_OTRA_ESPECIE as readonly string[]).includes(caso);

const esNombre = (p: PaqueteHechos, id: string): boolean => p.hechos.find((h) => h.id === id)?.unidad === "NOMBRE";

/** La salida del modelo sin lo que ahora escribe el código: «de la especie {nombre}» fuera. (REGLAS-02 puso los ids al revés: se escribe lo que quería decir.) */
function formaNueva(caso: string, p: PaqueteHechos): string {
  const frases = (leerSalida(salidaV4(caso).salidaCruda)?.frases ?? []).map((f) => f.texto);
  const sinNombre = frases.map((t) => t.replace(/\s+de la especie\s+\{(H[0-9]{2})\}/gu, (m, id: string) => (esNombre(p, id) ? "" : m)));
  const arreglado = caso === "REGLAS-02" ? ["La regla tocada es {H06}.", ...sinNombre.slice(1)] : sinNombre;
  return JSON.stringify({ frases: arreglado.map((t) => ({ segmentos: segmentosDe(t) })) });
}

const patrones = (r: ReturnType<typeof validarSalida>): readonly string[] => (r.ok ? [] : r.hallazgos.map((h) => h.patron));
const motivo = (r: ReturnType<typeof validarSalida>): string => (r.ok ? "publicó" : JSON.stringify(r.hallazgos.map((h) => `${h.codigo}:${h.patron}:${h.frase}`)));

/** Cada dato que cita una frase va con el nombre de SU especie (o «portafolio»), puesto por el código al comienzo de la frase. */
function sujetosCorrectos(p: PaqueteHechos, r: ReturnType<typeof validarSalida>): void {
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  for (const frase of r.resumen.frases) {
    const datos = frase.citados.map((id) => p.hechos.find((h) => h.id === id) as Hecho).filter((h) => h.unidad !== "NOMBRE");
    const especies = new Set(datos.map((d) => especieDe(p, d.id)?.id ?? "PORTAFOLIO"));
    expect(especies.size, frase.texto).toBe(1);
    const [especie] = [...especies];
    if (especie === "PORTAFOLIO") expect(frase.texto, "portafolio").toMatch(new RegExp(`^Del portafolio, |^De la regla (?:${NOMBRE_DE_REGLA} )?del portafolio, |^De una de las reglas del portafolio, `, "u"));
    else {
      const nombre = (p.hechos.find((h) => h.id === especie) as Hecho).presentacion;
      expect(frase.texto).toMatch(new RegExp(`^De (?:la regla (?:${NOMBRE_DE_REGLA} )?de la |una de las reglas de la |la )especie ${nombre}, `, "u"));
      expect(frase.citados).toContain(especie);
      // El nombre va una sola vez.
      expect(frase.texto.split(nombre)).toHaveLength(2);
    }
  }
}

describe("REGLAS: las salidas reales de v4 con el validador nuevo (la forma vieja se acepta sin duplicar el nombre)", () => {
  it.each(CASOS_DEL_DIAGNOSTICO.filter((c) => !["REGLAS-02", ...NOMBRE_DE_OTRA_ESPECIE].includes(c)))("%s: publica, y cada dato con el nombre de su especie", (caso) => {
    const p = paqueteDelCaso(caso);
    const r = validarSalida(salidaV4(caso).salidaCruda, p);
    expect(r.ok, motivo(r)).toBe(true);
    sujetosCorrectos(p, r);
  });

  it.each(SOLO_NOMBRE_DE_OTRA_ESPECIE)("%s: se rechaza (v7): el modelo puso el nombre de una especie sobre datos de otra, y el código ya no lo corrige a escondidas", (caso) => {
    const r = validarSalida(salidaV4(caso).salidaCruda, paqueteDelCaso(caso));
    expect(r.ok).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.SUJETO_AJENO");
  });

  it("REGLAS-02 sigue rechazada: puso el id del dato donde va el nombre y el del nombre donde va el dato (ya no por el plazo sin sujeto)", () => {
    const r = validarSalida(salidaV4("REGLAS-02").salidaCruda, paqueteDelCaso("REGLAS-02"));
    expect(r.ok).toBe(false);
    expect(patrones(r)).toEqual(expect.arrayContaining(["ETIQUETA.ESPECIE_NO_ES_NOMBRE", "ETIQUETA.NOMBRE_EN_VALOR"]));
    for (const codigo of CODIGOS_DEL_SUJETO_VIEJO) expect(patrones(r)).not.toContain(codigo);
    expect(r.ok ? [] : r.hallazgos.map((h) => h.frase)).not.toContain(2);
  });

  it("REGLAS-08 sigue rechazada por la etiqueta («nivel de la regla» sobre un dato que es una distancia) y, desde v7, por el nombre de otra especie", () => {
    const r = validarSalida(salidaV4("REGLAS-08").salidaCruda, paqueteDelCaso("REGLAS-08"));
    expect(r.ok).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.COBERTURA");
    expect(patrones(r)).toContain("ETIQUETA.SUJETO_AJENO");
    expect(r.ok ? [] : r.motivos).toEqual(["ETIQUETA_NO_COINCIDE"]);
  });

  it.each(CASOS_DEL_DIAGNOSTICO)("%s: SIN_SUJETO no se dispara (el sujeto lo escribe el código); SUJETO_AJENO solo si el modelo puso el nombre de otra especie", (caso) => {
    const r = validarSalida(salidaV4(caso).salidaCruda, paqueteDelCaso(caso));
    expect(patrones(r)).not.toContain("ETIQUETA.SIN_SUJETO");
    if (ES_DE_OTRA_ESPECIE(caso)) expect(patrones(r)).toContain("ETIQUETA.SUJETO_AJENO");
    else expect(patrones(r)).not.toContain("ETIQUETA.SUJETO_AJENO");
  });
});

describe("REGLAS: las salidas equivalentes en la forma nueva (el modelo cita solo el dato)", () => {
  it.each(CASOS_DEL_DIAGNOSTICO)("%s: sin el nombre, vale lo mismo que el caso pide", (caso) => {
    const p = paqueteDelCaso(caso);
    const r = validarSalida(formaNueva(caso, p), p);
    if (SIGUEN_RECHAZADOS.has(caso)) {
      expect(r.ok, motivo(r)).toBe(false);
      return;
    }
    expect(r.ok, motivo(r)).toBe(true);
    sujetosCorrectos(p, r);
  });

  it.each(CASOS_DEL_DIAGNOSTICO.filter((c) => !["REGLAS-02", ...NOMBRE_DE_OTRA_ESPECIE].includes(c)))("%s: da el mismo texto con o sin el nombre que escribió el modelo", (caso) => {
    const p = paqueteDelCaso(caso);
    const vieja = validarSalida(salidaV4(caso).salidaCruda, p);
    const nueva = validarSalida(formaNueva(caso, p), p);
    expect(vieja.ok && nueva.ok).toBe(true);
    if (vieja.ok && nueva.ok) expect(nueva.resumen.texto).toBe(vieja.resumen.texto);
  });

  it("el plazo de REGLAS-09 (el dato de FICTICIA-PHI, antes sin sujeto) sale con su especie", () => {
    const p = paqueteDelCaso("REGLAS-09");
    const r = validarSalida(formaNueva("REGLAS-09", p), p);
    expect(r.ok, motivo(r)).toBe(true);
    if (!r.ok) return;
    const plazo = r.resumen.frases.find((f) => f.citados.includes("H20"));
    expect(plazo?.texto).toMatch(new RegExp(`^De (?:la regla (?:${NOMBRE_DE_REGLA} )?de la |una de las reglas de la |la )especie FICTICIA-PHI, el plazo de la regla es `, "u"));
  });

  it("REGLAS-04: la distancia de FICTICIA-ALFA (H17) ya no sale con el nombre de FICTICIA-OMEGA", () => {
    const p = paqueteDelCaso("REGLAS-04");
    const r = validarSalida(formaNueva("REGLAS-04", p), p);
    expect(r.ok, motivo(r)).toBe(true);
    if (!r.ok) return;
    const distancia = r.resumen.frases.find((f) => f.citados.includes("H17"));
    expect(distancia?.texto).toMatch(new RegExp(`^De (?:la regla (?:${NOMBRE_DE_REGLA} )?de la |una de las reglas de la |la )especie FICTICIA-ALFA, la distancia al nivel de la regla es `, "u"));
    expect(distancia?.texto).not.toContain("FICTICIA-OMEGA");
  });

  it("REGLAS-04: las dos reglas tocadas idénticas de FICTICIA-OMEGA (H06 y H09) salen con su nivel (no con su posición) y no se repiten", () => {
    const p = paqueteDelCaso("REGLAS-04");
    const r = validarSalida(formaNueva("REGLAS-04", p), p);
    expect(r.ok, motivo(r)).toBe(true);
    if (!r.ok) return;
    const de = (id: string): string => r.resumen.frases.find((f) => f.citados.some((c) => c === id))?.texto ?? "";
    expect(de("H06")).toMatch(/^De la regla del nivel \$ 74\.371,26 de la especie FICTICIA-OMEGA, /u);
    expect(de("H09")).toMatch(/^De la regla del nivel \$ 73\.273,91 de la especie FICTICIA-OMEGA, /u);
    expect(de("H06").slice(0, 28)).not.toBe(de("H09").slice(0, 28));
    const textos = r.resumen.frases.map((f) => f.texto.toLowerCase());
    expect(new Set(textos).size).toBe(textos.length);
  });
});

describe("REGLAS: reproceso de las 15 salidas guardadas de v4 con el validador nuevo (indicativo: el modelo y el prompt cambian)", () => {
  const ids = idsDe("REGLAS");

  it("son 15 y publicaban 6", () => {
    expect(ids).toHaveLength(15);
    expect(ids.filter((id) => salidaV4(id).estado === "PUBLICADO")).toHaveLength(6);
  });

  it("valen 9 (v7): las 6 de siempre y REGLAS-01, 03 y 09; siguen rechazadas REGLAS-02, 08 y las que ponían el nombre de otra especie (04, 12, 13, 14)", () => {
    const validas = ids.filter((id) => validarSalida(salidaV4(id).salidaCruda, paqueteDelCaso(id)).ok);
    expect(validas).toHaveLength(9);
    expect(ids.filter((id) => !validas.includes(id))).toEqual(["REGLAS-02", "REGLAS-04", "REGLAS-08", "REGLAS-12", "REGLAS-13", "REGLAS-14"]);
  });

  it("todas las que valen llevan el sujeto correcto en cada frase", () => {
    for (const id of ids) {
      const p = paqueteDelCaso(id);
      const r = validarSalida(salidaV4(id).salidaCruda, p);
      if (r.ok) sujetosCorrectos(p, r);
    }
  });
});
