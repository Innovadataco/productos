// Candado: las validaciones de src/datos-oficiales/decretos/filas.ts son espejo exacto de las reglas de
// dividendo_decretado (migración 20261122030100_datos_oficiales y schema.prisma). Si la base rechazara algo que el
// lector deja pasar, el rechazo llegaría a mitad de la transacción, después de retirar la versión anterior (se
// desharía, pero el dueño vería un error de la base en vez de la línea y el código). Si una de las dos cambia, esta
// prueba obliga a cambiar la otra.
// INV-SPEC-17 / D-042: la referencia oficial pasa a un CHECK de FORMATO (https genérico con tope de 500, o sfc:<radicado>), superconjunto del de C1; el
// dominio del emisor de la especie se compara en el camino de escritura (planificarTodos), NO en la base (riesgo residual declarado: sin disparador).
// Por eso el CHECK se lee de la ÚLTIMA migración que lo define, y una nueva (la de F3) lo cambia sin tocar la de C1.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CUOTA_MAX, CUOTA_MIN, ESCALA_VALOR, MAX_NOTA, MAX_REFERENCIA, REFERENCIAS_OFICIALES } from "@/datos-oficiales/decretos/filas";
import { hostDeReferencia, RUTA_SEGURA } from "@/datos-oficiales/decretos/dominio-emisor";
import { MONEDAS_DECRETO } from "@/datos-oficiales/decretos/moneda";
import { DOMINIOS_BUENOS, HOSTS_MALOS } from "./dominio-emisor.casos";

const RAIZ = path.join(__dirname, "..", "..", "..", "..");
const SQL = readFileSync(path.join(RAIZ, "prisma", "migrations", "20261122030100_datos_oficiales", "migration.sql"), "utf8");
const ESQUEMA = readFileSync(path.join(RAIZ, "prisma", "schema.prisma"), "utf8");

/** Los mismos patrones del CHECK nuevo, carácter por carácter (D-042): el https genérico de formato, y el radicado de la SFC. */
const HTTPS_GENERICO = String.raw`^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}/[A-Za-z0-9._~/?=&%#:+-]+$`;
const RADICADO_SFC = String.raw`^sfc:[A-Za-z0-9._-]{1,60}$`;

