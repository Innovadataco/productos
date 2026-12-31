// @vitest-environment jsdom
/** F6: las llaves sobre la librería de verdad; solo `navigator.credentials` es un doble. */
import { WebAuthnAbortService } from "@simplewebauthn/browser";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { crearLlaves } from "@/conexion/entrada/llaves-navegador";
import { alDelEquipo } from "@/pantallas/entrada/transiciones";

const registro = {
  challenge: "cmV0bw",
  rp: { id: "localhost", name: "x" },
  user: { id: "dQ", name: "u", displayName: "u" },
  pubKeyCredParams: [{ type: "public-key", alg: -7 }],
};
const acceso = { challenge: "cmV0bw", rpId: "localhost" };
const creada = {
  id: "aWQ",
  rawId: new Uint8Array([1]).buffer,
  type: "public-key",
  response: { attestationObject: new Uint8Array([2]).buffer, clientDataJSON: new Uint8Array([3]).buffer },
  getClientExtensionResults: () => ({}),
};

let create: ReturnType<typeof vi.fn>;
let get: ReturnType<typeof vi.fn>;
const viva = () => new AbortController().signal;
/** Una ventana que solo termina si la cancelan. */
const abierta = ({ signal }: { signal: AbortSignal }) =>
  new Promise((_si, no) => signal.addEventListener("abort", () => no(signal.reason)));

beforeEach(() => {
  create = vi.fn(async () => creada);
  get = vi.fn(async () => creada);
  vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
  Object.defineProperty(navigator, "credentials", { configurable: true, value: { create, get } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("la ventana", () => {
  test("registrar llama a `create` en el mismo turno", () => {
    void crearLlaves().registrar(registro, viva());

    expect(create).toHaveBeenCalledTimes(1);
  });

  test("entrar llama a `get` en el mismo turno", () => {
    void crearLlaves().entrar(acceso, viva());

    expect(get).toHaveBeenCalledTimes(1);
  });

  test("entrega la respuesta que se manda al servidor", async () => {
    const r = await crearLlaves().registrar(registro, viva());

    expect(r).toMatchObject({ ok: true, respuesta: { id: "aWQ", type: "public-key" } });
  });

  test("disponibles solo con PublicKeyCredential", () => {
    expect(crearLlaves().disponibles()).toBe(true);
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(crearLlaves().disponibles()).toBe(false);
  });
});

describe("errores", () => {
  test.each([
    ["InvalidStateError", "ya_registrado"],
    ["NotAllowedError", "registro_fallido"],
    ["ConstraintError", "equipo_no_sirve"],
    ["NotSupportedError", "equipo_no_sirve"],
    ["AbortError", "registro_fallido"],
    ["SecurityError", "registro_fallido"],
  ])("%s conserva su nombre al registrar y lleva a %s, sin el mensaje", async (nombre, tipo) => {
    const registrado = vi.spyOn(console, "warn");
    create.mockRejectedValue(new DOMException("detalle privado", nombre));

    const r = await crearLlaves().registrar(registro, viva());

    expect(r).toStrictEqual({ ok: false, error: nombre });
    expect(alDelEquipo({ tipo: "primera", esperando: true }, "registrar", r).estado.tipo).toBe(tipo);
    // Cancelar y «ya registrado» no se anotan; lo demás, solo el nombre.
    const callado = ["NotAllowedError", "AbortError", "InvalidStateError"].includes(nombre);
    expect(registrado.mock.calls).toEqual(callado ? [] : [[nombre]]);
  });

  test.each(["InvalidStateError", "NotAllowedError", "ConstraintError", "NotSupportedError", "AbortError"])(
    "%s al entrar es entrada_fallida",
    async (nombre) => {
      get.mockRejectedValue(new DOMException("detalle privado", nombre));

      const r = await crearLlaves().entrar(acceso, viva());

      expect(r).toStrictEqual({ ok: false, error: nombre });
      expect(alDelEquipo({ tipo: "entrar", esperando: true }, "entrar", r).estado.tipo).toBe("entrada_fallida");
    },
  );
});

describe("cancelar", () => {
  test("al abortar la señal se cancela la ventana", async () => {
    create.mockImplementation(abierta);
    const corte = new AbortController();
    const r = crearLlaves().registrar(registro, corte.signal);

    corte.abort();

    expect(await r).toStrictEqual({ ok: false, error: "AbortError" });
  });

  test("con la señal ya abortada no se abre nada", async () => {
    const corte = new AbortController();
    corte.abort();

    expect(await crearLlaves().entrar(acceso, corte.signal)).toStrictEqual({ ok: false, error: "AbortError" });
    expect(get).not.toHaveBeenCalled();
  });

  test("al terminar no queda oyente en la señal", async () => {
    const cancelar = vi.spyOn(WebAuthnAbortService, "cancelCeremony");
    const corte = new AbortController();
    await crearLlaves().entrar(acceso, corte.signal);

    corte.abort();

    expect(cancelar).not.toHaveBeenCalled();
  });
});
