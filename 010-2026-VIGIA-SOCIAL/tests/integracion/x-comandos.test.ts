/**
 * `cliente:baja` y los comandos `x:*` con sus funciones y conexiones reales. El agente se simula moviendo filas con su
 * rol; el reloj de la espera está en la mano. Datos inventados.
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ESPERA_DE_BAJA_MS } from "@/comandos/baja-cliente";
import type { Salida } from "@/comandos/x/comun";
import { borrarLoLeidoEnTransaccion } from "@/comandos/x/borrar-lo-leido";
import { cambiarCuentaEnTransaccion } from "@/comandos/x/cambiar-cuenta";
import { duenaEnTransaccion } from "@/comandos/x/duena";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import {
  agenteDe, bajaConReloj, detallesDe, dijoX, filasPorTabla, ronda, sembrarTodo,
} from "./apoyo/comandos-x";
import { conectar } from "./apoyo/conexiones";
import { CLIENTES } from "./apoyo/conexion-x";
import { vaciarBase } from "./apoyo/limpieza";
import { conCliente } from "./apoyo/web";

const [A, B] = CLIENTES;
const PLAZO = { timeout: 60_000 };
const CONFIRMADO = { clienteId: A.id, confirmar: A.id };

let arranque: PrismaClient;
let migrador: PrismaClient;
let agente: PrismaClient;
let web: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  agente = conectar("AGENTE", 2);
  web = conectar("APP", 1);
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, agente, web].map((db) => db?.$disconnect()));
});

const comoMigrador = (fn: (tx: Transaccion) => Promise<Salida>) => migrador.$transaction(fn, { timeout: 15_000 });
const cambiar = () => comoMigrador((tx) => cambiarCuentaEnTransaccion(tx, CONFIRMADO));
const borrar = () => comoMigrador((tx) => borrarLoLeidoEnTransaccion(tx, CONFIRMADO));

const cliente = async () => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ estado: string }>>(
    `SELECT estado FROM cliente WHERE id = '${A.id}'`,
  );
  return fila!.estado;
};
const autorizaciones = () =>
  arranque.$queryRawUnsafe<Array<{ estado: string; motivo: string | null; enviados: number }>>(
    `SELECT estado, motivo, retiros_enviados AS enviados FROM x_autorizacion
     WHERE cliente_id = '${A.id}' ORDER BY orden`,
  );
const fallo = (promesa: Promise<unknown>): Promise<string> =>
  promesa.then(() => "no falló", (e: Error) => e.message);

describe("cliente:baja", PLAZO, () => {
  test("retirado y comprobado: la da sin avisos", async () => {
    await sembrarTodo(arranque, "vigente");
    const b = bajaConReloj(migrador, () => ronda(agenteDe(agente), (antes) => dijoX(antes, 401)));
    expect(await b.correr()).toEqual({ resultado: { llavesDestruidas: 1 }, aviso: undefined });
    expect(b.vueltas()).toBe(1);
    expect(await cliente()).toBe("baja");
  });

  test("cerrado sin comprobar: avisa, y repetida lo vuelve a decir sin cambiar nada", async () => {
    await sembrarTodo(arranque, "canjeando");
    const b = bajaConReloj(migrador);
    expect((await b.correr()).aviso).toContain("Revisar en X");
    const antes = await filasPorTabla(arranque, A.id);
    const otra = await b.correr();
    expect(otra.resultado).toEqual({ yaEstabaDeBaja: true });
    expect(otra.aviso).toContain("Revisar en X");
    expect(await filasPorTabla(arranque, A.id)).toEqual(antes);
  });

  test("cerrado a los 7 días con 2xx al final: dice que X mostró el permiso vivo", async () => {
    await sembrarTodo(arranque, "por_retirar");
    await ronda(agenteDe(agente), (antes) => dijoX(antes, 200));
    // X no vuelve a confirmar: pasado el plazo se abandona.
    await ronda(agenteDe(agente, () => AJUSTES_CONEXION.abandonoRetiroMs + 60_000), (antes) => antes);
    expect(await autorizaciones()).toMatchObject([{ estado: "cerrada" }]);
    const b = bajaConReloj(migrador);
    expect((await b.correr()).aviso).toContain("X mostró el permiso vivo");
    expect((await b.correr()).aviso).toContain("X mostró el permiso vivo");
  });

  test("con el agente apagado se acaban los 3 minutos; repetir no reenvía lo confirmado", async () => {
    await sembrarTodo(arranque, "vigente");
    const primera = bajaConReloj(migrador);
    expect(await fallo(primera.correr())).toContain("ya quedó cortada");
    expect(primera.pasado()).toBe(ESPERA_DE_BAJA_MS);
    expect(await cliente()).toBe("activo");
    expect(await autorizaciones()).toEqual([{ estado: "por_retirar", motivo: "baja", enviados: 0 }]);

    // X confirma los dos y no contesta la comprobación.
    const dicho = await ronda(agenteDe(agente), (antes) => dijoX(antes, 503));
    expect(await fallo(bajaConReloj(migrador).correr())).toContain("--aunque-x-no-responda");
    expect(await autorizaciones()).toEqual([{ estado: "por_retirar", motivo: "baja", enviados: 1 }]);
    const segunda = await agenteDe(agente, () => 3_600_000).tomarRetiro(randomUUID());
    expect(segunda?.constancia.renovacion).toEqual(dicho!.renovacion);
    expect(segunda?.constancia.acceso).toEqual(dicho!.acceso);
  });

  test("enviado sin confirmar: con la opción no espera y avisa", async () => {
    await sembrarTodo(arranque, "por_retirar", 1);
    const b = bajaConReloj(migrador);
    const { resultado, aviso } = await b.correr(true);
    expect([resultado, b.vueltas()]).toEqual([{ llavesDestruidas: 1 }, 0]);
    expect(aviso).toContain("Revisar en X");
  });

  test.each([false, true])("en 2xx (opción: %s): se niega, y x:borrar-lo-leido sí corre", async (aunque) => {
    await sembrarTodo(arranque, "por_retirar");
    await ronda(agenteDe(agente), (antes) => dijoX(antes, 200));
    const mensaje = await fallo(bajaConReloj(migrador).correr(aunque));
    expect(mensaje).toContain("X lo aceptaba");
    expect(mensaje).toContain("x:borrar-lo-leido");
    expect(await cliente()).toBe("activo");
    await borrar();
    expect((await filasPorTabla(arranque, A.id)).publicacion).toBe(0);
    expect(await autorizaciones()).toHaveLength(1);
  });

  /** Algo que pasa justo cuando la espera ya terminó y la transacción de la baja va a empezar. */
  const entreLaEsperaYLaBaja = (algo: () => Promise<unknown>) => {
    const b = bajaConReloj(migrador);
    let miradas = 0;
    const { transaccion } = b.deps;
    b.deps.transaccion = <T>(fn: (tx: Transaccion) => Promise<T>) => {
      // 1: el estado del cliente. 2: el corte. 3: la mirada de la espera. 4: cómo quedó lo cortado. 5: la baja.
      miradas += 1;
      const antes = miradas === 5 ? algo() : Promise.resolve();
      return antes.then(() => transaccion(fn));
    };
    return b;
  };

  test("un 2xx que llega entre la espera y la transacción la detiene", async () => {
    await sembrarTodo(arranque, "por_retirar", 1);
    const b = entreLaEsperaYLaBaja(() => ronda(agenteDe(agente), (antes) => dijoX(antes, 200)));
    expect(await fallo(b.correr(true))).toContain("X lo aceptaba");
    expect(b.vueltas()).toBe(0);
    expect(await cliente()).toBe("activo");
  });

  test("un retiro que el agente toma entre la espera y la transacción la detiene, con sus tokens", async () => {
    await sembrarTodo(arranque, "por_retirar", 1);
    const b = entreLaEsperaYLaBaja(() => agenteDe(agente).tomarRetiro(randomUUID()));
    expect(await fallo(b.correr(true))).toContain("terminando un retiro");
    expect(b.vueltas()).toBe(0);
    expect(await cliente()).toBe("activo");
    const filas = await arranque.$queryRawUnsafe<Array<{ estado: string; tokens: boolean }>>(
      `SELECT estado, permiso_sobre IS NOT NULL AS tokens FROM x_autorizacion WHERE cliente_id = '${A.id}'`,
    );
    expect(filas).toEqual([{ estado: "por_retirar", tokens: true }]);
  });

  test("una conexión nueva durante la espera no pasa", async () => {
    await sembrarTodo(arranque, "vigente");
    const b = bajaConReloj(migrador, async () => {
      await ronda(agenteDe(agente), (antes) => dijoX(antes, 401));
      await arranque.$executeRawUnsafe(`INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, orden,
        estado, vence_en) VALUES (gen_random_uuid(), '${A.id}', '${A.usuarios[0]}', now(), 2, 'canjeando',
        now() + interval '5 minutes')`);
    });
    expect(await fallo(b.correr())).toContain("conexión nueva");
    expect(await cliente()).toBe("activo");
  });
});

