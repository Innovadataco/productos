/**
 * B2a · los obligatorios de REGLAS son la importancia ALTA de `TRAMOS` (más los nombres que esos hechos arrastran):
 * TOCADA, EN_EL_NIVEL y la distancia MUY_CERCA. La distancia CERCA (MEDIA) y SIN_CIERRE_AL_DIA (sin tramo) ya no lo son.
 * Y el código escribe los obligatorios de REGLAS que el modelo no cita (como en el DIARIO). Datos inventados.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { TRAMOS, rangoDe } from "@/analisis/puntos/rangos";
import type { PaqueteHechos } from "@/ia/contrato";
import { casosInventados } from "@/ia/evaluacion/casos";
import { armarReglas, type EntradaArmadoReglas } from "@/ia/hechos";
import { frasesDeLaPlantillaSinIa } from "@/ia/validador/frases-plantilla";
import { salidaDePlantilla } from "@/ia/validador/plantilla";
import { validarSalida } from "@/ia/validador/validar";
import { vistaCiega } from "@/ia/vista-ciega";
import { ALFA, D, dia, entradaReglasFicticia, reglasLeidas } from "./apoyo.ficticio";

type Condicion = "CIERRE_SOBRE" | "CIERRE_BAJO";

/** Una sola regla de ALFA con su nivel y un cierre al día de 100 (distancia = nivel − 100, en por ciento). */
function entradaUnaRegla(condicion: Condicion, nivel: string, cierre: string | null = "100", fechaCierre = "2027-03-16"): EntradaArmadoReglas {
  const base = entradaReglasFicticia();
  const uno = { ...reglasLeidas()[0], condicion, nivel: D(nivel), plazoHasta: null };
  const id = uno.instrumentoId as string;
  return {
    ...base,
    reglas: [uno] as unknown as EntradaArmadoReglas["reglas"],
    proximos: [] as unknown as EntradaArmadoReglas["proximos"],
    cierres: new Map(cierre === null ? [] : [[id, { fecha: dia(fechaCierre), precio: D(cierre), estado: "VERIFICADO" as const }]]),
  };
}

const clavesObligatorias = (p: PaqueteHechos): readonly string[] => p.hechos.filter((h) => h.obligatorio).map((h) => h.clave);
const hecho = (p: PaqueteHechos, clave: string) => p.hechos.find((h) => h.clave === clave);

