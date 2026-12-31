/** Registro (T10): orden, estados, cookies y qué no sale nunca. Base simulada y autenticador de verdad. */
import { createHash, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { leerPedido } from "@/acceso/pedido";
import { empezarRegistro, mirarEnlace, terminarRegistro } from "@/acceso/registro";
import { terminarEntrada } from "@/acceso/entrada";
import { sellarReto } from "@/acceso/sobre-reto";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { crearCredencial, respuestaDeRegistro } from "../../apoyo/autenticador";
import { crearBaseDeAcceso, rechazo, type BaseDeAcceso } from "../../apoyo/base-de-acceso";
import {
  cabeceraDe,
  capturarRegistro,
  contextoDe,
  COOKIE_DE_RETO,
  COOKIE_DE_SESION,
  enlaceNuevo,
  ORIGEN,
  pedidoDeEntrada,
  ponerEntorno,
  post,
  registrarUna,
  RP_ID,
  valorDe,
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
beforeEach(() => {
  base = crearBaseDeAcceso();
  ponerEntorno();
  lineas = capturarRegistro();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const NO_DISPONIBLE = { codigo: 503, cuerpo: { estado: "no_disponible" }, cookies: [] };
const OCUPADO = { codigo: 429, cuerpo: { estado: "ocupado" }, cookies: [] };
const NO_SIRVE_AL_MIRAR = { codigo: 200, cuerpo: { estado: "no_sirve" }, cookies: [] };

/** Un enlace ya empezado, con la respuesta del equipo lista para terminar. */
async function empezado(cambios = {}, credencial = crearCredencial()) {
  const { codigo, enlace } = enlaceNuevo(base);
  const inicio = await empezarRegistro(post({ codigo }));
  const respuesta = respuestaDeRegistro(credencial, contextoDe(inicio), cambios);
  return { codigo, enlace, credencial, inicio, pedido: post({ respuesta, equipo: "celular" }, cabeceraDe(inicio)) };
}

const cuerpoCualquiera = () => ({
  respuesta: respuestaDeRegistro(crearCredencial(), { rpId: RP_ID, origen: ORIGEN, reto: randomBytes(32) }),
  equipo: "celular",
});
const FUNCIONES = [
  ["mirarEnlace", mirarEnlace, () => ({ codigo: nuevoToken() })],
  ["empezarRegistro", empezarRegistro, () => ({ codigo: nuevoToken() })],
  ["terminarRegistro", terminarRegistro, cuerpoCualquiera],
] as const;

describe("el orden: configuración, origen, forma, cupo y base", () => {
  test.each(FUNCIONES)("%s: sin configuración, 503 aunque el origen y el cuerpo estén mal", async (_n, funcion) => {
    for (const [variable, valor] of [["VIGIA_RP_ID", ""], ["VIGIA_ORIGEN", ""], ["VIGIA_ORIGEN", "http://vigia.example"], ["VIGIA_SESION_VIDA_MIN", "0"]]) {
      ponerEntorno();
      vi.stubEnv(variable!, valor!);
      await expect(funcion(post(undefined, null, "https://ajeno.example"))).resolves.toEqual(NO_DISPONIBLE);
    }
    expect(base.llamadas).toEqual([]);
  });

  test.each(FUNCIONES)("%s: origen ajeno, null, ausente o casi igual, 403 aunque el cuerpo esté mal", async (_n, funcion, cuerpo) => {
    const listo = await empezado();
    const delEnlace = funcion === terminarRegistro ? listo.pedido.cuerpo : { codigo: listo.codigo };
    const antes = base.llamadas.length;
    for (const origen of ["https://ajeno.example", "null", null, `${ORIGEN}/`, "http://vigia.example", `${ORIGEN}:444`, "https://a.vigia.example"]) {
      for (const contenido of [cuerpo(), delEnlace, undefined]) {
        await expect(funcion(post(contenido, listo.pedido.cookies, origen))).resolves.toEqual({
          codigo: 403,
          cuerpo: { estado: "origen_no_permitido" },
          cookies: [],
        });
      }
    }
    expect(base.llamadas).toHaveLength(antes);
    await expect(terminarRegistro(listo.pedido)).resolves.toMatchObject({ cuerpo: { estado: "registrado" } });
  });

  test.each(FUNCIONES)("%s: cuerpo que no sirve, 400 sin tocar la base", async (_n, funcion) => {
    const listo = await empezado();
    const antes = base.llamadas.length;
    for (const cuerpo of [undefined, null, [], "texto", {}, { codigo: "corto" }, { codigo: "'; DROP TABLE x; --" }, { codigo: "🙂".repeat(43) }]) {
      await expect(funcion(post(cuerpo, listo.pedido.cookies))).resolves.toEqual({
        codigo: 400,
        cuerpo: { estado: "pedido_invalido" },
        cookies: [],
      });
    }
    expect(base.llamadas).toHaveLength(antes);
    await expect(terminarRegistro(listo.pedido)).resolves.toMatchObject({ cuerpo: { estado: "registrado" } });
  });

  test("con el cupo lleno: 429 sin tocar la base, el enlace sigue vivo y el registro siguiente funciona", async () => {
    const listo = await empezado();
    const sueltas = Array.from({ length: 8 }, () => base.retener("vs010_enlace_mirar"));
    const enCurso = sueltas.map(() => mirarEnlace(post({ codigo: listo.codigo })));
    await vi.waitFor(() => expect(base.funciones().filter((f) => f === "vs010_enlace_mirar")).toHaveLength(9));
    const antes = base.llamadas.length;

    for (const [_n, funcion, cuerpo] of FUNCIONES) await expect(funcion(post(cuerpo()))).resolves.toEqual(OCUPADO);
    await expect(terminarRegistro(listo.pedido)).resolves.toEqual(OCUPADO);
    expect(base.llamadas).toHaveLength(antes);
    // La forma se mira antes que el cupo.
    await expect(mirarEnlace(post({}))).resolves.toMatchObject({ codigo: 400 });

    sueltas.forEach((soltar) => soltar());
    await Promise.all(enCurso);
    expect(listo.enlace.cerrado).toBe(false);
    await expect(terminarRegistro(listo.pedido)).resolves.toMatchObject({ codigo: 200, cuerpo: { estado: "registrado" } });
  });
});

test("Host y X-Forwarded-* falsos no cambian el resultado", async () => {
  const { codigo } = enlaceNuevo(base);
  const pedir = (origen: string, falso: string) =>
    leerPedido(
      new Request("http://127.0.0.1:5011/x", {
        method: "POST",
        headers: { origin: origen, host: falso, "x-forwarded-host": falso, "content-type": "application/json" },
        body: JSON.stringify({ codigo }),
      }),
    );
  await expect(mirarEnlace(await pedir("https://ajeno.example", "vigia.example"))).resolves.toMatchObject({ codigo: 403 });
  await expect(mirarEnlace(await pedir(ORIGEN, "ajeno.example"))).resolves.toMatchObject({ cuerpo: { estado: "sirve" } });
});

describe("mirar y empezar", () => {
  test("mirar un enlace bueno dice que sirve, sin cookies y sin gastarlo", async () => {
    const { codigo, enlace } = enlaceNuevo(base);
    for (let i = 0; i < 3; i++) {
      await expect(mirarEnlace(post({ codigo }))).resolves.toEqual({ codigo: 200, cuerpo: { estado: "sirve" }, cookies: [] });
    }
    expect(enlace.cerrado).toBe(false);
    expect(base.llamadas[0]!.valores).toEqual([huellaDeToken(codigo), RP_ID]);
    expect(new Set(base.funciones())).toEqual(new Set(["vs010_enlace_mirar"]));
  });

  test("empezar pone solo la cookie del reto y no gasta el enlace", async () => {
    const { codigo, enlace } = enlaceNuevo(base);
    const resultado = await empezarRegistro(post({ codigo }));
    await empezarRegistro(post({ codigo }));

    expect(resultado).toMatchObject({ codigo: 200, cuerpo: { estado: "listo" } });
    expect(resultado.cookies).toEqual([expect.stringMatching(new RegExp(`^${COOKIE_DE_RETO}=.+; Max-Age=300$`))]);
    expect(enlace.cerrado).toBe(false);
  });

  test("con llaves previas, se reutiliza el identificador y se excluyen las del dominio", async () => {
    const primera = await registrarUna(base);
    const { codigo } = enlaceNuevo(base, primera.usuario);

    const resultado = await empezarRegistro(post({ codigo }));

    expect(resultado.cuerpo).toMatchObject({
      opciones: {
        user: { id: primera.identificador.toString("base64url") },
        excludeCredentials: [{ id: primera.credencial.id.toString("base64url") }],
      },
    });
  });

});

describe("terminar", () => {
  test("registrado: llave guardada, reto borrado y sesión con el vencimiento de la base", async () => {
    const { pedido, credencial, enlace } = await empezado({ sincronizable: true, contador: 7 });

    const resultado = await terminarRegistro(pedido);

    expect(resultado).toMatchObject({ codigo: 200, cuerpo: { estado: "registrado" } });
    expect(resultado.cookies).toEqual([
      expect.stringMatching(new RegExp(`^${COOKIE_DE_RETO}=; .*Max-Age=0$`)),
      expect.stringMatching(new RegExp(`^${COOKIE_DE_SESION}=[A-Za-z0-9_-]{43}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=(28800|28799)$`)),
    ]);
    expect(enlace.cerrado).toBe(true);
    expect(base.llaves).toEqual([expect.objectContaining({ credencial: credencial.id, rpId: RP_ID, contador: 7 })]);
    expect(base.sesiones[0]!.huella).toEqual(huellaDeToken(valorDe(resultado, COOKIE_DE_SESION)));
    const completar = base.llamadas.find((l) => l.funcion === "vs010_registro_completar")!.valores;
    const reto = contextoDeValor(valorDe((await empezado()).inicio, COOKIE_DE_RETO));
    expect(reto).toHaveLength(32);
    expect(completar.slice(5)).toEqual([-7, 7n, expect.any(Buffer), RP_ID, "celular", true, base.sesiones[0]!.huella, 480, 30]);
  });

  test("el reto va a la base como su huella SHA-256", async () => {
    const { pedido, inicio } = await empezado();
    await terminarRegistro(pedido);
    const completar = base.llamadas.find((l) => l.funcion === "vs010_registro_completar")!.valores;
    expect(completar[1]).toEqual(createHash("sha256").update(contextoDe(inicio).reto).digest());
  });

  test.each([
    ["sin cookie", () => null],
    ["con un sobre inventado", () => `${COOKIE_DE_RETO}=abc.def`],
    ["con un reto de entrada", () => `${COOKIE_DE_RETO}=${sellarReto({ proposito: "entrada" }).sobre}`],
  ])("%s: fallo, sin tocar la base, y se borra el reto", async (_caso, cookie) => {
    const { pedido } = await empezado();
    const antes = base.llamadas.length;

    const resultado = await terminarRegistro({ ...pedido, cookies: cookie() });

    expect(resultado).toMatchObject({ codigo: 200, cuerpo: { estado: "fallo" } });
    expect(resultado.cookies).toEqual([expect.stringMatching(new RegExp(`^${COOKIE_DE_RETO}=; `))]);
    expect(base.llamadas).toHaveLength(antes);
  });

  test.each([
    ["sin verificación del usuario", { verificacion: false }, "fallo"],
    ["otro origen", { origen: "https://ajeno.example" }, "fallo"],
    ["otro reto", { reto: Buffer.alloc(32) }, "fallo"],
    ["crossOrigin", { crossOrigin: true }, "fallo"],
    ["equipo que no guarda la llave", { rk: false }, "equipo_no_sirve"],
  ])("%s: %s, sin sesión, con el enlace vivo y anotado en él", async (_caso, cambios, estado) => {
    const { pedido, enlace } = await empezado(cambios);

    const resultado = await terminarRegistro(pedido);

    expect(resultado.cuerpo).toEqual({ estado });
    expect(resultado.cookies).toEqual([expect.stringMatching(new RegExp(`^${COOKIE_DE_RETO}=; `))]);
    expect(enlace.cerrado).toBe(false);
    expect(base.funciones()).not.toContain("vs010_registro_completar");
    expect(base.anotados).toEqual([
      { operacion: "registro", motivo: expect.any(String), credencial: null, enlace: enlace.huella },
    ]);
  });

  test("los cuatro enlaces malos dan exactamente lo mismo en mirar, empezar y terminar, y no se anotan", async () => {
    const malos: Array<[string, () => Promise<{ codigo: string; pedido: ReturnType<typeof post> }>]> = (
      [
        ["vencido", (e: { venceEn: number }) => (e.venceEn = Date.now() - 1)],
        ["usado", (e: { cerrado: boolean }) => (e.cerrado = true)],
        ["reemplazado", (e: { cerrado: boolean; usuario: string }) => ((e.cerrado = true), enlaceNuevo(base, e.usuario))],
      ] as const
    ).map(([nombre, estropear]) => [
      nombre,
      async () => {
        const listo = await empezado();
        estropear(listo.enlace as never);
        return listo;
      },
    ]);
    malos.push([
      "inventado",
      async () => {
        const codigo = nuevoToken();
        const { sobre } = sellarReto({ proposito: "registro", enlace: huellaDeToken(codigo)!, identificador: randomBytes(32) });
        const { pedido } = await empezado();
        return { codigo, pedido: { ...pedido, cookies: `${COOKIE_DE_RETO}=${sobre}` } };
      },
    ]);

    const vistos = new Set<string>();
    for (const [_nombre, preparar] of malos) {
      const { codigo, pedido } = await preparar();
      const mirado = await mirarEnlace(post({ codigo }));
      const vuelto = await empezarRegistro(post({ codigo }));
      const terminado = await terminarRegistro(pedido);
      expect(mirado).toEqual(NO_SIRVE_AL_MIRAR);
      expect(vuelto).toEqual(NO_SIRVE_AL_MIRAR);
      vistos.add(JSON.stringify([mirado, vuelto, terminado]));
      expect(terminado.cuerpo).toEqual({ estado: "no_sirve" });
    }
    expect(vistos.size).toBe(1);
    expect(base.anotados).toEqual([]);
  });

  test("rechazo de la base con el enlace vivo: fallo, anotado; el enlace sigue y el siguiente funciona", async () => {
    const { pedido, enlace, codigo } = await empezado();
    base.averiar({ funcion: "vs010_registro_completar", cuando: "antes", error: rechazo() });

    await expect(terminarRegistro(pedido)).resolves.toMatchObject({ codigo: 200, cuerpo: { estado: "fallo" } });

    expect(enlace.cerrado).toBe(false);
    expect(base.anotados).toHaveLength(1);
    await expect(mirarEnlace(post({ codigo }))).resolves.toMatchObject({ cuerpo: { estado: "sirve" } });
  });

  test("dos registros a la vez con el mismo enlace: uno entra y el otro recibe no_sirve", async () => {
    const { codigo } = enlaceNuevo(base);
    const preparar = async () => {
      const inicio = await empezarRegistro(post({ codigo }));
      const respuesta = respuestaDeRegistro(crearCredencial(), contextoDe(inicio));
      return post({ respuesta, equipo: "computador" }, cabeceraDe(inicio));
    };
    const pedidos = [await preparar(), await preparar()];

    const resultados = await Promise.all(pedidos.map((p) => terminarRegistro(p)));

    expect(resultados.map((r) => r.cuerpo.estado).sort()).toEqual(["no_sirve", "registrado"]);
    expect(base.llaves).toHaveLength(1);
  });

  test("si la confirmación se pierde: 503 sin cookies; el mismo enlace da no_sirve y la llave entra", async () => {
    const { pedido, codigo, credencial } = await empezado();
    base.averiar({ funcion: "vs010_registro_completar", cuando: "despues" });

    await expect(terminarRegistro(pedido)).resolves.toEqual(NO_DISPONIBLE);

    await expect(mirarEnlace(post({ codigo }))).resolves.toEqual(NO_SIRVE_AL_MIRAR);
    const registrada = { credencial, identificador: base.llaves[0]!.identificador, usuario: base.llaves[0]!.usuario };
    await expect(terminarEntrada(await pedidoDeEntrada(registrada))).resolves.toMatchObject({ cuerpo: { estado: "entro" } });
  });

  test.each([
    ["mirarEnlace al mirar", "vs010_enlace_mirar", "antes"],
    ["completar", "vs010_registro_completar", "antes"],
  ] as const)("fallo de la base en %s: 503 y el enlace sigue vivo", async (_caso, funcion, cuando) => {
    const { pedido, enlace } = await empezado();
    base.averiar({ funcion, cuando });
    await expect(terminarRegistro(pedido)).resolves.toEqual(NO_DISPONIBLE);
    expect(enlace.cerrado).toBe(false);
  });

  test("fallo de la base al volver a mirar tras un rechazo: 503", async () => {
    const { pedido } = await empezado();
    base.averiar({ funcion: "vs010_registro_completar", cuando: "antes", error: rechazo() });
    const soltar = base.retener("vs010_enlace_mirar");
    const respuesta = terminarRegistro(pedido);
    base.averiar({ funcion: "vs010_enlace_mirar", cuando: "antes" });
    soltar();
    await expect(respuesta).resolves.toEqual(NO_DISPONIBLE);
  });

  test.each([mirarEnlace, empezarRegistro])("fallo de la base en %o: 503", async (funcion) => {
    base.averiar({ funcion: "vs010_enlace_mirar", cuando: "antes" });
    await expect(funcion(post({ codigo: enlaceNuevo(base).codigo }))).resolves.toEqual(NO_DISPONIBLE);
  });

  test("si anotar falla, la respuesta no cambia", async () => {
    const { pedido } = await empezado({ verificacion: false });
    base.averiar({ funcion: "vs010_intento_anotar", cuando: "antes" });
    await expect(terminarRegistro(pedido)).resolves.toMatchObject({ codigo: 200, cuerpo: { estado: "fallo" } });
  });

  test("una avería no prevista no sale como excepción: 503", async () => {
    const { codigo } = enlaceNuevo(base);
    const sobre = await import("@/acceso/sobre-reto");
    vi.spyOn(sobre, "sellarReto").mockImplementation(() => {
      throw new Error("secreto-inventado");
    });
    await expect(empezarRegistro(post({ codigo }))).resolves.toEqual(NO_DISPONIBLE);
    expect(lineas.join("")).not.toContain("secreto-inventado");
  });
});

/** Los bytes del reto que viajan en un sobre. */
function contextoDeValor(sobre: string): Buffer {
  return Buffer.from(JSON.parse(Buffer.from(sobre.split(".")[0]!, "base64url").toString()).r, "base64url");
}

describe("los plazos", () => {
  const faltos = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  test("con la base colgada: 503 al plazo, y los lugares siguen tomados mientras las consultas vivan", async () => {
    faltos();
    const { codigo } = enlaceNuevo(base);
    const sueltas = Array.from({ length: 8 }, () => base.retener("vs010_enlace_mirar"));
    const colgadas = Array.from({ length: 8 }, () => mirarEnlace(post({ codigo })));
    await vi.advanceTimersByTimeAsync(10_000);
    for (const resultado of await Promise.all(colgadas)) expect(resultado).toEqual(NO_DISPONIBLE);

    // No entran consultas reales por encima del tope.
    await expect(mirarEnlace(post({ codigo }))).resolves.toMatchObject({ codigo: 429 });
    expect(base.funciones().filter((f) => f === "vs010_enlace_mirar")).toHaveLength(8);

    for (const soltar of sueltas) soltar();
    await vi.advanceTimersByTimeAsync(0);
    await expect(mirarEnlace(post({ codigo }))).resolves.toMatchObject({ cuerpo: { estado: "sirve" } });
  });

  test("el plazo es de la operación y no de cada llamada: una llamada de 9 s no es un fallo", async () => {
    const { codigo } = enlaceNuevo(base);
    faltos();
    const soltar = base.retener("vs010_enlace_mirar");
    const respuesta = mirarEnlace(post({ codigo }));
    await vi.advanceTimersByTimeAsync(9_000);
    soltar();

    await expect(respuesta).resolves.toMatchObject({ cuerpo: { estado: "sirve" } });
  });

  test("si el plazo venció antes de completar, no se escribe nada y el enlace sigue vivo", async () => {
    const { pedido, enlace } = await empezado();
    faltos();
    const soltar = base.retener("vs010_enlace_mirar");
    const respuesta = terminarRegistro(pedido);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(respuesta).resolves.toEqual(NO_DISPONIBLE);

    await soltarYReposar(soltar);

    expect(base.funciones()).not.toContain("vs010_registro_completar");
    expect(enlace.cerrado).toBe(false);
  });

  test("si el plazo venció, un intento fallido tampoco se anota", async () => {
    const { pedido } = await empezado({ origen: "https://ajeno.example" });
    base.anotados.length = 0;
    faltos();
    const soltar = base.retener("vs010_enlace_mirar");
    const respuesta = terminarRegistro(pedido);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(respuesta).resolves.toEqual(NO_DISPONIBLE);

    await soltarYReposar(soltar);

    expect(base.anotados).toEqual([]);
  });

  test("si vence el plazo del cupo con la operación en curso: 503 (no se sabe), no 429", async () => {
    const { pedido, enlace } = await empezado();
    faltos();
    const soltarMirar = base.retener("vs010_enlace_mirar");
    const soltarCompletar = base.retener("vs010_registro_completar");
    const respuesta = terminarRegistro(pedido);
    await vi.advanceTimersByTimeAsync(6_000);
    soltarMirar();
    await vi.waitFor(() => expect(base.funciones()).toContain("vs010_registro_completar"));
    await vi.advanceTimersByTimeAsync(4_000);

    await expect(respuesta).resolves.toEqual(NO_DISPONIBLE);
    soltarCompletar();
    await vi.waitFor(() => expect(enlace.cerrado).toBe(true));
  });
});

test("ni las respuestas ni el registro llevan el código, el token, el reto, la llave ni el texto de la librería", async () => {
  const listo = await empezado({ origen: "https://ajeno.example" });
  const secretos = [
    listo.codigo,
    listo.credencial.id.toString("base64url"),
    contextoDe(listo.inicio).reto.toString("base64url"),
    valorDe(listo.inicio, COOKIE_DE_RETO),
    huellaDeToken(listo.codigo)!.toString("base64url"),
    "secreto-de-la-base",
    "ajeno.example",
    "Unexpected",
  ];
  const respuestas: unknown[] = [await terminarRegistro(listo.pedido)];
  const bueno = await empezado();
  base.averiar({ funcion: "vs010_registro_completar", cuando: "antes", error: new Error(`secreto-de-la-base ${bueno.codigo}`) });
  respuestas.push(await terminarRegistro(bueno.pedido));
  base.averiar({ funcion: "vs010_enlace_mirar", cuando: "antes", error: new Error(`secreto-de-la-base ${listo.codigo}`) });
  respuestas.push(await mirarEnlace(post({ codigo: listo.codigo })));
  const tercero = await empezado();
  const registrado = await terminarRegistro(tercero.pedido);
  secretos.push(bueno.codigo, tercero.codigo, tercero.credencial.id.toString("base64url"));
  const token = valorDe(registrado, COOKIE_DE_SESION);

  const salida = lineas.join("") + JSON.stringify(respuestas);
  expect(lineas.length).toBeGreaterThan(0);
  for (const secreto of [...secretos, token]) expect(salida).not.toContain(secreto);
  expect(JSON.stringify(registrado.cuerpo)).not.toContain(token);
});

describe("la sesión que traía la cookie", () => {
  async function conSesionPrevia(cambios = {}) {
    const token = nuevoToken();
    const huella = huellaDeToken(token)!;
    base.sesiones.push({ huella, usuario: "otra", cliente: null, venceEn: new Date(Date.now() + 3_600_000), inactiva: false });
    const listo = await empezado(cambios);
    const pedido = { ...listo.pedido, cookies: `${listo.pedido.cookies}; ${COOKIE_DE_SESION}=${token}` };
    return { ...listo, pedido, viva: () => base.sesiones.some((s) => s.huella.equals(huella)) };
  }

  test("se cierra después de completar el registro", async () => {
    const { pedido, viva } = await conSesionPrevia();
    await expect(terminarRegistro(pedido)).resolves.toMatchObject({ cuerpo: { estado: "registrado" } });
    await vi.waitFor(() => expect(viva()).toBe(false));
    const funciones = base.funciones();
    expect(funciones.indexOf("vs010_sesion_cerrar")).toBeGreaterThan(funciones.indexOf("vs010_registro_completar"));
  });

  test.each([
    ["la respuesta no vale", { origen: "https://ajeno.example" }, false],
    ["la base rechaza", {}, true],
  ])("si el registro no se hace porque %s, sigue viva", async (_caso, cambios, rechaza) => {
    const { pedido, viva } = await conSesionPrevia(cambios);
    if (rechaza) base.averiar({ funcion: "vs010_registro_completar", cuando: "antes", error: rechazo() });
    await expect(terminarRegistro(pedido)).resolves.not.toMatchObject({ cuerpo: { estado: "registrado" } });
    await new Promise((resolver) => setTimeout(resolver, 20));
    expect(viva()).toBe(true);
    expect(base.funciones()).not.toContain("vs010_sesion_cerrar");
  });
});
