/** F2: la tabla completa de paso y respuesta a estado (PLAN-E1-PR3b-DETALLE §2). */
import { describe, expect, test } from "vitest";
import type { EstadoEntrada } from "@/pantallas/entrada/contrato";
import type { Falla } from "@/pantallas/entrada/puertos";
import * as t from "@/pantallas/entrada/transiciones";

const quieta = { esperando: false } as const;
const entrar: EstadoEntrada = { tipo: "entrar", esperando: true };
const primera: EstadoEntrada = { tipo: "primera", esperando: true };
const opciones = { reto: "inventado" };
const si = <E extends string>(estado: E) => ({ ok: true, estado }) as const;
/** Una respuesta que el contrato no prevé. */
const rara = { ok: true, estado: "otra_cosa" } as never;

describe("respuestas previstas", () => {
  test.each([
    ["mirar: sirve", () => t.alMirarEnlace(si("sirve")), { tipo: "primera", ...quieta }],
    ["mirar: no sirve", () => t.alMirarEnlace(si("no_sirve")), { tipo: "enlace_no_sirve" }],
    ["empezar registro: no sirve", () => t.alEmpezar(primera, "empezarRegistro", si("no_sirve")), { tipo: "enlace_no_sirve" }],
    ["registrado", () => t.alTerminarRegistro(si("registrado")), { tipo: "registrado", ...quieta }],
    ["registro: no sirve", () => t.alTerminarRegistro(si("no_sirve")), { tipo: "enlace_no_sirve" }],
    ["registro: equipo no sirve", () => t.alTerminarRegistro(si("equipo_no_sirve")), { tipo: "equipo_no_sirve" }],
    ["registro: fallo", () => t.alTerminarRegistro(si("fallo")), { tipo: "registro_fallido", ...quieta }],
    ["entrada: fallo", () => t.alTerminarEntrada(si("fallo")), { tipo: "entrada_fallida", ...quieta }],
    ["cliente: ninguno", () => t.alElegirCliente(si("sin_cliente")), { tipo: "sin_cliente", ...quieta }],
    ["cliente: varios", () => t.alElegirCliente(si("varios_clientes")), { tipo: "varios_clientes", ...quieta }],
    ["cliente: sin sesión", () => t.alElegirCliente(si("sin_sesion")), { tipo: "sesion_cerrada", ...quieta }],
    ["cliente: no se pudo", () => t.alElegirCliente(si("no_se_pudo")), { tipo: "no_responde", ...quieta }],
    ["salir", () => t.alSalir(si("fuera")), { tipo: "entrar", ...quieta }],
  ])("%s", (_, dar, estado) => {
    expect(dar().estado).toStrictEqual(estado);
    expect(dar().sigue).toBeUndefined();
  });

  test("solo un «fallo», que borra el reto, deja el botón en espera", () => {
    expect([t.alTerminarRegistro(si("fallo")).bloquea, t.alTerminarEntrada(si("fallo")).bloquea]).toEqual([true, true]);
    expect([t.alTerminarRegistro(si("registrado")).bloquea, t.alSalir(si("fuera")).bloquea]).toEqual([undefined, undefined]);
  });

  test("entró: pasa adentro y sigue con el cliente", () => {
    expect(t.alTerminarEntrada(si("entro"))).toStrictEqual({ estado: { tipo: "dentro" }, sigue: { nombre: "cliente" } });
  });

  test("cliente elegido: pasa adentro y carga el inicio", () => {
    expect(t.alElegirCliente(si("elegido"))).toStrictEqual({ estado: { tipo: "dentro" }, sigue: { nombre: "inicio" } });
  });

  test.each([
    ["empezarRegistro", primera, "registrar"],
    ["empezarEntrada", entrar, "entrar"],
  ] as const)("%s listo: la misma pantalla, con la ventana abierta", (paso, actual, ventana) => {
    expect(t.alEmpezar(actual, paso, { ok: true, estado: "listo", opciones })).toStrictEqual({
      estado: { ...actual, ventanaAbierta: true },
      sigue: { nombre: ventana, opciones },
    });
  });

  test.each([
    ["registrar", "terminarRegistro"],
    ["entrar", "terminarEntrada"],
  ] as const)("el equipo contesta al %s: se cierra la ventana y sigue la espera", (ventana, termina) => {
    const respuesta = { id: "inventado" };

    const tras = t.alDelEquipo({ ...entrar, ventanaAbierta: true } as EstadoEntrada, ventana, { ok: true, respuesta });

    expect(tras).toStrictEqual({ estado: entrar, sigue: { nombre: termina, respuesta } });
  });

  test.each([
    ["mirar", () => t.alMirarEnlace(rara), "no_responde"],
    ["empezar", () => t.alEmpezar(entrar, "empezarEntrada", rara), "no_responde"],
    ["terminar registro", () => t.alTerminarRegistro(rara), "registro_incierto"],
    ["terminar entrada", () => t.alTerminarEntrada(rara), "no_responde"],
    ["cliente", () => t.alElegirCliente(rara), "no_responde"],
    ["salir", () => t.alSalir(rara), "no_responde"],
  ])("un estado desconocido al %s: %s", (_, dar, tipo) => {
    expect(dar().estado.tipo).toBe(tipo);
  });
});

