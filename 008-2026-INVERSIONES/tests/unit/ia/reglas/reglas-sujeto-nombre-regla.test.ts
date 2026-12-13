/**
 * REGLAS-SUJETO H1: la regla se nombra por su propio dato, no por su prioridad en el paquete (validador-v8 a v10).
 * Antes el código decía «De la regla N de la especie X», con N = la posición del ancla en el orden de prioridad del paquete. Ahora la frase la escribe el código con hechos del
 * grupo de la regla (decisión de Fábrica, validador-v10):
 * - si la frase NO cita el REGLA_NIVEL de su regla: «De la regla del nivel $ 2.713,9 de la especie X, …», con el nivel como lo pinta /plan (`precio`);
 * - si la frase SÍ lo cita: «De la regla de la especie X, el nivel de la regla es $ 2.714.» (sin cifra en el prefijo: la cifra citada ya identifica la regla; nunca dos formas de la misma cifra);
 * - si la cifra citada no basta (9,5 y 10 se ven «$ 10»), se agrega el plazo; si ni así, «De una de las reglas de la especie X, …». Estable frente al orden del paquete.
 * La condición (cierre bajo o sobre) NO es un hecho del paquete: no se dice. Solo datos .ficticio.
 */
import { describe, expect, it } from "vitest";
import { CLAVE_ANCLA_REGLA } from "@/ia/catalogo";
import type { EntradaPaquete, IdHecho, PaqueteHechos } from "@/ia/contrato";
import { construirPaquete } from "@/ia/paquete";
import { presentar } from "@/ia/presentar";
import { VERSION_VALIDADOR } from "@/ia/validador/codigos";
import { resumenSinIa } from "@/ia/validador/plantilla";
import { validarSalida } from "@/ia/validador/validar";
import { textoPlazo } from "@/app/_plan/textos";
import { HOY_FICTICIO, VIGENTE_DESDE_FICTICIO, hecho } from "../apoyo/hechos.ficticio";
import { citasDe, salida } from "../validador/apoyo/salidas.ficticio";

const ESPECIE_X = "FICTICIA-X";
const vigente = { fecha: HOY_FICTICIO, frescura: "HOY" } as const;

interface ReglaFicticia {
  readonly nivel?: string;
  readonly plazo?: string;
  /** Si es true, la regla trae además una distancia (un hecho que el modelo puede citar sin ser nivel ni plazo). */
  readonly distancia?: string;
  /** Si es true, el nivel y la distancia son obligatorios (los escribe la plantilla), con la distancia ANTES del nivel en el paquete. */
  readonly obligatorios?: boolean;
}

/** Un paquete de REGLAS con la especie X y sus reglas, en el orden dado (el de prioridad del paquete); `enPortafolio` van sin especie. */
function paqueteDe(deLaEspecie: readonly ReglaFicticia[], enPortafolio: readonly ReglaFicticia[] = []): PaqueteHechos<"REGLAS"> {
  let n = 0;
  const id = (): IdHecho => `H${String(++n).padStart(2, "0")}` as IdHecho;
  const dato = (clave: string, valor: string, unidad: Parameters<typeof presentar>[1], extra = {}) => hecho(id(), clave as never, valor, presentar(valor, unidad), { ...vigente, ...extra });
  const nombre = hecho(id(), "ESPECIE_NOMBRE", ESPECIE_X, ESPECIE_X, { obligatorio: true });
  const regla = (r: ReglaFicticia, especie: IdHecho | null) => {
    const ancla = dato(CLAVE_ANCLA_REGLA, VIGENTE_DESDE_FICTICIO, "FECHA", especie === null ? {} : { sujeto: especie });
    const sujeto = { sujeto: ancla.id };
    const ob = r.obligatorios === true ? { obligatorio: true } : {};
    // Los ids se asignan en el orden en que se crean los hechos: se crean en el orden en que van en el paquete.
    const crear = {
      distancia: () => (r.distancia === undefined ? [] : [dato("REGLA_DISTANCIA", r.distancia, "PORCENTAJE", { ...sujeto, ...ob, direccion: "BAJA", cercania: "CERCA", calidad: "CALCULADO" })]),
      nivel: () => (r.nivel === undefined ? [] : [dato("REGLA_NIVEL", r.nivel, "PESOS", { ...sujeto, ...ob })]),
      plazo: () => (r.plazo === undefined ? [] : [dato("REGLA_PLAZO", r.plazo, "FECHA", sujeto)]),
    };
    const orden = r.obligatorios === true ? (["distancia", "nivel", "plazo"] as const) : (["nivel", "plazo", "distancia"] as const);
    return [ancla, ...orden.flatMap((k) => crear[k]())];
  };
  const hechos = [nombre, ...deLaEspecie.flatMap((r) => regla(r, nombre.id)), ...enPortafolio.flatMap((r) => regla(r, null))];
  return construirPaquete({ tipo: "REGLAS", hoy: HOY_FICTICIO, versionesCalculo: { plan: "plan-ficticio-v3" }, avisos: [], hechos } as unknown as EntradaPaquete<"REGLAS">);
}

