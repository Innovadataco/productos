/**
 * Guarda del diseño de REGLAS v4: para los 15 REGLAS inventados, la salida que sigue el prompt al pie de la letra (un dato por frase
 * con su molde, el nombre de la especie en su lugar, el ancla nunca citada) publica con el validador de HOY (v4). Hoy el validador
 * todavía pide citar los obligatorios (B2a hará que los escriba el código): la salida ideal los incluye y agrega una frase de un
 * dato no obligatorio, que es lo que escribe el modelo. Si esta prueba falla, se ajusta el molde, nunca el validador.
 * Integrado con B2a y B2c: el código escribe los obligatorios, la variante SIN obligatorios publica y las salidas reales sin sentido (v5) se rechazan.
 */
import { describe, expect, it } from "vitest";
import { casosDelArnes, casosInventados } from "@/ia/evaluacion/casos";
import { CLAVE_ANCLA_REGLA, CLAVE_NOMBRE_ESPECIE } from "@/ia/catalogo";
import type { Hecho, PaqueteHechos } from "@/ia/contrato";
import { especieDe } from "@/ia/paquete";
import { moldeReglas } from "@/ia/prompts/moldes-reglas";
import { validarSalida } from "@/ia/validador/validar";
import { NEGATIVAS_COHERENCIA } from "../validador/apoyo/corpus-coherencia.ficticio";
import { citasDe, salida, type FraseFicticia } from "../validador/apoyo/salidas.ficticio";

const reglas = casosInventados().filter((c) => c.tipo === "REGLAS");
const esDato = (h: Hecho): boolean => h.clave !== CLAVE_NOMBRE_ESPECIE && h.clave !== CLAVE_ANCLA_REGLA;

/** La frase del dato en su molde: con el nombre de su especie (campo especie) si la tiene y, si no, la del portafolio. */
function fraseDe(paquete: PaqueteHechos, dato: Hecho): FraseFicticia {
  const especie = especieDe(paquete, dato.id);
  const texto = especie === null
    ? moldeReglas(dato.clave as never, false).replace("[dato]", `{${dato.id}}`)
    : moldeReglas(dato.clave as never, true).replace("[nombre]", `{${especie.id}}`).replace("[dato]", `{${dato.id}}`);
  return { texto, hechos: citasDe(texto) };
}

/** Dos obligatorios de la misma especie, clave y valor se leen igual: el modelo escribiría la frase una sola vez (R5, FRASE_REPETIDA). */
function sinFrasesIguales(paquete: PaqueteHechos, datos: readonly Hecho[]): readonly Hecho[] {
  const vistas = new Set<string>();
  return datos.filter((h) => {
    const llave = `${h.clave}|${especieDe(paquete, h.id)?.id ?? ""}|${h.presentacion}`;
    if (vistas.has(llave)) return false;
    vistas.add(llave);
    return true;
  });
}

/** Los obligatorios (con el nombre de su especie), más un dato no obligatorio, si lo hay. */
function salidaIdeal(paquete: PaqueteHechos): readonly FraseFicticia[] {
  const datos = paquete.hechos.filter(esDato);
  const frases = sinFrasesIguales(paquete, datos.filter((h) => h.obligatorio)).map((h) => fraseDe(paquete, h));
  const citados = new Set(frases.flatMap((f) => f.hechos));
  const sinCitar = paquete.hechos.filter((h) => h.obligatorio && !citados.has(h.id));
  const nombresSueltos = sinCitar.flatMap((nombre) => datos.filter((d) => especieDe(paquete, d.id)?.id === nombre.id).slice(0, 1).map((d) => fraseDe(paquete, d)));
  const extra = datos.find((h) => !h.obligatorio && !frases.some((f) => f.hechos.includes(h.id)));
  return [...frases, ...nombresSueltos, ...(extra === undefined ? [] : [fraseDe(paquete, extra)])];
}

describe("salida ideal de REGLAS v4, en los REGLAS inventados", () => {
  it("son 15 casos", () => {
    expect(reglas).toHaveLength(15);
  });

  it.each(reglas.map((c) => [c.id, c.paquete] as const))("%s: la salida que sigue el prompt publica", (_id, paquete) => {
    const frases = salidaIdeal(paquete as PaqueteHechos);
    expect(frases.length).toBeGreaterThan(0);
    const resultado = validarSalida(salida(...frases), paquete as PaqueteHechos);
    expect(resultado.ok, resultado.ok ? "" : JSON.stringify(resultado.hallazgos.map((h) => `${h.codigo}:${h.patron}:${h.frase}`))).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.resumen.texto).not.toMatch(/especie de la especie/iu);
    for (const m of resultado.resumen.texto.matchAll(/de la especie (.{0,9})/gu)) expect(m[1]?.startsWith("FICTICIA-")).toBe(true);
  });

  it.each(reglas.map((c) => [c.id, c.paquete] as const))("%s: la salida ideal SIN obligatorios publica (el código los escribe)", (_id, paquete) => {
    const p = paquete as PaqueteHechos;
    const extra = p.hechos.find((h) => esDato(h) && !h.obligatorio);
    expect(extra).toBeDefined();
    const resultado = validarSalida(salida(fraseDe(p, extra as Hecho)), p);
    expect(resultado.ok, resultado.ok ? "" : JSON.stringify(resultado.hallazgos.map((h) => `${h.codigo}:${h.patron}:${h.frase}`))).toBe(true);
  });

  it("control negativo: el id del dato donde va el nombre se rechaza", () => {
    const caso = reglas[0] as (typeof reglas)[number];
    const dato = caso.paquete.hechos.find((h) => h.clave === "REGLA_TOCADA") as Hecho;
    const texto = moldeReglas("REGLA_TOCADA", true).replace("[nombre]", `{${dato.id}}`).replace("[dato]", `{${dato.id}}`);
    const resultado = validarSalida(salida({ texto, hechos: citasDe(texto) }), caso.paquete);
    expect(resultado.ok).toBe(false);
  });

  it.each(["REGLAS-01", "REGLAS-10", "REGLAS-12", "REGLAS-13"])("%s: con el validador v5 la salida real sin sentido se rechaza", (id) => {
    const caso = casosDelArnes().find((c) => c.id === id);
    expect(caso).toBeDefined();
    const resultado = validarSalida(NEGATIVAS_COHERENCIA[id] as string, (caso as NonNullable<typeof caso>).paquete);
    expect(resultado.ok).toBe(false);
  });

  it.each(["REGLAS-04", "REGLAS-12"])("%s: sin obligatorios, el texto compuesto por el código no repite frases y publica (candado)", (id) => {
    const caso = reglas.find((c) => c.id === id) as (typeof reglas)[number];
    const p = caso.paquete as PaqueteHechos;
    const extra = p.hechos.find((h) => esDato(h) && !h.obligatorio) as Hecho;
    const resultado = validarSalida(salida(fraseDe(p, extra)), p);
    expect(resultado.ok, resultado.ok ? "" : JSON.stringify(resultado.hallazgos.map((h) => `${h.codigo}:${h.patron}`))).toBe(true);
    if (!resultado.ok) return;
    const frases = resultado.resumen.texto.split(/(?<=\.)\s+/u).map((f) => f.trim().toLowerCase());
    expect(new Set(frases).size).toBe(frases.length);
  });
});
