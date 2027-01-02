/**
 * Los almacenes sobre PostgreSQL con una transacción simulada: qué escriben y qué deciden con lo que leen. Contra la
 * base de verdad corre la batería de contrato (tests/integracion/conexion-x-almacen.test.ts).
 */
import { describe, expect, test } from "vitest";
import { crearAlmacenAgenteBase } from "@/conexion-x/almacen-agente-base";
import { crearAlmacenWebBase } from "@/conexion-x/almacen-web-base";
import { crearAlmacenBajaBase } from "@/conexion-x/baja-base";
import { bloquearConexion, cambiarFila } from "@/conexion-x/base-comun";
import { conPermiso, filaAbierta, type FilaBase } from "@/conexion-x/base-filas";
import { AJUSTES_CONEXION, type EstadoFila } from "@/conexion-x/tipos";
import type { Transaccion } from "@/db/con-cliente";
import { deLaWeb, vivasSegun } from "./apoyo/consultas-simuladas";
import { conMostrada } from "./apoyo/mostrada";
import { CUENTA, huellas, INICIO, intento, permiso, uuid, RETIRO } from "./apoyo/escenario";

const CLIENTE = uuid(501);
const TURNO = uuid(1);
const HORA = 3_600_000;
const en = (ms: number) => new Date(INICIO.getTime() + ms);

type Fila = Record<string, unknown>;

/** Responde cada consulta según la tabla que mira; anota lo escrito. */
interface OpcionesBase {
  filas?: Fila[]; intentos?: number; tomado?: Fila; fija?: string;
  /** El cliente fijado en la transacción; nulo: ninguno. */
  fijado?: string | null;
  sesionViva?: boolean;
}

function base(o: OpcionesBase = {}) {
  const fijado = o.fijado === undefined ? CLIENTE : o.fijado;
  const escrito: Array<{ sql: string; valores: unknown[] }> = [];
  const leido: string[] = [];
  const anotar = (sql: string, valores: unknown[]) => {
    escrito.push({ sql: sql.replace(/\s+/g, " ").trim(), valores });
    return Promise.resolve(1);
  };
  const tx = {
    $queryRawUnsafe: async (sql: string, ...valores: unknown[]) => {
      leido.push(sql.replace(/\s+/g, " ").trim());
      return sql.includes("AS a ") ? vivasSegun(o.filas ?? [], sql, valores) : deLaWeb(o.filas ?? [], sql, valores);
    },
    $queryRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      const sql = partes.join("?");
      // Como con el cliente ya inactivo: la función de la base no da ninguno.
      if (sql.includes("vs010_cliente_actual") && !sql.includes("FROM")) return [{ es: null }];
      if (sql.includes("current_setting('app.cliente_id'")) {
        return [{ es: fijado === null ? null : valores[0] === fijado }];
      }
      if (sql.includes("string_agg")) {
        await anotar(sql, valores);
        const ids = (o.filas ?? []).filter((f) => f.estado === "por_retirar").map((f) => f.id);
        return [{ ids: ids.join(",") || null }];
      }
      if (sql.includes("count(*) FILTER")) return [{ porRetirar: 1, ocupadas: 1, revisarEnX: true }];
      if (sql.includes("vs010_x_tomar_intento")) return o.tomado ? [o.tomado] : [];
      if (sql.includes("count(*)")) {
        leido.push(sql.replace(/\s+/g, " ").trim());
        return [{ n: sql.includes("x_intento") ? (o.intentos ?? 0) : 0 }];
      }
      if (sql.includes("FROM x_autorizacion")) return o.filas ?? [];
      return o.fija ? [{ id: o.fija }] : [];
    },
    $executeRaw: (partes: TemplateStringsArray, ...valores: unknown[]) => anotar(partes.join("?"), valores),
    $executeRawUnsafe: (sql: string, ...valores: unknown[]) => anotar(sql, valores),
  } as unknown as Transaccion;
  const comun = {
    clienteId: CLIENTE, ahora: () => INICIO, ajustes: AJUSTES_CONEXION,
    enTransaccion: <T>(fn: (t: Transaccion) => Promise<T>) => fn(tx),
  };
  const sentencias = (trozo: string) => escrito.filter((e) => e.sql.includes(trozo));
  return {
    tx, escrito, sentencias,
    leido,
    web: conMostrada(
      crearAlmacenWebBase({ ...comun, sesionViva: async () => o.sesionViva ?? true }),
      comun.enTransaccion,
    ),
    agente: crearAlmacenAgenteBase(comun),
    baja: crearAlmacenBajaBase(comun),
  };
}

