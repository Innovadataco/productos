/** El ciclo «confirmar»: evaluar, códigos y el último mensaje al número anterior. Base y canal de mentira. */
import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import type { Canal, Respuesta } from "@/agente/aviso-envio/canal";
import { crearTareaConfirmar } from "@/agente/aviso-envio/confirmar";
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { numeroDePrueba, REGLA_DE_PRUEBA } from "../../apoyo/numeros";
import {
  crearBaseDeAvisos, crearRegistroDePrueba, id, LLAVERO, llaveDe, type Sentencia, SIN_CLAVE,
} from "./apoyo/base-avisos";

const [A, B] = [id(1), id(2)];
const llaves = { [A]: llaveDe(A), [B]: llaveDe(B) };

interface Montaje {
  readonly clientes?: readonly string[];
  readonly pedidas?: number;
  readonly despedidas?: number;
  readonly respuesta?: () => Respuesta | Promise<Respuesta>;
  readonly base?: (s: Sentencia) => unknown;
  readonly llavero?: () => LlaveroVigente;
}

function montar(m: Montaje = {}) {
  const base = crearBaseDeAvisos((s) => {
    const propia = m.base?.(s);
    if (propia !== undefined) return propia;
    const llave = llaves[s.cliente]!;
    if (s.sql.includes("FROM llave_cliente")) return [{ version: 1, sobre: llave.sobre }];
    if (s.sql.includes("por_atender")) {
      return Array.from({ length: m.pedidas ?? 0 }, (_, i) =>
        ({ solicitud: id(300 + i), usuario: id(10 + i), sobre: llave.sobreDe(id(10 + i), 10 + i), version: 1 }));
    }
    if (s.sql.includes("aviso_emitir")) return [{ sale: true }];
    if (s.sql.includes("vs010_aviso_despedidas(")) {
      return Array.from({ length: m.despedidas ?? 0 }, (_, i) =>
        ({ id: id(400 + i), usuario: id(20 + i), sobre: llave.sobreDe(id(20 + i), 20 + i), version: 1 }));
    }
    if (s.sql.includes("despedida_tomar")) return [{ intento: 1 }];
    return [];
  });
  const enviados: Array<{ numero: string; texto: string; enTransaccion: number }> = [];
  const canal: Canal = {
    nombre: "simulado",
    enviar: async ({ numero, texto }) => {
      enviados.push({ numero, texto, enTransaccion: base.abiertas() });
      return m.respuesta?.() ?? { tipo: "enviado" };
    },
  };
  const r = crearRegistroDePrueba();
  let ahora = Date.UTC(2027, 0, 3);
  const tarea = crearTareaConfirmar({
    clientes: async () => m.clientes ?? [A],
    enCliente: base.enCliente,
    reloj: { ahora: () => new Date(ahora), esperar: async () => {} },
    registro: r.registro,
    llavero: m.llavero ?? (() => LLAVERO),
    canal,
    llaveDeNumero: randomBytes(32),
    regla: REGLA_DE_PRUEBA,
  });
  const corte = new AbortController();
  const pasada = async (minutos = 0) => {
    ahora += minutos * 60_000;
    await tarea(corte.signal);
  };
  return { base, enviados, pasada, corte, ...r };
}

const CODIGO = /^Su código de Vigía es ([0-9]{6})\. Vence en 10 minutos\. No lo comparta\.$/;

