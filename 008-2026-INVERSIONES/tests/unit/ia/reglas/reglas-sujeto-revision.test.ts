/**
 * REGLAS-SUJETO, revisión (validador-v7): los hallazgos de code-reviewer y security-reviewer sobre el sujeto que escribe el código.
 * - H2: «de la especie {nombre}» solo se acepta con el nombre de la raíz del dato; otro nombre rechaza (ETIQUETA.SUJETO_AJENO).
 * - H3: el modelo no agrega un segundo sujeto («especie», «portafolio» o «regla» fuera de una etiqueta del catálogo; un inciso inicial).
 * - H4: el texto no empieza por «,» ni «;»; la revisión de caracteres y espacios corre sobre el texto ORIGINAL del modelo.
 * - H5: las regex del sujeto y del cierre de coma son lineales (65.000 espacios en menos de 100 ms).
 * - H6: NBSP, U+2028, U+FEFF, U+3000 y «ſ» dentro de «de la especie» ya no se quitan sin que nadie los vea.
 * - H7: una frase del modelo cuyo único dato es el ancla (REGLA_DEL_PLAN) se rechaza y no cuenta como aporte.
 * H1 (el ordinal de la regla) no se arregla aquí: ver el informe de la revisión. Datos inventados.
 */
import { describe, expect, it } from "vitest";
import { CLAVE_ANCLA_REGLA } from "@/ia/catalogo";
import type { EntradaPaquete, IdHecho, PaqueteHechos } from "@/ia/contrato";
import { construirPaquete } from "@/ia/paquete";
import { presentar } from "@/ia/presentar";
import { VERSION_VALIDADOR } from "@/ia/validador/codigos";
import { leerFrase, leerSalida } from "@/ia/validador/leer";
import { aportaElModelo } from "@/ia/validador/obligatorias";
import { conSujetoDelCodigo } from "@/ia/validador/sujeto-reglas";
import { validarSalida } from "@/ia/validador/validar";
import { AYER_FICTICIO, ESPECIE_ALFA, ESPECIE_BETA, HOY_FICTICIO, VIGENTE_DESDE_FICTICIO, hecho } from "../apoyo/hechos.ficticio";

const vigente = { fecha: HOY_FICTICIO, frescura: "HOY" } as const;
const MAX_MS = 100;

/**
 * H01 ALFA, ancla H02 (tocada H03 obligatoria, nivel H04); H05 BETA, ancla H06 (distancia H07);
 * ancla de portafolio H08 con el plazo H09.
 */
function paquete(): PaqueteHechos<"REGLAS"> {
  const dato = (id: IdHecho, clave: string, valor: string, unidad: Parameters<typeof presentar>[1], extra = {}) =>
    hecho(id, clave as never, valor, presentar(valor, unidad), { ...vigente, ...extra });
  return construirPaquete({
    tipo: "REGLAS", hoy: HOY_FICTICIO, versionesCalculo: { plan: "plan-ficticio-v3" }, avisos: [],
    hechos: [
      hecho("H01", "ESPECIE_NOMBRE", ESPECIE_ALFA, ESPECIE_ALFA, { obligatorio: true }),
      dato("H02", CLAVE_ANCLA_REGLA, VIGENTE_DESDE_FICTICIO, "FECHA", { sujeto: "H01" }),
      dato("H03", "REGLA_TOCADA", AYER_FICTICIO, "FECHA", { sujeto: "H02", direccion: "SUBE", obligatorio: true }),
      dato("H04", "REGLA_NIVEL", "2713.9", "PESOS", { sujeto: "H02" }),
      hecho("H05", "ESPECIE_NOMBRE", ESPECIE_BETA, ESPECIE_BETA),
      dato("H06", CLAVE_ANCLA_REGLA, VIGENTE_DESDE_FICTICIO, "FECHA", { sujeto: "H05" }),
      dato("H07", "REGLA_DISTANCIA", "-2.47", "PORCENTAJE", { sujeto: "H06", direccion: "BAJA", cercania: "CERCA", calidad: "CALCULADO" }),
      dato("H08", CLAVE_ANCLA_REGLA, VIGENTE_DESDE_FICTICIO, "FECHA"),
      dato("H09", "REGLA_PLAZO", "2027-09-23", "FECHA", { sujeto: "H08" }),
    ],
  } as unknown as EntradaPaquete<"REGLAS">);
}