describe("errores del navegador", () => {
  test.each([
    ["NotAllowedError", "registro_fallido"],
    ["AbortError", "registro_fallido"],
    ["SecurityError", "registro_fallido"],
    ["OtroCualquiera", "registro_fallido"],
    ["InvalidStateError", "ya_registrado"],
    ["NotSupportedError", "equipo_no_sirve"],
    ["ConstraintError", "equipo_no_sirve"],
  ])("al registrar, %s: %s (y entrada_fallida al entrar)", (error, alRegistrar) => {
    expect(t.alDelEquipo(primera, "registrar", { ok: false, error }).estado.tipo).toBe(alRegistrar);
    expect(t.alDelEquipo(entrar, "entrar", { ok: false, error }).estado.tipo).toBe("entrada_fallida");
  });

  test("si la ventana lanza, cuenta el nombre del error", () => {
    const error = Object.assign(new Error("x"), { name: "InvalidStateError" });

    expect(t.alLanzar("registrar", error).estado.tipo).toBe("ya_registrado");
    expect(t.alLanzar("entrar", error).estado.tipo).toBe("entrada_fallida");
  });
});

describe("HTTP y red", () => {
  const FALLAS: readonly (readonly [Falla, string, string])[] = [
    ["ocupado", "no_responde", "no_responde"],
    ["rechazado", "no_responde", "no_responde"],
    ["no_disponible", "no_responde", "registro_incierto"],
    ["ilegible", "no_responde", "registro_incierto"],
    ["sin_respuesta", "sin_conexion", "registro_incierto"],
  ];
  const OTROS = ["mirarEnlace", "empezarRegistro", "empezarEntrada", "terminarEntrada", "cliente", "salir"] as const;

  test.each(FALLAS)("%s: %s en los demás pasos y %s al terminar el registro", (falla, general, registro) => {
    for (const paso of OTROS) expect(t.alFallar(paso, falla).estado).toStrictEqual({ tipo: general, ...quieta });
    expect(t.alFallar("terminarRegistro", falla).estado).toStrictEqual({ tipo: registro, ...quieta });
  });

  test("las respuestas con falla llegan a la misma tabla", () => {
    const sinRed = { ok: false, falla: "sin_respuesta" } as const;

    expect(t.alMirarEnlace(sinRed).estado.tipo).toBe("sin_conexion");
    expect(t.alTerminarRegistro(sinRed).estado.tipo).toBe("registro_incierto");
    expect(t.alSalir(sinRed).estado.tipo).toBe("sin_conexion");
  });

  test("si lanza algo al terminar el registro, queda incierto", () => {
    expect(t.alLanzar("terminarRegistro", new TypeError("x")).estado.tipo).toBe("registro_incierto");
    expect(t.alLanzar("terminarEntrada", new TypeError("x")).estado.tipo).toBe("no_responde");
  });
});