/** El id del hecho de la clave de la regla que tiene ese nivel (o plazo, o distancia). */
const idDe = (p: PaqueteHechos, clave: string, valor: string): IdHecho => (p.hechos.find((h) => h.clave === clave && h.valor === valor) as { id: IdHecho }).id;
const pres = (p: PaqueteHechos, id: string): string => (p.hechos.find((h) => h.id === id) as { presentacion: string }).presentacion;
const decir = (p: PaqueteHechos, ...textos: readonly string[]) => validarSalida(salida(...textos.map((texto) => ({ texto, hechos: citasDe(texto) }))), p);
const textos = (r: ReturnType<typeof validarSalida>): readonly string[] => (r.ok ? r.resumen.frases.map((f) => f.texto) : []);
const patrones = (r: ReturnType<typeof validarSalida>): readonly string[] => (r.ok ? [] : r.hallazgos.map((h) => h.patron));
const motivo = (r: ReturnType<typeof validarSalida>): string => (r.ok ? "publicó" : JSON.stringify(r.hallazgos.map((h) => `${h.codigo}:${h.patron}:${h.frase}`)));

/** La frase del modelo sobre el nivel de la regla con ese nivel, ya validada y con su sujeto. */
function fraseDelNivel(p: PaqueteHechos, nivel: string): string {
  const r = decir(p, `El nivel de la regla es {${idDe(p, "REGLA_NIVEL", nivel)}}.`);
  expect(r.ok, motivo(r)).toBe(true);
  return textos(r).at(-1) as string;
}

/** La frase del modelo sobre la distancia de la regla con ese valor (no cita el nivel). */
function fraseDeLaDistancia(p: PaqueteHechos, distancia: string): string {
  const r = decir(p, `La distancia al nivel de la regla es {${idDe(p, "REGLA_DISTANCIA", distancia)}}.`);
  expect(r.ok, motivo(r)).toBe(true);
  return textos(r).at(-1) as string;
}

const FORMAS_DE_PESOS = (t: string): readonly string[] => [...new Set(t.match(/\$ \d{1,3}(?:\.\d{3})*(?:,\d+)?/gu) ?? [])];

describe("H1 · la misma regla se llama igual aunque cambie su prioridad en el paquete", () => {
  it("sin citar el nivel: la regla de nivel 30866 sale igual si va primera o segunda en el orden del paquete", () => {
    const a = { nivel: "30866", distancia: "-2.47" };
    const b = { nivel: "2713.9", distancia: "-1.51" };
    const primero = paqueteDe([a, b]);
    const segundo = paqueteDe([b, a]);
    const esperado = (p: PaqueteHechos) => `De la regla del nivel $ 30.866 de la especie ${ESPECIE_X}, la distancia al nivel de la regla es ${pres(p, idDe(p, "REGLA_DISTANCIA", "-2.47"))}.`;
    expect(fraseDeLaDistancia(primero, "-2.47")).toBe(esperado(primero));
    expect(fraseDeLaDistancia(segundo, "-2.47")).toBe(esperado(segundo));
  });

  it("citando el nivel: el prefijo no lleva cifra y sale igual en cualquier orden", () => {
    const a = { nivel: "30866" };
    const b = { nivel: "2713.9" };
    const primero = paqueteDe([a, b]);
    const segundo = paqueteDe([b, a]);
    const esperado = `De la regla de la especie ${ESPECIE_X}, el nivel de la regla es $ 30.866.`;
    expect(fraseDelNivel(primero, "30866")).toBe(esperado);
    expect(fraseDelNivel(segundo, "30866")).toBe(esperado);
  });

  it("ninguna frase lleva ya «regla N» con número (ni en la plantilla sin IA)", () => {
    const p = paqueteDe([{ nivel: "30866", distancia: "-2.47" }, { nivel: "2713.9" }], [{ plazo: "2027-09-23" }, { plazo: "2027-11-05" }]);
    const r = resumenSinIa(p);
    const todas = [...textos(r), fraseDelNivel(p, "2713.9")];
    expect(todas.length).toBeGreaterThan(1);
    for (const t of todas) expect(t).not.toMatch(/[Rr]egla [0-9]/u);
  });

  it("una especie con una sola regla sigue sin nombre de regla: «De la especie X,»", () => {
    const p = paqueteDe([{ nivel: "30866" }]);
    expect(fraseDelNivel(p, "30866")).toBe(`De la especie ${ESPECIE_X}, el nivel de la regla es ${pres(p, idDe(p, "REGLA_NIVEL", "30866"))}.`);
  });
});