describe("armarReglas · obligatorio es la importancia ALTA", () => {
  it("TOCADA y EN_EL_NIVEL son obligatorias (ALTA en TRAMOS)", () => {
    expect(TRAMOS.REGLA_TOCADA[0]?.importancia).toBe("ALTA");
    expect(TRAMOS.REGLA_EN_EL_NIVEL[0]?.importancia).toBe("ALTA");
    expect(hecho(armarReglas(entradaUnaRegla("CIERRE_SOBRE", "99")), "REGLA_TOCADA")?.obligatorio).toBe(true);
    expect(hecho(armarReglas(entradaUnaRegla("CIERRE_SOBRE", "100")), "REGLA_EN_EL_NIVEL")?.obligatorio).toBe(true);
  });

  it("la distancia MUY_CERCA (bajo 1 %) es obligatoria; CERCA (de 1 % a bajo 3 %) y LEJOS, no", () => {
    expect(rangoDe("REGLA_DISTANCIA", 0.99)?.rango).toBe("MUY_CERCA");
    expect(hecho(armarReglas(entradaUnaRegla("CIERRE_SOBRE", "100.99")), "REGLA_DISTANCIA")).toMatchObject({ valor: "0.99", obligatorio: true });
    expect(hecho(armarReglas(entradaUnaRegla("CIERRE_BAJO", "99.01")), "REGLA_DISTANCIA")).toMatchObject({ valor: "-0.99", obligatorio: true });
    expect(hecho(armarReglas(entradaUnaRegla("CIERRE_SOBRE", "101")), "REGLA_DISTANCIA")).toMatchObject({ valor: "1", obligatorio: false });
    expect(hecho(armarReglas(entradaUnaRegla("CIERRE_SOBRE", "102.52")), "REGLA_DISTANCIA")).toMatchObject({ cercania: "CERCA", obligatorio: false });
    expect(hecho(armarReglas(entradaUnaRegla("CIERRE_SOBRE", "103")), "REGLA_DISTANCIA")).toMatchObject({ cercania: "LEJOS", obligatorio: false });
  });

  it("el borde del umbral MUY_CERCA: 0,99 sí, 1,00 no (la unidad de la distancia del armador es el por ciento de TRAMOS)", () => {
    const valor = (nivel: string): number => Number(hecho(armarReglas(entradaUnaRegla("CIERRE_SOBRE", nivel)), "REGLA_DISTANCIA")?.valor);
    expect(rangoDe("REGLA_DISTANCIA", valor("100.99"))?.importancia).toBe("ALTA");
    expect(rangoDe("REGLA_DISTANCIA", valor("101"))?.importancia).toBe("MEDIA");
  });

  it("SIN_CIERRE_AL_DIA ya no es obligatoria (no tiene tramo)", () => {
    const p = armarReglas(entradaUnaRegla("CIERRE_SOBRE", "100", "100", "2027-03-09"));
    expect(hecho(p, "REGLA_SIN_CIERRE_AL_DIA")).toBeDefined();
    expect(clavesObligatorias(p)).toEqual([]);
  });

  it("una regla CERCA sola no deja ningún obligatorio, y la versión de los armadores es la v3", () => {
    const p = armarReglas(entradaUnaRegla("CIERRE_SOBRE", "102.52"));
    expect(clavesObligatorias(p)).toEqual([]);
    expect(p.versionesCalculo).toEqual({ hechos: "armadores-v3" });
  });
});

describe("candado · en todo paquete REGLAS, obligatorio ⇔ ALTA más los nombres arrastrados", () => {
  const reglas = casosInventados().filter((c) => c.tipo === "REGLAS").map((c) => c.paquete);

  it("hay quince casos inventados de REGLAS", () => {
    expect(reglas).toHaveLength(15);
  });

  it.each(reglas.map((p, i) => [i + 1, p] as const))("REGLAS-%i: solo son obligatorios los de importancia ALTA y los nombres que esos alcanzan", (_i, p) => {
    const porId = new Map(p.hechos.map((h) => [h.id, h]));
    const alta = (h: PaqueteHechos["hechos"][number]): boolean =>
      h.clave === "REGLA_TOCADA" || h.clave === "REGLA_EN_EL_NIVEL" || (h.clave === "REGLA_DISTANCIA" && rangoDe("REGLA_DISTANCIA", Number(h.valor))?.importancia === "ALTA");
    const raiz = (h: PaqueteHechos["hechos"][number]): string | null => {
      for (let a = h; ;) {
        if (a.sujeto === undefined) return a.clave === "ESPECIE_NOMBRE" ? a.id : null;
        const s = porId.get(a.sujeto);
        if (s === undefined) return null;
        a = s;
      }
    };
    const arrastrados = new Set(p.hechos.filter(alta).map(raiz).filter((x): x is string => x !== null));
    // Con el tope de seis obligatorios (aviso OBLIGATORIOS_RECORTADOS) algunos ALTA quedan sin obligación: nunca al revés.
    const recortado = p.avisos.includes("OBLIGATORIOS_RECORTADOS");
    if (!recortado) {
      for (const h of p.hechos) expect(h.obligatorio, `${h.id} ${h.clave}`).toBe(h.clave === "ESPECIE_NOMBRE" ? arrastrados.has(h.id) : alta(h));
      return;
    }
    expect(p.hechos.filter((h) => h.obligatorio).length).toBeLessThanOrEqual(6);
    for (const h of p.hechos.filter((x) => x.obligatorio && x.clave !== "ESPECIE_NOMBRE")) expect(alta(h), `${h.id} ${h.clave}`).toBe(true);
    for (const h of p.hechos.filter((x) => x.obligatorio && x.clave === "ESPECIE_NOMBRE")) expect(arrastrados.has(h.id), h.id).toBe(true);
  });
});

