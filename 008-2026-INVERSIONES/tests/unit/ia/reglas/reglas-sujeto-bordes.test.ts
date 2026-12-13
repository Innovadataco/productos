/**
 * Bordes del sujeto que escribe el código en REGLAS (validador-v6): un nombre obligatorio sin dato obligatorio (un paquete que el armador no
 * produce), los límites de la salida con el sujeto puesto, las siglas y los paquetes sin datos. Datos inventados.
 */
import { describe, expect, it } from "vitest";
import { CLAVE_ANCLA_REGLA } from "@/ia/catalogo";
import type { EntradaPaquete, IdHecho, PaqueteHechos } from "@/ia/contrato";
import { construirPaquete } from "@/ia/paquete";
import { presentar } from "@/ia/presentar";
import { resumenSinIa } from "@/ia/validador/plantilla";
import { conSujetoDelCodigo, conSujetoPuesto, sujetoDeDatos } from "@/ia/validador/sujeto-reglas";
import { validarSalida } from "@/ia/validador/validar";
import { AYER_FICTICIO, HOY_FICTICIO, VIGENTE_DESDE_FICTICIO, hecho } from "../apoyo/hechos.ficticio";
import { citasDe, salida } from "../validador/apoyo/salidas.ficticio";

const vigente = { fecha: HOY_FICTICIO, frescura: "HOY" } as const;
const id = (n: number): IdHecho => `H${String(n).padStart(2, "0")}` as IdHecho;

/** `n` especies, cada una con su ancla y una regla tocada obligatoria (y el nivel sin obligación); `sueltos` nombres obligatorios más, sin datos. */
function conEspecies(n: number, sueltos = 0): PaqueteHechos<"REGLAS"> {
  const hechos = Array.from({ length: n }, (_, i) => {
    const base = 4 * i + 1;
    return [
      hecho(id(base), "ESPECIE_NOMBRE", `FICTICIA-${String.fromCharCode(65 + i)}`, `FICTICIA-${String.fromCharCode(65 + i)}`, { obligatorio: true }),
      hecho(id(base + 1), CLAVE_ANCLA_REGLA, VIGENTE_DESDE_FICTICIO, presentar(VIGENTE_DESDE_FICTICIO, "FECHA"), { ...vigente, sujeto: id(base) }),
      hecho(id(base + 2), "REGLA_TOCADA", AYER_FICTICIO, presentar(AYER_FICTICIO, "FECHA"), { ...vigente, sujeto: id(base + 1), direccion: "SUBE", obligatorio: true }),
      hecho(id(base + 3), "REGLA_NIVEL", "2713.9", presentar("2713.9", "PESOS"), { ...vigente, sujeto: id(base + 1) }),
    ];
  }).flat();
  const nombres = Array.from({ length: sueltos }, (_, i) => hecho(id(4 * n + 1 + i), "ESPECIE_NOMBRE", `FICTICIA-${String.fromCharCode(80 + i)}`, `FICTICIA-${String.fromCharCode(80 + i)}`, { obligatorio: true }));
  return construirPaquete({ tipo: "REGLAS", hoy: HOY_FICTICIO, versionesCalculo: { plan: "plan-ficticio-v3" }, avisos: [], hechos: [...hechos, ...nombres] } as unknown as EntradaPaquete<"REGLAS">);
}

const textos = (r: ReturnType<typeof validarSalida>): readonly string[] => (r.ok ? r.resumen.frases.map((f) => f.texto) : []);
const patrones = (r: ReturnType<typeof validarSalida>): readonly string[] => (r.ok ? [] : r.hallazgos.map((h) => h.patron));

describe("un nombre obligatorio sin dato obligatorio (el armador no lo produce)", () => {
  it("la plantilla lo escribe en una frase propia, sin sujeto delante, y publica", () => {
    const p = conEspecies(1, 1);
    const r = resumenSinIa(p);
    expect(r.ok, patrones(r).join(",")).toBe(true);
    expect(textos(r)).toEqual([expect.stringMatching(/^De la especie FICTICIA-A, regla tocada /u), "Nombre de la especie FICTICIA-P."]);
    expect(r.ok && r.resumen.citados).toContain(id(5));
  });

  it("el código lo escribe aunque el modelo hable de otra cosa; el modelo, en cambio, no puede citar un nombre", () => {
    const p = conEspecies(1, 1);
    const bien = validarSalida(salida({ texto: "El nivel de la regla es {H04}.", hechos: ["H04"] }), p);
    expect(bien.ok, patrones(bien).join(",")).toBe(true);
    expect(textos(bien)).toContain("Nombre de la especie FICTICIA-P.");
    const mal = validarSalida(salida({ texto: "El nombre de la especie es {H05}.", hechos: citasDe("{H05}") }), p);
    expect(patrones(mal)).toContain("ETIQUETA.NOMBRE_ESCRITO");
  });

  it("un paquete de solo nombres no tiene plantilla: cierra en fallo", () => {
    const p = construirPaquete({
      tipo: "REGLAS", hoy: HOY_FICTICIO, versionesCalculo: { plan: "plan-ficticio-v3" }, avisos: [],
      hechos: [hecho("H01", "ESPECIE_NOMBRE", "FICTICIA-A", "FICTICIA-A", { obligatorio: true })],
    } as unknown as EntradaPaquete<"REGLAS">);
    expect(resumenSinIa(p).ok).toBe(false);
  });
});