describe("H1 · dos reglas de la especie con distinto nivel", () => {
  it("sin citar el nivel, cada una lleva su nivel como lo pinta /plan (precio): 2713.9 es «$ 2.713,9»", () => {
    const p = paqueteDe([{ nivel: "30866", distancia: "-2.47" }, { nivel: "2713.9", distancia: "-1.51" }]);
    expect(fraseDeLaDistancia(p, "-2.47")).toMatch(new RegExp(`^De la regla del nivel \\$ 30\\.866 de la especie ${ESPECIE_X}, `, "u"));
    expect(fraseDeLaDistancia(p, "-1.51")).toMatch(new RegExp(`^De la regla del nivel \\$ 2\\.713,9 de la especie ${ESPECIE_X}, `, "u"));
  });

  it("citando el nivel, el prefijo no lleva cifra y la frase tiene una sola forma: «$ 2.714»", () => {
    const p = paqueteDe([{ nivel: "30866" }, { nivel: "2713.9" }]);
    const frase = fraseDelNivel(p, "2713.9");
    expect(frase).toBe(`De la regla de la especie ${ESPECIE_X}, el nivel de la regla es $ 2.714.`);
    expect(FORMAS_DE_PESOS(frase)).toEqual(["$ 2.714"]);
  });

  it("el nivel del prefijo es una cifra del código: el cotejo de cifras del modelo no la mira, y el modelo no puede imitarla", () => {
    const p = paqueteDe([{ nivel: "30866", plazo: "2027-09-23" }, { nivel: "2713.9" }]);
    // El modelo cita solo el plazo: el nivel del prefijo no cuenta como cifra suya.
    const r = decir(p, `El plazo de la regla es {${idDe(p, "REGLA_PLAZO", "2027-09-23")}}.`);
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r).at(-1)).toMatch(/^De la regla del nivel \$ 30\.866 de la especie FICTICIA-X, /u);
    // Imitar el prefijo: escribir «regla» (SUJETO_ESCRITO) o la cifra del nivel sin citarla (cotejo) se rechaza.
    const imita = decir(p, `De la regla del nivel $ 30.866, el plazo de la regla es {${idDe(p, "REGLA_PLAZO", "2027-09-23")}}.`);
    expect(imita.ok).toBe(false);
    expect(patrones(imita)).toContain("ETIQUETA.SUJETO_ESCRITO");
    const cifra = decir(p, `El plazo de la regla, con nivel $ 30.866, es {${idDe(p, "REGLA_PLAZO", "2027-09-23")}}.`);
    expect(cifra.ok).toBe(false);
  });
});

