// El sobre de clave pública (R-SOBRE): X25519 efímera + HKDF-SHA256 + AES-256-GCM.
// Las claves se generan al azar en cada corrida; no hay ninguna fija en el repo.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ErrorCifrado } from "@/cifrado/errores";
import {
  cargarPrivadas,
  cargarPublica,
  cifrar,
  descifrar,
  esSobrePublico,
  type SobrePublico,
} from "@/cifrado/sobre-publico";

const carpeta = mkdtempSync(join(tmpdir(), "inv-sobre-"));
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));

const par = () => generateKeyPairSync("x25519");
const A = par();
const B = par();
const AAD = ["recomendacion.texto", "fila-1"] as const;
const privadas = new Map<string, KeyObject>([["v1", A.privateKey]]);
const raw = (k: KeyObject) => (k.export({ format: "der", type: "spki" }) as Buffer).subarray(-32);
const opciones = { kid: "v1", aad: AAD } as const;

function codigoDe(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    return e instanceof ErrorCifrado ? e.codigo : `otro: ${String(e)}`;
  }
  return "sin error";
}

function alterar(s: SobrePublico, campo: "epk" | "sal" | "iv" | "ct" | "tag", bit = 0): SobrePublico {
  const b = Buffer.from(s[campo], "base64");
  b[0] = b[0]! ^ (1 << bit);
  return { ...s, [campo]: b.toString("base64") };
}

function archivoPrivado(modo: number): string {
  const ruta = join(carpeta, `k-${Math.random().toString(36).slice(2)}.key`);
  writeFileSync(ruta, A.privateKey.export({ format: "pem", type: "pkcs8" }));
  chmodSync(ruta, modo);
  return ruta;
}

