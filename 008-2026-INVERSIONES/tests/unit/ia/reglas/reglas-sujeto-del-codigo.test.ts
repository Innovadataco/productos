/**
 * REGLAS-SUJETO: el CÓDIGO escribe de quién es cada dato; el modelo cita solo el dato. `validarSalida` antepone «De la especie <nombre>,»
 * (el nombre sale del campo especie del dato), «De la regla del nivel $ N de la especie <nombre>,» si la especie tiene varias reglas en el paquete (H1: por su dato, no por su posición),
 * «Del portafolio,» si la regla es de portafolio (H1: la regla se nombra por su nivel o plazo, no por su posición; ver reglas-sujeto-nombre-regla.test.ts). Lo que el modelo escriba del nombre:
 * - «de la especie {nombre}» (la forma de v4) se ACEPTA sin duplicar: el código lo quita y pone el nombre del dato (no el que el modelo
 *   haya puesto);
 * - cualquier otra cita de un nombre se RECHAZA (ETIQUETA.NOMBRE_ESCRITO).
 * Una frase habla de una sola especie y de una sola regla: mezclar datos rechaza (ETIQUETA.ESPECIE_MEZCLADA y ETIQUETA.REGLA_MEZCLADA).
 * SIN_SUJETO y SUJETO_AJENO ya no se disparan en REGLAS (el sujeto lo escribe el código). Datos inventados.
 */
import { describe, expect, it } from "vitest";
import { CLAVE_ANCLA_REGLA } from "@/ia/catalogo";
import type { EntradaPaquete, PaqueteHechos } from "@/ia/contrato";
import { construirPaquete } from "@/ia/paquete";
import { presentar } from "@/ia/presentar";
import { VERSION_VALIDADOR } from "@/ia/validador/codigos";
import { resumenSinIa } from "@/ia/validador/plantilla";
import { validarSalida } from "@/ia/validador/validar";
import { AYER_FICTICIO, ESPECIE_ALFA, ESPECIE_BETA, HOY_FICTICIO, VIGENTE_DESDE_FICTICIO, entradaReglasConAnclas, hecho } from "../apoyo/hechos.ficticio";
import { citasDe, salida } from "../validador/apoyo/salidas.ficticio";

const vigente = { fecha: HOY_FICTICIO, frescura: "HOY" } as const;

/** Dos especies con una regla cada una, dos reglas de portafolio, un plazo de ALFA y el cierre de BETA. Obligatorios: la regla tocada y el nivel de ALFA (y su nombre). */
function dosEspecies(): PaqueteHechos<"REGLAS"> {
  const dato = (id: `H${number}`, clave: Parameters<typeof presentar>[1] extends never ? never : string, valor: string, unidad: Parameters<typeof presentar>[1], extra = {}) =>
    hecho(id as never, clave as never, valor, presentar(valor, unidad), { ...vigente, ...extra });
  return construirPaquete({
    tipo: "REGLAS", hoy: HOY_FICTICIO, versionesCalculo: { plan: "plan-ficticio-v3" }, avisos: [],
    hechos: [
      hecho("H01", "ESPECIE_NOMBRE", ESPECIE_ALFA, ESPECIE_ALFA, { obligatorio: true }),
      dato("H02", CLAVE_ANCLA_REGLA, VIGENTE_DESDE_FICTICIO, "FECHA", { sujeto: "H01" }),
      dato("H03", "REGLA_TOCADA", AYER_FICTICIO, "FECHA", { sujeto: "H02", direccion: "SUBE", obligatorio: true }),
      dato("H04", "REGLA_NIVEL", "2713.9", "PESOS", { sujeto: "H02", obligatorio: true }),
      hecho("H05", "ESPECIE_NOMBRE", ESPECIE_BETA, ESPECIE_BETA),
      dato("H06", CLAVE_ANCLA_REGLA, VIGENTE_DESDE_FICTICIO, "FECHA", { sujeto: "H05" }),
      dato("H07", "REGLA_DISTANCIA", "-2.47", "PORCENTAJE", { sujeto: "H06", direccion: "BAJA", cercania: "CERCA", calidad: "CALCULADO" }),
      dato("H08", CLAVE_ANCLA_REGLA, VIGENTE_DESDE_FICTICIO, "FECHA"),
      dato("H09", "REGLA_PLAZO", "2027-09-23", "FECHA", { sujeto: "H08" }),
      dato("H10", CLAVE_ANCLA_REGLA, VIGENTE_DESDE_FICTICIO, "FECHA"),
      dato("H11", "REGLA_DIAS_AL_PLAZO", "190", "DIAS", { sujeto: "H10", calidad: "CALCULADO" }),
      dato("H12", "REGLA_PLAZO", "2027-09-23", "FECHA", { sujeto: "H02" }),
      dato("H13", "CIERRE_ESPECIE", "4613.27", "PESOS", { sujeto: "H05" }),
    ],
  } as unknown as EntradaPaquete<"REGLAS">);
}