describe("al abrir la página", () => {
  test.each([
    [{ pagina: "primera_vez" }, { tipo: "primera", esperando: true }, { nombre: "mirarEnlace" }],
    [{ pagina: "raiz", sesion: "ninguna" }, { tipo: "entrar", ...quieta }, undefined],
    [{ pagina: "raiz", sesion: "cerrada" }, { tipo: "sesion_cerrada", motivo: "inactividad", ...quieta }, undefined],
    [{ pagina: "raiz", sesion: "abierta_sin_cliente" }, { tipo: "dentro" }, { nombre: "cliente" }],
    [{ pagina: "raiz", sesion: "no_disponible" }, { tipo: "no_responde", ...quieta }, undefined],
  ] as const)("%j", (inicio, estado, sigue) => {
    expect(t.alAbrir(inicio)).toStrictEqual(sigue ? { estado, sigue } : { estado });
  });
});

describe("qué se repite", () => {
  test.each([
    ["mirarEnlace", "mirarEnlace"],
    ["empezarRegistro", "empezarRegistro"],
    ["registrar", "empezarRegistro"],
    ["terminarRegistro", "empezarRegistro"],
    ["empezarEntrada", "empezarEntrada"],
    ["entrar", "empezarEntrada"],
    ["terminarEntrada", "empezarEntrada"],
    ["cliente", "cliente"],
    ["salir", "salir"],
    ["inicio", "inicio"],
  ] as const)("tras %s se repite %s", (nombre, repite) => {
    expect(t.reintentoDe({ nombre } as never, { tipo: "no_responde", ...quieta })).toEqual({ nombre: repite });
  });

  test("con el registro incierto nunca se repite el registro", () => {
    const incierto = { tipo: "registro_incierto", ...quieta } as const;

    expect(t.reintentoDe({ nombre: "terminarRegistro", respuesta: {} }, incierto)).toEqual({ nombre: "empezarEntrada" });
  });
});

describe("qué opciones pide cada pantalla", () => {
  const de = (tipo: string, paso = "inicio") => t.opcionesQuePide({ tipo, ...quieta } as EstadoEntrada, { nombre: paso } as never);

  test.each(["primera", "que_guarda", "registro_fallido"])("%s: las de registro", (tipo) => {
    expect(de(tipo)).toBe("registro");
  });

  test.each(["entrar", "entrada_fallida", "sesion_cerrada", "ya_registrado", "registro_incierto"])("%s: las de entrada", (tipo) => {
    expect(de(tipo)).toBe("entrada");
  });

  test.each(["registrado", "enlace_no_sirve", "enlace_sin_codigo", "celular_perdido", "equipo_no_sirve", "sin_cliente", "varios_clientes", "dentro"])(
    "%s: ninguna",
    (tipo) => {
      expect(de(tipo)).toBeNull();
    },
  );

  test.each(["no_responde", "sin_conexion"])("%s: las de lo que se va a repetir", (tipo) => {
    expect([de(tipo, "empezarRegistro"), de(tipo, "empezarEntrada"), de(tipo, "cliente")]).toEqual(["registro", "entrada", null]);
  });

  test("en espera no se pide nada", () => {
    expect(t.opcionesQuePide(entrar, { nombre: "inicio" })).toBeNull();
  });
});

describe("objetos nuevos", () => {
  test("cada llamada entrega un estado nuevo, aunque diga lo mismo", () => {
    const cancelar = () => t.alDelEquipo(entrar, "entrar", { ok: false, error: "NotAllowedError" }).estado;

    expect(cancelar()).not.toBe(cancelar());
    expect(t.alIr("entrar")).not.toBe(t.alIr("entrar"));
    expect(t.alIr("celular_perdido")).toStrictEqual({ tipo: "celular_perdido" });
  });
});
