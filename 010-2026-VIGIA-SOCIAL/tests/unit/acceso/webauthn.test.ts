import { randomBytes } from "node:crypto";
import { SettingsService, verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  opcionesDeEntrada,
  opcionesDeRegistro,
  verificarEntrada,
  verificarRegistro,
  type LlaveGuardada,
} from "@/acceso/webauthn";
import {
  cadenaInventada,
  crearCredencial,
  NUMERO_COSE,
  respuestaDeEntrada,
  respuestaDeRegistro,
  type CambiosDeEntrada,
  type CambiosDeRegistro,
  type Credencial,
} from "../../apoyo/autenticador";

const CONFIG = { rpId: "localhost", origen: "http://localhost:5011" } as const;
const RETO = randomBytes(32);
const IDENTIFICADOR = randomBytes(32);
const CONTEXTO = { ...CONFIG, reto: RETO, identificador: IDENTIFICADOR };
const ALGORITMOS = ["ES256", "EdDSA", "RS256"] as const;
const MOTIVOS = [
  "configuracion",
  "respuesta_no_valida",
  "firma_no_valida",
  "formato_no_admitido",
  "origen_cruzado",
  "identidad_no_coincide",
  "contador",
  "equipo_no_sirve",
];

const red = vi.fn(async () => {
  throw new Error("una prueba intentó salir a la red");
});

beforeEach(() => {
  red.mockClear();
  vi.stubGlobal("fetch", red);
});