describe("H1 · nunca dos formas de la misma cifra en una frase", () => {
  it("un nivel de 3109.17: sin cita sale «$ 3.109,17» (/plan); con cita, el prefijo sin cifra y solo «$ 3.109»", () => {
    const p = paqueteDe([{ nivel: "3109.17", distancia: "-2.47" }, { nivel: "30866" }]);
    const sinCita = fraseDeLaDistancia(p, "-2.47");
    expect(sinCita).toMatch(new RegExp(`^De la regla del nivel \\$ 3\\.109,17 de la especie ${ESPECIE_X}, `, "u"));
    expect(FORMAS_DE_PESOS(sinCita)).toEqual(["$ 3.109,17"]);
    const conCita = fraseDelNivel(p, "3109.17");
    expect(conCita).toBe(`De la regla de la especie ${ESPECIE_X}, el nivel de la regla es $ 3.109.`);
    expect(FORMAS_DE_PESOS(conCita)).toEqual(["$ 3.109"]);
  });

  describe.each([
    ["9,5 antes de 10", [{ nivel: "9.5" }, { nivel: "10" }]],
    ["10 antes de 9,5", [{ nivel: "10" }, { nivel: "9.5" }]],
  ] as const)("niveles 9.5 y 10 (%s)", (_orden, reglas) => {
    it("con la cita del nivel se ven igual («$ 10») y, sin plazo, no se distinguen: «De una de las reglas…»", () => {
      const p = paqueteDe(reglas);
      for (const nivel of ["9.5", "10"]) expect(fraseDelNivel(p, nivel)).toBe(`De una de las reglas de la especie ${ESPECIE_X}, el nivel de la regla es $ 10.`);
    });

    it("con la cita del nivel y con plazos distintos, los distingue el plazo (cada nivel con el suyo, en cualquier orden)", () => {
      const conPlazo = reglas.map((r) => ({ ...r, plazo: r.nivel === "9.5" ? "2027-09-23" : "2027-11-05" }));
      const p = paqueteDe(conPlazo);
      const plazo = (d: string): string => pres(p, idDe(p, "REGLA_PLAZO", d));
      expect(fraseDelNivel(p, "9.5")).toBe(`De la regla con plazo hasta el ${plazo("2027-09-23")} de la especie ${ESPECIE_X}, el nivel de la regla es $ 10.`);
      expect(fraseDelNivel(p, "10")).toBe(`De la regla con plazo hasta el ${plazo("2027-11-05")} de la especie ${ESPECIE_X}, el nivel de la regla es $ 10.`);
    });

    it("sin citar el nivel se distinguen por el texto de /plan: «$ 9,5» y «$ 10»", () => {
      const p = paqueteDe(reglas.map((r) => ({ ...r, distancia: r.nivel === "9.5" ? "-2.47" : "-1.51" })));
      expect(fraseDeLaDistancia(p, "-2.47")).toMatch(new RegExp(`^De la regla del nivel \\$ 9,5 de la especie ${ESPECIE_X}, `, "u"));
      expect(fraseDeLaDistancia(p, "-1.51")).toMatch(new RegExp(`^De la regla del nivel \\$ 10 de la especie ${ESPECIE_X}, `, "u"));
    });
  });

  it("la plantilla sin IA: ninguna frase lleva dos formas de la misma cifra, aunque la distancia (sin cifra del nivel) vaya antes que el nivel", () => {
    const p = paqueteDe([{ nivel: "2713.9", distancia: "-2.47", obligatorios: true }, { nivel: "9.5", distancia: "-1.51", obligatorios: true }]);
    const r = resumenSinIa(p);
    expect(r.ok, motivo(r)).toBe(true);
    const frases = textos(r);
    expect(frases.length).toBeGreaterThanOrEqual(2);
    for (const f of frases) {
      expect(f).not.toMatch(/2\.713,9.*2\.714|2\.714.*2\.713,9/u);
      expect(f).not.toMatch(/9,5.*\$ 10|\$ 10.*9,5/u);
    }
    // La frase trae la distancia y el nivel de la misma regla: cita el nivel, así que el prefijo no lleva cifra.
    expect(frases[0]).toBe(`De la regla de la especie ${ESPECIE_X}, distancia al nivel de la regla ${pres(p, idDe(p, "REGLA_DISTANCIA", "-2.47"))}; nivel de la regla $ 2.714.`);
  });

  it("el plazo se presenta igual en /plan (textoPlazo) y en el hecho: no hay segunda forma", () => {
    const p = paqueteDe([{ nivel: "30866", plazo: "2027-09-23" }, { nivel: "30866", plazo: "2027-11-05" }]);
    const hecho = pres(p, idDe(p, "REGLA_PLAZO", "2027-09-23"));
    expect(textoPlazo("2027-09-23", false)).toBe(`hasta el ${hecho}`);
    expect(textoPlazo("2027-09-23", true)).toBe(`venció el ${hecho}`);
  });
});