describe("los códigos", () => {
  test("cada uno sale una vez, apenas se confirma y fuera de toda transacción", async () => {
    const m = montar({ pedidas: 2 });
    await m.pasada();
    expect(m.enviados.map((e) => [e.numero, e.enTransaccion])).toEqual([[numeroDePrueba(10), 0], [numeroDePrueba(11), 0]]);
    expect(m.enviados[0]!.texto).toMatch(CODIGO);
    // El primero sale antes de emitir el segundo.
    expect(m.base.llamadas("emitir")).toHaveLength(2);
  });

  test.each<[string, () => Promise<Respuesta>]>([
    ["lanza", () => Promise.reject(new TypeError(`${numeroDePrueba(10)} 123456`))],
    ["dice que no salió", async () => ({ tipo: "no_salio", definitivo: false })],
  ])("si el canal %s no se reintenta, no frena al otro y no queda ni número ni código", async (_, respuesta) => {
    const m = montar({ pedidas: 2, respuesta });
    await m.pasada();
    expect(m.enviados).toHaveLength(2);
    expect(m.lineas.length).toBeGreaterThan(0);
    expect(m.texto()).not.toContain("999000");
    for (const { texto } of m.enviados) expect(m.texto()).not.toContain(CODIGO.exec(texto)![1]);
  });

  test("al parar no emite ni envía otro", async () => {
    let parar = (): void => {};
    const m = montar({ pedidas: 3, respuesta: () => (parar(), { tipo: "enviado" }) });
    parar = () => m.corte.abort();
    await m.pasada();
    expect(m.enviados).toHaveLength(1);
    expect(m.base.llamadas("emitir")).toHaveLength(1);
  });
});

describe("el último mensaje al número anterior", () => {
  test("toma, envía fuera de la transacción y anota el resultado", async () => {
    const m = montar({ despedidas: 1 });
    await m.pasada();
    expect(m.enviados).toEqual([{
      numero: numeroDePrueba(20),
      texto: "Cambiaron los avisos de Vigía para este número. Si usted no lo pidió, llame a IDC.",
      enTransaccion: 0,
    }]);
    expect(m.base.llamadas("despedida_resultado")[0]!.valores).toEqual([id(400), 1, "enviado", false]);
  });

  test("si no toca (intento nulo) no se envía", async () => {
    const m = montar({ despedidas: 1, base: (s) => (s.sql.includes("despedida_tomar") ? [{ intento: null }] : undefined) });
    await m.pasada();
    expect(m.enviados).toEqual([]);
    expect(m.base.llamadas("despedida_resultado")).toEqual([]);
  });

  test("que falle anotar uno no lo reenvía ni frena al siguiente", async () => {
    const m = montar({
      despedidas: 2,
      base: (s) => {
        if (s.sql.includes("despedida_resultado")) throw new RangeError(numeroDePrueba(20));
        return undefined;
      },
    });
    await m.pasada();
    expect(m.enviados).toHaveLength(2);
    expect(m.texto()).not.toContain("999000");
  });

  test("sin llave no se envía ni se cierra, y se dice una vez por hora", async () => {
    const m = montar({ despedidas: 2, llavero: () => SIN_CLAVE });
    await m.pasada();
    await m.pasada(1);
    expect(m.enviados).toEqual([]);
    expect(m.base.llamadas("despedida_tomar")).toEqual([]);
    expect(m.base.llamadas("despedida_resultado")).toEqual([]);
    expect(m.dichas()).toEqual(["aviso_llave_no_disponible"]);
    await m.pasada(60);
    expect(m.dichas()).toHaveLength(2);
  });
});

describe("una falla no frena lo demás", () => {
  test.each(["aviso_evaluar", "por_atender"])("si falla %s, los pasos siguientes corren", async (donde) => {
    const m = montar({
      despedidas: 1,
      base: (s) => {
        if (s.sql.includes(donde)) throw new Error("x");
        return undefined;
      },
    });
    await m.pasada();
    expect(m.base.llamadas("por_atender")).toHaveLength(1);
    expect(m.enviados).toHaveLength(1);
    expect(m.lineas).toContainEqual(expect.objectContaining({ nivel: "error", cliente: A }));
  });

  test("lo de un cliente no frena a otro", async () => {
    const m = montar({
      clientes: [A, B], despedidas: 1,
      base: (s) => {
        if (s.cliente === A) throw new Error("x");
        return undefined;
      },
    });
    await m.pasada();
    expect(m.enviados).toHaveLength(1);
  });
});
