import "server-only";
/**
 * Envoltura de la librería de WebAuthn, y el único archivo que la trae. Recibe la configuración y el reto; no lee el
 * entorno, no toca la base ni registra nada. Devuelve un motivo de lista cerrada: el mensaje de un error de la
 * librería trae el reto y el origen, así que nunca sale de aquí.
 */
import { timingSafeEqual } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import {
  cose,
  decodeAttestationObject,
  decodeClientDataJSON,
  decodeCredentialPublicKey,
  isoBase64URL,
} from "@simplewebauthn/server/helpers";

export type ConfiguracionDeWebauthn = Readonly<{ rpId: string; origen: string }>;

export type MotivoDeRechazo =
  | "configuracion"
  | "respuesta_no_valida"
  | "firma_no_valida"
  | "formato_no_admitido"
  | "origen_cruzado"
  | "identidad_no_coincide"
  | "contador"
  | "equipo_no_sirve";

export type Rechazo<M extends MotivoDeRechazo = MotivoDeRechazo> = Readonly<{ ok: false; motivo: M }>;

export type Algoritmo = -8 | -7 | -257;

export type LlaveNueva = Readonly<{
  credencial: Uint8Array;
  clavePublica: Uint8Array;
  algoritmo: Algoritmo;
  contador: number;
  sincronizable: boolean;
}>;

export type LlaveGuardada = Readonly<{
  credencial: Uint8Array;
  clavePublica: Uint8Array;
  identificador: Uint8Array;
  contador: number;
}>;

/** Lo que ve la persona en su equipo. No lleva correo: la llave se reconoce por el producto. */
const NOMBRE_VISIBLE = "Vigía Social";
/** EdDSA, ES256 y RS256. */
const ALGORITMOS: readonly Algoritmo[] = [-8, -7, -257];
/** Tope de la especificación y de la base. */
const LARGO_MAXIMO_DE_CREDENCIAL = 1023;

const rechazo = <M extends MotivoDeRechazo>(motivo: M): Rechazo<M> => ({ ok: false, motivo });

/** Sin dominio la librería no compararía el RP ID, y sin reto se firmaría uno vacío. */
function faltaUnDato(config: ConfiguracionDeWebauthn, reto: Uint8Array): boolean {
  return !config.rpId || !config.origen || reto.length === 0;
}

export async function opcionesDeRegistro(
  config: ConfiguracionDeWebauthn,
  reto: Uint8Array,
  identificador: Uint8Array,
  excluidas: readonly Uint8Array[],
): Promise<Readonly<{ ok: true; opciones: PublicKeyCredentialCreationOptionsJSON }> | Rechazo<"configuracion">> {
  try {
    if (faltaUnDato(config, reto)) return rechazo("configuracion");
    const opciones = await generateRegistrationOptions({
      rpName: NOMBRE_VISIBLE,
      rpID: config.rpId,
      userName: NOMBRE_VISIBLE,
      userDisplayName: NOMBRE_VISIBLE,
      userID: new Uint8Array(identificador),
      challenge: new Uint8Array(reto),
      attestationType: "none",
      excludeCredentials: excluidas.map((credencial) => ({ id: isoBase64URL.fromBuffer(new Uint8Array(credencial)) })),
      // Objeto nuevo cada vez: la librería lo modifica.
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      supportedAlgorithmIDs: [...ALGORITMOS],
    });
    return { ok: true, opciones };
  } catch {
    return rechazo("configuracion");
  }
}

export async function opcionesDeEntrada(
  config: ConfiguracionDeWebauthn,
  reto: Uint8Array,
): Promise<Readonly<{ ok: true; opciones: PublicKeyCredentialRequestOptionsJSON }> | Rechazo<"configuracion">> {
  try {
    if (faltaUnDato(config, reto)) return rechazo("configuracion");
    const opciones = await generateAuthenticationOptions({
      rpID: config.rpId,
      challenge: new Uint8Array(reto),
      userVerification: "required",
    });
    return { ok: true, opciones };
  } catch {
    return rechazo("configuracion");
  }
}

/** La librería deja pasar `crossOrigin` cuando no viene `topOrigin`. */
function vieneDeOtroOrigen(clientDataJSON: string): boolean {
  const { crossOrigin } = decodeClientDataJSON(clientDataJSON);
  return crossOrigin !== undefined && crossOrigin !== false;
}

/**
 * Se mira ANTES de llamar a la librería: sin raíces configuradas acepta certificados inventados, y con ellas sale a la
 * red a pedir listas de revocación.
 */
function formatoAdmitido(attestationObject: string): boolean {
  const objeto = decodeAttestationObject(isoBase64URL.toBuffer(attestationObject));
  const formato = objeto.get("fmt");
  if (formato === "none") return true;
  return formato === "packed" && objeto.get("attStmt").get("x5c") === undefined;
}

type Esperado = Readonly<{ expectedChallenge: string; expectedOrigin: string; expectedRPID: string }>;

function esperado(config: ConfiguracionDeWebauthn, reto: Uint8Array): Esperado {
  return {
    expectedChallenge: isoBase64URL.fromBuffer(new Uint8Array(reto)),
    expectedOrigin: config.origen,
    expectedRPID: config.rpId,
  };
}

