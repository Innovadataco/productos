// Enlaces a las fuentes de /datos-oficiales (frente datos-oficiales-pantalla, C6a): cada fuente del catálogo tiene su
// página oficial en https y en un host de la lista; al pintar se vuelve a validar, y lo que no cumple (http, javascript:,
// otro host, usuario o puerto en la URL) queda como texto, sin enlace.
// La referencia oficial de un decreto (frente datos-oficiales-decretos-pantalla, C6b; INV-SPEC-17 / D-042) es enlace solo si es https a la SFC
// o a la BVC (hosts FIJOS) o a un host del dominio del emisor de SU especie (el mismo o un subdominio, con límite de punto; el dominio sale de la
// base y llega como segundo parámetro, OBLIGATORIO: `null` si la especie no tiene); el radicado de la SFC (sfc:<radicado>) es texto con su número,
// y lo demás, texto tal cual. El CHECK de la base ya NO fija los hosts (solo el formato): lo que ata su forma es espejo-check.test.ts.
import { describe, expect, it } from "vitest";
import { CATALOGO } from "@/datos-oficiales/catalogo";
import { HOSTS_FUENTES, HOSTS_REFERENCIAS, enlaceDeFuente, enlaceSeguro, referenciaOficial } from "@/app/datos-oficiales/fuentes";
import { ACEPTADAS, DOMINIO, DOMINIO_B, RECHAZADAS, SIN_DOMINIO } from "../datos-oficiales/decretos/dominio-emisor.casos";

describe("enlaces de las fuentes", () => {
  it("cada fuente del catálogo tiene su enlace https a un host de la lista", () => {
    for (const s of CATALOGO) {
      const href = enlaceDeFuente(s.fuente);
      expect(href, s.codigo).not.toBeNull();
      const u = new URL(href!);
      expect(u.protocol, s.codigo).toBe("https:");
      expect(HOSTS_FUENTES.has(u.hostname), s.codigo).toBe(true);
    }
  });

  it("los hosts son los de las tres entidades (SFC por datos.gov.co, BanRep y DANE)", () => {
    expect([...HOSTS_FUENTES].sort()).toEqual(["suameca.banrep.gov.co", "www.dane.gov.co", "www.datos.gov.co"]);
  });

  it("una fuente desconocida no tiene enlace", () => {
    expect(enlaceDeFuente("sfc:otra")).toBeNull();
    expect(enlaceDeFuente("")).toBeNull();
  });

  it.each([
    "http://www.dane.gov.co/index.php",
    "javascript:alert(1)",
    "https://www.dane.gov.co.ejemplo.invalid/",
    "https://ejemplo.invalid/www.dane.gov.co",
    "https://alguien@www.dane.gov.co/",
    "https://www.dane.gov.co:8443/",
    "//www.dane.gov.co/",
    "no es una url",
  ])("%s queda sin enlace", (href) => {
    expect(enlaceSeguro(href)).toBeNull();
  });

  it("una página oficial de la lista pasa tal cual", () => {
    expect(enlaceSeguro("https://www.dane.gov.co/index.php")).toBe("https://www.dane.gov.co/index.php");
  });
});

