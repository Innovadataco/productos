// INV-SPEC-18 · F3c (ROJO) · la versión de movimiento_esperado la fija la base para todo rol que NO sea el dueño (revisión de seguridad M1; patrón de
// inv_umbral_senal_version_secuencia en 20261207120000_umbrales_senales). Un BEFORE INSERT exige `version` = COALESCE(max(version), 0) + 1 por (tipo, clave), contando las
// filas RETIRADAS; el dueño (inv_dueno: el migrador y el CLI) queda exento, como en inv_esperados_retiro_sucesor, y siembra con la versión que quiera. Además, un CHECK de tope
// (`movimiento_esperado_version_tope_chk`, version <= 100000) vale para todos. Sin esto, con la clave de inv_app se insertaba una fila vigente con version 2147483647 y el
// recálculo de esa clave desbordaba el INTEGER para siempre.
// Las pruebas corren como inv_app REAL (privilegios.sql aplicado tal cual, SET LOCAL ROLE inv_app), todo en ROLLBACK, y fijan el contrato de la F3c:
//   - función `inv_esperados_version_secuencia`, disparador `movimiento_esperado_version_secuencia` (BEFORE INSERT, por fila);
//   - el rechazo es un check_violation (23514) con el texto «la versión debe ser la siguiente a la mayor»;
//   - el disparador diferido `movimiento_esperado_retiro_sucesor` NO se debilita (una prueba de guarda lo vigila).
// Las filas que inserta inv_app llevan su clave REAL (sha256 de sus campos naturales: tests/integracion/apoyo/esperados-filas.ts): desde N1 (esperados-clave-natural.test.ts) la base rechaza a un
// no dueño una clave que no corresponde a sus campos, así que aquí solo el DUEÑO (la siembra) podría usar una clave inventada.
// Datos inventados; fechas de 2027. Solo bases *_test.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guardarPlan } from "@/esperados/guardar";
import { claveDeEsperado, type Escritura, type Plan } from "@/esperados/planificar";
import type { Esperado } from "@/esperados/tipos";
import { ANUNCIO, EX, FILA, PAGO, claveDe, insertar, intentar, rechazado, retirar, sembrarBase, sqlInsertar, versionesDe, type Base, type Valor } from "./apoyo/esperados-filas";
import { enRollbackComoApp, exigirBaseYSuperusuario, type TxApp } from "./apoyo/inv-app-real";

const db = new PrismaClient();

const SIGUIENTE = /23514[\s\S]*la versión debe ser la siguiente a la mayor/;

beforeAll(async () => {
  await exigirBaseYSuperusuario(db);
});
afterAll(async () => {
  await db.$disconnect();
});

