/** Lo que llega del navegador: forma exacta, topes de largo y sin claves de más en lo que se usa. */
import { describe, expect, test } from "vitest";
import {
  bytesDeBase64url,
  leerPedidoConCodigo,
  leerPedidoTerminarEntrada,
  leerPedidoTerminarRegistro,
  leerPedidoVacio,
  TOPES,
} from "@/acceso/forma";

const b64 = (bytes: number, relleno = 7) => Buffer.alloc(bytes, relleno).toString("base64url");
const CODIGO = b64(32);

const registro = () => ({
  equipo: "celular",
  respuesta: {
    id: b64(16),
    rawId: b64(16),
    type: "public-key",
    response: { clientDataJSON: b64(100), attestationObject: b64(200) },
    clientExtensionResults: {},
  },
});
const entrada = () => ({
  respuesta: {
    id: b64(16),
    rawId: b64(16),
    type: "public-key",
    response: { clientDataJSON: b64(100), authenticatorData: b64(37), signature: b64(64), userHandle: b64(32) },
    clientExtensionResults: {},
  },
});

type Objeto = Record<string, unknown>;

/** Copia con el valor de `ruta` cambiado (`undefined` lo quita). */
function con(base: Objeto, ruta: string, valor: unknown): Objeto {
  const [clave, ...resto] = ruta.split(".") as [string, ...string[]];
  const nuevo = resto.length ? con(base[clave] as Objeto, resto.join("."), valor) : valor;
  const copia = { ...base, [clave]: nuevo };
  if (nuevo === undefined) delete copia[clave];
  return copia;
}

const NO_OBJETOS = [undefined, null, 7, "texto", true, [], [1]];

describe("base64url canónica", () => {
  test("devuelve los bytes", () => {
    expect(bytesDeBase64url(b64(32), 43)).toEqual(Buffer.alloc(32, 7));
  });

  test.each(["", "a=", "AA==", "a+b/", "a b", "A", "AB", "é", 7, null, undefined])("rechaza %j", (texto) => {
    expect(bytesDeBase64url(texto, 100)).toBeNull();
  });

  test("rechaza lo que pasa del tope de caracteres", () => {
    expect(bytesDeBase64url(b64(3), 4)).not.toBeNull();
    expect(bytesDeBase64url(b64(6), 4)).toBeNull();
  });
});

describe("el código del enlace", () => {
  test("32 bytes, y solo se entrega el código", () => {
    expect(leerPedidoConCodigo({ codigo: CODIGO, sobra: 1 })).toStrictEqual({ codigo: CODIGO });
  });

  test.each([b64(31), b64(33), "", `${CODIGO}=`, ` ${CODIGO}`, 7, null, undefined])("rechaza %j", (codigo) => {
    expect(leerPedidoConCodigo({ codigo })).toBeNull();
  });

  test.each(NO_OBJETOS)("rechaza el cuerpo %j", (cuerpo) => {
    expect(leerPedidoConCodigo(cuerpo)).toBeNull();
  });
});

describe("cuerpo vacío", () => {
  test("cualquier objeto vale y sale vacío", () => {
    expect(leerPedidoVacio({})).toStrictEqual({});
    expect(leerPedidoVacio({ sobra: 1 })).toStrictEqual({});
  });

  test.each(NO_OBJETOS)("rechaza %j", (cuerpo) => {
    expect(leerPedidoVacio(cuerpo)).toBeNull();
  });
});

describe.each([
  ["registro", registro, leerPedidoTerminarRegistro],
  ["entrada", entrada, leerPedidoTerminarEntrada],
] as const)("terminar %s", (_cual, valido, leer) => {
  test("lo válido pasa tal cual", () => {
    expect(leer(valido())).toStrictEqual(valido());
  });

  test("las claves de más no pasan", () => {
    let sucio = valido() as Objeto;
    for (const ruta of ["sobra", "respuesta.sobra", "respuesta.response.sobra", "respuesta.clientExtensionResults.sobra"]) {
      sucio = con(sucio, ruta, "x");
    }
    sucio = con(sucio, "respuesta.authenticatorAttachment", "platform");

    expect(leer(JSON.parse(JSON.stringify(sucio)))).toStrictEqual(valido());
  });

  test("una clave __proto__ no llega al resultado", () => {
    const sucio = JSON.parse(JSON.stringify(valido()).replace('"type"', '"__proto__":{"a":1},"type"'));
    expect(leer(sucio)).toStrictEqual(valido());
  });

  test.each(NO_OBJETOS)("rechaza el cuerpo %j", (cuerpo) => {
    expect(leer(cuerpo)).toBeNull();
  });

  test.each([
    ["respuesta", undefined],
    ["respuesta", []],
    ["respuesta.id", undefined],
    ["respuesta.id", ""],
    ["respuesta.id", "a+b="],
    ["respuesta.rawId", 7],
    ["respuesta.type", "otra"],
    ["respuesta.type", undefined],
    ["respuesta.response", null],
    ["respuesta.response.clientDataJSON", undefined],
    ["respuesta.clientExtensionResults", undefined],
    ["respuesta.clientExtensionResults", "x"],
  ])("rechaza %s = %j", (ruta, valor) => {
    expect(leer(con(valido(), ruta, valor))).toBeNull();
  });
});