const MIGRACIONES = readdirSync(path.join(RAIZ, "prisma", "migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlDe = (migracion: string): string => readFileSync(path.join(RAIZ, "prisma", "migrations", migracion, "migration.sql"), "utf8");

/** La ÚLTIMA migración que agrega esa restricción, y su texto hasta el punto y coma (null si ninguna la agrega). */
function restriccionVigente(nombre: string): { readonly migracion: string; readonly texto: string } | null {
  const ancla = `ADD CONSTRAINT "${nombre}"`;
  const ultima = MIGRACIONES.filter((m) => sqlDe(m).includes(ancla)).pop();
  if (ultima === undefined) return null;
  const sql = sqlDe(ultima);
  const inicio = sql.lastIndexOf(ancla);
  return { migracion: ultima, texto: sql.slice(inicio, sql.indexOf(";", inicio)) };
}

/** El texto de una restricción ADD CONSTRAINT "<nombre>" hasta su punto y coma. */
function restriccion(nombre: string): string {
  const inicio = SQL.indexOf(`ADD CONSTRAINT "${nombre}"`);
  expect(inicio, nombre).toBeGreaterThan(-1);
  return SQL.slice(inicio, SQL.indexOf(";", inicio));
}

describe("decretos · el lector es espejo de las reglas de la base", () => {
  it("la referencia oficial: los dos patrones de FORMATO de la ÚLTIMA migración que define el CHECK, carácter por carácter, y el mismo tope de 500", () => {
    const vigente = restriccionVigente("dividendo_decretado_referencia_chk");
    expect(vigente, "ninguna migración define dividendo_decretado_referencia_chk").not.toBeNull();
    // La de C1 trae tres patrones (SFC, BVC y radicado): la que lo cambia es POSTERIOR y la deja en dos.
    expect(vigente!.migracion > "20261122030100_datos_oficiales", `la última definición es la de C1 (${vigente!.migracion}): falta la migración de F3`).toBe(true);
    const patrones = [...vigente!.texto.matchAll(/~ '([^']+)'/g)].map((m) => m[1]);
    expect(patrones).toEqual([HTTPS_GENERICO, RADICADO_SFC]);
    expect([...REFERENCIAS_OFICIALES]).toEqual([HTTPS_GENERICO, RADICADO_SFC]);
    expect(vigente!.texto).toContain(`char_length("referenciaOficial") <= ${MAX_REFERENCIA}`);
    expect(MAX_REFERENCIA).toBe(500);
  });

  it("el CHECK nuevo es un SUPERCONJUNTO del de C1: todo lo que aquel dejaba entrar sigue entrando (nada guardado queda fuera)", () => {
    const viejo = restriccion("dividendo_decretado_referencia_chk");
    const patronesViejos = [...viejo.matchAll(/~ '([^']+)'/g)].map((m) => new RegExp(m[1]!));
    expect(patronesViejos).toHaveLength(3);
    const nuevos = [new RegExp(HTTPS_GENERICO), new RegExp(RADICADO_SFC)];
    const ejemplos = [
      "https://www.superfinanciera.gov.co/SIMEV2/informacionrelevantegeneral?id=4613&t=A", "https://www.bvc.com.co/emisores/ficticio#cuotas", "sfc:2027-1237-01",
      `sfc:${"7".repeat(60)}`, `https://www.bvc.com.co/${"a".repeat(477)}`,
    ];
    for (const e of ejemplos) {
      expect(patronesViejos.some((p) => p.test(e)), `control: ${e} era válido en C1`).toBe(true);
      expect(nuevos.some((p) => p.test(e)), e).toBe(true);
    }
  });

  it("el CHECK nuevo es solo de FORMATO: https genérico con punto en el host y ruta no vacía; ni usuario, ni puerto, ni IP, ni mayúsculas, ni punto final, ni http", () => {
    const https = new RegExp(HTTPS_GENERICO);
    for (const buena of ["https://emisor-ficticio.test/x", "https://ir.emisor-ficticio.test/ir/a.pdf?x=1&y=2#z", "https://www.bvc.com.co/ficticio"]) expect(https.test(buena), buena).toBe(true);
    for (const mala of [
      "https://usuario@emisor-ficticio.test/x", "https://emisor-ficticio.test:8443/x", "https://emisor-ficticio.test:443/x", "https://emisor-ficticio.test\\@otro.test/x",
      "https://EMISOR-FICTICIO.TEST/x", "https://emisor-ficticio.test./x", "https://192.0.2.10/x", "https://[2001:db8::1]/x", "http://emisor-ficticio.test/x",
      "https://emisor-ficticio.test", "https://emisor-ficticio.test/", "https://emisor-ficticio.test/x y", "https://emisor-ficticio.test/x\ty", "https://localhost/x",
    ]) expect(https.test(mala), JSON.stringify(mala)).toBe(false);
  });

  it("la ruta segura de la app (dominio-emisor.ts) es EXACTAMENTE el conjunto de caracteres de ruta del CHECK, sin «@» ni uno más ni uno menos", () => {
    const vigente = restriccionVigente("dividendo_decretado_referencia_chk");
    const clase = /(\[[^\]]+\])\+\$$/.exec([...vigente!.texto.matchAll(/~ '([^']+)'/g)][0]![1]!)?.[1];
    expect(clase, "el patrón https del CHECK no termina en una clase de caracteres de ruta").toBeDefined();
    const delCheck = new RegExp(`^${clase}$`);
    expect(delCheck.test("@")).toBe(false);
    expect(RUTA_SEGURA.test("@")).toBe(false);
    for (let c = 0; c < 0x250; c += 1) {
      const ch = String.fromCodePoint(c);
      expect(RUTA_SEGURA.test(ch), `U+${c.toString(16)} ${JSON.stringify(ch)}`).toBe(delCheck.test(ch));
    }
  });

  it("la ruta: lo que `hostDeReferencia` (la app) deja pasar es EXACTAMENTE lo que el CHECK y `filas.ts` aceptan, con «?» y «#» vacíos incluidos (ni «/» solo ni sin barra)", () => {
    const delCheck = new RegExp(HTTPS_GENERICO);
    const filas = REFERENCIAS_OFICIALES.map((r) => new RegExp(r));
    const sufijos = ["", "/", "/?", "/#", "/?#", "/?id=1", "/#parte", "/x", "/x?", "/x#", "/?#x", "/??", "/##", "/@", "/?@x", "/x y"];
    for (const host of ["emisor-ficticio.test", "www.superfinanciera.gov.co", "www.bvc.com.co"]) {
      for (const sufijo of sufijos) {
        const referencia = `https://${host}${sufijo}`;
        const veredictoCheck = delCheck.test(referencia);
        expect(filas.some((r) => r.test(referencia)), `filas.ts ${referencia}`).toBe(veredictoCheck);
        expect(hostDeReferencia(referencia) !== null, `la app ${referencia}`).toBe(veredictoCheck);
      }
    }
  });

  it("las etiquetas del host de la app (ETIQUETA, ULTIMA_ETIQUETA y el tope de 253) y el CHECK: cada host malo lo rechaza el CHECK, salvo el que es solo de la app (254)", () => {
    const delCheck = new RegExp(HTTPS_GENERICO);
    for (const c of HOSTS_MALOS) {
      expect(hostDeReferencia(c.referencia), c.caso).toBeNull();
      expect(delCheck.test(c.referencia), `el CHECK ${c.caso}`).toBe(!c.checkLoRechaza);
    }
    expect(HOSTS_MALOS.filter((c) => !c.checkLoRechaza).map((c) => c.caso)).toEqual(["un host de 254 caracteres (app más estricta: el CHECK lo acepta)"]);
    // Los buenos: la app y el CHECK dicen lo mismo (etiquetas de 63, 253 en total, guion en medio).
    const host253 = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(56)}.test`;
    for (const host of [host253, `${"a".repeat(63)}.emisor-ficticio.test`, "a-b.emisor-ficticio.test", "a.b.emisor-ficticio.test", "emisor-ficticio.ab"]) {
      const referencia = `https://${host}/a`;
      expect(delCheck.test(referencia), `el CHECK ${host.length}`).toBe(true);
      expect(hostDeReferencia(referencia), `la app ${host.length}`).toBe(host);
    }
  });

  it("la cuota, la nota y la escala del valor por acción", () => {
    expect(restriccion("dividendo_decretado_cuota_chk")).toContain(`"cuota" BETWEEN ${CUOTA_MIN} AND ${CUOTA_MAX}`);
    expect(restriccion("dividendo_decretado_nota_chk")).toContain(`char_length("nota") <= ${MAX_NOTA}`);
    expect(ESQUEMA).toMatch(new RegExp(`valorPorAccion\\s+Decimal\\s+@db\\.Decimal\\(20, ${ESCALA_VALOR}\\)`));
  });

  it("las fechas (anuncio ≤ ex ≤ pago) y el valor positivo siguen siendo las reglas de la base", () => {
    expect(restriccion("dividendo_decretado_fechas_chk")).toContain(`"fechaAnuncio" <= "fechaEx" AND "fechaEx" <= "fechaPago"`);
    expect(restriccion("dividendo_decretado_valor_chk")).toContain(`"valorPorAccion" > 0`);
    expect(restriccion("dividendo_decretado_anulada_chk")).toContain(`"version" >= 2 AND "nota" IS NOT NULL`);
  });
});

