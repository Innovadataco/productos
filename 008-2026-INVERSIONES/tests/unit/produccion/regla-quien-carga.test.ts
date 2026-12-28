// Candado de quién corre la carga de los datos del dueño en producción (decisión del CEO, 2026-11-21): la cabecera
// de armar-sobre.sh y de cargar-prod.sh dice «lo corre Jelk o quien él designe, con su autorización directa», y esa
// autorización la da Jelk en persona, no otra sesión. La regla vieja («nunca la Fábrica sola» / «nunca la Fábrica,
// que no lee los archivos privados») no vuelve. Fija el comentario, no la conducta: los scripts no saben quién los
// corre. AGENTS.md y el runbook (produccion.md §11) los alinea el frente de documentación.
//
// Única excepción (D-040, Jelk, 20-12-2026 23:04 COT): la carga automática diaria de `importar-series`, solo ese comando y
// solo las cuatro series públicas. Todo lo demás de la vía B sigue con la autorización directa de Jelk, en persona. La
// cita no se copia a otros scripts por descuido. Que la cita coincide con DECISIONES.md de la gestión se verifica a mano:
// esta prueba no lee fuera del repo.
//
// SEGUNDA excepción (D-043, Jelk, 22-12-2026 18:46 COT; INV-SPEC-23): el puente diario de `recalcular-esperados`, solo ese comando,
// lanzado por scripts/esperados-diarios-mac.sh desde launchd con una llave forzada propia. Se dice en la cabecera de los dos scripts de la
// vía B, DESPUÉS de la frase de D-040 «Todo lo demás … en persona», que la conserva y solo agrega «salvo la SEGUNDA excepción de abajo».
// La excepción de D-040 no cambia: sigue cubriendo SOLO importar-series. El texto literal de la decisión de Jelk no se copia: solo su
// número, su fecha y su hora. A mano, `recalcular-esperados` sigue con la autorización directa de Jelk, en persona.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { leer008, ruta008 } from "./falsos";

const SCRIPTS = ["scripts/armar-sobre.sh", "scripts/cargar-prod.sh"] as const;