describe("inv_app (no dueño): la versión que inserta es la siguiente a la mayor de su clave, contando las retiradas", () => {
  it("(control) una clave nueva entra con la versión 1", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => void (b = await sembrarBase(tx)), async (tx) => {
      expect(await intentar(tx, sqlInsertar(FILA(b)))).toBeNull();
    });
  });

  it("una clave nueva con la versión 2 (un salto) se rechaza", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => void (b = await sembrarBase(tx)), async (tx) => {
      rechazado(await intentar(tx, sqlInsertar(FILA(b, { version: 2 }))), SIGUIENTE, "salto de la 0 a la 2");
    });
  });

  it("una clave nueva con la versión 2147483647 se rechaza (el envenenamiento de la numeración)", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => void (b = await sembrarBase(tx)), async (tx) => {
      rechazado(await intentar(tx, sqlInsertar(FILA(b, { version: 2147483647 }))), /23514/, "versión 2147483647");
    });
  });

  it("(control) tras la v1 vigente, retirar y insertar la v2 entra y deja una sola vigente", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b));
    }, async (tx) => {
      expect(await retirar(tx, claveDe(b), 1)).toBe(1);
      expect(await intentar(tx, sqlInsertar(FILA(b, { version: 2 })))).toBeNull();
      expect(await intentar(tx, "SET CONSTRAINTS movimiento_esperado_retiro_sucesor IMMEDIATE")).toBeNull();
      expect(await versionesDe(tx, claveDe(b))).toEqual([{ version: 1, vigente: false }, { version: 2, vigente: true }]);
    });
  });

  it("tras la v1 vigente, retirarla e insertar la v3 (saltando la v2) se rechaza", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b));
    }, async (tx) => {
      expect(await retirar(tx, claveDe(b), 1)).toBe(1);
      rechazado(await intentar(tx, sqlInsertar(FILA(b, { version: 3 }))), SIGUIENTE, "salto de la 1 a la 3");
    });
  });

  it("repetir una versión que ya existe (retirada o no) sigue rechazado", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b));
    }, async (tx) => {
      expect(await retirar(tx, claveDe(b), 1)).toBe(1);
      rechazado(await intentar(tx, sqlInsertar(FILA(b, { version: 1 }))), /23514|23505/, "la versión 1 repetida");
    });
  });

  it("una clave con historia y SIN vigente (la última se retiró a mano): la siguiente es max + 1 contando la retirada; la v3 se rechaza y la v2 entra", async () => {
    let b!: Base;
    const sembrar = async (tx: TxApp) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b));
      await retirar(tx, claveDe(b), 1);
    };
    await enRollbackComoApp(db, sembrar, async (tx) => {
      rechazado(await intentar(tx, sqlInsertar(FILA(b, { version: 3 }))), SIGUIENTE, "v3 con la v1 retirada y sin v2");
    });
    await enRollbackComoApp(db, sembrar, async (tx) => {
      expect(await intentar(tx, sqlInsertar(FILA(b, { version: 2 })))).toBeNull();
    });
  });

  it("cada clave lleva su propia cuenta: la v1 de otra clave entra aunque la primera ya vaya por la v5 (sembrada por el dueño)", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b, { version: 5 }));
    }, async (tx) => {
      expect(await intentar(tx, sqlInsertar(FILA(b, { cuota: 2 })))).toBeNull();
      expect(await retirar(tx, claveDe(b), 5)).toBe(1);
      expect(await intentar(tx, sqlInsertar(FILA(b, { version: 6 })))).toBeNull();
      expect(await retirar(tx, claveDe(b, 2), 1)).toBe(1);
      rechazado(await intentar(tx, sqlInsertar(FILA(b, { cuota: 2, version: 3 }))), SIGUIENTE, "otra clave: de la 1 (retirada) a la 3");
    });
  });
});

describe("el dueño queda exento: siembra con la versión que quiera", () => {
  it("el dueño inserta una clave nueva directo en la v7 y el no dueño sigue con la v8", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b, { version: 7 }));
    }, async (tx) => {
      expect(await versionesDe(tx, claveDe(b))).toEqual([{ version: 7, vigente: true }]);
      expect(await retirar(tx, claveDe(b), 7)).toBe(1);
      rechazado(await intentar(tx, sqlInsertar(FILA(b, { version: 9 }))), SIGUIENTE, "salto de la 7 a la 9");
      expect(await intentar(tx, sqlInsertar(FILA(b, { version: 8 })))).toBeNull();
    });
  });
});

describe("el tope de la versión (CHECK movimiento_esperado_version_tope_chk: version <= 100000)", () => {
  it("inv_app inserta la 100001 aunque sea la siguiente (la 100000 la sembró el dueño): se rechaza por el tope", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b, { version: 100000 }));
    }, async (tx) => {
      expect(await retirar(tx, claveDe(b), 100000)).toBe(1);
      rechazado(await intentar(tx, sqlInsertar(FILA(b, { version: 100001 }))), /movimiento_esperado_version_tope_chk/, "versión 100001, la siguiente de la 100000");
    });
  });
});

describe("el disparador diferido de retiro-con-sucesora no se debilita (guarda: verde a propósito)", () => {
  it("inv_app retira la vigente SIN insertar la siguiente: SET CONSTRAINTS … IMMEDIATE lo rechaza", async () => {
    let b!: Base;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      await insertar(tx, FILA(b));
    }, async (tx) => {
      expect(b.decretoId).toBeTruthy();
      expect(await retirar(tx, claveDe(b), 1)).toBe(1);
      rechazado(await intentar(tx, "SET CONSTRAINTS movimiento_esperado_retiro_sucesor IMMEDIATE"), /no se retira una versión sin crear la siguiente/, "retiro sin sucesora");
    });
  });
});

