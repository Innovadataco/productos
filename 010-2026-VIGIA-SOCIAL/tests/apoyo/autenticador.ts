/**
 * Autenticador virtual de WebAuthn para las pruebas: produce lo que mandaría el navegador, con `node:crypto` y con el
 * CBOR, el COSE y el DER mínimos escritos aquí. Cada dato se puede falsear por separado. Las llaves y los
 * certificados se generan en cada corrida: no hay ninguno escrito.
 */
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";

/** ES384 existe para probar que un algoritmo fuera de la lista se rechaza. */
export type Algoritmo = "ES256" | "EdDSA" | "RS256" | "ES384";

export const NUMERO_COSE: Record<Algoritmo, number> = { ES256: -7, EdDSA: -8, ES384: -35, RS256: -257 };

export type Credencial = Readonly<{ id: Buffer; algoritmo: Algoritmo; privada: KeyObject; clavePublica: Buffer }>;

export type Contexto = Readonly<{ rpId: string; origen: string; reto: Uint8Array }>;

/** Lo que se puede falsear en las dos operaciones. Lo que no se pone sale válido. */
export type Cambios = Readonly<{
  rpId?: string;
  origen?: string;
  tipo?: string;
  reto?: Uint8Array;
  presencia?: boolean;
  verificacion?: boolean;
  contador?: number;
  crossOrigin?: unknown;
  topOrigin?: string;
  firmaAlterada?: boolean;
  /** Identificador que se declara en `id` y `rawId`. */
  id?: Uint8Array;
}>;

export type FormatoDeAtestacion = "none" | "packed" | "packed-con-certificados" | (string & {});

export type CambiosDeRegistro = Cambios &
  Readonly<{
    formato?: FormatoDeAtestacion;
    /** Certificados para `packed-con-certificados`; sin esto se inventan en el momento. */
    certificados?: CadenaInventada;
    rk?: boolean;
    sincronizable?: boolean;
  }>;

export type CambiosDeEntrada = Cambios & Readonly<{ userHandle?: Uint8Array | null }>;

const BANDERA = { presencia: 0x01, verificacion: 0x04, respaldable: 0x08, respaldada: 0x10, credencial: 0x40 };

/* ---------- CBOR mínimo: enteros, bytes, texto, listas y mapas ---------- */

type Cbor = number | string | Uint8Array | readonly Cbor[] | ReadonlyMap<number | string, Cbor>;

function cabecera(tipo: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(tipo << 5) | n]);
  if (n < 0x100) return Buffer.from([(tipo << 5) | 24, n]);
  if (n < 0x10000) return Buffer.from([(tipo << 5) | 25, n >> 8, n & 0xff]);
  const largo = Buffer.alloc(5);
  largo[0] = (tipo << 5) | 26;
  largo.writeUInt32BE(n, 1);
  return largo;
}

function cbor(valor: Cbor): Buffer {
  if (typeof valor === "number") return valor >= 0 ? cabecera(0, valor) : cabecera(1, -1 - valor);
  if (typeof valor === "string") {
    const texto = Buffer.from(valor, "utf8");
    return Buffer.concat([cabecera(3, texto.length), texto]);
  }
  if (valor instanceof Uint8Array) return Buffer.concat([cabecera(2, valor.length), valor]);
  if (valor instanceof Map) {
    const pares = [...valor].flatMap(([clave, v]) => [cbor(clave), cbor(v)]);
    return Buffer.concat([cabecera(5, valor.size), ...pares]);
  }
  const lista = valor as readonly Cbor[];
  return Buffer.concat([cabecera(4, lista.length), ...lista.map(cbor)]);
}

/* ---------- Llaves y COSE ---------- */

function parDeLlaves(algoritmo: Algoritmo): { publicKey: KeyObject; privateKey: KeyObject } {
  if (algoritmo === "EdDSA") return generateKeyPairSync("ed25519");
  if (algoritmo === "RS256") return generateKeyPairSync("rsa", { modulusLength: 2048 });
  return generateKeyPairSync("ec", { namedCurve: algoritmo === "ES256" ? "P-256" : "P-384" });
}

function cose(algoritmo: Algoritmo, publica: KeyObject): Buffer {
  const jwk = publica.export({ format: "jwk" });
  const bytes = (v: string | undefined) => Buffer.from(v ?? "", "base64url");
  const comun: [number, Cbor][] = [[3, NUMERO_COSE[algoritmo]]];
  if (algoritmo === "EdDSA") return cbor(new Map<number, Cbor>([[1, 1], ...comun, [-1, 6], [-2, bytes(jwk.x)]]));
  if (algoritmo === "RS256") return cbor(new Map<number, Cbor>([[1, 3], ...comun, [-1, bytes(jwk.n)], [-2, bytes(jwk.e)]]));
  const curva = algoritmo === "ES256" ? 1 : 2;
  return cbor(new Map<number, Cbor>([[1, 2], ...comun, [-1, curva], [-2, bytes(jwk.x)], [-3, bytes(jwk.y)]]));
}