describe("la referencia oficial de un decreto", () => {
  it("los hosts FIJOS son los de la SFC y la BVC, ni uno más (el del emisor no es fijo: sale de la base, por especie)", () => {
    expect([...HOSTS_REFERENCIAS].sort()).toEqual(["www.bvc.com.co", "www.superfinanciera.gov.co"]);
  });

  it.each([
    ["https://www.bvc.com.co/ficticio/c6b-1", "BVC"],
    ["https://www.superfinanciera.gov.co/ficticio/c6b?r=4613#parte", "SFC"],
  ] as const)("%s es enlace, tal cual, con su fuente %s; con o sin dominio del emisor", (ref, fuente) => {
    expect(enlaceSeguro(ref, HOSTS_REFERENCIAS)).toBe(ref);
    for (const dominio of [null, DOMINIO]) expect(referenciaOficial(ref, dominio)).toEqual({ tipo: "ENLACE", href: ref, fuente });
  });

  it.each([
    "http://www.bvc.com.co/ficticio/x",
    "javascript:alert(1)",
    "https://www.bvc.com.co.ejemplo.invalid/x",
    "https://ejemplo.invalid/www.bvc.com.co",
    "https://alguien@www.superfinanciera.gov.co/x",
    "https://www.bvc.com.co:8443/x",
    "https://www.datos.gov.co/x",
    "https://superfinanciera.gov.co/x",
    "//www.bvc.com.co/x",
    "sfc:FICTICIO-4613",
    "",
  ])("%s no es enlace de la SFC ni de la BVC (con o sin dominio del emisor)", (ref) => {
    expect(enlaceSeguro(ref, HOSTS_REFERENCIAS)).toBeNull();
    for (const dominio of [null, DOMINIO]) expect(referenciaOficial(ref, dominio).tipo, `${ref} con ${dominio}`).not.toBe("ENLACE");
  });

  it.each([
    "https://www.bvc.com.co\\@evil.ejemplo.invalid/x",
    "https://www.bvc.com.co/x\ty",
    "https://www.bvc.com.co/x\ny",
    " https://www.bvc.com.co/x",
    "https://WWW.BVC.COM.CO/x",
    "https://www.bvc.com.co:443/x",
    "https://www.bvc.com.co",
    "https://www.bvc.com.co/x y",
    'https://www.bvc.com.co/x"y',
  ])("%j no es enlace: solo pasa la forma canónica, la misma que deja el analizador (revisión security-reviewer, MEDIO)", (ref) => {
    expect(enlaceSeguro(ref, HOSTS_REFERENCIAS)).toBeNull();
    for (const dominio of [null, DOMINIO]) expect(referenciaOficial(ref, dominio).tipo).not.toBe("ENLACE");
  });

  it("las fuentes de las series también: una forma no canónica no es enlace", () => {
    expect(enlaceSeguro("https://www.dane.gov.co\\index.php")).toBeNull();
    expect(enlaceSeguro("https://www.dane.gov.co:443/index.php")).toBeNull();
    expect(enlaceSeguro("https://www.dane.gov.co/index.php")).toBe("https://www.dane.gov.co/index.php");
  });

  it("los hosts de las fuentes de las series no sirven para una referencia, ni al revés", () => {
    expect(enlaceSeguro("https://www.dane.gov.co/index.php", HOSTS_REFERENCIAS)).toBeNull();
    expect(enlaceSeguro("https://www.bvc.com.co/ficticio/x")).toBeNull();
  });

  it("el radicado de la SFC: texto con su número (el patrón de C1)", () => {
    expect(referenciaOficial("sfc:FICTICIO-4613", null)).toEqual({ tipo: "RADICADO", radicado: "FICTICIO-4613" });
    expect(referenciaOficial("sfc:FICTICIO-4613", DOMINIO)).toEqual({ tipo: "RADICADO", radicado: "FICTICIO-4613" });
    expect(referenciaOficial("sfc:", null).tipo).toBe("TEXTO");
    expect(referenciaOficial(`sfc:${"a".repeat(61)}`, DOMINIO).tipo).toBe("TEXTO");
    expect(referenciaOficial("sfc:con espacio", DOMINIO).tipo).toBe("TEXTO");
  });

  it("lo demás, texto tal cual", () => {
    expect(referenciaOficial("http://www.bvc.com.co/x", null)).toEqual({ tipo: "TEXTO", texto: "http://www.bvc.com.co/x" });
  });
});

// INV-SPEC-17 / D-042: la página del emisor de la especie.
describe("la referencia oficial · la página del emisor de la especie", () => {
  it.each(ACEPTADAS.filter((c) => c.con === "EMISOR").map((c) => [c.caso, c.referencia] as const))("es enlace con la fuente EMISOR: %s", (_caso, ref) => {
    expect(referenciaOficial(ref, DOMINIO)).toEqual({ tipo: "ENLACE", href: ref, fuente: "EMISOR" });
  });

  it.each(RECHAZADAS.map((c) => [c.caso, c.referencia] as const))("con el dominio de la especie, NO es enlace: %s", (_caso, ref) => {
    expect(referenciaOficial(ref, DOMINIO).tipo).not.toBe("ENLACE");
  });

  it("lo rechazado sale como texto, la referencia tal cual (para que se vea qué es y se corrija), sin enlace", () => {
    expect(referenciaOficial("https://otro-emisor-ficticio.test/x", DOMINIO)).toEqual({ tipo: "TEXTO", texto: "https://otro-emisor-ficticio.test/x" });
    expect(referenciaOficial("https://usuario@emisor-ficticio.test/x", DOMINIO)).toEqual({ tipo: "TEXTO", texto: "https://usuario@emisor-ficticio.test/x" });
  });

  it.each(SIN_DOMINIO.map((c) => [c.caso, c.referencia, c.con] as const))("la especie SIN dominio guardado (null): %s", (_caso, ref, con) => {
    const r = referenciaOficial(ref, null);
    if (con === null) expect(r.tipo).toBe("TEXTO");
    else expect(r).toEqual(ref.startsWith("sfc:") ? { tipo: "RADICADO", radicado: ref.slice(4) } : { tipo: "ENLACE", href: ref, fuente: con });
  });

  it("cada especie con SU dominio: la referencia de B no es enlace en A, ni la de A en B", () => {
    expect(referenciaOficial("https://otro-emisor-ficticio.test/x", DOMINIO_B)).toMatchObject({ tipo: "ENLACE", fuente: "EMISOR" });
    expect(referenciaOficial("https://otro-emisor-ficticio.test/x", DOMINIO).tipo).toBe("TEXTO");
    expect(referenciaOficial("https://emisor-ficticio.test/x", DOMINIO_B).tipo).toBe("TEXTO");
  });

  it("el segundo parámetro es OBLIGATORIO: sin él no compila (no hay una forma de pintar sin saber la especie)", () => {
    // @ts-expect-error · referenciaOficial exige el dominio (o null): olvidarlo sería pintar con otra regla sin darse cuenta.
    const pintar: (r: string) => unknown = (r) => referenciaOficial(r);
    expect(typeof pintar).toBe("function");
  });

  it("el dominio no se repite en lo que se devuelve cuando la referencia se rechaza: solo la referencia, que es lo que el dueño escribió", () => {
    const r = referenciaOficial("https://ejemplo-ficticio.test/x", DOMINIO);
    expect(JSON.stringify(r)).not.toContain(DOMINIO);
  });
});