describe("guardarPlan como inv_app sigue verde con la secuencia (guarda: verde a propósito)", () => {
  const DIA = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

  /** El esperado COP ficticio de la base, y su clave sha256 (la que calcula el módulo). */
  const objetivo = (b: Base): { esperado: Esperado; clave: string } => {
    const esperado: Esperado = {
      estado: "ESPERADO", motivo: null, instrumentoId: b.instrumentoId, tipoDividendo: "ORDINARIO", fechaAnuncio: DIA(ANUNCIO), cuota: 1, decretoId: b.decretoId, decretoVersion: 1,
      monedaDecreto: "COP", valorPorAccion: new Prisma.Decimal("37.91"), fechaDerecho: DIA(EX), fechaPago: DIA(PAGO), cantidad: 100n, cantidadFija: true,
      bruto: new Prisma.Decimal("3791.00"), brutoCop: new Prisma.Decimal("3791.00"), retencionCop: null, netoCop: new Prisma.Decimal("3791.00"),
      retencionOrigen: "SIN_DATO", retencionTasa: null, trmValor: null, trmDesde: null, provisional: false, etiquetas: [],
    };
    return { esperado, clave: claveDeEsperado(esperado) };
  };
  const plan = (e: Escritura): Plan => ({ escrituras: [e], conteos: { nuevos: e.tipo === "NUEVO" ? 1 : 0, versiones: e.tipo === "VERSION" ? 1 : 0, anulados: 0, sinCambios: 0 } as Plan["conteos"] });
  const filaDelObjetivo = (b: Base, clave: string, version: number): Record<string, Valor> => FILA(b, { clave, version });

  it("una escritura NUEVA sobre una clave con historia y sin vigente (la v1 retirada) se inserta como la v2", async () => {
    let b!: Base;
    let o!: ReturnType<typeof objetivo>;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      o = objetivo(b);
      await insertar(tx, filaDelObjetivo(b, o.clave, 1));
      await retirar(tx, o.clave, 1);
    }, async (tx) => {
      const r = await guardarPlan(tx, plan({ tipo: "NUEVO", clave: o.clave, version: 1, retira: null, esperado: o.esperado }));
      expect(r).toEqual({ escritas: 1 });
      expect(await versionesDe(tx, o.clave)).toEqual([{ version: 1, vigente: false }, { version: 2, vigente: true }]);
    });
  });

  it("una escritura VERSION (retira la v1 e inserta la v2) y una NUEVA sobre una clave sin historia (v1) pasan", async () => {
    let b!: Base;
    let o!: ReturnType<typeof objetivo>;
    await enRollbackComoApp(db, async (tx) => {
      b = await sembrarBase(tx);
      o = objetivo(b);
      await insertar(tx, filaDelObjetivo(b, o.clave, 1));
    }, async (tx) => {
      const cambiado: Esperado = { ...o.esperado, cantidad: 120n, bruto: new Prisma.Decimal("4549.20"), brutoCop: new Prisma.Decimal("4549.20"), netoCop: new Prisma.Decimal("4549.20") };
      expect(await guardarPlan(tx, plan({ tipo: "VERSION", clave: o.clave, version: 2, retira: 1, esperado: cambiado }))).toEqual({ escritas: 1 });
      expect(await versionesDe(tx, o.clave)).toEqual([{ version: 1, vigente: false }, { version: 2, vigente: true }]);
      const otra: Esperado = { ...o.esperado, cuota: 2 };
      const claveOtra = claveDeEsperado(otra);
      expect(await guardarPlan(tx, plan({ tipo: "NUEVO", clave: claveOtra, version: 1, retira: null, esperado: otra }))).toEqual({ escritas: 1 });
      expect(await versionesDe(tx, claveOtra)).toEqual([{ version: 1, vigente: true }]);
    });
  });
});
