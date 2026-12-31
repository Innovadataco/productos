/** Entrada (T10): todo fallo es `fallo`, la sesión solo con `entro` y la purga aparte. */
import { createHash, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { empezarEntrada, terminarEntrada } from "@/acceso/entrada";
import { leerPedido } from "@/acceso/pedido";
import { sellarReto } from "@/acceso/sobre-reto";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { crearCredencial } from "../../apoyo/autenticador";
import { crearBaseDeAcceso, rechazo, type BaseDeAcceso } from "../../apoyo/base-de-acceso";
import {
  capturarRegistro,
  COOKIE_DE_RETO,
  COOKIE_DE_SESION,
  ORIGEN,
  pedidoDeEntrada,
  ponerEntorno,
  post,
  registrarUna,
  RP_ID,
  valorDe,
  type Registrada,
} from "../../apoyo/recorrido-de-acceso";

/** Suelta lo retenido y deja terminar el trabajo en tiempo real: el reloj falso no mueve la comprobación de firmas. */
async function soltarYReposar(soltar: () => void): Promise<void> {
  vi.useRealTimers();
  soltar();
  await new Promise((resolver) => setTimeout(resolver, 50));
}

let base: BaseDeAcceso;
vi.mock("@/db/prisma", () => ({ baseDe: async () => base.db }));

let lineas: string[];
let registrada: Registrada;
beforeEach(async () => {
  base = crearBaseDeAcceso();
  ponerEntorno();
  lineas = capturarRegistro();
  registrada = await registrarUna(base);
  base.llamadas.length = 0;
  base.sesiones.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const NO_DISPONIBLE = { codigo: 503, cuerpo: { estado: "no_disponible" }, cookies: [] };
const FALLO = { codigo: 200, cuerpo: { estado: "fallo" }, cookies: [expect.stringMatching(new RegExp(`^${COOKIE_DE_RETO}=; .*Max-Age=0$`))] };
const desconocida = (): Registrada => ({ credencial: crearCredencial(), identificador: randomBytes(32), usuario: "nadie" });

describe("el orden", () => {
  test.each([
    ["empezarEntrada", empezarEntrada],
    ["terminarEntrada", terminarEntrada],
  ] as const)("%s: configuración, después origen, después forma", async (_nombre, funcion) => {
    for (const origen of ["https://ajeno.example", "null", null, `${ORIGEN}/`]) {
      await expect(funcion(post(undefined, null, origen))).resolves.toEqual({
        codigo: 403,
        cuerpo: { estado: "origen_no_permitido" },
        cookies: [],
      });
    }
    for (const cuerpo of [undefined, null, [], "x"]) {
      await expect(funcion(post(cuerpo))).resolves.toEqual({ codigo: 400, cuerpo: { estado: "pedido_invalido" }, cookies: [] });
    }
    vi.stubEnv("VIGIA_ORIGEN", "");
    await expect(funcion(post(undefined, null, "null"))).resolves.toEqual(NO_DISPONIBLE);
    expect(base.llamadas).toEqual([]);
  });

  test("empezar no toca la base y pone solo la cookie del reto", async () => {
    const resultado = await empezarEntrada(post({}));
    expect(resultado).toMatchObject({ codigo: 200, cuerpo: { estado: "listo", opciones: { rpId: RP_ID } } });
    expect(resultado.cookies).toEqual([expect.stringMatching(new RegExp(`^${COOKIE_DE_RETO}=.+SameSite=Strict; Max-Age=300$`))]);
    expect(base.llamadas).toEqual([]);
  });

  test("con el cupo lleno: 429 sin tocar la base", async () => {
    const pedidos = [];
    for (let i = 0; i < 9; i++) pedidos.push(await pedidoDeEntrada(registrada));
    const sueltas = Array.from({ length: 8 }, () => base.retener("vs010_llave_leer"));
    const enCurso = pedidos.slice(0, 8).map((p) => terminarEntrada(p));
    await vi.waitFor(() => expect(base.llamadas).toHaveLength(8));

    await expect(terminarEntrada(pedidos[8]!)).resolves.toEqual({ codigo: 429, cuerpo: { estado: "ocupado" }, cookies: [] });
    expect(base.llamadas).toHaveLength(8);
    sueltas.forEach((soltar) => soltar());
    await Promise.all(enCurso);
    await expect(terminarEntrada(pedidos[8]!)).resolves.toMatchObject({ cuerpo: { estado: "entro" } });
  });
});

describe("entrar", () => {
  test("entro: sesión con el vencimiento de la base, reto borrado y contador guardado", async () => {
    vi.stubEnv("VIGIA_SESION_VIDA_MIN", "60");
    const pedido = await pedidoDeEntrada(registrada, { contador: 5 });

    const resultado = await terminarEntrada(pedido);

    expect(resultado).toMatchObject({ codigo: 200, cuerpo: { estado: "entro" } });
    expect(resultado.cookies).toEqual([
      expect.stringMatching(new RegExp(`^${COOKIE_DE_RETO}=; .*Max-Age=0$`)),
      expect.stringMatching(new RegExp(`^${COOKIE_DE_SESION}=[A-Za-z0-9_-]{43}; .*SameSite=Lax; Max-Age=(3600|3599)$`)),
    ]);
    expect(base.sesiones[0]!.huella).toEqual(huellaDeToken(valorDe(resultado, COOKIE_DE_SESION)));
    expect(base.llaves[0]!.contador).toBe(5);
    const completar = base.llamadas.find((l) => l.funcion === "vs010_entrada_completar")!.valores;
    const datos = (pedido.cuerpo as { respuesta: { response: { clientDataJSON: string } } }).respuesta.response;
    const reto = JSON.parse(Buffer.from(datos.clientDataJSON, "base64url").toString()).challenge;
    expect(completar[2]).toEqual(createHash("sha256").update(Buffer.from(reto, "base64url")).digest());
    expect(completar.slice(4)).toEqual([5n, base.sesiones[0]!.huella, 60, 30]);
  });

  test("la misma respuesta dos veces: la segunda falla y no abre otra sesión", async () => {
    const pedido = await pedidoDeEntrada(registrada);
    await terminarEntrada(pedido);
    await expect(terminarEntrada(pedido)).resolves.toEqual(FALLO);
    expect(base.sesiones).toHaveLength(1);
  });

  test("llave desconocida: la misma respuesta, sin verificar y sin anotar", async () => {
    const webauthn = await import("@/acceso/webauthn");
    const verificar = vi.spyOn(webauthn, "verificarEntrada");

    await expect(terminarEntrada(await pedidoDeEntrada(desconocida()))).resolves.toEqual(FALLO);

    expect(verificar).not.toHaveBeenCalled();
    expect(base.funciones()).toEqual(["vs010_llave_leer"]);
    expect(base.anotados).toEqual([]);
  });

  test("200 entradas anónimas fallidas no anotan nada, y una sola línea", async () => {
    lineas.length = 0;
    for (let i = 0; i < 200; i++) await terminarEntrada(await pedidoDeEntrada(desconocida()));
    expect(base.anotados).toEqual([]);
    expect(lineas).toHaveLength(1);
    expect(JSON.parse(lineas[0]!)).toMatchObject({ operacion: "entrada", motivo: "llave" });
  });

  test.each([
    ["firma alterada", { firmaAlterada: true }],
    ["sin verificación del usuario", { verificacion: false }],
    ["otro origen", { origen: "https://ajeno.example" }],
    ["otro dominio", { rpId: "ajeno.example" }],
    ["crossOrigin", { crossOrigin: true }],
    ["sin userHandle", { userHandle: null }],
    ["userHandle ajeno", { userHandle: Buffer.alloc(32) }],
  ])("%s: fallo sin cookie de sesión, anotado en la llave", async (_caso, cambios) => {
    await expect(terminarEntrada(await pedidoDeEntrada(registrada, cambios))).resolves.toEqual(FALLO);
    expect(base.funciones()).not.toContain("vs010_entrada_completar");
    expect(base.anotados).toEqual([
      { operacion: "entrada", motivo: expect.any(String), credencial: registrada.credencial.id, enlace: null },
    ]);
  });

  test("contador que no avanza: fallo, anotado como contador; la llave buena sigue entrando", async () => {
    await terminarEntrada(await pedidoDeEntrada(registrada, { contador: 9 }));
    for (let i = 0; i < 100; i++) await terminarEntrada(await pedidoDeEntrada(registrada, { contador: 9 }));
    expect(base.anotados.at(-1)).toMatchObject({ motivo: "contador" });
    await expect(terminarEntrada(await pedidoDeEntrada(registrada, { contador: 10 }))).resolves.toMatchObject({
      cuerpo: { estado: "entro" },
    });
  });

  test("sin cookie de reto: fallo sin tocar la base", async () => {
    const pedido = await pedidoDeEntrada(registrada);
    await expect(terminarEntrada({ ...pedido, cookies: null })).resolves.toEqual(FALLO);
    expect(base.llamadas).toEqual([]);
  });

  test("la base rechaza al completar: fallo, anotado", async () => {
    base.averiar({ funcion: "vs010_entrada_completar", cuando: "antes", error: rechazo() });
    await expect(terminarEntrada(await pedidoDeEntrada(registrada))).resolves.toEqual(FALLO);
    expect(base.anotados).toHaveLength(1);
  });

  test("la base rechaza al leer: fallo", async () => {
    base.averiar({ funcion: "vs010_llave_leer", cuando: "antes", error: rechazo() });
    await expect(terminarEntrada(await pedidoDeEntrada(registrada))).resolves.toEqual(FALLO);
  });

  test.each([
    ["al leer", "vs010_llave_leer", "antes"],
    ["al completar", "vs010_entrada_completar", "antes"],
    ["al perderse la confirmación", "vs010_entrada_completar", "despues"],
  ] as const)("fallo de la base %s: 503 sin cookies", async (_caso, funcion, cuando) => {
    base.averiar({ funcion, cuando });
    await expect(terminarEntrada(await pedidoDeEntrada(registrada))).resolves.toEqual(NO_DISPONIBLE);
  });

  test("si anotar falla, la respuesta no cambia", async () => {
    base.averiar({ funcion: "vs010_intento_anotar", cuando: "antes" });
    await expect(terminarEntrada(await pedidoDeEntrada(registrada, { firmaAlterada: true }))).resolves.toEqual(FALLO);
  });
});

describe("lo que no vale para entrar", () => {
  test("una llave de otro dominio, con la respuesta firmada para el activo", async () => {
    base.llaves[0]!.rpId = "ajeno.example";
    await expect(terminarEntrada(await pedidoDeEntrada(registrada))).resolves.toEqual(FALLO);
    expect(base.sesiones).toEqual([]);
  });

  test("el reto de un registro", async () => {
    const pedido = await pedidoDeEntrada(registrada);
    const { sobre } = sellarReto({ proposito: "registro", enlace: randomBytes(32), identificador: randomBytes(32) });
    await expect(terminarEntrada({ ...pedido, cookies: `${COOKIE_DE_RETO}=${sobre}` })).resolves.toEqual(FALLO);
    expect(base.llamadas).toEqual([]);
  });

  test("Host y X-Forwarded-* falsos no cambian el resultado", async () => {
    const pedido = await pedidoDeEntrada(registrada);
    const pedir = (origen: string, falso: string) =>
      leerPedido(
        new Request("http://127.0.0.1:5011/x", {
          method: "POST",
          headers: {
            origin: origen,
            cookie: pedido.cookies!,
            host: falso,
            "x-forwarded-host": falso,
            "content-type": "application/json",
          },
          body: JSON.stringify(pedido.cuerpo),
        }),
      );
    await expect(terminarEntrada(await pedir("https://ajeno.example", "vigia.example"))).resolves.toMatchObject({ codigo: 403 });
    await expect(terminarEntrada(await pedir(ORIGEN, "ajeno.example"))).resolves.toMatchObject({ cuerpo: { estado: "entro" } });
  });
});

describe("la purga", () => {
  test("se llama después de completar, y solo si entró", async () => {
    await terminarEntrada(await pedidoDeEntrada(registrada, { firmaAlterada: true }));
    for (const error of [rechazo(), undefined]) {
      base.averiar({ funcion: "vs010_entrada_completar", cuando: "antes", error });
      await terminarEntrada(await pedidoDeEntrada(registrada));
    }
    await new Promise((resolver) => setImmediate(resolver));
    expect(base.funciones()).not.toContain("vs010_cuenta_purgar");
    await terminarEntrada(await pedidoDeEntrada(registrada));
    await vi.waitFor(() => expect(base.funciones().slice(-2)).toEqual(["vs010_entrada_completar", "vs010_cuenta_purgar"]));
  });

  test("si falla, se registra sin el mensaje y la entrada sigue", async () => {
    base.averiar({ funcion: "vs010_cuenta_purgar", cuando: "antes", error: new Error("secreto-de-la-base") });
    await expect(terminarEntrada(await pedidoDeEntrada(registrada))).resolves.toMatchObject({ cuerpo: { estado: "entro" } });
    await vi.waitFor(() => expect(lineas.join("")).toContain("purga"));
    expect(lineas.join("")).not.toContain("secreto-de-la-base");
  });

  test("colgada, no retiene la respuesta ni se amontona", async () => {
    const soltar = base.retener("vs010_cuenta_purgar");
    for (let i = 0; i < 3; i++) {
      await expect(terminarEntrada(await pedidoDeEntrada(registrada))).resolves.toMatchObject({ cuerpo: { estado: "entro" } });
    }
    expect(base.funciones().filter((f) => f === "vs010_cuenta_purgar")).toHaveLength(1);
    soltar();
    await vi.waitFor(async () => {
      await terminarEntrada(await pedidoDeEntrada(registrada));
      expect(base.funciones().filter((f) => f === "vs010_cuenta_purgar").length).toBeGreaterThan(1);
    });
  });
});

test("con la base caída y nivel debug, nada del pedido sale en respuestas ni registro", async () => {
  const pedido = await pedidoDeEntrada(registrada);
  const secretos = [
    registrada.credencial.id.toString("base64url"),
    registrada.identificador.toString("base64url"),
    pedido.cookies!.split("=")[1]!,
    (pedido.cuerpo as any).respuesta.response.signature,
    "secreto-de-la-base",
  ];
  lineas.length = 0;
  base.averiar({ funcion: "vs010_llave_leer", cuando: "antes", error: new Error(`secreto-de-la-base ${secretos[0]}`) });
  const caida = await terminarEntrada(pedido);
  const salida = lineas.join("") + JSON.stringify(caida);
  expect(lineas.length).toBeGreaterThan(0);
  expect(salida).toContain("error no previsto (Error)");
  for (const secreto of secretos) expect(salida).not.toContain(secreto);
});

/** Volver a entrar en un navegador que ya traía una sesión: la cookie nueva la reemplaza, así que se cierra. */
describe("la sesión que traía la cookie", () => {
  async function conSesionPrevia(cambios: Parameters<typeof pedidoDeEntrada>[1] = {}) {
    const token = nuevoToken();
    const huella = huellaDeToken(token)!;
    base.sesiones.push({ huella, usuario: "otra", cliente: null, venceEn: new Date(Date.now() + 3_600_000), inactiva: false });
    const pedido = await pedidoDeEntrada(registrada, cambios);
    const viva = () => base.sesiones.some((s) => s.huella.equals(huella));
    return { pedido: { ...pedido, cookies: `${pedido.cookies}; ${COOKIE_DE_SESION}=${token}` }, viva };
  }
  const reposo = () => new Promise((resolver) => setTimeout(resolver, 20));
  const ENTRO = { cuerpo: { estado: "entro" } };

  test("se cierra después de abrir la nueva, y la nueva queda", async () => {
    const { pedido, viva } = await conSesionPrevia();
    await expect(terminarEntrada(pedido)).resolves.toMatchObject(ENTRO);
    await vi.waitFor(() => expect(viva()).toBe(false));
    const funciones = base.funciones();
    expect(funciones.indexOf("vs010_sesion_cerrar")).toBeGreaterThan(funciones.indexOf("vs010_entrada_completar"));
    expect(base.sesiones).toHaveLength(1);
  });

  test.each([
    ["la firma no vale", { firmaAlterada: true }, undefined],
    ["la base rechaza", {}, "rechazo"],
    ["la base falla", {}, "fallo"],
  ] as const)("si la entrada no se hace porque %s, sigue viva", async (_caso, cambios, averia) => {
    const { pedido, viva } = await conSesionPrevia(cambios);
    if (averia) {
      base.averiar({ funcion: "vs010_entrada_completar", cuando: "antes", error: averia === "rechazo" ? rechazo() : undefined });
    }
    await terminarEntrada(pedido);
    await reposo();
    expect(viva()).toBe(true);
    expect(base.funciones()).not.toContain("vs010_sesion_cerrar");
  });

  test("si cerrar falla, se registra sin el mensaje y la respuesta no cambia", async () => {
    const { pedido } = await conSesionPrevia();
    base.averiar({ funcion: "vs010_sesion_cerrar", cuando: "antes", error: new Error("secreto-de-la-base") });
    await expect(terminarEntrada(pedido)).resolves.toMatchObject(ENTRO);
    await vi.waitFor(() => expect(lineas.join("")).toContain('"sesion"'));
    expect(lineas.join("")).not.toContain("secreto-de-la-base");
  });

  test("si cerrar no termina, la respuesta no la espera", async () => {
    const { pedido, viva } = await conSesionPrevia();
    const soltar = base.retener("vs010_sesion_cerrar");
    await expect(terminarEntrada(pedido)).resolves.toMatchObject(ENTRO);
    soltar();
    await vi.waitFor(() => expect(viva()).toBe(false));
  });

  test("si el plazo venció mientras se abría la nueva, no se cierra: esa cookie nunca llegó", async () => {
    const { pedido, viva } = await conSesionPrevia();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const soltar = base.retener("vs010_entrada_completar");
    const respuesta = terminarEntrada(pedido);
    // La escritura ya salió cuando vence el plazo (la firma se comprueba con asíncronos que el reloj falso no mueve).
    await vi.waitFor(() => expect(base.funciones()).toContain("vs010_entrada_completar"));
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(respuesta).resolves.toEqual(NO_DISPONIBLE);
    await soltarYReposar(soltar);
    // La que ya había salido sí abrió la sesión.
    expect(base.sesiones).toHaveLength(2);
    expect(viva()).toBe(true);
    expect(base.funciones()).not.toContain("vs010_sesion_cerrar");
    expect(base.funciones()).not.toContain("vs010_cuenta_purgar");
  });

  test("si el plazo venció antes de completar, no se abre sesión", async () => {
    const pedido = await pedidoDeEntrada(registrada);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const soltar = base.retener("vs010_llave_leer");
    const respuesta = terminarEntrada(pedido);
    await vi.waitFor(() => expect(base.funciones()).toContain("vs010_llave_leer"));
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(respuesta).resolves.toEqual(NO_DISPONIBLE);
    await soltarYReposar(soltar);
    expect(base.funciones()).not.toContain("vs010_entrada_completar");
  });
});