afterEach(() => {
  // La librería se traga los errores de `fetch`: por eso se mira si alguien lo llamó.
  expect(red).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

let credencial: Credencial;
beforeAll(() => {
  credencial = crearCredencial("ES256");
});

const registrar = (cambios: CambiosDeRegistro = {}, de: Credencial = credencial) =>
  verificarRegistro(CONFIG, RETO, respuestaDeRegistro(de, CONTEXTO, cambios));

const guardada = (de: Credencial = credencial, contador = 0): LlaveGuardada => ({
  credencial: de.id,
  clavePublica: de.clavePublica,
  identificador: IDENTIFICADOR,
  contador,
});

const entrar = (cambios: CambiosDeEntrada = {}, llave: LlaveGuardada = guardada(), de: Credencial = credencial) =>
  verificarEntrada(CONFIG, RETO, respuestaDeEntrada(de, CONTEXTO, cambios), llave);

const rechazo = (motivo: string) => ({ ok: false, motivo });

describe("el autenticador de prueba lo acepta la librería real", () => {
  test.each(ALGORITMOS)("registro y entrada con %s", async (algoritmo) => {
    const propia = crearCredencial(algoritmo);
    const esperado = {
      expectedChallenge: RETO.toString("base64url"),
      expectedOrigin: CONFIG.origen,
      expectedRPID: CONFIG.rpId,
      requireUserVerification: true,
    };

    const registro = await verifyRegistrationResponse({ ...esperado, response: respuestaDeRegistro(propia, CONTEXTO) });
    const entrada = await verifyAuthenticationResponse({
      ...esperado,
      response: respuestaDeEntrada(propia, CONTEXTO),
      credential: { id: propia.id.toString("base64url"), publicKey: new Uint8Array(propia.clavePublica), counter: 0 },
    });

    expect(registro.verified).toBe(true);
    expect(entrada.verified).toBe(true);
  });
});

describe("opciones de registro", () => {
  const pedir = () => opcionesDeRegistro(CONFIG, RETO, IDENTIFICADOR, []);

  async function opciones() {
    const resultado = await pedir();
    if (!resultado.ok) throw new Error("no salieron las opciones");
    return resultado.opciones;
  }

  test("piden verificación del usuario y llave descubrible, sin elegir el tipo de equipo", async () => {
    const o = await opciones();

    expect(o.authenticatorSelection).toEqual({
      userVerification: "required",
      residentKey: "required",
      requireResidentKey: true,
    });
    expect(o.hints).toEqual([]);
    expect(o.attestation).toBe("none");
  });

  test("llevan los tres algoritmos fijos, el reto dado y el dominio configurado", async () => {
    const o = await opciones();

    expect(o.pubKeyCredParams.map((p) => p.alg)).toEqual([-8, -7, -257]);
    expect(o.challenge).toBe(RETO.toString("base64url"));
    expect(o.rp).toEqual({ id: "localhost", name: "Vigía Social" });
  });

  test("el equipo ve «Vigía Social» y el identificador al azar, nunca un correo ni el id del usuario", async () => {
    const o = await opciones();

    expect(o.user).toEqual({
      id: IDENTIFICADOR.toString("base64url"),
      name: "Vigía Social",
      displayName: "Vigía Social",
    });
    expect(JSON.stringify(o)).not.toContain("@");
  });

  test("excluyen solo las llaves recibidas", async () => {
    const otra = randomBytes(32);

    const resultado = await opcionesDeRegistro(CONFIG, RETO, IDENTIFICADOR, [credencial.id, otra]);

    expect(resultado.ok && resultado.opciones.excludeCredentials?.map((c) => c.id)).toEqual([
      credencial.id.toString("base64url"),
      otra.toString("base64url"),
    ]);
  });

  test("cada llamada entrega objetos nuevos", async () => {
    const una = await opciones();
    const otra = await opciones();

    expect(una.authenticatorSelection).not.toBe(otra.authenticatorSelection);
    expect(una.pubKeyCredParams).not.toBe(otra.pubKeyCredParams);
  });

  test("con un dato imposible no lanzan: devuelven «configuracion»", async () => {
    const nada = null as unknown as Uint8Array[];

    expect(await opcionesDeRegistro(CONFIG, RETO, IDENTIFICADOR, nada)).toEqual(rechazo("configuracion"));
    expect(await opcionesDeEntrada(CONFIG, nada as unknown as Uint8Array)).toEqual(rechazo("configuracion"));
  });
});

describe("opciones de entrada", () => {
  test("exigen verificación del usuario y no nombran ninguna llave", async () => {
    const resultado = await opcionesDeEntrada(CONFIG, RETO);

    expect(resultado).toEqual({
      ok: true,
      opciones: expect.objectContaining({
        rpId: "localhost",
        challenge: RETO.toString("base64url"),
        userVerification: "required",
      }),
    });
    expect(resultado.ok && resultado.opciones.allowCredentials).toBeUndefined();
  });

  test.each([
    ["rpId vacío", { ...CONFIG, rpId: "" }, RETO],
    ["origen vacío", { ...CONFIG, origen: "" }, RETO],
    ["reto vacío", CONFIG, Buffer.alloc(0)],
  ])("con %s las cuatro devuelven «configuracion»", async (_caso, config, reto) => {
    const contexto = { ...CONTEXTO, reto };
    const resultados = [
      await opcionesDeEntrada(config, reto),
      await opcionesDeRegistro(config, reto, IDENTIFICADOR, []),
      await verificarRegistro(config, reto, respuestaDeRegistro(credencial, contexto)),
      await verificarEntrada(config, reto, respuestaDeEntrada(credencial, contexto), guardada()),
    ];

    expect(resultados).toEqual(Array(4).fill(rechazo("configuracion")));
  });
});

describe("verificar el registro", () => {
  test.each(ALGORITMOS)("acepta %s y entrega lo que se guarda", async (algoritmo) => {
    const propia = crearCredencial(algoritmo);

    const resultado = await registrar({}, propia);

    expect(resultado).toEqual({
      ok: true,
      llave: {
        credencial: new Uint8Array(propia.id),
        clavePublica: new Uint8Array(propia.clavePublica),
        algoritmo: NUMERO_COSE[algoritmo],
        contador: 0,
        sincronizable: false,
      },
    });
  });

  test("marca la llave sincronizable y conserva el contador", async () => {
    const resultado = await registrar({ sincronizable: true, contador: 7 });

    expect(resultado.ok && resultado.llave).toMatchObject({ sincronizable: true, contador: 7 });
  });

  test("acepta `packed` sin certificados", async () => {
    expect((await registrar({ formato: "packed" })).ok).toBe(true);
  });

  test("rechaza `packed` con la firma alterada: la librería no lanza, devuelve `verified: false`", async () => {
    expect(await registrar({ formato: "packed", firmaAlterada: true })).toEqual(rechazo("firma_no_valida"));
  });

  test.each<[string, CambiosDeRegistro]>([
    ["sin verificación del usuario", { verificacion: false }],
    ["sin presencia", { presencia: false }],
    ["otro RP ID", { rpId: "otro.example" }],
    ["otro puerto", { origen: "http://localhost:5012" }],
    ["https en vez de http", { origen: "https://localhost:5011" }],
    ["subdominio", { origen: "http://a.localhost:5011" }],
    ["barra final", { origen: "http://localhost:5011/" }],
    ["origen que empieza igual", { origen: "http://localhost:5011.example" }],
    ["tipo de entrada", { tipo: "webauthn.get" }],
    ["otro reto", { reto: randomBytes(32) }],
    ["topOrigin sin crossOrigin", { topOrigin: "http://otro.example" }],
    ["algoritmo fuera de la lista", {}],
  ])("rechaza: %s", async (caso, cambios) => {
    const de = caso === "algoritmo fuera de la lista" ? crearCredencial("ES384") : credencial;

    expect(await registrar(cambios, de)).toEqual(rechazo("respuesta_no_valida"));
  });

  test.each([true, "true", 1])("rechaza crossOrigin = %j aunque no venga topOrigin", async (crossOrigin) => {
    expect(await registrar({ crossOrigin })).toEqual(rechazo("origen_cruzado"));
  });

  test("acepta una respuesta que no trae crossOrigin", async () => {
    expect((await registrar({ crossOrigin: undefined })).ok).toBe(true);
  });

  test.each(["fido-u2f", "tpm", "android-key", "android-safetynet", "apple", "inventado"])(
    "rechaza el formato %s",
    async (formato) => {
      expect(await registrar({ formato })).toEqual(rechazo("formato_no_admitido"));
    },
  );

  test("rechaza `packed` con certificados inventados", async () => {
    expect(await registrar({ formato: "packed-con-certificados" })).toEqual(rechazo("formato_no_admitido"));
  });

  test("con una raíz configurada, `packed` con certificados se rechaza sin pedir la lista de revocación", async () => {
    const certificados = cadenaInventada();
    SettingsService.setRootCertificates({ identifier: "packed", certificates: [certificados.raizPem] });

    const resultado = await registrar({ formato: "packed-con-certificados", certificados });
    SettingsService.setRootCertificates({ identifier: "packed", certificates: [] });

    expect(resultado).toEqual(rechazo("formato_no_admitido"));
  });

  test("`credProps.rk === false` da «equipo no sirve»", async () => {
    expect(await registrar({ rk: false })).toEqual(rechazo("equipo_no_sirve"));
  });

  test("sin `credProps` acepta: no todos los navegadores lo informan", async () => {
    const respuesta = { ...respuestaDeRegistro(credencial, CONTEXTO), clientExtensionResults: {} };

    expect((await verificarRegistro(CONFIG, RETO, respuesta)).ok).toBe(true);
  });

  test("rechaza un identificador declarado que no es el firmado", async () => {
    expect(await registrar({ id: randomBytes(32) })).toEqual(rechazo("identidad_no_coincide"));
  });

  test.each([1023, 1024])("identificador de %i bytes: el máximo es 1023", async (largo) => {
    const propia = crearCredencial("ES256", randomBytes(largo));

    expect((await registrar({}, propia)).ok).toBe(largo <= 1023);
  });
});

describe("verificar la entrada", () => {
  test.each(ALGORITMOS)("acepta %s con contador 0 y 0", async (algoritmo) => {
    const propia = crearCredencial(algoritmo);

    expect(await entrar({}, guardada(propia), propia)).toEqual({ ok: true, contador: 0 });
  });

  test.each<[string, CambiosDeEntrada]>([
    ["sin verificación del usuario", { verificacion: false }],
    ["sin presencia", { presencia: false }],
    ["otro RP ID", { rpId: "otro.example" }],
    ["otro puerto", { origen: "http://localhost:5012" }],
    ["barra final", { origen: "http://localhost:5011/" }],
    ["tipo de registro", { tipo: "webauthn.create" }],
    ["otro reto", { reto: randomBytes(32) }],
    ["topOrigin sin crossOrigin", { topOrigin: "http://otro.example" }],
  ])("rechaza: %s", async (_caso, cambios) => {
    expect(await entrar(cambios)).toEqual(rechazo("respuesta_no_valida"));
  });

  test("rechaza la firma alterada: la librería no lanza, devuelve `verified: false`", async () => {
    expect(await entrar({ firmaAlterada: true })).toEqual(rechazo("firma_no_valida"));
  });

  test("rechaza la firma de otra llave", async () => {
    const ajena = crearCredencial("ES256", credencial.id);

    expect(await entrar({}, guardada(), ajena)).toEqual(rechazo("firma_no_valida"));
  });

  test.each<[string, CambiosDeEntrada]>([
    ["sin userHandle", { userHandle: null }],
    ["userHandle ajeno del mismo largo", { userHandle: randomBytes(32) }],
    ["userHandle que es prefijo del bueno", { userHandle: IDENTIFICADOR.subarray(0, 31) }],
    ["identificador de otra credencial", { id: randomBytes(32) }],
  ])("rechaza: %s", async (_caso, cambios) => {
    expect(await entrar(cambios)).toEqual(rechazo("identidad_no_coincide"));
  });

  test.each([true, "true", 1])("rechaza crossOrigin = %j", async (crossOrigin) => {
    expect(await entrar({ crossOrigin })).toEqual(rechazo("origen_cruzado"));
  });

  test.each([
    [0, 1],
    [5, 6],
    [5, 4_294_967_295],
  ])("contador guardado %i y nuevo %i: entra y devuelve el nuevo", async (antes, contador) => {
    expect(await entrar({ contador }, guardada(credencial, antes))).toEqual({ ok: true, contador });
  });

  test.each([
    [5, 5],
    [5, 4],
    [5, 0],
  ])("contador guardado %i y nuevo %i: «contador»", async (antes, contador) => {
    expect(await entrar({ contador }, guardada(credencial, antes))).toEqual(rechazo("contador"));
  });

  test("«contador» solo sale con una firma buena: sin ella es «firma_no_valida»", async () => {
    const resultado = await entrar({ contador: 1, firmaAlterada: true }, guardada(credencial, 5));

    expect(resultado).toEqual(rechazo("firma_no_valida"));
  });

  test.each([-1, 1.5, Number.NaN])("un contador guardado que no sirve (%s) no deja entrar", async (antes) => {
    expect(await entrar({ contador: 9 }, guardada(credencial, antes))).toEqual(rechazo("respuesta_no_valida"));
  });
});

describe("lo que sale nunca trae el error de la librería", () => {
  const basura: unknown[] = [undefined, null, {}, [], "texto", 7, { id: "a", rawId: "a", response: null }];

  test.each(basura)("registro y entrada con %j devuelven un motivo de la lista", async (cuerpo) => {
    const registro = await verificarRegistro(CONFIG, RETO, cuerpo as never);
    const entrada = await verificarEntrada(CONFIG, RETO, cuerpo as never, guardada());

    for (const resultado of [registro, entrada]) {
      expect(resultado.ok).toBe(false);
      expect(MOTIVOS).toContain(!resultado.ok && resultado.motivo);
    }
  });

  test("ni el reto ni el origen aparecen en un rechazo", async () => {
    const otro = "http://otro.example";
    const resultados = [
      await registrar({ origen: otro }),
      await registrar({ reto: randomBytes(32) }),
      await entrar({ origen: otro }),
      await entrar({ reto: randomBytes(32) }),
    ];

    for (const resultado of resultados) {
      expect(Object.keys(resultado)).toEqual(["ok", "motivo"]);
      expect(MOTIVOS).toContain(!resultado.ok && resultado.motivo);
    }
  });
});