/** La salida cruda de UNA frase con los segmentos dados (texto o ref), tal cual los escribiría el modelo. */
const cruda = (...segmentos: readonly (string | { readonly ref: string })[]): string =>
  JSON.stringify({ frases: [{ segmentos: segmentos.map((s) => (typeof s === "string" ? { texto: s } : s)) }] });
const ref = (id: string): { readonly ref: string } => ({ ref: id });

type Resultado = ReturnType<typeof validarSalida>;
const patrones = (r: Resultado): readonly string[] => (r.ok ? [] : r.hallazgos.map((h) => h.patron));
const motivo = (r: Resultado): string => (r.ok ? "publicó" : JSON.stringify(r.hallazgos.map((h) => `${h.codigo}:${h.patron}`)));
const textos = (r: Resultado): readonly string[] => (r.ok ? r.resumen.frases.map((f) => f.texto) : []);
const validar = (salida: string): Resultado => validarSalida(salida, paquete());

describe("la versión del validador", () => {
  it("sube a validador-v10", () => {
    expect(VERSION_VALIDADOR).toBe("validador-v10");
  });
});

describe("H2 · «de la especie {nombre}» solo con el nombre de la raíz del dato", () => {
  it("control: con el nombre de la raíz del dato se acepta y el nombre sale una sola vez", () => {
    const r = validar(cruda("El nivel de la regla de la especie ", ref("H01"), " es ", ref("H04"), "."));
    expect(r.ok, motivo(r)).toBe(true);
    const frase = textos(r).find((t) => t.includes("nivel"));
    expect(frase?.match(/FICTICIA-ALFA/gu)).toHaveLength(1);
  });

  it("el nombre de OTRA especie rechaza con ETIQUETA.SUJETO_AJENO (hoy se quitaba sin dejar rastro)", () => {
    const r = validar(cruda("El nivel de la regla de la especie ", ref("H05"), " es ", ref("H04"), "."));
    expect(r.ok).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.SUJETO_AJENO");
  });

  it("un dato de portafolio con «de la especie {nombre}» rechaza con ETIQUETA.SUJETO_AJENO", () => {
    const r = validar(cruda("El plazo de la regla de la especie ", ref("H01"), " es ", ref("H09"), "."));
    expect(r.ok).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.SUJETO_AJENO");
  });
});