describe("el código escribe los obligatorios de REGLAS que el modelo no cita", () => {
  /** Dos reglas de ALFA tocadas y una sola frase del modelo que cita otro dato (el cierre). */
  it("un obligatorio sin citar ya no rechaza: lo escribe el código y la salida se publica", () => {
    const entrada = entradaReglasFicticia();
    const p = armarReglas(entrada);
    const obligatorio = p.hechos.find((h) => h.obligatorio && h.clave === "REGLA_TOCADA");
    const otro = p.hechos.find((h) => !h.obligatorio && h.clave === "CIERRE_ESPECIE" && h.sujeto === "H21");
    expect(obligatorio).toBeDefined();
    expect(otro).toBeDefined();
    // REGLAS-SUJETO (validador-v6): el modelo cita solo el dato; el nombre de la especie lo antepone el código.
    const cruda = JSON.stringify({ frases: [{ segmentos: [{ texto: "El precio de cierre es " }, { ref: otro?.id }, { texto: "." }] }] });
    const r = validarSalida(cruda, p);
    expect(r.ok, r.ok ? "" : r.hallazgos.map((h) => h.patron).join(",")).toBe(true);
    if (r.ok) {
      expect(r.resumen.citados).toContain(obligatorio?.id);
      expect(r.resumen.frases.at(-1)?.texto).toMatch(/^De la (?:regla [0-9]+ de la )?especie FICTICIA-[A-Z]+, el precio de cierre es /u);
    }
  });

  it("la salida del modelo que solo cita obligatorios se rechaza: no aporta nada", () => {
    const p = armarReglas(entradaReglasFicticia());
    const r = validarSalida(salidaDePlantilla(p), p);
    expect(r.ok).toBe(true); // es la plantilla sin IA: exenta
    const obligatorio = p.hechos.find((h) => h.obligatorio && h.clave === "REGLA_TOCADA");
    const cruda = JSON.stringify({ frases: [{ segmentos: [{ texto: "La regla tocada es " }, { ref: obligatorio?.id }, { texto: "." }] }] });
    const s = validarSalida(cruda, p);
    expect(s.ok ? [] : s.hallazgos.map((h) => h.patron)).toContain("LONGITUD.SIN_APORTE_DEL_MODELO");
  });
});

describe("la plantilla sin IA de REGLAS sin obligatorios cita un hecho de regla", () => {
  it("una sola regla CERCA: la plantilla cita un hecho de la regla y no el cierre de la especie", () => {
    const p = armarReglas(entradaUnaRegla("CIERRE_SOBRE", "102.52"));
    expect(clavesObligatorias(p)).toEqual([]);
    const citas = new Set(frasesDeLaPlantillaSinIa(p).flatMap((t) => [...t.matchAll(/\{(H[0-9]{2})\}/gu)].map((m) => m[1])));
    const claves = [...citas].map((id) => p.hechos.find((h) => h.id === id)?.clave);
    expect(claves).toContain("REGLA_DISTANCIA");
    expect(claves).not.toContain("CIERRE_ESPECIE");
  });
});

describe("DIARIO y ESCENARIOS no cambian", () => {
  it("la vista ciega de los 17 DIARIO y los 10 ESCENARIOS inventados queda igual byte a byte", () => {
    const casos = casosInventados().filter((c) => c.tipo === "DIARIO" || c.tipo === "ESCENARIOS");
    expect(casos).toHaveLength(27);
    const huella = createHash("sha256").update(JSON.stringify(casos.map((c) => vistaCiega(c.paquete)))).digest("hex");
    expect(huella).toBe("93f7dd0df5d9d396d65f071820508d3e8cf88ef1819610fc980f187bd0e75fb4");
  });
});