/** Alguien espera un bloqueo consultivo: el comando llegó hasta él. */
async function hastaQueAlguienEspere(): Promise<void> {
  // El tope es amplio: lo que se mide es que llegue a pedirlo, no lo que tarde en arrancar.
  const limite = Date.now() + 15_000;
  while (Date.now() < limite) {
    const [fila] = await arranque.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
    if (fila!.n > 0) return;
    await new Promise((seguir) => setTimeout(seguir, 20));
  }
  throw new Error("nadie llegó a esperar el bloqueo");
}

const clave = (nombre: string) => `pg_catalog.hashtextextended('vs010:${nombre}:${A.id}', 0)`;
const tomar = (tx: Transaccion, nombre: string) =>
  tx.$executeRawUnsafe(`SELECT pg_catalog.pg_advisory_xact_lock(${clave(nombre)})`);
const libre = async (nombre: string): Promise<boolean> =>
  arranque.$transaction(async (tx) => {
    const [fila] = await tx.$queryRawUnsafe<Array<{ libre: boolean }>>(
      `SELECT pg_catalog.pg_try_advisory_xact_lock(${clave(nombre)}) AS libre`,
    );
    return fila!.libre;
  });

describe.each([
  ["cliente:baja", () => bajaConReloj(migrador).correr()],
  ["x:cambiar-cuenta", cambiar],
  ["x:borrar-lo-leido", borrar],
] as const)("%s a la vez que el agente y la web", PLAZO, (_nombre, correr) => {
  test("contra una lectura que pasa al análisis no hay bloqueo mutuo", async () => {
    await sembrarTodo(arranque, "cerrada");
    let comando: Promise<unknown> = Promise.resolve();
    await conClienteDeAgente(A.id, async (tx) => {
      await tomar(tx, "lectura");
      comando = correr();
      await hastaQueAlguienEspere();
      expect([await libre("analisis"), await libre("conexion-x")]).toEqual([true, true]);
      await tomar(tx, "analisis");
    }, agente);
    await expect(comando).resolves.toBeDefined();
  });

  test("contra el análisis, espera sin tener la conexión", async () => {
    await sembrarTodo(arranque, "cerrada");
    let comando: Promise<unknown> = Promise.resolve();
    await conClienteDeAgente(A.id, async (tx) => {
      await tomar(tx, "analisis");
      comando = correr();
      await hastaQueAlguienEspere();
      expect([await libre("lectura"), await libre("conexion-x")]).toEqual([false, true]);
    }, agente);
    await expect(comando).resolves.toBeDefined();
  });

  test("la primera transacción que pide la conexión espera a la web, y termina cuando ella suelta", async () => {
    await sembrarTodo(arranque, "cerrada");
    let comando: Promise<unknown> = Promise.resolve();
    await conCliente(A.id, A.usuarios[0], async (tx) => {
      await tx.$executeRaw`SELECT public.vs010_x_candado()`;
      comando = correr();
      await hastaQueAlguienEspere();
    }, web);
    await expect(comando).resolves.toBeDefined();
  });
});

