/** El ciclo «enviar» con base y canal de mentira: orden de las transacciones, fallas y registro. */
import { describe, expect, test } from "vitest";
import type { Canal, Respuesta } from "@/agente/aviso-envio/canal";
import { crearTareaEnviar } from "@/agente/aviso-envio/enviar";
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { numeroDePrueba } from "../../apoyo/numeros";
import {
  crearBaseDeAvisos, crearRegistroDePrueba, id, LLAVERO, llaveDe, type Sentencia, SIN_CLAVE,
} from "./apoyo/base-avisos";

const [A, B] = [id(1), id(2)];
const AHORA = new Date("2027-01-03T20:00:00Z");
const DESDE = new Date("2027-01-03T14:05:00Z");
const llaves = { [A]: llaveDe(A), [B]: llaveDe(B) };
const TOPES = { alerta: 60, corte: 10, totalAlerta: 300, totalCorte: 100, reserva: 5 };

interface Montaje {
  readonly clientes?: readonly string[];
  readonly parejas?: number;
  readonly respuesta?: (n: number) => Respuesta | Promise<Respuesta>;
  /** Lo que cambia de una sentencia: `undefined` deja lo de siempre; lanzar simula una falla. */
  readonly base?: (s: Sentencia) => unknown;
  readonly llavero?: () => LlaveroVigente;
}

function montar(m: Montaje = {}) {
  const base = crearBaseDeAvisos((s) => {
    const propia = m.base?.(s);
    if (propia !== undefined) return propia;
    const llave = llaves[s.cliente]!;
    if (s.sql.includes("FROM llave_cliente")) return [{ version: 1, sobre: llave.sobre }];
    if (s.sql.includes("envio_revisar")) {
      return Array.from({ length: m.parejas ?? 1 }, (_, i) => ({ aviso: id(100), tipo: "alerta", usuario: id(10 + i), motivo: null }));
    }
    if (s.sql.includes("envio_tomar")) {
      const usuario = s.valores[1] as string;
      const n = Number(usuario.slice(-2));
      return [{
        sale: true, motivo: null, cambio: false, envio: id(200 + n), intento: 1, tipo: "alerta", desde: DESDE,
        dice_tope: null, sobre: llave.sobreDe(usuario, n), llave_version: 1,
      }];
    }
    if (s.sql.includes("envio_cerrar")) return [{ cerrado: true }];
    return [];
  });
  const enviados: Array<{ numero: string; texto: string; enTransaccion: number }> = [];
  const canal: Canal = {
    nombre: "simulado",
    enviar: async ({ numero, texto }) => {
      enviados.push({ numero, texto, enTransaccion: base.abiertas() });
      return m.respuesta?.(enviados.length) ?? { tipo: "enviado" };
    },
  };
  const r = crearRegistroDePrueba();
  let ahora = AHORA.getTime();
  const tarea = crearTareaEnviar({
    clientes: async () => m.clientes ?? [A],
    enCliente: base.enCliente,
    reloj: { ahora: () => new Date(ahora), esperar: async () => {} },
    registro: r.registro,
    entorno: {},
    llavero: m.llavero ?? (() => LLAVERO),
    canal,
    topes: TOPES,
  });
  const corte = new AbortController();
  const pasada = async (minutos = 0) => {
    ahora += minutos * 60_000;
    await tarea(corte.signal);
  };
  return { base, enviados, pasada, corte, ...r };
}