/** BETA con dos reglas (H02 y H05), una regla de portafolio y el próximo dividendo de BETA. Obligatorios: H04 (regla 1) y H07 (regla 2). */
const conAnclas = (): PaqueteHechos<"REGLAS"> => construirPaquete(entradaReglasConAnclas());

const pres = (p: PaqueteHechos, id: string): string => (p.hechos.find((h) => h.id === id) as { presentacion: string }).presentacion;
const decir = (p: PaqueteHechos, ...textos: readonly string[]) => validarSalida(salida(...textos.map((texto) => ({ texto, hechos: citasDe(texto) }))), p);
const textos = (r: ReturnType<typeof validarSalida>): readonly string[] => (r.ok ? r.resumen.frases.map((f) => f.texto) : []);
const patrones = (r: ReturnType<typeof validarSalida>): readonly string[] => (r.ok ? [] : r.hallazgos.map((h) => h.patron));
const motivo = (r: ReturnType<typeof validarSalida>): string => (r.ok ? "publicó" : JSON.stringify(r.hallazgos.map((h) => `${h.codigo}:${h.patron}:${h.frase}`)));

describe("el código antepone el sujeto del dato", () => {
  it("una especie con dos reglas: «De la regla del nivel $ N de la especie X,», y las frases del código con el mismo molde", () => {
    const p = conAnclas();
    const r = decir(p, "El nivel de la regla es {H06}.");
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r)).toEqual([
      `De la regla del nivel $ 2.713,9 de la especie ${ESPECIE_BETA}, distancia al nivel de la regla ${pres(p, "H04")}.`,
      `De la regla del nivel $ 3.109,17 de la especie ${ESPECIE_BETA}, regla tocada ${pres(p, "H07")}.`,
      `De la regla de la especie ${ESPECIE_BETA}, el nivel de la regla es ${pres(p, "H06")}.`,
    ]);
  });

  it("las dos reglas de una especie con la misma etiqueta salen distintas (su nivel las distingue)", () => {
    const p = conAnclas();
    const r = decir(p, "El nivel de la regla es {H03}.", "El nivel de la regla es {H06}.");
    expect(r.ok, motivo(r)).toBe(true);
    const modelo = textos(r).slice(-2);
    expect(modelo).toEqual([
      `De la regla de la especie ${ESPECIE_BETA}, el nivel de la regla es ${pres(p, "H03")}.`,
      `De la regla de la especie ${ESPECIE_BETA}, el nivel de la regla es ${pres(p, "H06")}.`,
    ]);
  });

  it("una regla de portafolio: «Del portafolio,» (sin «de la especie»)", () => {
    const p = conAnclas();
    const r = decir(p, "El plazo de la regla es {H09}.");
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r).at(-1)).toBe(`Del portafolio, el plazo de la regla es ${pres(p, "H09")}.`);
  });

  it("un dato de la especie que no es de una regla: «De la especie X,» aunque la especie tenga varias reglas", () => {
    const p = conAnclas();
    const r = decir(p, "La fecha ex del próximo dividendo es {H11}.");
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r).at(-1)).toBe(`De la especie ${ESPECIE_BETA}, la fecha ex del próximo dividendo es ${pres(p, "H11")}.`);
  });

  it("una especie con una sola regla va sin ordinal, y dos reglas de portafolio se nombran por su plazo, o «una de las reglas» si no lo traen", () => {
    const p = dosEspecies();
    const r = decir(p, "La distancia al nivel de la regla es {H07}.", "El plazo de la regla es {H09}.", "Los días que faltan para el plazo de la regla son {H11}.");
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r).slice(-3)).toEqual([
      `De la especie ${ESPECIE_BETA}, la distancia al nivel de la regla es ${pres(p, "H07")}.`,
      `De la regla con plazo hasta el ${pres(p, "H09")} del portafolio, el plazo de la regla es ${pres(p, "H09")}.`,
      `De una de las reglas del portafolio, los días que faltan para el plazo de la regla son ${pres(p, "H11")}.`,
    ]);
  });

  it("el nombre es el del dato: lo cuenta como citado y los obligatorios que escribe el código llevan su sujeto en una sola frase", () => {
    const p = dosEspecies();
    const r = decir(p, "La distancia al nivel de la regla es {H07}.");
    expect(r.ok, motivo(r)).toBe(true);
    if (!r.ok) return;
    expect(textos(r)[0]).toBe(`De la especie ${ESPECIE_ALFA}, regla tocada ${pres(p, "H03")}; nivel de la regla ${pres(p, "H04")}.`);
    expect(r.resumen.citados).toEqual(expect.arrayContaining(["H01", "H03", "H04", "H05", "H07"]));
  });

  it("SIN_SUJETO no se dispara: un dato de especie sin nombre publica (lo escribe el código)", () => {
    const p = dosEspecies();
    const r = decir(p, "La distancia al nivel de la regla es {H07}.");
    expect(patrones(r)).not.toContain("ETIQUETA.SIN_SUJETO");
    expect(r.ok, motivo(r)).toBe(true);
  });
});