type Suerte = "borra" | "queda";
/** Qué hace cada uno con cada tabla que lleva `cliente_id`. Una tabla nueva sin clasificar hace fallar la prueba. */
const TABLAS: Record<string, [baja: Suerte, cambiarCuenta: Suerte, borrarLoLeido: Suerte]> = {
  analisis_mencion: ["borra", "borra", "borra"],
  analisis_total_dia: ["borra", "borra", "borra"],
  auditoria: ["queda", "queda", "queda"],
  aviso_aceptacion: ["borra", "queda", "queda"],
  aviso_cola: ["borra", "queda", "queda"],
  aviso_despedida: ["borra", "queda", "queda"],
  aviso_destino: ["borra", "queda", "queda"],
  aviso_envio: ["borra", "queda", "queda"],
  aviso_intento: ["borra", "queda", "queda"],
  aviso_mensaje: ["borra", "queda", "queda"],
  aviso_pico: ["borra", "queda", "queda"],
  aviso_solicitud: ["borra", "queda", "queda"],
  cuenta_seguidores: ["borra", "borra", "borra"],
  gasto_ciclo: ["queda", "queda", "queda"],
  gasto_reserva: ["queda", "queda", "queda"],
  lectura_cliente: ["borra", "queda", "queda"],
  lectura_fuente: ["borra", "borra", "borra"],
  llave_cliente: ["queda", "queda", "queda"],
  parametro: ["queda", "queda", "queda"],
  persona_vigilada: ["borra", "queda", "queda"],
  publicacion: ["borra", "borra", "borra"],
  publicacion_cifras: ["borra", "borra", "borra"],
  publicacion_huella: ["borra", "queda", "queda"],
  publicacion_tercero: ["borra", "borra", "borra"],
  usuario_cliente: ["queda", "queda", "queda"],
  x_autorizacion: ["borra", "queda", "queda"],
  x_cuenta: ["borra", "borra", "queda"],
  x_estado: ["queda", "queda", "queda"],
  x_intento: ["borra", "borra", "queda"],
};