describe("cifrar y descifrar", () => {
  it("ida y vuelta, con Unicode", () => {
    const texto = "opinión ficticia · ñandú · 😀 · 12.345,67";
    expect(descifrar(cifrar(texto, A.publicKey, opciones), privadas, AAD)).toBe(texto);
  });

  it("el sobre tiene la forma versionada v2 y no trae el texto", () => {
    const s = cifrar("hola-ficticio", A.publicKey, opciones);
    expect(Object.keys(s).sort()).toEqual(["ct", "epk", "iv", "kid", "sal", "tag", "v"]);
    expect(s.v).toBe(2);
    expect(s.kid).toBe("v1");
    expect(Buffer.from(s.epk, "base64")).toHaveLength(32);
    expect(Buffer.from(s.sal, "base64")).toHaveLength(32);
    expect(Buffer.from(s.iv, "base64")).toHaveLength(12);
    expect(Buffer.from(s.tag, "base64")).toHaveLength(16);
    expect(JSON.stringify(s)).not.toContain("hola-ficticio");
    expect(esSobrePublico(s)).toBe(true);
  });

  it("texto vacío también hace ida y vuelta", () => {
    expect(descifrar(cifrar("", A.publicKey, opciones), privadas, AAD)).toBe("");
  });

  it("dos cifrados del mismo texto dan sobres distintos (clave efímera, sal e IV)", () => {
    const x = cifrar("igual", A.publicKey, opciones);
    const y = cifrar("igual", A.publicKey, opciones);
    expect(x.epk).not.toBe(y.epk);
    expect(x.iv).not.toBe(y.iv);
    expect(x.sal).not.toBe(y.sal);
    expect(x.ct).not.toBe(y.ct);
  });

  it("un AAD distinto falla cerrado (otra fila, otra columna, más o menos partes)", () => {
    const s = cifrar("x", A.publicKey, opciones);
    for (const otro of [["recomendacion.texto", "fila-2"], ["otra.columna", "fila-1"], ["recomendacion.texto"], [...AAD, "extra"]]) {
      expect(codigoDe(() => descifrar(s, privadas, otro))).toBe("AUTENTICACION_FALLIDA");
    }
  });

  it("un bit cambiado en ct, tag, iv, sal o epk falla cerrado", () => {
    const s = cifrar("texto ficticio", A.publicKey, opciones);
    for (const campo of ["ct", "tag", "iv", "sal", "epk"] as const) {
      expect(codigoDe(() => descifrar(alterar(s, campo), privadas, AAD)), campo).toBe("AUTENTICACION_FALLIDA");
    }
  });

  it("el bit alto de epk (que X25519 ignora) se rechaza como sobre inválido", () => {
    const s = cifrar("x", A.publicKey, opciones);
    const b = Buffer.from(s.epk, "base64");
    b[31] = b[31]! | 0x80;
    expect(codigoDe(() => descifrar({ ...s, epk: b.toString("base64") }, privadas, AAD))).toBe("SOBRE_INVALIDO");
  });

  it("un epk de orden bajo (todo ceros) falla cerrado", () => {
    const s = cifrar("x", A.publicKey, opciones);
    expect(codigoDe(() => descifrar({ ...s, epk: Buffer.alloc(32).toString("base64") }, privadas, AAD))).toBe("AUTENTICACION_FALLIDA");
  });

  it("kid desconocido falla con CLAVE_NO_DISPONIBLE", () => {
    const s = cifrar("x", A.publicKey, { kid: "v7", aad: AAD });
    expect(codigoDe(() => descifrar(s, privadas, AAD))).toBe("CLAVE_NO_DISPONIBLE");
  });

  it("versión desconocida o forma inválida falla con SOBRE_INVALIDO", () => {
    const s = cifrar("x", A.publicKey, opciones);
    for (const malo of [{ ...s, v: 1 }, { ...s, v: 3 }, { ...s, extra: "x" }, { ...s, iv: "AAAA" }, { ...s, kid: "../x" }, null, "texto", 7, []]) {
      expect(codigoDe(() => descifrar(malo, privadas, AAD)), JSON.stringify(malo)).toBe("SOBRE_INVALIDO");
    }
  });

  it("otra privada no descifra", () => {
    const s = cifrar("x", A.publicKey, opciones);
    expect(codigoDe(() => descifrar(s, new Map([["v1", B.privateKey]]), AAD))).toBe("AUTENTICACION_FALLIDA");
  });

  it("la pública sola no descifra (ni como «privada» ni derivando de ella)", () => {
    const s = cifrar("secreto-ficticio", A.publicKey, opciones);
    expect(codigoDe(() => descifrar(s, new Map([["v1", A.publicKey]]), AAD))).not.toBe("sin error");
    expect(codigoDe(() => descifrar(s, new Map([["v1", A.publicKey]]), AAD))).toBe("CLAVE_INVALIDA");
  });

  it("el AAD es obligatorio al cifrar y al descifrar", () => {
    for (const aad of [[], undefined, null, "x", [""], [1.5], [{}]]) {
      expect(codigoDe(() => cifrar("x", A.publicKey, { kid: "v1", aad: aad as never })), String(aad)).toBe("CONTEXTO_INVALIDO");
    }
    const s = cifrar("x", A.publicKey, opciones);
    expect(codigoDe(() => descifrar(s, privadas, [] as never))).toBe("CONTEXTO_INVALIDO");
  });

  it("kid inválido al cifrar y una pública que no es X25519 fallan", () => {
    expect(codigoDe(() => cifrar("x", A.publicKey, { kid: "uno", aad: AAD }))).toBe("CLAVE_ACTIVA_INVALIDA");
    const ed = generateKeyPairSync("ed25519").publicKey;
    expect(codigoDe(() => cifrar("x", ed, opciones))).toBe("CLAVE_INVALIDA");
  });

  it("el error no lleva el texto, el sobre ni la clave", () => {
    const s = cifrar("TEXTO-SECRETO-FICTICIO", A.publicKey, opciones);
    try {
      descifrar(alterar(s, "ct"), privadas, AAD);
    } catch (e) {
      const m = `${(e as Error).message} ${String((e as Error).cause ?? "")}`;
      expect(m).not.toContain("TEXTO-SECRETO-FICTICIO");
      expect(m).not.toContain(s.ct);
      expect(m).not.toContain(s.epk);
    }
  });

  it("vector propio: un sobre generado a mano con la API de node:crypto se descifra", async () => {
    // Se construye aquí con primitivas, independiente de cifrar(), para fijar el formato (no es un vector «oficial»).
    const { diffieHellman, hkdfSync, createCipheriv, generateKeyPairSync: gen, randomBytes } = await import("node:crypto");
    const efimera = gen("x25519");
    const compartido = diffieHellman({ privateKey: efimera.privateKey, publicKey: A.publicKey });
    const sal = randomBytes(32);
    const llave = Buffer.from(hkdfSync("sha256", compartido, sal, "inv008-ia-sobre-v2", 32));
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", llave, iv, { authTagLength: 16 });
    c.setAAD(Buffer.from(JSON.stringify(["inv008", 2, "v1", ...AAD]), "utf8"));
    const ct = Buffer.concat([c.update("vector propio", "utf8"), c.final()]);
    const s = { v: 2, kid: "v1", epk: raw(efimera.publicKey).toString("base64"), sal: sal.toString("base64"), iv: iv.toString("base64"), ct: ct.toString("base64"), tag: c.getAuthTag().toString("base64") };
    expect(descifrar(s, privadas, AAD)).toBe("vector propio");
  });
});