describe("lo que el modelo escribe del nombre", () => {
  it("«de la especie {nombre}» (la forma de v4) se acepta sin duplicar el nombre", () => {
    const p = conAnclas();
    const r = decir(p, "El nivel de la regla de la especie {H01} es {H06}.");
    expect(r.ok, motivo(r)).toBe(true);
    const frase = textos(r).at(-1) as string;
    expect(frase).toBe(`De la regla de la especie ${ESPECIE_BETA}, el nivel de la regla es ${pres(p, "H06")}.`);
    expect(frase.match(/FICTICIA-BETA/gu)).toHaveLength(1);
  });

  it("la etiqueta que ya trae «de la especie» (el cierre) queda sin ella tras quitar la cita del nombre: no se repite", () => {
    const p = dosEspecies();
    const r = decir(p, "El precio de cierre de la especie {H05} es {H13}.");
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r).at(-1)).toBe(`De la especie ${ESPECIE_BETA}, el precio de cierre es ${pres(p, "H13")}.`);
  });

  it("si el nombre que puso el modelo no es el del dato, se rechaza con ETIQUETA.SUJETO_AJENO (validador-v7; en v6 el código lo cambiaba a escondidas)", () => {
    const p = dosEspecies();
    const r = decir(p, "La distancia al nivel de la regla de la especie {H01} es {H07}.");
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.SUJETO_AJENO");
    expect(textos(r)).toEqual([]);
  });

  it.each([
    ["el nombre al comienzo, como la plantilla", "{H01}: la regla tocada es {H03}."],
    ["el nombre en el lugar del dato", "La regla tocada es {H01}."],
    ["el nombre suelto en una frase", "El nombre de la especie es {H01}."],
  ])("%s se rechaza: ETIQUETA.NOMBRE_ESCRITO", (_cual, texto) => {
    const p = dosEspecies();
    const r = decir(p, texto);
    expect(r.ok).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.NOMBRE_ESCRITO");
  });

  it("los ids al revés (el dato donde va el nombre) se rechazan, sin SIN_SUJETO ni SUJETO_AJENO", () => {
    const p = dosEspecies();
    const r = decir(p, "La regla tocada de la especie {H03} es {H01}.");
    expect(r.ok).toBe(false);
    expect(patrones(r)).toEqual(expect.arrayContaining(["ETIQUETA.ESPECIE_NO_ES_NOMBRE", "ETIQUETA.NOMBRE_EN_VALOR", "ETIQUETA.NOMBRE_ESCRITO"]));
    expect(patrones(r)).not.toContain("ETIQUETA.SIN_SUJETO");
    expect(patrones(r)).not.toContain("ETIQUETA.SUJETO_AJENO");
  });
});