export function crearCredencial(algoritmo: Algoritmo = "ES256", id: Buffer = randomBytes(32)): Credencial {
  const { publicKey, privateKey } = parDeLlaves(algoritmo);
  return { id, algoritmo, privada: privateKey, clavePublica: cose(algoritmo, publicKey) };
}

function firmar(algoritmo: Algoritmo, privada: KeyObject, datos: Buffer, alterada = false): Buffer {
  const resumen = { ES256: "sha256", RS256: "sha256", ES384: "sha384", EdDSA: null }[algoritmo];
  const firma = sign(resumen, datos, privada);
  if (alterada) firma[firma.length - 1] = (firma[firma.length - 1] ?? 0) ^ 0x01;
  return firma;
}

/* ---------- DER mínimo y certificados inventados ---------- */

function der(etiqueta: number, ...partes: readonly Buffer[]): Buffer {
  const cuerpo = Buffer.concat(partes);
  const n = cuerpo.length;
  const largo = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return Buffer.concat([Buffer.from([etiqueta, ...largo]), cuerpo]);
}

const secuencia = (...partes: Buffer[]) => der(0x30, ...partes);
const oid = (hex: string) => der(0x06, Buffer.from(hex, "hex"));
const ECDSA_SHA256 = secuencia(oid("2a8648ce3d040302"));
const ATRIBUTO = { C: "550406", O: "55040a", OU: "55040b", CN: "550403" };

function nombre(campos: Partial<Record<keyof typeof ATRIBUTO, string>>): Buffer {
  const atributos = Object.entries(campos).map(([clave, valor]) =>
    der(0x31, secuencia(oid(ATRIBUTO[clave as keyof typeof ATRIBUTO]), der(0x13, Buffer.from(valor, "ascii")))),
  );
  return secuencia(...atributos);
}

function extension(id: string, critica: boolean, valor: Buffer): Buffer {
  const marca = critica ? [der(0x01, Buffer.from([0xff]))] : [];
  return secuencia(oid(id), ...marca, der(0x04, valor));
}

function fecha(desplazamientoEnDias: number): Buffer {
  const t = new Date(Date.now() + desplazamientoEnDias * 86_400_000).toISOString();
  return der(0x17, Buffer.from(`${t.slice(2, 19).replace(/[-:T]/g, "")}Z`, "ascii"));
}

type DatosDeCertificado = Readonly<{
  sujeto: Buffer;
  emisor: Buffer;
  publica: KeyObject;
  firmante: KeyObject;
  extensiones: readonly Buffer[];
}>;

function certificado({ sujeto, emisor, publica, firmante, extensiones }: DatosDeCertificado): Buffer {
  const tbs = secuencia(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.concat([Buffer.from([1]), randomBytes(8)])),
    ECDSA_SHA256,
    emisor,
    secuencia(fecha(-1), fecha(365)),
    sujeto,
    publica.export({ type: "spki", format: "der" }),
    der(0xa3, secuencia(...extensiones)),
  );
  return secuencia(tbs, ECDSA_SHA256, der(0x03, Buffer.from([0]), sign("sha256", tbs, firmante)));
}

export type CadenaInventada = Readonly<{ raizPem: string; hoja: Buffer; raiz: Buffer; privadaDeHoja: KeyObject }>;

/** Raíz y hoja inventadas. La hoja cumple lo que pide `packed` y apunta a una lista de revocación `.example`. */
export function cadenaInventada(): CadenaInventada {
  const llavesRaiz = parDeLlaves("ES256");
  const llavesHoja = parDeLlaves("ES256");
  const nombreRaiz = nombre({ C: "ZZ", O: "Inventada", CN: "raiz.example" });
  const esCa = extension("551d13", true, secuencia(der(0x01, Buffer.from([0xff]))));
  const lista = der(0x86, Buffer.from("http://crl.example/lista.crl", "ascii"));
  const puntos = extension("551d1f", false, secuencia(secuencia(der(0xa0, der(0xa0, lista)))));
  const raiz = certificado({
    sujeto: nombreRaiz,
    emisor: nombreRaiz,
    publica: llavesRaiz.publicKey,
    firmante: llavesRaiz.privateKey,
    extensiones: [esCa],
  });
  const hoja = certificado({
    sujeto: nombre({ C: "ZZ", O: "Inventada", OU: "Authenticator Attestation", CN: "hoja.example" }),
    emisor: nombreRaiz,
    publica: llavesHoja.publicKey,
    firmante: llavesRaiz.privateKey,
    extensiones: [extension("551d13", true, secuencia()), puntos],
  });
  const base64 = raiz.toString("base64").replace(/(.{64})/g, "$1\n").trimEnd();
  const raizPem = `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----\n`;
  return { raizPem, hoja, raiz, privadaDeHoja: llavesHoja.privateKey };
}