describe("cargarPublica", () => {
  it("acepta base64 crudo de 32 bytes y la versión sale del nombre", () => {
    const p = cargarPublica({ INV_IA_SOBRE_PUBLICA_V1: raw(A.publicKey).toString("base64") });
    expect(p.kid).toBe("v1");
    const s = cifrar("x", p.clave, { kid: p.kid, aad: AAD });
    expect(descifrar(s, privadas, AAD)).toBe("x");
  });

  it("acepta PEM SPKI", () => {
    const pem = A.publicKey.export({ format: "pem", type: "spki" }) as string;
    expect(cargarPublica({ INV_IA_SOBRE_PUBLICA_V1: pem }).kid).toBe("v1");
  });

  it("con varias versiones usa la más alta", () => {
    const p = cargarPublica({ INV_IA_SOBRE_PUBLICA_V1: raw(A.publicKey).toString("base64"), INV_IA_SOBRE_PUBLICA_V2: raw(B.publicKey).toString("base64") });
    expect(p.kid).toBe("v2");
  });

  it("falla cerrado: ausente, vacía, base64 mala, largo malo, PEM de otra cosa, nombre mal escrito", () => {
    const casos: [Record<string, string | undefined>, string][] = [
      [{}, "SOBRE_PUBLICA_AUSENTE"],
      [{ INV_IA_SOBRE_PUBLICA_V1: "  " }, "SOBRE_PUBLICA_AUSENTE"],
      [{ INV_IA_SOBRE_PUBLICA_V1: "no es base64!" }, "CLAVE_INVALIDA"],
      [{ INV_IA_SOBRE_PUBLICA_V1: Buffer.alloc(31).toString("base64") }, "CLAVE_INVALIDA"],
      [{ INV_IA_SOBRE_PUBLICA_V1: generateKeyPairSync("ed25519").publicKey.export({ format: "pem", type: "spki" }) as string }, "CLAVE_INVALIDA"],
      [{ INV_IA_SOBRE_PUBLICA_V1: A.privateKey.export({ format: "pem", type: "pkcs8" }) as string }, "CLAVE_INVALIDA"],
      [{ INV_IA_SOBRE_PUBLICA_V01: raw(A.publicKey).toString("base64") }, "CLAVE_NOMBRE_INVALIDO"],
    ];
    for (const [entorno, codigo] of casos) expect(codigoDe(() => cargarPublica(entorno)), codigo).toBe(codigo);
  });
});

describe("cargarPrivadas", () => {
  it("lee la privada de un archivo 600 y descifra", () => {
    const ruta = archivoPrivado(0o600);
    const m = cargarPrivadas({ INV_IA_SOBRE_PRIVADA_ARCHIVO_V1: ruta });
    expect(descifrar(cifrar("x", A.publicKey, opciones), m, AAD)).toBe("x");
  });

  it("permisos distintos de 600 fallan, aun más estrictos o más abiertos", () => {
    for (const modo of [0o644, 0o640, 0o660, 0o666, 0o400, 0o700]) {
      const ruta = archivoPrivado(modo);
      expect(codigoDe(() => cargarPrivadas({ INV_IA_SOBRE_PRIVADA_ARCHIVO_V1: ruta })), modo.toString(8)).toBe("SOBRE_PRIVADA_PERMISOS");
    }
  });

  it("falla cerrado: sin variable, archivo inexistente, directorio, contenido que no es X25519", () => {
    expect(codigoDe(() => cargarPrivadas({}))).toBe("SOBRE_PRIVADA_AUSENTE");
    expect(codigoDe(() => cargarPrivadas({ INV_IA_SOBRE_PRIVADA_ARCHIVO_V1: join(carpeta, "no-existe.key") }))).toBe("SOBRE_PRIVADA_AUSENTE");
    expect(codigoDe(() => cargarPrivadas({ INV_IA_SOBRE_PRIVADA_ARCHIVO_V1: carpeta }))).toBe("SOBRE_PRIVADA_PERMISOS");
    const basura = join(carpeta, "basura.key");
    writeFileSync(basura, "no es una clave");
    chmodSync(basura, 0o600);
    expect(codigoDe(() => cargarPrivadas({ INV_IA_SOBRE_PRIVADA_ARCHIVO_V1: basura }))).toBe("CLAVE_INVALIDA");
    const ed = join(carpeta, "ed.key");
    writeFileSync(ed, generateKeyPairSync("ed25519").privateKey.export({ format: "pem", type: "pkcs8" }));
    chmodSync(ed, 0o600);
    expect(codigoDe(() => cargarPrivadas({ INV_IA_SOBRE_PRIVADA_ARCHIVO_V1: ed }))).toBe("CLAVE_INVALIDA");
  });

  it("rechaza un contenido de clave puesto directamente en la variable (solo se acepta una ruta)", () => {
    const pem = A.privateKey.export({ format: "pem", type: "pkcs8" }) as string;
    expect(codigoDe(() => cargarPrivadas({ INV_IA_SOBRE_PRIVADA_ARCHIVO_V1: pem }))).toBe("SOBRE_PRIVADA_AUSENTE");
  });

  it("el error de permisos no trae la ruta", () => {
    const ruta = archivoPrivado(0o644);
    try {
      cargarPrivadas({ INV_IA_SOBRE_PRIVADA_ARCHIVO_V1: ruta });
    } catch (e) {
      expect((e as Error).message).not.toContain(ruta);
    }
  });

  it("un entorno con solo la pública no produce privadas", () => {
    const e = { INV_IA_SOBRE_PUBLICA_V1: raw(A.publicKey).toString("base64") };
    expect(codigoDe(() => cargarPrivadas(e))).toBe("SOBRE_PRIVADA_AUSENTE");
  });
});