describe("H1 · dos reglas con el mismo nivel: se distinguen por el plazo", () => {
  const p = paqueteDe([{ nivel: "30866", plazo: "2027-09-23" }, { nivel: "30866", plazo: "2027-11-05" }]);
  const plazos = ["2027-09-23", "2027-11-05"].map((d) => pres(p, idDe(p, "REGLA_PLAZO", d)));

  it("agrega «con plazo hasta el …» (el texto de /plan) y lo dice", () => {
    const r = decir(p, `El plazo de la regla es {${idDe(p, "REGLA_PLAZO", "2027-09-23")}}.`, `El plazo de la regla es {${idDe(p, "REGLA_PLAZO", "2027-11-05")}}.`);
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r).slice(-2)).toEqual([
      `De la regla del nivel $ 30.866 con plazo hasta el ${plazos[0]} de la especie ${ESPECIE_X}, el plazo de la regla es ${plazos[0]}.`,
      `De la regla del nivel $ 30.866 con plazo hasta el ${plazos[1]} de la especie ${ESPECIE_X}, el plazo de la regla es ${plazos[1]}.`,
    ]);
  });

  it("un plazo vencido se dice como /plan: «venció el …»", () => {
    const v = paqueteDe([{ nivel: "30866", plazo: "2027-03-01" }, { nivel: "30866", plazo: "2027-11-05" }]);
    const f = fraseDelNivel(v, "30866").length > 0 ? decir(v, `El plazo de la regla es {${idDe(v, "REGLA_PLAZO", "2027-03-01")}}.`) : null;
    expect(f && textos(f).at(-1)).toContain(`cuyo plazo venció el ${pres(v, idDe(v, "REGLA_PLAZO", "2027-03-01"))} de la especie`);
  });
});

describe("H1 · una regla de portafolio", () => {
  it("la única regla de portafolio sigue siendo «Del portafolio,»", () => {
    const p = paqueteDe([], [{ plazo: "2027-09-23" }]);
    const r = decir(p, `El plazo de la regla es {${idDe(p, "REGLA_PLAZO", "2027-09-23")}}.`);
    expect(r.ok, motivo(r)).toBe(true);
    expect(textos(r).at(-1)).toBe(`Del portafolio, el plazo de la regla es ${pres(p, idDe(p, "REGLA_PLAZO", "2027-09-23"))}.`);
  });

  it("con varias reglas de portafolio se nombra por su plazo (el hecho que tiene), igual en cualquier orden", () => {
    const a = { plazo: "2027-09-23" };
    const b = { plazo: "2027-11-05" };
    const uno = paqueteDe([], [a, b]);
    const otro = paqueteDe([], [b, a]);
    const de = (p: PaqueteHechos): string => {
      const id = idDe(p, "REGLA_PLAZO", "2027-09-23");
      const r = decir(p, `El plazo de la regla es {${id}}.`);
      expect(r.ok, motivo(r)).toBe(true);
      return textos(r).at(-1) as string;
    };
    const esperado = (p: PaqueteHechos) => `De la regla con plazo hasta el ${pres(p, idDe(p, "REGLA_PLAZO", "2027-09-23"))} del portafolio, el plazo de la regla es ${pres(p, idDe(p, "REGLA_PLAZO", "2027-09-23"))}.`;
    expect(de(uno)).toBe(esperado(uno));
    expect(de(otro)).toBe(esperado(otro));
  });
});