/* ---------- Respuestas ---------- */

const sha256 = (datos: string | Buffer) => createHash("sha256").update(datos).digest();
const b64 = (datos: Uint8Array) => Buffer.from(datos).toString("base64url");

function datosDelCliente(tipo: string, contexto: Contexto, cambios: Cambios): Buffer {
  return Buffer.from(
    JSON.stringify({
      type: cambios.tipo ?? tipo,
      challenge: b64(cambios.reto ?? contexto.reto),
      origin: cambios.origen ?? contexto.origen,
      crossOrigin: "crossOrigin" in cambios ? cambios.crossOrigin : false,
      topOrigin: cambios.topOrigin,
    }),
    "utf8",
  );
}

function datosDelAutenticador(contexto: Contexto, cambios: Cambios, banderasExtra: number, cola: Buffer[]): Buffer {
  const banderas =
    (cambios.presencia === false ? 0 : BANDERA.presencia) |
    (cambios.verificacion === false ? 0 : BANDERA.verificacion) |
    banderasExtra;
  const contador = Buffer.alloc(4);
  contador.writeUInt32BE(cambios.contador ?? 0);
  return Buffer.concat([sha256(cambios.rpId ?? contexto.rpId), Buffer.from([banderas]), contador, ...cola]);
}

function atestacion(credencial: Credencial, cambios: CambiosDeRegistro, firmado: Buffer): Map<string, Cbor> {
  const formato = cambios.formato ?? "none";
  if (formato === "packed") {
    const sig = firmar(credencial.algoritmo, credencial.privada, firmado, cambios.firmaAlterada);
    return new Map<string, Cbor>([["alg", NUMERO_COSE[credencial.algoritmo]], ["sig", sig]]);
  }
  if (formato === "packed-con-certificados") {
    const cadena = cambios.certificados ?? cadenaInventada();
    const sig = firmar("ES256", cadena.privadaDeHoja, firmado, cambios.firmaAlterada);
    return new Map<string, Cbor>([["alg", NUMERO_COSE.ES256], ["sig", sig], ["x5c", [cadena.hoja]]]);
  }
  return new Map<string, Cbor>();
}

export function respuestaDeRegistro(
  credencial: Credencial,
  contexto: Contexto,
  cambios: CambiosDeRegistro = {},
): RegistrationResponseJSON {
  const cliente = datosDelCliente("webauthn.create", contexto, cambios);
  const largo = Buffer.alloc(2);
  largo.writeUInt16BE(credencial.id.length);
  const respaldo = cambios.sincronizable ? BANDERA.respaldable | BANDERA.respaldada : 0;
  const cola = [Buffer.alloc(16), largo, credencial.id, credencial.clavePublica];
  const authData = datosDelAutenticador(contexto, cambios, BANDERA.credencial | respaldo, cola);
  const formato = cambios.formato ?? "none";
  const objeto = new Map<string, Cbor>([
    ["fmt", formato === "packed-con-certificados" ? "packed" : formato],
    ["attStmt", atestacion(credencial, cambios, Buffer.concat([authData, sha256(cliente)]))],
    ["authData", authData],
  ]);
  const id = b64(cambios.id ?? credencial.id);
  return {
    id,
    rawId: id,
    type: "public-key",
    response: { clientDataJSON: b64(cliente), attestationObject: b64(cbor(objeto)), transports: ["internal"] },
    clientExtensionResults: { credProps: { rk: cambios.rk ?? true } },
  };
}

export function respuestaDeEntrada(
  credencial: Credencial,
  contexto: Contexto & Readonly<{ identificador: Uint8Array }>,
  cambios: CambiosDeEntrada = {},
): AuthenticationResponseJSON {
  const cliente = datosDelCliente("webauthn.get", contexto, cambios);
  const authData = datosDelAutenticador(contexto, cambios, 0, []);
  const firmado = Buffer.concat([authData, sha256(cliente)]);
  const usuario = "userHandle" in cambios ? cambios.userHandle : contexto.identificador;
  const id = b64(cambios.id ?? credencial.id);
  return {
    id,
    rawId: id,
    type: "public-key",
    response: {
      clientDataJSON: b64(cliente),
      authenticatorData: b64(authData),
      signature: b64(firmar(credencial.algoritmo, credencial.privada, firmado, cambios.firmaAlterada)),
      ...(usuario ? { userHandle: b64(usuario) } : {}),
    },
    clientExtensionResults: {},
  };
}