const fila = (estado: EstadoFila, cambios: Partial<FilaBase> & Fila = {}): Fila => ({
  id: uuid(2), estado, motivo: null, permisoSobre: permiso("p").sobre, llaveVersion: 1, permisos: permiso("p").permisos,
  accesoVenceEn: en(2 * HORA), accesoEmitidoEn: INICIO, tokenVersion: 1, cuentaId: CUENTA.id,
  cuentaUsuario: CUENTA.usuario, cuentaNombre: CUENTA.nombre, venceEn: null, turnoId: null, turnoVenceEn: null,
  turnoAplicado: null, renovacionEnvios: 0, renovacionRechazos: 0, intentos: 0, proximoEn: null,
  retiroPedidoEn: null, retirosEnviados: 0, permisoSobrante: false, revisarEnX: false, esDuena: false,
  mia: true, iniciadaPor: uuid(601), creadaEn: INICIO, confirmadaEn: null, ...cambios,
});

describe("el bloqueo y la escritura", () => {
  test("sin cliente no se toma: lanza", async () => {
    await expect(bloquearConexion(base().tx, "")).rejects.toThrow(/cliente/);
  });

  test("la clave del bloqueo sale del uuid normalizado, no del texto que llegue", async () => {
    const b = base();
    const sql: string[] = [];
    const tx = { $executeRaw: async (p: TemplateStringsArray) => sql.push(p.join("?")) } as unknown as Transaccion;
    await bloquearConexion(tx, CLIENTE);
    expect(sql[0]).toContain("?::uuid::text");
    expect(b.escrito).toEqual([]);
  });

  test("undefined no escribe; null escribe NULL; los valores van por parámetro", async () => {
    const b = base();
    await cambiarFila(b.tx, { id: uuid(2), estado: "vigente" }, { turno_id: null, proximo_en: undefined, intentos: 3 });
    expect(b.escrito).toEqual([{
      sql: "UPDATE x_autorizacion SET turno_id = NULL, intentos = $1::int WHERE id = $2::text::uuid AND estado = $3::text",
      valores: [3, uuid(2), "vigente"],
    }]);
  });
});