describe("H1 · una regla sin hecho de nivel (ni de plazo) en una especie con varias", () => {
  it("no se inventa el nombre: «De una de las reglas de la especie X,» (la otra, con su nivel, sí se nombra)", () => {
    const p = paqueteDe([{ nivel: "30866" }, { distancia: "-2.47" }]);
    const sinNivel = decir(p, `La distancia al nivel de la regla es {${idDe(p, "REGLA_DISTANCIA", "-2.47")}}.`);
    expect(sinNivel.ok, motivo(sinNivel)).toBe(true);
    expect(textos(sinNivel).at(-1)).toBe(`De una de las reglas de la especie ${ESPECIE_X}, la distancia al nivel de la regla es ${pres(p, idDe(p, "REGLA_DISTANCIA", "-2.47"))}.`);
    expect(fraseDelNivel(p, "30866")).toBe(`De la regla de la especie ${ESPECIE_X}, el nivel de la regla es $ 30.866.`);
  });

  it("dos reglas indistinguibles (mismo nivel y mismo plazo) tampoco se numeran, y una frase con datos de las dos se rechaza como REGLA_MEZCLADA", () => {
    const p = paqueteDe([{ nivel: "30866", plazo: "2027-09-23" }, { nivel: "30866", plazo: "2027-09-23" }]);
    const [n1, n2] = p.hechos.filter((h) => h.clave === "REGLA_NIVEL").map((h) => h.id);
    const una = decir(p, `El nivel de la regla es {${n1}}.`);
    expect(una.ok, motivo(una)).toBe(true);
    expect(textos(una).at(-1)).toBe(`De una de las reglas de la especie ${ESPECIE_X}, el nivel de la regla es ${pres(p, n1 as string)}.`);
    const mezcla = decir(p, `El nivel de la regla es {${n1}} y el de la otra es {${n2}}.`);
    expect(mezcla.ok).toBe(false);
    expect(patrones(mezcla)).toContain("ETIQUETA.REGLA_MEZCLADA");
  });
});

describe("H1 · versión del validador", () => {
  it("sube a validador-v10 y el resumen publicado la lleva", () => {
    expect(VERSION_VALIDADOR).toBe("validador-v10");
    const r = resumenSinIa(paqueteDe([{ nivel: "30866" }, { nivel: "2713.9" }]));
    expect(r.ok && r.resumen.validadorVersion).toBe("validador-v10");
  });
});

describe("revisión de v7 · el modelo no escribe un segundo sujeto con un sinónimo ni con tildes cambiadas (SUJETO_ESCRITO)", () => {
  const p = paqueteDe([], [{ plazo: "2027-09-23" }]);
  const plazo = idDe(p, "REGLA_PLAZO", "2027-09-23");

  it.each([
    ["acción", "El plazo de la acción es"],
    ["acciones", "El plazo de las acciones es"],
    ["accion sin tilde", "El plazo de la accion es"],
    ["ACCIÓN en mayúsculas", "El plazo de la ACCIÓN es"],
    ["plan", "El plazo del plan es"],
    ["planes", "Los planes tienen el plazo"],
    ["espécie con tilde cambiada", "El plazo de la espécie es"],
    ["pórtafolio con tilde cambiada", "El plazo del pórtafolio es"],
  ])("«%s» rechaza", (_nombre, comienzo) => {
    const r = decir(p, `${comienzo} {${plazo}}.`);
    expect(r.ok, motivo(r)).toBe(false);
    expect(patrones(r)).toContain("ETIQUETA.SUJETO_ESCRITO");
  });

  it("control positivo: «acción» dentro de una etiqueta del catálogo («dividendo decretado por acción») y «regla» en «plazo de la regla» siguen publicando", () => {
    const n = (valor: string, clave: string, unidad: Parameters<typeof presentar>[1], extra = {}) => hecho(clave === "ESPECIE_NOMBRE" ? "H01" : "H02", clave as never, valor, presentar(valor, unidad), { ...vigente, ...extra });
    const con = construirPaquete({
      tipo: "REGLAS", hoy: HOY_FICTICIO, versionesCalculo: { plan: "plan-ficticio-v3" }, avisos: [],
      hechos: [n(ESPECIE_X, "ESPECIE_NOMBRE", "NOMBRE", { obligatorio: true }), n("512.5", "DIVIDENDO_POR_ACCION", "PESOS", { sujeto: "H01" })],
    } as unknown as EntradaPaquete<"REGLAS">);
    const r = decir(con, "El dividendo decretado por acción es {H02}.");
    expect(r.ok, motivo(r)).toBe(true);
    const plazoOk = decir(p, `El plazo de la regla es {${plazo}}.`);
    expect(plazoOk.ok, motivo(plazoOk)).toBe(true);
  });
});