type ResultadoDeRegistro =
  | Readonly<{ ok: true; llave: LlaveNueva }>
  | Rechazo<Exclude<MotivoDeRechazo, "contador">>;

async function comprobarRegistro(
  config: ConfiguracionDeWebauthn,
  reto: Uint8Array,
  respuesta: RegistrationResponseJSON,
): Promise<ResultadoDeRegistro> {
  if (vieneDeOtroOrigen(respuesta.response.clientDataJSON)) return rechazo("origen_cruzado");
  if (!formatoAdmitido(respuesta.response.attestationObject)) return rechazo("formato_no_admitido");

  const { verified, registrationInfo } = await verifyRegistrationResponse({
    ...esperado(config, reto),
    response: respuesta,
    requireUserVerification: true,
    supportedAlgorithmIDs: [...ALGORITMOS],
  });
  if (verified !== true) return rechazo("firma_no_valida");

  const { credential, credentialDeviceType } = registrationInfo!;
  // La librería no compara el `id` declarado con el que firmó el equipo.
  if (credential.id !== respuesta.id) return rechazo("identidad_no_coincide");
  const credencial = new Uint8Array(isoBase64URL.toBuffer(credential.id));
  if (credencial.length > LARGO_MAXIMO_DE_CREDENCIAL) return rechazo("respuesta_no_valida");
  if (respuesta.clientExtensionResults?.credProps?.rk === false) return rechazo("equipo_no_sirve");

  return {
    ok: true,
    llave: {
      credencial,
      clavePublica: new Uint8Array(credential.publicKey),
      algoritmo: decodeCredentialPublicKey(credential.publicKey).get(cose.COSEKEYS.alg) as Algoritmo,
      contador: credential.counter,
      sincronizable: credentialDeviceType === "multiDevice",
    },
  };
}

export async function verificarRegistro(
  config: ConfiguracionDeWebauthn,
  reto: Uint8Array,
  respuesta: RegistrationResponseJSON,
): Promise<ResultadoDeRegistro> {
  try {
    if (faltaUnDato(config, reto)) return rechazo("configuracion");
    return await comprobarRegistro(config, reto, respuesta);
  } catch {
    return rechazo("respuesta_no_valida");
  }
}

/** Comparación en tiempo constante de un texto base64url contra los bytes guardados. */
function mismosBytes(recibido: unknown, guardado: Uint8Array): boolean {
  if (typeof recibido !== "string") return false;
  const a = Buffer.from(recibido, "utf8");
  const b = Buffer.from(isoBase64URL.fromBuffer(new Uint8Array(guardado)), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** La regla de la librería: con 0 y 0 pasa; si alguno es mayor que 0, el nuevo tiene que ser mayor. */
const noAvanza = (nuevo: number, guardado: number) => (nuevo > 0 || guardado > 0) && nuevo <= guardado;

type ResultadoDeEntrada =
  | Readonly<{ ok: true; contador: number }>
  | Rechazo<Exclude<MotivoDeRechazo, "formato_no_admitido" | "equipo_no_sirve">>;

async function comprobarEntrada(
  config: ConfiguracionDeWebauthn,
  reto: Uint8Array,
  respuesta: AuthenticationResponseJSON,
  llave: LlaveGuardada,
): Promise<ResultadoDeEntrada> {
  if (!Number.isSafeInteger(llave.contador) || llave.contador < 0) return rechazo("respuesta_no_valida");
  if (vieneDeOtroOrigen(respuesta.response.clientDataJSON)) return rechazo("origen_cruzado");
  // La librería no compara ni el `id` con la llave guardada ni el `userHandle` con su dueño.
  if (!mismosBytes(respuesta.id, llave.credencial)) return rechazo("identidad_no_coincide");
  if (!mismosBytes(respuesta.response.userHandle, llave.identificador)) return rechazo("identidad_no_coincide");

  const { verified, authenticationInfo } = await verifyAuthenticationResponse({
    ...esperado(config, reto),
    response: respuesta,
    requireUserVerification: true,
    // La librería mira el contador ANTES que la firma. Se le pasa 0 para que verifique la firma y la regla se aplica
    // después: así «contador» solo sale con una firma buena.
    credential: { id: respuesta.id, publicKey: new Uint8Array(llave.clavePublica), counter: 0 },
  });
  if (verified !== true) return rechazo("firma_no_valida");
  const { newCounter } = authenticationInfo;
  if (noAvanza(newCounter, llave.contador)) return rechazo("contador");
  return { ok: true, contador: newCounter };
}

export async function verificarEntrada(
  config: ConfiguracionDeWebauthn,
  reto: Uint8Array,
  respuesta: AuthenticationResponseJSON,
  llave: LlaveGuardada,
): Promise<ResultadoDeEntrada> {
  try {
    if (faltaUnDato(config, reto)) return rechazo("configuracion");
    return await comprobarEntrada(config, reto, respuesta, llave);
  } catch {
    return rechazo("respuesta_no_valida");
  }
}