describe("la web", () => {
  test.each<[EstadoFila, string]>([
    ["vigente", "ya_conectada"],
    ["por_confirmar", "por_confirmar"],
    ["identificando", "comprobando"],
  ])("con una %s abierta dice «%s»", async (estado, dice) => {
    expect(await base({ filas: [fila(estado)] }).web.guardarIntento(intento(1))).toBe(dice);
  });

  test("guarda el intento reemplazando el propio, o dice «demasiados»", async () => {
    const b = base();
    expect(await b.web.guardarIntento(intento(1))).toBe("guardado");
    expect(b.sentencias("intento").map((e) => e.sql.slice(0, 40))).toEqual([
      "SELECT public.vs010_x_olvidar_intento()", "INSERT INTO x_intento (id, cliente_id, us",
    ].map((sql) => sql.slice(0, 40)));
    expect(await base({ intentos: 10 }).web.guardarIntento(intento(1))).toBe("demasiados");
  });

  test("tomar el intento abre el canje; guardar, confirmar, cerrar y retirar escriben", async () => {
    const tomado = { id: uuid(2), verificadorSobre: intento(1).verificadorSobre, llaveVersion: 1 };
    const b = base({ tomado });
    expect(await b.web.tomarIntento(huellas(1), true)).toEqual(tomado);
    expect(b.sentencias("INSERT INTO x_autorizacion")).toHaveLength(1);
    expect(await base().web.tomarIntento(huellas(1), true)).toBeNull();
    const canje = base({ filas: [fila("canjeando", { venceEn: en(1) })] });
    expect(await canje.web.guardarCanje(uuid(2), permiso("p"))).toBe(true);
    await canje.web.cerrarCanje(uuid(2), { motivo: "codigo_rechazado", revisarEnX: false });
    const porConfirmar = base({ filas: [fila("por_confirmar", { venceEn: en(1) })] });
    expect(await porConfirmar.web.confirmar(uuid(2))).toBe(true);
    expect(await porConfirmar.web.pedirRetiro(uuid(2), "rechazada")).toBe(true);
    expect(porConfirmar.sentencias("INSERT INTO x_cuenta")).toHaveLength(1);
    expect(await porConfirmar.web.estadoDe(uuid(2))).toBe("por_confirmar");
    expect(await porConfirmar.web.estadoDe(uuid(9))).toBeNull();
    expect(await porConfirmar.web.ultima()).toMatchObject({ estado: "por_confirmar", cuenta: CUENTA });
    expect(await porConfirmar.web.rechazar(uuid(2))).toBe(true);
    const ajena = base({ filas: [fila("por_confirmar", { mia: false })] });
    expect(await ajena.web.rechazar(uuid(2))).toBe(false);
    expect(await base().web.ultima()).toBeNull();
  });
});

describe("la web no carga el historial", () => {
  test("cada consulta trae una fila: por id, la abierta, un conteo hasta el tope o la que se muestra", async () => {
    const b = base({ filas: [fila("canjeando", { venceEn: en(1) })], tomado: { id: uuid(9) } });
    await b.web.guardarIntento(intento(1));
    await b.web.tomarIntento(huellas(1), true);
    await b.web.guardarCanje(uuid(2), permiso("p"));
    await b.web.cerrarCanje(uuid(2), { motivo: "permisos", revisarEnX: false });
    await b.web.confirmar(uuid(2));
    await b.web.rechazar(uuid(2));
    await b.web.pedirRetiro(uuid(2), "pedido");
    await b.web.estadoDe(uuid(2));
    await b.web.ultima();
    const propias = b.leido.filter((sql) => sql.includes("x_autorizacion"));
    expect(propias.length).toBeGreaterThan(5);
    for (const sql of propias) expect(sql).toMatch(/LIMIT (1\)?|\$\d::int\)|\?::int\))/);
  });

  test("cada lectura nombra al cliente como un valor que se calcula una vez", async () => {
    const b = base({ filas: [fila("canjeando", { venceEn: en(1) })], tomado: { id: uuid(9) } });
    await b.web.guardarIntento(intento(1));
    await b.web.estadoDe(uuid(2));
    await b.web.ultima();
    const lecturas = b.leido.flatMap((sql) => sql.split("FROM x_autorizacion").slice(1));
    expect(lecturas.length).toBeGreaterThan(5);
    for (const resto of lecturas) expect(resto).toMatch(/^ WHERE cliente_id = \(SELECT vs010_cliente_actual\(\)\)/);
  });

  test("cada rama de lo que se muestra trae una fila", async () => {
    const b = base();
    await b.web.ultima();
    const ramas = b.leido.find((sql) => sql.includes("UNION ALL"))!.split("UNION ALL");
    expect(ramas).toHaveLength(3);
    for (const rama of ramas.slice(0, 2)) expect(rama.trimEnd()).toMatch(/LIMIT 1\)$/);
    expect(ramas[2]).toMatch(/LIMIT 1\)\s*\) AS f /);
  });

  test("el tope por hora cuenta solo hasta él", async () => {
    const b = base();
    await b.web.guardarIntento(intento(1));
    expect(b.leido.find((sql) => sql.includes("AS recientes"))).toContain("LIMIT ?::int) AS recientes");
  });

  test("con la sesión cambiada, el canje no se escribe", async () => {
    const b = base({ filas: [fila("canjeando", { venceEn: en(1) })], sesionViva: false });
    expect(await b.web.guardarCanje(uuid(2), permiso("p"))).toBe(false);
    expect(b.sentencias("UPDATE")).toEqual([]);
  });
});