describe.each([
  [0, "cliente:baja", "cerrada", () => bajaConReloj(migrador).correr()],
  [1, "x:cambiar-cuenta", "vigente", cambiar],
  [2, "x:borrar-lo-leido", "cerrada", borrar],
] as const)("tabla por tabla (%i: %s)", PLAZO, (columna, _nombre, estado, correr) => {
  test("borra lo suyo, deja lo demás y no toca al vecino", async () => {
    await sembrarTodo(arranque, estado);
    const [antes, vecino] = [await filasPorTabla(arranque, A.id), await filasPorTabla(arranque, B.id)];
    expect(Object.keys(antes)).toEqual(Object.keys(TABLAS).sort());
    expect(Object.values(antes).every((n) => n > 0)).toBe(true);
    await correr();
    const despues = await filasPorTabla(arranque, A.id);
    for (const [tabla, suertes] of Object.entries(TABLAS)) {
      if (suertes[columna] === "borra") expect(despues[tabla], tabla).toBe(0);
      else if (tabla === "auditoria") expect(despues[tabla]).toBeGreaterThanOrEqual(antes[tabla]!);
      // Cambiar de cuenta corta la conexión a propósito: deja un aviso de corte.
      else if (tabla === "aviso_cola" && columna === 1) expect(despues[tabla]).toBe(antes[tabla]! + 1);
      else expect(despues[tabla], tabla).toBe(antes[tabla]);
    }
    expect(await filasPorTabla(arranque, B.id)).toEqual(vecino);
  });
});

describe("x:cambiar-cuenta", PLAZO, () => {
  test("manda a retirar la abierta y queda auditado", async () => {
    await sembrarTodo(arranque, "vigente");
    await cambiar();
    expect(await autorizaciones()).toEqual([{ estado: "por_retirar", motivo: "pedido", enviados: 0 }]);
    expect(await detallesDe(arranque, "X_CUENTA_CAMBIADA")).toHaveLength(1);
  });

  test("si falla en el último paso, no cambió nada", async () => {
    await sembrarTodo(arranque, "vigente");
    const antes = [await filasPorTabla(arranque, A.id), await autorizaciones()];
    await arranque.$executeRawUnsafe(
      "ALTER TABLE auditoria ADD CONSTRAINT prueba_falla CHECK (accion <> 'X_CUENTA_CAMBIADA') NOT VALID",
    );
    try {
      await expect(cambiar()).rejects.toThrow(/prueba_falla/);
    } finally {
      await arranque.$executeRawUnsafe("ALTER TABLE auditoria DROP CONSTRAINT prueba_falla");
    }
    expect([await filasPorTabla(arranque, A.id), await autorizaciones()]).toEqual(antes);
  });
});

describe("x:borrar-lo-leido y x:duena", PLAZO, () => {
  test("con una cuenta conectada no borra nada", async () => {
    await sembrarTodo(arranque, "vigente");
    const antes = await filasPorTabla(arranque, A.id);
    await expect(borrar()).rejects.toThrow(/conectada o a medias/);
    expect(await filasPorTabla(arranque, A.id)).toEqual(antes);
  });

  test("duena marca la cuenta conectada con su usuario, y no con otro", async () => {
    await sembrarTodo(arranque, "vigente");
    const marcar = (usuario: string) => comoMigrador((tx) => duenaEnTransaccion(tx, { clienteId: A.id, usuario }));
    await expect(marcar("otra")).rejects.toThrow(/no coincide/);
    expect((await marcar("@Inventada")).resultado).toEqual({ duena: true, yaEstaba: false });
    const [cuenta] = await arranque.$queryRawUnsafe<Array<{ duena: boolean }>>(
      `SELECT es_duena AS duena FROM x_cuenta WHERE cliente_id = '${A.id}'`,
    );
    expect(cuenta!.duena).toBe(true);
    expect(await detallesDe(arranque, "X_DUENA_MARCADA")).toHaveLength(1);
  });
});