const funciones = (m: ReturnType<typeof montar>) =>
  m.base.sentencias.flatMap((s) => /vs010_aviso_(\w+)\(/.exec(s.sql)?.[1] ?? []);

describe("una pasada", () => {
  test("enciende, revisa, toma, envía fuera de toda transacción y cierra en otra", async () => {
    const m = montar();
    await m.pasada();
    expect(funciones(m)).toEqual(["encender", "envio_revisar", "envio_tomar", "envio_cerrar"]);
    expect(m.enviados).toEqual([{
      numero: numeroDePrueba(10),
      texto: "Vigía ve una posible alerta desde las 09:05. Es una lectura automática y puede equivocarse. Ábralo para revisarla.",
      enTransaccion: 0,
    }]);
    const [tomar] = m.base.llamadas("envio_tomar");
    const [cerrar] = m.base.llamadas("envio_cerrar");
    expect(cerrar!.tx).not.toBe(tomar!.tx);
    expect(cerrar!.valores).toEqual([id(210), 1, "enviado", false]);
  });

  test("las llaves se abren antes de tomar nada", async () => {
    const m = montar();
    await m.pasada();
    const sql = m.base.sentencias.map((s) => s.sql);
    expect(sql.findIndex((s) => s.includes("llave_cliente"))).toBeLessThan(sql.findIndex((s) => s.includes("envio_tomar")));
  });

  test("enciende una sola vez, no al armar", async () => {
    const m = montar({ clientes: [A, B] });
    expect(m.base.sentencias).toEqual([]);
    await m.pasada();
    await m.pasada();
    expect(m.base.llamadas("encender")).toHaveLength(1);
  });

  test("si no se pudo encender no se envía; se reintenta en la pasada siguiente", async () => {
    let falla = true;
    const m = montar({
      base: (s) => {
        if (falla && s.sql.includes("encender")) throw new RangeError("dato reservado");
        return undefined;
      },
    });
    await m.pasada();
    expect(funciones(m)).toEqual(["encender"]);
    falla = false;
    await m.pasada();
    expect(m.enviados).toHaveLength(1);
    expect(m.texto()).not.toContain("reservado");
  });

  test("sin parejas no se abre ninguna llave", async () => {
    const m = montar({ parejas: 0 });
    await m.pasada();
    expect(m.base.sentencias.some((s) => s.sql.includes("llave_cliente"))).toBe(false);
  });

  test("el llavero se pide en cada pasada", async () => {
    let pedidos = 0;
    const m = montar({ llavero: () => ((pedidos += 1), pedidos === 1 ? LLAVERO : SIN_CLAVE) });
    await m.pasada();
    await m.pasada();
    expect(pedidos).toBe(2);
    expect(m.enviados).toHaveLength(1);
  });

  test("sin la llave se anota «sin llave», no se toma nada y se dice una vez por hora", async () => {
    const m = montar({ llavero: () => SIN_CLAVE });
    await m.pasada();
    await m.pasada(1);
    expect(m.base.llamadas("envio_sin_llave").map((s) => s.valores)).toEqual([["simulado"], ["simulado"]]);
    expect(m.base.llamadas("envio_tomar")).toEqual([]);
    expect(m.lineas.filter((l) => l.motivo === "llave_no_abre")).toHaveLength(1);
    await m.pasada(60);
    expect(m.lineas.filter((l) => l.motivo === "llave_no_abre")).toHaveLength(2);
  });

  test("5 mensajes por cliente y pasada; lo que no sale no cuenta", async () => {
    const no = { sale: false, motivo: "fuera_de_horario", cambio: true };
    const m = montar({
      parejas: 9,
      base: (s) => (s.sql.includes("envio_tomar") && s.valores[1] === id(10) ? [no] : undefined),
    });
    await m.pasada();
    expect(m.enviados).toHaveLength(5);
    expect(m.base.llamadas("envio_tomar")).toHaveLength(6);
  });

  test("el número que no abre se suelta en la misma transacción y no se envía", async () => {
    const m = montar({
      base: (s) => (s.sql.includes("envio_tomar")
        ? [{ sale: true, envio: id(210), intento: 3, tipo: "alerta", desde: DESDE, dice_tope: null, sobre: {}, llave_version: 1 }]
        : undefined),
    });
    await m.pasada();
    const [tomar] = m.base.llamadas("envio_tomar");
    const [suelto] = m.base.llamadas("envio_no_abre");
    expect(suelto).toMatchObject({ tx: tomar!.tx, valores: [id(210), 3] });
    expect(m.enviados).toEqual([]);
    expect(m.base.llamadas("envio_cerrar")).toEqual([]);
    expect(m.lineas).toContainEqual(expect.objectContaining({ motivo: "numero_no_abre", cliente: A, usuario: id(10) }));
  });

  test("el corte y la frase del tope salen con su texto", async () => {
    const tomar = (tipo: string, dice_tope: string | null) => (s: Sentencia) => (s.sql.includes("envio_tomar")
      ? [{ sale: true, envio: id(210), intento: 1, tipo, desde: DESDE, dice_tope, sobre: llaves[A]!.sobreDe(id(10), 10), llave_version: 1 }]
      : undefined);
    const corte = montar({ base: tomar("corte", null) });
    await corte.pasada();
    expect(corte.enviados[0]!.texto).toMatch(/^Vigía está desconectado de X desde las 09:05 /);
    const tope = montar({ base: tomar("alerta", "una_cuenta") });
    await tope.pasada();
    expect(tope.enviados[0]!.texto).toContain("sobre una de sus cuentas; sobre el resto, sí.");
  });
});

describe("el motivo de lo que no sale", () => {
  const no = (cambio: boolean) => (s: Sentencia) =>
    (s.sql.includes("envio_tomar") ? [{ sale: false, motivo: "tope", cambio }] : undefined);

  test("nuevo: con ids y una vez por hora por cliente y motivo", async () => {
    const m = montar({ parejas: 3, clientes: [A, B], base: no(true) });
    await m.pasada();
    await m.pasada(1);
    const dichas = m.lineas.filter((l) => l.motivo === "tope");
    expect(dichas.map((l) => l.cliente).sort()).toEqual([A, B]);
    expect(dichas[0]).toMatchObject({ usuario: id(10), aviso: id(100) });
  });

  test("sin cambio no se dice", async () => {
    const m = montar({ base: no(false) });
    await m.pasada();
    expect(m.lineas).toEqual([]);
  });
});

describe("lo que la base escribe al revisar", () => {
  const fila = (motivo: string | null, usuario: string | null, aviso = id(100)) =>
    ({ aviso, tipo: "alerta", usuario, motivo });
  const revisa = (...filas: object[]) => (s: Sentencia) => (s.sql.includes("envio_revisar") ? filas : undefined);

  test.each(["sin_destinatarios", "ya_no_seguia", "anterior_a_encender", "incierto"])(
    "%s se registra con ids y no se intenta tomar", async (motivo) => {
      const m = montar({ base: revisa(fila(motivo, null)) });
      await m.pasada();
      expect(m.lineas).toEqual([expect.objectContaining({ motivo, cliente: A, aviso: id(100) })]);
      expect(m.lineas[0]).not.toHaveProperty("usuario");
      expect(m.base.llamadas("envio_tomar")).toEqual([]);
      expect(m.base.sentencias.some((s) => s.sql.includes("llave_cliente"))).toBe(false);
    });

  test("con persona lleva su id, y las parejas que tocan sí salen", async () => {
    const m = montar({ base: revisa(fila("incierto", id(11)), fila(null, id(10))) });
    await m.pasada();
    expect(m.lineas).toEqual([expect.objectContaining({ motivo: "incierto", usuario: id(11) })]);
    expect(m.base.llamadas("envio_tomar").map((s) => s.valores[1])).toEqual([id(10)]);
    expect(m.enviados).toHaveLength(1);
  });

  test("una vez por hora por cliente y motivo", async () => {
    const m = montar({
      clientes: [A, B],
      base: revisa(fila("ya_no_seguia", null), fila("ya_no_seguia", null, id(101)), fila("sin_destinatarios", null)),
    });
    await m.pasada();
    await m.pasada(1);
    expect(m.lineas.map((l) => `${l.cliente}:${l.motivo}`).sort()).toEqual([
      `${A}:sin_destinatarios`, `${A}:ya_no_seguia`, `${B}:sin_destinatarios`, `${B}:ya_no_seguia`,
    ]);
    await m.pasada(60);
    expect(m.lineas).toHaveLength(8);
  });
});

describe("las fallas", () => {
  test.each<[Respuesta, unknown[], string]>([
    [{ tipo: "no_salio", definitivo: false }, ["fallo", false], "fallo_canal"],
    [{ tipo: "no_salio", definitivo: true }, ["fallo", true], "numero_invalido"],
    [{ tipo: "no_se_sabe" }, ["incierto", false], "incierto"],
  ])("%o se cierra y se anota el motivo", async (respuesta, cierre, motivo) => {
    const m = montar({ respuesta: () => respuesta });
    await m.pasada();
    expect(m.base.llamadas("envio_cerrar")[0]!.valores.slice(2)).toEqual(cierre);
    expect(m.lineas).toContainEqual(expect.objectContaining({ motivo, cliente: A }));
  });

  test("un canal que lanza con el número y el texto no los deja en ningún registro", async () => {
    const m = montar({
      respuesta: () => Promise.reject(new TypeError(`${numeroDePrueba(10)} posible alerta desde las 09:05`)),
    });
    await m.pasada();
    expect(m.base.llamadas("envio_cerrar")[0]!.valores[2]).toBe("incierto");
    expect(m.lineas).toContainEqual(expect.objectContaining({ error: "TypeError" }));
    expect(m.texto()).not.toContain("999000");
    expect(m.texto()).not.toContain("posible alerta");
  });

  test("ni el número ni el texto ni la respuesta aparecen al fallar el cierre; no se reenvía y sigue el siguiente", async () => {
    const m = montar({
      parejas: 2,
      base: (s) => {
        if (s.sql.includes("envio_cerrar")) throw new RangeError(`${numeroDePrueba(10)} posible alerta`);
        return undefined;
      },
    });
    await m.pasada();
    expect(m.enviados.map((e) => e.numero)).toEqual([numeroDePrueba(10), numeroDePrueba(11)]);
    expect(m.lineas).toContainEqual(expect.objectContaining({ paso: "cerrar", error: "RangeError" }));
    expect(m.texto()).not.toContain("999000");
    expect(m.texto()).not.toContain("posible alerta");
  });

  test("que tomar falle para una persona no frena a la siguiente", async () => {
    const m = montar({
      parejas: 2,
      base: (s) => {
        if (s.sql.includes("envio_tomar") && s.valores[1] === id(10)) throw new Error("x");
        return undefined;
      },
    });
    await m.pasada();
    expect(m.enviados.map((e) => e.numero)).toEqual([numeroDePrueba(11)]);
  });

  test.each(["envio_revisar", "llave_cliente"])("que falle %s en un cliente no frena a otro", async (donde) => {
    const m = montar({
      clientes: [A, B],
      base: (s) => {
        if (s.cliente === A && s.sql.includes(donde)) throw new Error("x");
        return undefined;
      },
    });
    await m.pasada();
    expect(m.enviados).toHaveLength(1);
    expect(m.lineas).toContainEqual(expect.objectContaining({ cliente: A, nivel: "error" }));
  });

  test("al parar termina el que va y no empieza otro", async () => {
    let parar = (): void => {};
    const m = montar({ parejas: 3, respuesta: () => (parar(), { tipo: "enviado" }) });
    parar = () => m.corte.abort();
    await m.pasada();
    expect(m.enviados).toHaveLength(1);
    expect(m.base.llamadas("envio_cerrar")).toHaveLength(1);
    expect(m.base.llamadas("envio_tomar")).toHaveLength(1);
  });
});