describe("el agente", () => {
  test("toma la renovación, la guarda y anota cómo terminó", async () => {
    const vigente = base({ filas: [fila("vigente")] });
    expect(await vigente.agente.vigente()).toMatchObject({ id: uuid(2), version: 1 });
    expect(await vigente.agente.tomarRenovacion(TURNO, uuid(2), 1)).toMatchObject({ id: uuid(2) });
    const tomada = base({ filas: [fila("vigente", { turnoId: TURNO, turnoVenceEn: en(1), renovacionEnvios: 2 })] });
    expect(await tomada.agente.guardarRenovacion(TURNO, permiso("n"))).toEqual({ estado: "vigente", pudoSobrar: true });
    expect(await tomada.agente.terminarRenovacion(TURNO, { clase: "incierta" })).toMatchObject({ id: uuid(2) });
    const primera = base({ filas: [fila("vigente", { turnoId: TURNO, turnoVenceEn: en(1), renovacionEnvios: 1 })] });
    expect(await primera.agente.terminarRenovacion(TURNO, { clase: "cerrar", motivo: "caducada", revisarEnX: false }))
      .toEqual({ id: uuid(2), motivo: "caducada" });
    expect(await tomada.agente.terminarRenovacion(TURNO, { clase: "no_salio" })).toBeUndefined();
  });

  test.each<[string, Fila, string]>([
    ["lo vencido", fila("identificando", { venceEn: en(-1) }), "sin_respuesta"],
    ["lo agotado", fila("identificando", { venceEn: en(1), intentos: 3 }), "no_se_supo_la_cuenta"],
    ["lo muerto", fila("vigente", { renovacionRechazos: 8, accesoVenceEn: en(-25 * HORA) }), "renovacion_incierta"],
  ])("aparta %s y dice qué cortó", async (_, abierta, motivo) => {
    expect((await base({ filas: [abierta] }).agente.apartarVencidas()).map((c) => c.motivo)).toEqual([motivo]);
  });

  test("identifica: toma, guarda la cuenta o la rechaza, y suelta el turno", async () => {
    const filas = [fila("identificando", { venceEn: en(HORA), turnoId: TURNO, turnoVenceEn: en(-1) })];
    const b = base({ filas });
    expect(await b.agente.tomarIdentificacion(TURNO)).toMatchObject({ estado: "identificando" });
    expect(await b.agente.guardarCuenta(TURNO, CUENTA)).toBe("por_confirmar");
    expect(await base({ filas, fija: "5" }).agente.guardarCuenta(TURNO, CUENTA)).toBe("cuenta_distinta");
    await b.agente.terminarIdentificacion(TURNO, "reintentar");
    await b.agente.terminarIdentificacion(TURNO, "sin_saldo");
    await expect(b.agente.guardarCuenta(TURNO, { ...CUENTA, id: "x" })).rejects.toThrow(/id de la cuenta/);
  });

  test("retira: toma, cierra, y abandona solo si algo salió", async () => {
    const pedida = (cambios: Fila) => base({
      filas: [fila("por_retirar", { motivo: "pedido", turnoId: TURNO, retiroPedidoEn: en(-8 * 24 * HORA), ...cambios })],
    });
    expect(await pedida({}).agente.tomarRetiro(TURNO)).toMatchObject({ estado: "por_retirar" });
    expect(await pedida({}).agente.terminarRetiro(TURNO, RETIRO.hecho(en(0)))).toBeUndefined();
    expect(await pedida({}).agente.terminarRetiro(TURNO, RETIRO.no_confirmado())).toEqual({ id: uuid(2), motivo: "pedido" });
    expect(await pedida({}).agente.terminarRetiro(TURNO, RETIRO.no_enviado())).toBeUndefined();
  });
});