describe("una frase, una especie y una regla", () => {
  it("datos de dos reglas de la misma especie en una frase: ETIQUETA.REGLA_MEZCLADA (el nivel de la regla 2 con la distancia de la regla 1)", () => {
    const p = conAnclas();
    const r = decir(p, "El nivel de la regla es {H06} y la distancia al nivel de la regla es {H04}.");
    expect(r.ok).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.REGLA_MEZCLADA");
    expect(patrones(r)).not.toContain("ETIQUETA.ESPECIE_MEZCLADA");
  });

  it("el dato de la regla y el de la especie en una frase, si la especie tiene varias reglas: ETIQUETA.REGLA_MEZCLADA", () => {
    const p = conAnclas();
    const r = decir(p, "La regla tocada es {H07} y la fecha ex del próximo dividendo es {H11}.");
    expect(r.ok).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.REGLA_MEZCLADA");
  });

  it("datos de dos especies en una frase: ETIQUETA.ESPECIE_MEZCLADA", () => {
    const p = dosEspecies();
    const r = decir(p, "La regla tocada es {H03} y la distancia al nivel de la regla es {H07}.");
    expect(r.ok).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.ESPECIE_MEZCLADA");
  });

  it("un dato de especie y uno del portafolio en una frase: ETIQUETA.ESPECIE_MEZCLADA", () => {
    const p = dosEspecies();
    const r = decir(p, "La distancia al nivel de la regla es {H07} y el plazo de la regla es {H09}.");
    expect(r.ok).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.ESPECIE_MEZCLADA");
  });

  it("dos datos de la misma regla en una frase publican con un solo sujeto", () => {
    const p = dosEspecies();
    const r = decir(p, "La regla tocada es {H03} y el plazo de la regla es {H12}.");
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r).at(-1)).toBe(`De la especie ${ESPECIE_ALFA}, la regla tocada es ${pres(p, "H03")} y el plazo de la regla es ${pres(p, "H12")}.`);
  });
});

describe("la plantilla sin IA de REGLAS usa el mismo sujeto", () => {
  it("publica, con el sujeto del código delante y sin «{nombre}: »", () => {
    const p = dosEspecies();
    const r = resumenSinIa(p);
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r)).toEqual([`De la especie ${ESPECIE_ALFA}, regla tocada ${pres(p, "H03")}; nivel de la regla ${pres(p, "H04")}.`]);
  });

  it("con dos reglas obligatorias de una especie, cada una lleva su nivel", () => {
    const p = conAnclas();
    const r = resumenSinIa(p);
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r)).toEqual([
      `De la regla del nivel $ 2.713,9 de la especie ${ESPECIE_BETA}, distancia al nivel de la regla ${pres(p, "H04")}.`,
      `De la regla del nivel $ 3.109,17 de la especie ${ESPECIE_BETA}, regla tocada ${pres(p, "H07")}.`,
    ]);
  });
});

describe("versión del validador", () => {
  it("sube a validador-v10 (cambia la conducta de REGLAS) y el resumen publicado la lleva", () => {
    expect(VERSION_VALIDADOR).toBe("validador-v10");
    const r = resumenSinIa(dosEspecies());
    expect(r.ok && r.resumen.validadorVersion).toBe("validador-v10");
  });
});