describe("decretos · la moneda (DIV-USD): el lector es espejo del enum de la base", () => {
  const enumDelEsquema = (): string[] => {
    const m = /enum Moneda \{([^}]*)\}/.exec(ESQUEMA);
    return m ? m[1]!.split(/\s+/).filter((x) => x !== "") : [];
  };
  const migraciones = readdirSync(path.join(RAIZ, "prisma", "migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const sqlDe = (nombre: string) => readFileSync(path.join(RAIZ, "prisma", "migrations", nombre, "migration.sql"), "utf8").replace(/--.*$/gm, "");

  it("las monedas que admite el lector son EXACTAMENTE las del enum Moneda del esquema", () => {
    expect(enumDelEsquema()).toEqual([...MONEDAS_DECRETO]);
  });

  it("una migración agrega USD al enum Moneda, SOLA (un valor nuevo de un enum no se usa en la transacción en que nace)", () => {
    const con = migraciones.filter((m) => /ALTER\s+TYPE\s+"Moneda"\s+ADD\s+VALUE\s+'USD'/i.test(sqlDe(m)));
    expect(con).toHaveLength(1);
    const sentencias = sqlDe(con[0]!).split(";").map((x) => x.trim()).filter((x) => x !== "");
    expect(sentencias).toHaveLength(1);
  });

  it("otra migración, POSTERIOR, deja la moneda de las demás tablas en COP con un CHECK (USD es solo de los decretos)", () => {
    const agrega = migraciones.find((m) => /ADD\s+VALUE\s+'USD'/i.test(sqlDe(m)))!;
    const despues = migraciones.filter((m) => m > agrega && /_moneda_cop_chk/.test(sqlDe(m)));
    expect(despues).toHaveLength(1);
    const sql = sqlDe(despues[0]!);
    for (const tabla of ["instrumento", "movimiento_caja", "orden", "dividendo", "ajuste_caja", "precio_cierre"]) {
      expect(sql, tabla).toMatch(new RegExp(`ALTER TABLE "${tabla}" ADD CONSTRAINT "${tabla}_moneda_cop_chk" CHECK \\("moneda" = 'COP'\\)`));
    }
    expect(sql).not.toMatch(/dividendo_decretado/);
  });
});

describe("decretos · la columna \"dominioEmisor\" de instrumento y su CHECK (D-042)", () => {
  const vigente = restriccionVigente("instrumento_dominio_emisor_chk");
  const columna = MIGRACIONES.map(sqlDe).filter((t) => /ALTER TABLE "instrumento" ADD COLUMN\s+"dominioEmisor" TEXT/.test(t));

  it("una migración agrega la columna de texto, NULA (la gran mayoría de las especies no tiene dominio) y SIN valor por omisión", () => {
    expect(columna).toHaveLength(1);
    expect(columna[0]).toMatch(/ADD COLUMN\s+"dominioEmisor" TEXT\s*(,|;)/);
    expect(columna[0]).not.toMatch(/"dominioEmisor" TEXT[^;,]*(NOT NULL|DEFAULT)/);
  });

  it("el esquema de Prisma declara `dominioEmisor String?` en Instrumento", () => {
    const modelo = /model Instrumento \{([\s\S]*?)\n\}/.exec(ESQUEMA)?.[1] ?? "";
    expect(modelo).toMatch(/\bdominioEmisor\s+String\?/);
  });

  it("el CHECK instrumento_dominio_emisor_chk: nulo, o ACCION con el formato del dominio, sin punycode y hasta 253 caracteres", () => {
    expect(vigente, "ninguna migración define instrumento_dominio_emisor_chk").not.toBeNull();
    const t = vigente!.texto;
    expect(t).toContain('"dominioEmisor" IS NULL');
    expect(t).toContain("'ACCION'");
    expect(t).toMatch(/xn--/);
    expect(t).toContain(`position('xn--' in "dominioEmisor") = 0`); // en CUALQUIER parte: la app (validarDominioEmisor) lo rechaza igual
    expect(t).toContain('char_length("dominioEmisor") <= 253');
  });

  it("el formato del CHECK deja entrar todos los dominios que acepta la app (los de la batería) y ninguno con punycode", () => {
    const formato = /~ '([^']+)'/.exec(vigente?.texto ?? "")?.[1];
    expect(formato, "el CHECK no trae un patrón ~").toBeDefined();
    const re = new RegExp(formato!);
    for (const d of DOMINIOS_BUENOS) expect(re.test(d), d).toBe(true);
    for (const d of ["xn--emisr-ficticio-ubb.test", "a-xn--b.test", "axn--b.test", "EMISOR-FICTICIO.TEST", "emisor-ficticio.test.", "https://emisor-ficticio.test", "emisor"]) {
      expect(re.test(d) && !/xn--/.test(d), d).toBe(false);
    }
  });

  it("SIN disparador que compare con el dominio (riesgo residual declarado: la base acepta un https de formato válido de otro dominio; lo frena el camino de escritura)", () => {
    const sql = MIGRACIONES.map(sqlDe).filter((t) => t.includes("dominioEmisor")).join("\n");
    expect(sql).not.toBe("");
    expect(sql).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?(TRIGGER|FUNCTION)/i);
  });
});