/** La cabecera del script: los comentarios del principio, hasta la primera línea que no lo es, en una sola línea. */
function cabecera(relativa: string): string {
  const lineas = leer008(relativa).split("\n");
  const fin = lineas.findIndex((l) => !l.startsWith("#"));
  return lineas
    .slice(0, fin === -1 ? lineas.length : fin)
    .map((l) => l.replace(/^#!?\s?/, ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

const CITA = "Sí, autorizo la carga automática diaria";
const CUATRO_SERIES = ["TRM", "TPM", "IBR_3M_EA", "IPC_INDICE"] as const;
/** Los únicos scripts de `scripts/` que pueden traer la CITA LITERAL de D-040: los dos de la vía B y el de la carga diaria que la nombra. */
const CON_CITA = new Set(["scripts/armar-sobre.sh", "scripts/cargar-prod.sh", "scripts/series-diarias-mac.sh"]);
/** El NÚMERO «D-040» (sin la cita) se permite además en el puente de esperados, que lo nombra junto a D-043. */
const CON_D040 = new Set([...CON_CITA, "scripts/esperados-diarios-mac.sh"]);
/** El número «D-043» solo en los dos de la vía B y en el puente que lanza esa excepción. */
const CON_D043 = new Set(["scripts/armar-sobre.sh", "scripts/cargar-prod.sh", "scripts/esperados-diarios-mac.sh"]);
const CITA_LITERAL = /autorizo la carga autom/;

/** El tramo de la cabecera que define la excepción: desde «única excepción» hasta «Todo lo demás» (o el final). */
function tramoExcepcion(textoCabecera: string): string {
  const ini = textoCabecera.search(/[ÚU]NICA excepci[oó]n/i);
  if (ini === -1) return "";
  const resto = textoCabecera.slice(ini);
  const fin = resto.search(/Todo lo dem[aá]s/);
  return fin === -1 ? resto : resto.slice(0, fin);
}

/** ¿La excepción de la cabecera cubre este comando? Solo si la cabecera cita D-040 y nombra el comando en el tramo de la excepción. */
function excepcionAplica(textoCabecera: string, comando: string): boolean {
  const tramo = tramoExcepcion(textoCabecera);
  if (!tramo.includes("D-040") || !tramo.includes(CITA)) return false;
  const nombrados: string[] = tramo.match(/importar-[a-z]+/g) ?? [];
  return nombrados.includes(comando);
}

/** Texto de un archivo sin el «#» de comentario ni los saltos, para que la cita partida en dos líneas se encuentre. */
function planoSinComentario(texto: string): string {
  return texto.replace(/\n#?\s*/g, " ").replace(/\s+/g, " ");
}

/** Rutas relativas (a 008) de los archivos de `scripts/` cuyo texto (sin el «#» ni los saltos) trae `patron`, sin contar los permitidos. */
function fueraDe(archivos: Record<string, string>, permitidos: ReadonlySet<string>, patron: RegExp): string[] {
  return Object.entries(archivos)
    .filter(([ruta, texto]) => !permitidos.has(ruta) && patron.test(planoSinComentario(texto)))
    .map(([ruta]) => ruta);
}

/** El tramo de la SEGUNDA excepción: desde «SEGUNDA excepción» hasta el final de su oración (un punto seguido de mayúscula o del final). */
function tramoSegundaExcepcion(textoCabecera: string): string {
  const ini = textoCabecera.search(/SEGUNDA excepci[oó]n \(D-043/);
  if (ini === -1) return "";
  const resto = textoCabecera.slice(ini);
  const fin = resto.search(/\.(?= [A-ZÁÉÍÓÚ]|$)/);
  return fin === -1 ? resto : resto.slice(0, fin + 1);
}

/** ¿La segunda excepción cubre este comando? Solo si cita D-043, la fecha y hora, «solo ese comando» y nombra el comando entre comillas invertidas. */
function segundaExcepcionAplica(textoCabecera: string, comando: string): boolean {
  const tramo = tramoSegundaExcepcion(textoCabecera);
  if (!tramo.includes("D-043") || !tramo.includes("Jelk, 22-12-2026 18:46 COT") || !tramo.includes("solo ese comando")) return false;
  const nombrados = [...tramo.matchAll(/`([a-z]+(?:-[a-z]+)*)`/g)].map((m) => m[1]);
  return comando !== "" && nombrados.includes(comando);
}

/** El tramo de cargar-prod.sh que habla de recalcular-esperados (su párrafo propio, hasta «Sale con el código»). */
function tramoRecalcular(textoCabecera: string): string {
  const ini = textoCabecera.indexOf("recalcular-esperados (sin archivo");
  if (ini === -1) return "";
  const resto = textoCabecera.slice(ini);
  const fin = resto.indexOf("Sale con el código");
  return fin === -1 ? resto : resto.slice(0, fin);
}

function archivosDeScripts(dir = "scripts"): Record<string, string> {
  const salida: Record<string, string> = {};
  for (const nombre of readdirSync(ruta008(dir))) {
    const relativa = `${dir}/${nombre}`;
    if (nombre === "node_modules") continue;
    if (statSync(ruta008(relativa)).isDirectory()) Object.assign(salida, archivosDeScripts(relativa));
    else salida[relativa] = readFileSync(ruta008(relativa), "utf8");
  }
  return salida;
}

describe("regla de quién corre la carga en producción", () => {
  for (const script of SCRIPTS) {
    it(`${script}: lo corre Jelk o quien él designe, con su autorización directa (la da Jelk en persona)`, () => {
      const t = cabecera(script);
      expect(t).toMatch(/[Ll]o corre Jelk o quien él designe, con su autorización directa/);
      expect(t).toContain("la da Jelk en persona, no otra sesión");
    });

    it(`${script}: no vuelve la regla vieja`, () => {
      const t = cabecera(script);
      expect(t).not.toContain("nunca la Fábrica sola");
      expect(t).not.toContain("nunca la Fábrica, que no lee");
      expect(t).not.toContain("con la Fábrica guiando");
    });
  }

  describe("excepción D-040: carga automática diaria de importar-series", () => {
    for (const script of SCRIPTS) {
      it(`${script}: cita literal D-040, Jelk, 20-12-2026 23:04 COT y la frase de Jelk`, () => {
        const t = cabecera(script);
        expect(t).toContain("D-040");
        expect(t).toContain("Jelk, 20-12-2026 23:04 COT");
        expect(t).toContain(`«${CITA}»`);
        expect(t).toMatch(/[ÚU]NICA excepci[oó]n/i);
      });

      it(`${script}: la excepción nombra importar-series y las cuatro series`, () => {
        const tramo = tramoExcepcion(cabecera(script));
        expect(tramo).toContain("importar-series");
        for (const serie of CUATRO_SERIES) expect(tramo, serie).toContain(serie);
        expect(tramo).toMatch(/carga autom[aá]tica diaria/);
      });

      it(`${script}: la regla general sigue intacta para todo lo demás (autorización directa de Jelk, en persona)`, () => {
        const t = cabecera(script);
        expect(t).toMatch(/[Ll]o corre Jelk o quien él designe, con su autorización directa/);
        expect(t).toContain("la da Jelk en persona, no otra sesión");
        expect(t).toMatch(/Todo lo dem[aá]s \(importar-decretos, importar-trii, etc\.\) sigue con la autorización directa de Jelk, en persona/);
      });

      it(`CONTROL NEGATIVO ${script}: la excepción aplica a importar-series y a ningún otro comando`, () => {
        const t = cabecera(script);
        expect(excepcionAplica(t, "importar-series")).toBe(true);
        for (const otro of [
          "importar-decretos",
          "importar-trii",
          "importar-precios",
          "importar-plan",
          "importar-certificacion",
          "importar-valores-fondo",
          "importar-historia",
          "importar-catalogo",
          "corregir-corte-certificacion",
          "registrar-movimiento-fondo",
          "recalcular-esperados",
          "",
        ]) {
          expect(excepcionAplica(t, otro), `«${otro}»`).toBe(false);
        }
      });
    }

    it("control del control: la función sí detecta una excepción ampliada, y sin cita o sin el comando no la concede", () => {
      const cita = `D-040 (Jelk, 20-12-2026 23:04 COT: «${CITA}»)`;
      const fiel = `ÚNICA excepción: la carga diaria de importar-series, autorizada por ${cita}. Todo lo demás (importar-trii) sigue con la autorización directa.`;
      const ampliada = `ÚNICA excepción: la carga diaria de importar-series e importar-trii, autorizada por ${cita}. Todo lo demás sigue igual.`;
      expect(excepcionAplica(fiel, "importar-series")).toBe(true);
      expect(excepcionAplica(fiel, "importar-trii")).toBe(false);
      expect(excepcionAplica(ampliada, "importar-trii")).toBe(true);
      expect(excepcionAplica(fiel.replace("D-040", "D-0XX"), "importar-series")).toBe(false);
      expect(excepcionAplica("Lo corre Jelk o quien él designe, con su autorización directa", "importar-series")).toBe(false);
    });

    it("la CITA LITERAL de D-040 no está en ningún otro script de scripts/ (solo en los dos de la vía B y en series-diarias-mac.sh)", () => {
      const archivos = archivosDeScripts();
      for (const permitido of CON_CITA) expect(Object.keys(archivos), permitido).toContain(permitido);
      expect(fueraDe(archivos, CON_CITA, CITA_LITERAL)).toEqual([]);
    });

    it("el NÚMERO «D-040» solo está en los tres scripts de la cita y en esperados-diarios-mac.sh (que lo nombra junto a D-043)", () => {
      const archivos = archivosDeScripts();
      expect(Object.keys(archivos)).toContain("scripts/esperados-diarios-mac.sh");
      expect(fueraDe(archivos, CON_D040, /D-040/)).toEqual([]);
    });

    it("control del candado de copia: un script ajeno con la cita se detecta; series-diarias-mac.sh queda permitido y esperados-diarios-mac.sh NO puede traer la cita literal", () => {
      const corte = CITA.indexOf("carga"); // la cita partida en dos líneas, por una palabra entera
      const ajeno = `#!/usr/bin/env bash\n# autorizada por D-040 («${CITA.slice(0, corte)}\n# ${CITA.slice(corte)}»)\n`;
      expect(fueraDe({ "scripts/importar-trii.ts": ajeno }, CON_CITA, CITA_LITERAL)).toEqual(["scripts/importar-trii.ts"]);
      expect(fueraDe({ "scripts/series-diarias-mac.sh": ajeno }, CON_CITA, CITA_LITERAL)).toEqual([]);
      expect(fueraDe({ "scripts/esperados-diarios-mac.sh": ajeno }, CON_CITA, CITA_LITERAL)).toEqual(["scripts/esperados-diarios-mac.sh"]);
      expect(fueraDe({ "scripts/otro.sh": "# nada que ver\n" }, CON_CITA, CITA_LITERAL)).toEqual([]);
      expect(path.basename("scripts/series-diarias-mac.sh")).toBe("series-diarias-mac.sh");
    });

    it("control del candado del número: «D-040» en un script ajeno se detecta; en esperados-diarios-mac.sh queda permitido", () => {
      const nombra = "# la nombra junto a D-043 y D-040\n";
      expect(fueraDe({ "scripts/importar-trii.ts": nombra }, CON_D040, /D-040/)).toEqual(["scripts/importar-trii.ts"]);
      expect(fueraDe({ "scripts/esperados-diarios-mac.sh": nombra }, CON_D040, /D-040/)).toEqual([]);
    });
  });

  describe("segunda excepción D-043: el puente diario de recalcular-esperados", () => {
    const FRASE_GENERAL = /Todo lo dem[aá]s \(importar-decretos, importar-trii, etc\.\) sigue con la autorización directa de Jelk, en persona, salvo la SEGUNDA excepción de abajo\./;

    for (const script of SCRIPTS) {
      it(`${script}: cita SEGUNDA excepción, D-043, «Jelk, 22-12-2026 18:46 COT», recalcular-esperados, scripts/esperados-diarios-mac.sh y «solo ese comando»`, () => {
        const t = cabecera(script);
        const tramo = tramoSegundaExcepcion(t);
        expect(tramo, "falta el tramo de la segunda excepción").not.toBe("");
        expect(tramo).toContain("SEGUNDA excepción (D-043, autorización de Jelk, 22-12-2026 18:46 COT)");
        expect(tramo).toContain("`recalcular-esperados`");
        expect(tramo).toContain("scripts/esperados-diarios-mac.sh");
        expect(tramo).toContain("solo ese comando");
        expect(tramo).toMatch(/launchd/);
        expect(tramo).toMatch(/llave forzada propia/);
        expect(tramo).toMatch(/si lo corre alguien a mano, sigue con la autorización directa de Jelk, en persona\.$/);
      });

      it(`${script}: la frase de «Todo lo demás» se conserva y termina «salvo la SEGUNDA excepción de abajo.»; la segunda excepción va DESPUÉS de ella y de la de D-040`, () => {
        const t = cabecera(script);
        expect(t).toMatch(FRASE_GENERAL);
        expect(t.indexOf("SEGUNDA excepción (D-043")).toBeGreaterThan(t.indexOf("Todo lo demás"));
        expect(t.indexOf("SEGUNDA excepción (D-043")).toBeGreaterThan(t.search(/[ÚU]NICA excepci[oó]n/i));
      });

      it(`${script}: no copia el texto literal de la decisión de Jelk (sin citas entre comillas en la segunda excepción: solo número, fecha y hora)`, () => {
        const tramo = tramoSegundaExcepcion(cabecera(script));
        expect(tramo).not.toBe("");
        expect(tramo).not.toMatch(/[«»"“”]/);
      });

      it(`${script}: la excepción de D-040 sigue cubriendo SOLO importar-series (su tramo no nombra recalcular-esperados ni D-043)`, () => {
        const tramo = tramoExcepcion(cabecera(script));
        expect(tramo).toContain("importar-series");
        expect(tramo).not.toContain("recalcular-esperados");
        expect(tramo).not.toContain("D-043");
      });

      it(`CONTROL NEGATIVO ${script}: la segunda excepción aplica a recalcular-esperados y a ningún otro comando`, () => {
        const t = cabecera(script);
        expect(segundaExcepcionAplica(t, "recalcular-esperados")).toBe(true);
        for (const otro of [
          "importar-series",
          "importar-decretos",
          "importar-trii",
          "importar-precios",
          "importar-plan",
          "importar-certificacion",
          "importar-valores-fondo",
          "importar-historia",
          "importar-catalogo",
          "corregir-corte-certificacion",
          "registrar-movimiento-fondo",
          "registrar-rendimientos-fondo",
          "registrar-comision-dividendos",
          "deshacer-comision-dividendos",
          "exportar-hechos-ia",
          "",
        ]) {
          expect(segundaExcepcionAplica(t, otro), `«${otro}»`).toBe(false);
        }
      });
    }

    it("control del control: la función detecta una segunda excepción ampliada, y sin D-043, sin la fecha y hora o sin «solo ese comando» no la concede", () => {
      const fiel =
        "SEGUNDA excepción (D-043, autorización de Jelk, 22-12-2026 18:46 COT): el puente diario de `recalcular-esperados`, solo ese comando, lanzado por scripts/esperados-diarios-mac.sh desde launchd con una llave forzada propia; si lo corre alguien a mano, sigue con la autorización directa de Jelk, en persona. Comandos: importar-trii · `importar-trii`";
      const ampliada = fiel.replace("`recalcular-esperados`,", "`recalcular-esperados` y `importar-trii`,");
      expect(segundaExcepcionAplica(fiel, "recalcular-esperados")).toBe(true);
      expect(segundaExcepcionAplica(fiel, "importar-trii")).toBe(false); // lo que sigue a la oración no cuenta
      expect(segundaExcepcionAplica(ampliada, "importar-trii")).toBe(true);
      expect(segundaExcepcionAplica(fiel.replace("D-043", "D-0XX"), "recalcular-esperados")).toBe(false);
      expect(segundaExcepcionAplica(fiel.replace("Jelk, 22-12-2026 18:46 COT", "Jelk"), "recalcular-esperados")).toBe(false);
      expect(segundaExcepcionAplica(fiel.replace("solo ese comando", "todos"), "recalcular-esperados")).toBe(false);
      expect(segundaExcepcionAplica("Lo corre Jelk o quien él designe, con su autorización directa", "recalcular-esperados")).toBe(false);
    });

    it("cargar-prod.sh: el tramo de recalcular-esperados ya no dice «con la autorización directa de Jelk, como importar-decretos» a secas: menciona D-043 y la autorización directa a mano", () => {
      const tramo = tramoRecalcular(cabecera("scripts/cargar-prod.sh"));
      expect(tramo, "falta el párrafo de recalcular-esperados").not.toBe("");
      expect(tramo).not.toMatch(/y con la autorización directa de Jelk, como importar-decretos\.\s*$/);
      expect(tramo).toContain("D-043");
      expect(tramo).toMatch(/a mano[^.]*autorización directa de Jelk|autorización directa de Jelk[^.]*a mano/);
      expect(tramo).toContain("recalcular-esperados");
    });

    it("el número «D-043» está en los tres scripts previstos y en ningún otro de scripts/", () => {
      const archivos = archivosDeScripts();
      for (const permitido of CON_D043) expect(planoSinComentario(archivos[permitido] ?? ""), permitido).toContain("D-043");
      expect(fueraDe(archivos, CON_D043, /D-043/)).toEqual([]);
    });

    it("control del candado de D-043: un script ajeno con D-043 se detecta; los tres previstos quedan permitidos", () => {
      const texto = "# autorizada por D-043\n";
      expect(fueraDe({ "scripts/series-diarias-mac.sh": texto }, CON_D043, /D-043/)).toEqual(["scripts/series-diarias-mac.sh"]);
      expect(fueraDe({ "scripts/importar-decretos.ts": texto }, CON_D043, /D-043/)).toEqual(["scripts/importar-decretos.ts"]);
      for (const permitido of CON_D043) expect(fueraDe({ [permitido]: texto }, CON_D043, /D-043/), permitido).toEqual([]);
    });
  });

  it("control positivo: la cabecera se lee (trae el uso con armar-sobre.sh … | ssh … cargar-prod.sh)", () => {
    for (const script of SCRIPTS) expect(cabecera(script), script).toMatch(/armar-sobre\.sh .*\| ssh <vps> .*cargar-prod\.sh <comando>/);
  });
});