describe("H3 · el modelo no agrega un segundo sujeto", () => {
  it("«De la regla de la especie, el plazo de la regla es {H09}.» rechaza (hoy publicaba «Del portafolio, de la regla de la especie, …»)", () => {
    const r = validar(cruda("De la regla de la especie, el plazo de la regla es ", ref("H09"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.SUJETO_ESCRITO");
  });

  it.each(["especie", "portafolio", "regla"])("la palabra «%s» fuera de una etiqueta del catálogo rechaza", (palabra) => {
    const r = validar(cruda(`El plazo de la regla es ${palabra} `, ref("H09"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.SUJETO_ESCRITO");
  });

  it("un inciso inicial terminado en coma rechaza", () => {
    const r = validar(cruda("Además, el plazo de la regla es ", ref("H09"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.INCISO_INICIAL");
  });

  it("control: la etiqueta del catálogo con «regla» y «especie» (y la forma v4) sigue publicando", () => {
    const a = validar(cruda("El plazo de la regla es ", ref("H09"), "."));
    expect(a.ok, motivo(a)).toBe(true);
    expect(textos(a).find((t) => t.includes("plazo"))).toMatch(/^Del portafolio, el plazo de la regla es /u);
    const b = validar(cruda("El nivel de la regla de la especie ", ref("H01"), " es ", ref("H04"), "."));
    expect(b.ok, motivo(b)).toBe(true);
  });
});

describe("H4 · el texto del modelo no empieza por «,» ni «;» y los espacios se revisan sobre el original", () => {
  it("«␠De la especie {H01}, el nivel de la regla es {H04}.» rechaza (hoy publicaba «…ALFA, , el nivel…»)", () => {
    const r = validar(cruda(" De la especie ", ref("H01"), ", el nivel de la regla es ", ref("H04"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("FORMATO.ESPACIOS");
    expect(patrones(r)).toContain("FORMATO.INICIO");
  });

  it.each([",", ";"])("un cuerpo que empieza por «%s» rechaza con FORMATO.INICIO", (signo) => {
    const r = validar(cruda(`${signo} el nivel de la regla es `, ref("H04"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("FORMATO.INICIO");
  });

  it("el espacio de más dentro de lo que se quita también se ve (revisión sobre el original)", () => {
    const r = validar(cruda("El nivel de la regla  de la especie ", ref("H01"), " es ", ref("H04"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("FORMATO.ESPACIOS");
  });
});

describe("H5 · regex lineales: 65.000 espacios en menos de 100 ms", () => {
  const ESPACIOS = " ".repeat(65_000);

  it("el sujeto del código (la regex de «de la especie {nombre}») no es cuadrático", () => {
    const frase = { texto: `El nivel${ESPACIOS}x`, hechos: [] as readonly string[] };
    const t0 = performance.now();
    conSujetoDelCodigo(paquete(), frase);
    expect(performance.now() - t0).toBeLessThan(MAX_MS);
  });

  it("el cierre de la coma final de leer.ts no es cuadrático", () => {
    const t0 = performance.now();
    const leida = leerFrase({ segmentos: [{ texto: `${ESPACIOS}x ,` }] });
    expect(performance.now() - t0).toBeLessThan(MAX_MS);
    expect(leida?.texto.endsWith(".")).toBe(true);
  });

  it("leerSalida con esa frase tampoco", () => {
    const t0 = performance.now();
    leerSalida(cruda(`${ESPACIOS}x ,`));
    expect(performance.now() - t0).toBeLessThan(MAX_MS);
  });

  it("la regla de cierre sigue igual en lo corto: espacios antes y después de la coma se quitan, y una coma sola no cierra", () => {
    expect(leerFrase({ segmentos: [{ texto: "El nivel es  ,  " }] })?.texto).toBe("El nivel es.");
    expect(leerFrase({ segmentos: [{ texto: " , " }] })?.texto).toBe(" , ");
    expect(leerFrase({ segmentos: [{ texto: "El nivel de ," }] })?.texto).toBe("El nivel de ,");
  });
});

describe("H6 · caracteres raros dentro de «de la especie» ya no se quitan a escondidas", () => {
  it.each([
    ["NBSP", " "],
    ["U+2028", " "],
    ["U+FEFF", "﻿"],
    ["U+3000", "　"],
  ])("%s entre «de» y «la» rechaza con FORMATO.CARACTER", (_nombre, caracter) => {
    const r = validar(cruda(`El nivel de la regla de${caracter}la especie `, ref("H01"), " es ", ref("H04"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("FORMATO.CARACTER");
  });

  it("NBSP en lugar del espacio que va antes de «de» rechaza con FORMATO.CARACTER", () => {
    const r = validar(cruda("El nivel de la regla de la especie ", ref("H01"), " es ", ref("H04"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("FORMATO.CARACTER");
  });

  it("«ſ» (s larga) en «especie» rechaza con IDIOMA.LETRA", () => {
    const r = validar(cruda("El nivel de la regla de la eſpecie ", ref("H01"), " es ", ref("H04"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("IDIOMA.LETRA");
  });
});

describe("H7 · el ancla no es un dato", () => {
  it("«La regla del plan vigente desde {ancla}.» rechaza con ETIQUETA.ANCLA_COMO_DATO", () => {
    const r = validar(cruda("La regla del plan vigente desde ", ref("H02"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.ANCLA_COMO_DATO");
  });

  it("el ancla de portafolio también", () => {
    const r = validar(cruda("La regla del plan vigente desde ", ref("H08"), "."));
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.ANCLA_COMO_DATO");
  });

  it("el ancla no cuenta como aporte del modelo: una frase con el ancla y un obligatorio no aporta", () => {
    const p = paquete();
    const solo = { frases: [{ texto: "x {H02} {H03}", hechos: ["H02", "H03"] }] };
    expect(aportaElModelo(p, solo)).toBe(false);
    const conDato = { frases: [{ texto: "x {H02} {H04}", hechos: ["H02", "H04"] }] };
    expect(aportaElModelo(p, conDato)).toBe(true);
  });
});
