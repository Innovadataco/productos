// D-038 R2 · candado de contenido (seguridad): la fila que se guarda NO trae datos de la persona ni secretos. Recorre la fila
// serializada, claves y valores, con la lista de src/ia/prohibidas.ts más «titular»; y ni «crudo», «encargo», «totpSecreto» ni
// «nombreArchivo», ni un sobre de cifrado. Con control positivo: cada plantado lo pone en rojo.
// Excepciones EXPLÍCITAS (los datos propios de la simulación, que la lista de la vista ciega sí prohíbe en un paquete de hechos):
// las claves instrumentoId, nemotecnico, cantidad, decisionEnviada y decisionNoEnviada, por igualdad exacta de la clave. Sin excepciones de nombre
// para «crudo»: es el campo cifrado de fila_fuente y no puede aparecer en ninguna parte de la fila (lo escrito por el dueño va en entradas.recibidas).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CLAVES_PROHIBIDAS, esClaveProhibida, normalizarClave } from "@/ia/prohibidas";
import { clasificarSobre } from "@/cifrado/sobre";
import { armarFila } from "@/operar/guardadas/fila";
import { partesFicticias } from "./apoyo/fila.ficticio";

const PROPIAS = new Set(["instrumentoId", "nemotecnico", "cantidad", "decisionEnviada", "decisionNoEnviada"]);
const PALABRAS = ["titular", "crudo", "encargo", "totpSecreto", "nombreArchivo"];

const serializada = (fila: unknown) => JSON.parse(JSON.stringify(fila, (_c, v: unknown) => (typeof v === "bigint" ? v.toString() : v))) as unknown;

function hallazgos(valor: unknown, ruta = "$"): string[] {
  if (typeof valor === "string") {
    const n = normalizarClave(valor);
    const minus = valor.toLowerCase();
    const malos = [
      ...(CLAVES_PROHIBIDAS.includes(n) ? [`valor prohibido`] : []),
      ...PALABRAS.filter((p) => minus.includes(p.toLowerCase())).map((p) => `valor con «${p}»`),
    ];
    return malos.map((m) => `${ruta}: ${m}`);
  }
  if (valor === null || typeof valor !== "object") return [];
  if (clasificarSobre(valor) !== "otro") return [`${ruta}: sobre de cifrado`];
  if (Array.isArray(valor)) return valor.flatMap((v, i) => hallazgos(v, `${ruta}[${i}]`));
  return Object.entries(valor as Record<string, unknown>).flatMap(([clave, v]) => {
    const aqui = `${ruta}.${clave}`;
    const claveMala = (esClaveProhibida(clave) && !PROPIAS.has(clave)) || PALABRAS.some((p) => clave.toLowerCase().includes(p.toLowerCase()));
    return [...(claveMala ? [`${aqui}: clave prohibida`] : []), ...hallazgos(v, aqui)];
  });
}

describe("candado de contenido de la fila guardada", () => {
  for (const [nombre, saldo] of [["con saldo", "7777770.000000"], ["sin saldo", null]] as const) {
    it(`la fila armada (${nombre}) no trae claves ni valores prohibidos ni sobres`, () => {
      const fila = serializada(armarFila(partesFicticias(saldo)));
      expect(JSON.stringify(fila).length).toBeGreaterThan(500);
      expect(hallazgos(fila)).toEqual([]);
    });
  }

  it("las claves de la fila son las esperadas: ni usuario ni nada de otra tabla", () => {
    const f = armarFila(partesFicticias()) as unknown as Record<string, unknown>;
    expect(Object.keys(f).sort()).toEqual(["cantidad", "comisionista", "entradas", "formato", "fuentePrecio", "huella", "instrumentoId", "lado", "nemotecnico", "precio", "precioLimite", "precioUsado", "resultado", "saldo", "semilla", "trayectorias", "versiones"]);
  });

  it("el fuente de los cuatro módulos puros no importa cifrado ni lee base ni reloj", () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "src", "operar", "guardadas");
    for (const n of ["tipos.ts", "formato.ts", "huella.ts", "fila.ts"]) {
      const src = readFileSync(join(dir, n), "utf8");
      expect(src, n).not.toMatch(/@\/cifrado|\/cifrado\/|@prisma\/client/);
      expect(src, n).not.toMatch(/Date\.now\(|new Date\(\)|crudo:\s*true|totpSecreto|nombreArchivo\s*:\s*true/);
    }
  });

  describe("control positivo: lo plantado se ve", () => {
    const base = () => serializada(armarFila(partesFicticias())) as Record<string, any>;
    it("una clave de la lista", () => {
      const f = base();
      f.resultado.tecnica.correo = "x";
      expect(hallazgos(f)).toEqual(["$.resultado.tecnica.correo: clave prohibida"]);
    });
    it.each(["titular", "encargo", "totpSecreto", "nombreArchivo", "crudo", "usuarioId"])("la clave %s", (k) => {
      const f = base();
      f.versiones[k] = "x";
      expect(hallazgos(f).some((h) => h.includes("clave prohibida")), k).toBe(true);
    });
    it("una clave de la lista dentro de un arreglo", () => {
      const f = base();
      f.resultado.tecnica.renglones.push({ ["decision"]: "x", telefono: "1" });
      expect(hallazgos(f).length).toBe(2);
    });
    it("un valor de la lista o con una palabra prohibida", () => {
      const f = base();
      f.resultado.practica.titulo = "correo";
      f.resultado.tecnica.nota = "el titular de la cuenta";
      expect(hallazgos(f).length).toBeGreaterThanOrEqual(2);
    });
    it("un valor con totpSecreto o nombreArchivo", () => {
      for (const v of ["totpSecreto", "nombreArchivo.xlsx"]) {
        const f = base();
        f.precio.traidoEn = v;
        expect(hallazgos(f), v).not.toEqual([]);
      }
    });
    it("un sobre de cifrado copiado a la fila", () => {
      const f = base();
      f.resultado.tecnica.s = { v: 1, kid: "v1", iv: Buffer.alloc(12).toString("base64"), tag: Buffer.alloc(16).toString("base64"), ct: Buffer.alloc(8).toString("base64") };
      expect(hallazgos(f)).toEqual(["$.resultado.tecnica.s: sobre de cifrado"]);
      f.resultado.tecnica.s = { v: 1, ct: "x" }; // anómalo: también
      expect(hallazgos(f)).toEqual(["$.resultado.tecnica.s: sobre de cifrado"]);
    });
    it("la clave «crudo» en cualquier parte, también dentro de entradas, y un valor prohibido DENTRO de entradas.recibidas", () => {
      const f = base();
      f.resultado.crudo = {};
      f.entradas.crudo = {};
      f.entradas.recibidas.cantidad = "titular";
      expect(hallazgos(f).length).toBe(3);
    });
    it("sin plantados, la fila queda limpia (el detector no ve fantasmas)", () => {
      expect(hallazgos(base())).toEqual([]);
    });
  });
});