describe("la baja", () => {
  test("lo que ya estaba por retirar se corta de una vez; la abierta, aparte", async () => {
    const pendiente = fila("por_retirar", { id: uuid(3), motivo: "pedido" });
    const b = base({ filas: [pendiente, fila("vigente")] });
    expect(await b.baja.cortar()).toEqual([uuid(3), uuid(2)]);
    expect(b.sentencias("UPDATE x_autorizacion SET proximo_en = NULL")).toHaveLength(1);
    expect(b.sentencias("UPDATE x_autorizacion SET estado")).toHaveLength(1);
    expect(await base().baja.cortar()).toEqual([]);
    expect(await b.baja.estado([uuid(2)])).toEqual({ porRetirar: 1, ocupadas: 1, revisarEnX: true });
  });

  test("un canje a medias se cierra con la duda", async () => {
    const b = base({ filas: [fila("canjeando")] });
    expect(await b.baja.cortar()).toEqual([uuid(2)]);
    expect(b.sentencias("revisar_en_x = $")[0]!.valores).toContain("cerrada");
  });
});

describe("el cliente del bloqueo", () => {
  test.each([["otro cliente", uuid(999)], ["ningún cliente", null]])(
    "con %s fijado en la transacción, lanza sin bloquear ni escribir",
    async (_, fijado) => {
      const b = base({ fijado, filas: [fila("por_retirar", { motivo: "pedido" })] });
      await expect(b.agente.tomarRetiro(TURNO)).rejects.toThrow(/cliente/);
      await expect(b.agente.apartarVencidas()).rejects.toThrow(/cliente/);
      await expect(b.web.guardarIntento(intento(1))).rejects.toThrow(/cliente/);
      expect(b.escrito).toEqual([]);
    },
  );

  test("con el cliente ya inactivo no lanza: la renovación dice «turno_perdido» y se retira lo nuevo", async () => {
    await expect(base().agente.guardarRenovacion(TURNO, permiso("n"))).resolves.toEqual({ estado: "turno_perdido" });
  });

  test("el corte de la baja no lo exige: lo hace el migrador, sin cliente fijado", async () => {
    await expect(base({ fijado: null }).baja.cortar()).resolves.toEqual([]);
  });
});

describe("una fila que no se puede leer", () => {
  test("nunca lanza: sale como un permiso que no abre", () => {
    const rota = {
      ...fila("por_retirar"), permisoSobre: null, llaveVersion: null, accesoVenceEn: null, accesoEmitidoEn: null,
      permisos: null,
    };
    expect(conPermiso(rota as never)).toMatchObject({
      permisoSobre: {}, llaveVersion: 0, accesoVenceEn: new Date(0), accesoEmitidoEn: new Date(0), permisos: [],
    });
  });

  test.each([
    ['{"v":1}', { v: 1 }],
    ["esto no es JSON", null],
    [null, null],
  ])("el sobre guardado %s se lee sin lanzar", async (guardado, esperado) => {
    const tx = { $queryRawUnsafe: async () => [{ ...fila("vigente"), permisoSobre: guardado }] } as unknown as Transaccion;
    expect((await filaAbierta(tx, CLIENTE))!.permisoSobre).toEqual(esperado);
  });
});

test("la abierta se busca sin ordenar: hay una como mucho y así la da el índice parcial", async () => {
  const sql: string[] = [];
  const tx = { $queryRawUnsafe: async (s: string) => (sql.push(s), []) } as unknown as Transaccion;
  await filaAbierta(tx, CLIENTE);
  expect(sql[0]).not.toContain("ORDER BY");
  expect(sql[0]).toContain("LIMIT 1");
});