describe("el ancla de la regla", () => {
  it("si el modelo la cita como único dato (el prompt manda no hacerlo), se rechaza (validador-v7: ETIQUETA.ANCLA_COMO_DATO)", () => {
    const p = conEspecies(1);
    const r = validarSalida(salida({ texto: "La regla del plan vigente desde {H02}.", hechos: ["H02"] }), p);
    expect(r.ok).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.ANCLA_COMO_DATO");
  });

  it("si la cita el código (un paquete que la marca obligatoria), no queda sin sujeto", () => {
    const p = conEspecies(1);
    const frase = conSujetoDelCodigo(p, { texto: "La regla del plan vigente desde {H02}.", hechos: ["H02"] }, true);
    expect(frase.sujeto?.prefijo).toBe("De la especie FICTICIA-A, ");
    expect(frase.sujeto?.patrones).toEqual([]);
  });
});

describe("los límites de la salida cuentan el sujeto del código", () => {
  it("siete obligatorios de siete especies no caben en seis frases: la salida pasa del máximo y se rechaza (cierra en fallo)", () => {
    const p = conEspecies(7);
    const r = resumenSinIa(p);
    expect(r.ok).toBe(false);
    expect(patrones(r)).toEqual(["LONGITUD.FRASES"]);
  });

  it("seis especies obligatorias caben, cada una con su sujeto en su frase", () => {
    const p = conEspecies(6);
    const r = resumenSinIa(p);
    expect(r.ok, patrones(r).join(",")).toBe(true);
    expect(textos(r)).toHaveLength(6);
    textos(r).forEach((t, i) => expect(t).toMatch(new RegExp(`^De la especie FICTICIA-${String.fromCharCode(65 + i)}, regla tocada `, "u")));
  });

  it("una frase del modelo que cabe sin el sujeto (hasta doscientos ochenta) y no cabe con él se rechaza: LONGITUD.FRASE", () => {
    const p = conEspecies(1);
    const cuerpo = (veces: number): string => `El nivel de la regla es {H04}${" y el nivel de la regla".repeat(veces)}.`;
    const largo = (veces: number): number => [...cuerpo(veces).replace("{H04}", "$ 2.713,90")].length;
    expect(largo(10)).toBeLessThanOrEqual(280);
    expect(largo(10) + "De la especie FICTICIA-A, ".length).toBeGreaterThan(280);
    expect(patrones(validarSalida(salida({ texto: cuerpo(10), hechos: ["H04"] }), p))).toContain("LONGITUD.FRASE");
    expect(patrones(validarSalida(salida({ texto: cuerpo(8), hechos: ["H04"] }), p))).not.toContain("LONGITUD.FRASE");
  });
});

describe("conSujetoPuesto y sujetoDeDatos", () => {
  const sujeto = { prefijo: "De la especie FICTICIA-A, ", nombre: null, patrones: [], soloNombres: false } as const;

  it("baja la inicial del cuerpo, salvo una sigla; sin sujeto o sin prefijo deja el cuerpo tal cual", () => {
    expect(conSujetoPuesto(sujeto, "La regla tocada es 1.")).toBe("De la especie FICTICIA-A, la regla tocada es 1.");
    expect(conSujetoPuesto(sujeto, "TRM es 1.")).toBe("De la especie FICTICIA-A, TRM es 1.");
    expect(conSujetoPuesto(sujeto, "$ 1 es el nivel.")).toBe("De la especie FICTICIA-A, $ 1 es el nivel.");
    expect(conSujetoPuesto(undefined, "La regla.")).toBe("La regla.");
    expect(conSujetoPuesto({ ...sujeto, prefijo: "" }, "La regla.")).toBe("La regla.");
  });

  it("sin datos no hay sujeto", () => {
    expect(sujetoDeDatos(conEspecies(1), [])).toBeNull();
  });

  it("el prefijo no depende del orden de los datos de una misma regla", () => {
    const p = conEspecies(2);
    const datos = p.hechos.filter((h) => h.clave === "REGLA_TOCADA" || h.clave === "REGLA_NIVEL");
    const delPrimero = datos.filter((h) => h.sujeto === "H02");
    expect(sujetoDeDatos(p, delPrimero)?.prefijo).toBe("De la especie FICTICIA-A, ");
    expect(sujetoDeDatos(p, [...delPrimero].reverse())?.prefijo).toBe("De la especie FICTICIA-A, ");
    expect(sujetoDeDatos(p, [...delPrimero].reverse())?.patrones).toEqual([]);
  });
});