describe("campos propios del registro", () => {
  test.each(["attestationObject"])("exige %s", (campo) => {
    expect(leerPedidoTerminarRegistro(con(registro(), `respuesta.response.${campo}`, undefined))).toBeNull();
  });

  test.each([undefined, "", "tablet", "Celular", 1])("rechaza el equipo %j", (equipo) => {
    expect(leerPedidoTerminarRegistro(con(registro(), "equipo", equipo))).toBeNull();
  });

  test("admite computador", () => {
    expect(leerPedidoTerminarRegistro(con(registro(), "equipo", "computador"))).toMatchObject({ equipo: "computador" });
  });

  test.each([true, false])("conserva credProps.rk = %s", (rk) => {
    const cuerpo = con(registro(), "respuesta.clientExtensionResults", { credProps: { rk, sobra: 1 } });
    expect(leerPedidoTerminarRegistro(cuerpo)?.respuesta.clientExtensionResults).toStrictEqual({ credProps: { rk } });
  });

  test.each([{ credProps: {} }, { credProps: null }, { credProps: { rk: "no" } }])("descarta %j", (extensiones) => {
    const cuerpo = con(registro(), "respuesta.clientExtensionResults", extensiones);
    expect(leerPedidoTerminarRegistro(cuerpo)?.respuesta.clientExtensionResults).toStrictEqual({});
  });
});

describe("campos propios de la entrada", () => {
  test.each(["authenticatorData", "signature"])("exige %s", (campo) => {
    expect(leerPedidoTerminarEntrada(con(entrada(), `respuesta.response.${campo}`, undefined))).toBeNull();
  });

  test.each([undefined, null])("sin userHandle (%j) pasa, y la clave no aparece", (userHandle) => {
    const cuerpo = con(entrada(), "respuesta.response", { ...entrada().respuesta.response, userHandle });
    expect(leerPedidoTerminarEntrada(cuerpo)?.respuesta.response).not.toHaveProperty("userHandle");
  });

  test.each(["", 7, "a=", b64(65)])("rechaza userHandle %j", (userHandle) => {
    expect(leerPedidoTerminarEntrada(con(entrada(), "respuesta.response.userHandle", userHandle))).toBeNull();
  });
});

describe("topes de largo, en bytes decodificados", () => {
  test("son los acordados", () => {
    expect(TOPES).toEqual({
      credencial: 1023,
      clientDataJSON: 3072,
      attestationObject: 12288,
      authenticatorData: 3072,
      signature: 768,
      userHandle: 64,
    });
  });

  type Fila = [ruta: string[], tope: number, base: () => Objeto, leer: (c: unknown) => unknown];
  const R = leerPedidoTerminarRegistro;
  const E = leerPedidoTerminarEntrada;
  test.each<Fila>([
    [["respuesta.id", "respuesta.rawId"], TOPES.credencial, registro, R],
    [["respuesta.response.clientDataJSON"], TOPES.clientDataJSON, registro, R],
    [["respuesta.response.attestationObject"], TOPES.attestationObject, registro, R],
    [["respuesta.id", "respuesta.rawId"], TOPES.credencial, entrada, E],
    [["respuesta.response.clientDataJSON"], TOPES.clientDataJSON, entrada, E],
    [["respuesta.response.authenticatorData"], TOPES.authenticatorData, entrada, E],
    [["respuesta.response.signature"], TOPES.signature, entrada, E],
    [["respuesta.response.userHandle"], TOPES.userHandle, entrada, E],
  ])("%j admite %i bytes y ni uno más", (rutas, tope, base, leer) => {
    for (const ruta of rutas) {
      expect(leer(con(base(), ruta, b64(tope)))).not.toBeNull();
      expect(leer(con(base(), ruta, b64(tope + 1)))).toBeNull();
    }
  });
});
