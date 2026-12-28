// docker/migrador/privilegios.sql: inv_app solo lee, más las escrituras exactas del login y del TOTP
// (contratos de esos frentes), por COLUMNA: UPDATE de "claveHash", "sesionVersion" y "bloqueadoHasta" en
// usuario, UPDATE de "usadoEn" en token_acceso, INSERT en intento_ingreso y, del TOTP, UPDATE de
// "totpSecreto", "totpActivadoEn", "totpUltimoPaso" y "presesionHash" en usuario, más INSERT y UPDATE de
// "usadoEn" y "anuladoEn" en codigo_recuperacion. Y, del área de edición del plan (fase B, PR-B), INSERT y nada más en las
// cuatro tablas del plan y del diario (plan_version, regla_plan, decision, enlace_decision_orden), que son de solo
// inserción por sus disparadores, sin sus instantes (los pone la base). Nunca DELETE, TRUNCATE, REFERENCES, TRIGGER ni DDL.
// inv_dueno es el dueño (crear-acceso-inicial.ts y --reiniciar-totp, en el migrador).
//
// Sin condiciones: si faltan las tablas o las columnas del login (20261121050319_login) o del TOTP
// (20261121060000_totp), el GRANT falla y el despliegue se detiene (falla cerrada).
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leer008, ruta008 } from "./falsos";
import { PERMISOS_APP_ALERTAS } from "./permisos-alertas";
import { PERMISOS_APP_DECRETOS } from "./permisos-decretos";
import { PERMISOS_APP_ESPERADOS } from "./permisos-esperados";
import { PERMISOS_APP_UMBRALES_SENALES, ROLES_SIN_UMBRALES_SENALES } from "./permisos-umbrales-senales";
import { PERMISOS_APP_SIMULACIONES, ROLES_SIN_SIMULACIONES, SIMULACION_GUARDADA_COLUMNAS, SIMULACION_GUARDADA_INSERT } from "./permisos-simulaciones";
import { CORRECCION_PRECIO_INTRADIA_COLUMNAS, DIVIDENDO_YAHOO_COLUMNAS, filasPermisos, PERMISOS_PRECIOS, PRECIO_CIERRE_COLUMNAS, PRECIO_INTRADIA_COLUMNAS, PRECIO_NEGOCIO_COLUMNAS, type Permiso } from "./permisos-precios";

const sql = leer008("docker/migrador/privilegios.sql").replace(/--.*$/gm, "");
const grants = [...sql.matchAll(/GRANT\s+([A-Z]+(?:\s*\([^)]*\))?(?:\s*,\s*[A-Z]+(?:\s*\([^)]*\))?)*)\s+ON\s+(?:(?:TABLE|SEQUENCE)\s+public\.([a-z_]+)|ALL\s+(TABLES|SEQUENCES)\s+IN\s+SCHEMA\s+public)\s+TO\s+inv_app/g)].map(
  (m) => `${m[1]!.replace(/\s+/g, " ").trim()} ${m[2] ?? `ALL ${m[3]}`}`,
);

describe("privilegios de inv_app", () => {
  it("lectura en cada tabla, uso de secuencias, las escrituras del login y del TOTP por columna, y el INSERT del plan", () => {
    expect(grants.sort()).toEqual(
      [
        "SELECT ALL TABLES",
        "USAGE ALL SEQUENCES",
        'UPDATE ("claveHash", "sesionVersion", "bloqueadoHasta") usuario',
        'UPDATE ("usadoEn") token_acceso',
        "INSERT intento_ingreso",
        "INSERT codigo_recuperacion",
        'UPDATE ("usadoEn", "anuladoEn") codigo_recuperacion',
        'UPDATE ("totpSecreto", "totpActivadoEn", "totpUltimoPaso", "presesionHash") usuario',
        ...Object.entries(INSERT_DEL_PLAN).map(([t, cs]) => `INSERT (${cs.map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c)).join(", ")}) ${t}`),
        // E8: la configuración de la IA, por columna y sin "creadaEn" (bloque «config_ia» de abajo).
        'INSERT (id, version, modo, "ollamaHost", "ollamaPuerto", "temperaturaLocal", tareas, "modeloNube", "topeMensualUsd", "horaResumen", "limiteSegundos", "analisisDemanda", "esfuerzoNube", motivo, "autorId") config_ia',
        // O5: la tarifa de comisión, por columna y sin "creadaEn" (bloque «tarifa_comision» de abajo).
        'INSERT (id, version, comisionista, lado, porcentaje, "minimoPorOrden", "fijoPorOrden", "ivaPct", "otrosCargos", "vigenteDesde", motivo, "autorId") tarifa_comision',
        // Alertas: los umbrales (sin "creadaEn") y la marca de vista (sin "vistaEn"); ver privilegios-alertas.test.ts.
        ...PERMISOS_APP_ALERTAS.map((p) => `INSERT (${p.columnas.map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c)).join(", ")}) ${p.tabla}`),
        // D1: los decretos del formulario, por columna y sin instantes; ver privilegios-decretos.test.ts.
        ...PERMISOS_APP_DECRETOS.map((p) => `${p.privilegio} (${p.columnas.map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c)).join(", ")}) ${p.tabla}`),
        // D-038: las simulaciones guardadas, por columna y sin "numero" ni "creadaEn"; ver el bloque «simulacion_guardada» de abajo.
        ...PERMISOS_APP_SIMULACIONES.map((p) => `${p.privilegio} (${p.columnas.map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c)).join(", ")}) ${p.tabla}`),
        // D-039 F1: los umbrales de las señales, por columna y sin "creadaEn"; ver el bloque «umbral_senal_version» de abajo.
        ...PERMISOS_APP_UMBRALES_SENALES.map((p) => `${p.privilegio} (${p.columnas.map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c)).join(", ")}) ${p.tabla}`),
        // INV-SPEC-18: los movimientos esperados, por columna y sin "calculadoEn", "reemplazadoEn" ni "movimientoRealId", y el UPDATE de "reemplazadoEn"; ver permisos-esperados.ts.
        ...PERMISOS_APP_ESPERADOS.map((p) => `${p.privilegio} (${p.columnas.map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c)).join(", ")}) ${p.tabla}`),
      ].sort(),
    );
  });

  it("las escrituras del login y del TOTP van sin condición (falla cerrada si faltan tablas o columnas)", () => {
    expect(sql).not.toMatch(/to_regclass/);
  });

  it("las columnas existen en la migración del login", () => {
    const login = leer008("prisma/migrations/20261121050319_login/migration.sql");
    for (const columna of ['"claveHash"', '"sesionVersion"', '"bloqueadoHasta"', '"usadoEn"']) expect(login).toContain(columna);
  });

  it("nunca DELETE, TRUNCATE, REFERENCES, TRIGGER, ALL ni DDL, y nunca UPDATE de tabla completa (salvo el DELETE de inv_precios sobre precio_intradia, precio_negocio y correccion_precio_intradia: la retención)", () => {
    const sinGeneral = sql.replace("GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_app;", "").replace("GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO inv_app;", "");
    expect(sinGeneral).not.toBe(sql);
    const sinRetencion = sinGeneral.replace("GRANT DELETE ON TABLE public.precio_intradia TO inv_precios;", "").replace("GRANT DELETE ON TABLE public.precio_negocio TO inv_precios;", "").replace("GRANT DELETE ON TABLE public.correccion_precio_intradia TO inv_precios;", "");
    expect(sql).toContain("GRANT DELETE ON TABLE public.precio_negocio TO inv_precios;");
    expect(sql).toContain("GRANT DELETE ON TABLE public.correccion_precio_intradia TO inv_precios;");
    expect(sinRetencion).not.toBe(sql);
    expect(sinRetencion).not.toMatch(/GRANT[^;]*(DELETE|TRUNCATE|REFERENCES|TRIGGER|ALL|CREATE)/);
    expect(sql).not.toMatch(/GRANT\s+UPDATE\s+ON/);
  });

  it("cada migración que citan sus comentarios existe con ese nombre (antes citaba un login que no existía)", () => {
    const existentes = new Set(readdirSync(ruta008("prisma/migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
    const citadas = [...leer008("docker/migrador/privilegios.sql").matchAll(/\b\d{14}_[a-z0-9_]+/g)].map((m) => m[0]);
    expect(citadas.length).toBeGreaterThan(0);
    for (const citada of citadas) expect(existentes.has(citada), citada).toBe(true);
  });

  it("parte de cero en cada corrida y deja _prisma_migrations sin acceso", () => {
    const revokeTablas = sql.indexOf("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_app;");
    const selectTablas = sql.indexOf("GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_app;");
    const sinMigraciones = sql.indexOf("REVOKE SELECT ON TABLE public._prisma_migrations FROM inv_app;");
    const revokeSecuencias = sql.indexOf("REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM inv_app;");
    const usoSecuencias = sql.indexOf("GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO inv_app;");
    expect(revokeTablas).toBeGreaterThanOrEqual(0);
    expect([selectTablas, sinMigraciones, revokeSecuencias, usoSecuencias].every((p, i, a) => p > (a[i - 1] ?? revokeTablas))).toBe(true);
    expect(sql).not.toMatch(/GRANT[^;]*_prisma_migrations/);
  });
});

// Área de edición del plan (fase B, PR-B): el dueño crea versiones y registra decisiones desde la web, que corre como
// inv_app. Solo INSERT, solo en las cuatro tablas del plan y del diario, y POR COLUMNA con todas las columnas de cada
// una (una columna nueva no le llega hasta que se agregue: falla cerrada) MENOS los instantes (`creadaEn`,
// `registradaEn`, `creadoEn`): los pone la base (migración *_instantes_base: DEFAULT clock_timestamp() y un disparador
// para todo rol que no sea el dueño), y Prisma ya no los manda (`dbgenerated` en el esquema). Así inv_app no puede
// antedatar una decisión: nombrar un instante da 42501 (lo prueban tests/integracion/plan-edicion.test.ts con los
// privilegios de este archivo y roles-base.test.ts con inv_app real). Nada se edita ni se borra: los disparadores de
// solo inserción de la migración del plan siguen mandando, y sin UPDATE ni DELETE inv_app ni los intenta.
const TABLAS_DEL_PLAN = ["decision", "enlace_decision_orden", "plan_version", "regla_plan"];
/** Los instantes que pone la base: nunca en un INSERT de inv_app. */
const INSTANTES = ["creadaEn", "registradaEn", "creadoEn"];

/** Columnas escalares de una tabla según prisma/schema.prisma (los campos de relación son de otro modelo). */
function columnasDe(tabla: string): string[] {
  const esquema = leer008("prisma/schema.prisma").replace(/\/\/.*$/gm, "");
  const modelos = new Map([...esquema.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)].map((m) => [m[1]!, m[2]!]));
  const cuerpo = [...modelos.values()].find((c) => new RegExp(`@@map\\("${tabla}"\\)`).test(c)) ?? "";
  return cuerpo
    .split("\n")
    .map((l) => /^\s+(\w+)\s+(\w+)(\[\])?/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null && !modelos.has(m[2]!) && !m[3])
    .map((m) => m[1]!);
}

/** Las columnas de cada INSERT del plan que privilegios.sql le da a inv_app. */
const INSERT_DEL_PLAN: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  [...sql.matchAll(/GRANT\s+INSERT\s*\(([^)]*)\)\s+ON\s+TABLE\s+public\.([a-z_]+)\s+TO\s+inv_app\s*;/g)]
    .filter((m) => TABLAS_DEL_PLAN.includes(m[2]!))
    .map((m) => [m[2]!, m[1]!.split(",").map((c) => c.trim().replace(/^"|"$/g, ""))]),
);

describe("privilegios del plan y del diario (área de edición)", () => {
  it("INSERT por columna en las cuatro, y ningún otro privilegio sobre ellas (ni INSERT de tabla completa)", () => {
    expect(Object.keys(INSERT_DEL_PLAN).sort()).toEqual(TABLAS_DEL_PLAN);
    for (const t of TABLAS_DEL_PLAN) {
      expect(sql, t).not.toMatch(new RegExp(`GRANT\\s+(?!INSERT\\s*\\()[^;]*\\bpublic\\.${t}\\b[^;]*TO\\s+inv_app`));
      expect(sql, t).not.toMatch(new RegExp(`GRANT\\s+INSERT\\s+ON\\s+TABLE\\s+public\\.${t}\\b`));
    }
  });

  it("cada INSERT trae exactamente las columnas de su tabla según el esquema, menos los instantes (los pone la base)", () => {
    for (const t of TABLAS_DEL_PLAN) {
      const delEsquema = columnasDe(t);
      expect(delEsquema.length, t).toBeGreaterThan(5);
      const esperadas = delEsquema.filter((c) => !INSTANTES.includes(c));
      expect([...INSERT_DEL_PLAN[t]!].sort(), t).toEqual([...esperadas].sort());
    }
    // Control positivo: cada instante es de verdad una columna de alguna de las cuatro tablas.
    for (const instante of INSTANTES) expect(TABLAS_DEL_PLAN.some((t) => columnasDe(t).includes(instante)), instante).toBe(true);
  });

  it("ningún GRANT a inv_app en las tablas del plan nombra un instante (ni de INSERT ni de nada)", () => {
    const delPlan = [...sql.matchAll(/GRANT[^;]*\bON\s+TABLE\s+public\.([a-z_]+)\s+TO\s+inv_app\b/g)].filter((m) => TABLAS_DEL_PLAN.includes(m[1]!));
    expect(delPlan.length).toBe(TABLAS_DEL_PLAN.length);
    for (const m of delPlan) for (const instante of INSTANTES) expect(m[0], instante).not.toContain(`"${instante}"`);
  });

  it("ningún otro INSERT de inv_app fuera del login, del TOTP, del plan, de la configuración, de las alertas, de los umbrales de las señales y de los decretos", () => {
    const inserts = grants.filter((g) => g.startsWith("INSERT ")).map((g) => g.split(" ").at(-1)!).sort();
    expect(inserts).toEqual(["alerta_vista", "carga_archivo", "codigo_recuperacion", "config_ia", "dividendo_decretado", "fila_de_carga", "fila_fuente", "intento_ingreso", "movimiento_esperado", "simulacion_guardada", "tarifa_comision", "umbral_senal_version", "umbral_version", ...TABLAS_DEL_PLAN].sort());
  });

  it("las cuatro tablas son de solo inserción en su migración (el disparador manda aunque alguien diera UPDATE)", () => {
    const plan = leer008("prisma/migrations/20261121024044_plan_decisiones/migration.sql");
    for (const t of TABLAS_DEL_PLAN) {
      expect(plan, t).toMatch(new RegExp(`CREATE TRIGGER "${t}_solo_insercion"\\s+BEFORE UPDATE OR DELETE ON "${t}"`));
    }
  });

  it("los INSERT del plan van después del REVOKE ALL de cada corrida (parten de cero)", () => {
    const revoke = sql.indexOf("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_app;");
    expect(revoke).toBeGreaterThan(-1);
    for (const t of TABLAS_DEL_PLAN) expect(sql.search(new RegExp(`GRANT INSERT \\([^)]*\\) ON TABLE public\\.${t} TO inv_app;`)), t).toBeGreaterThan(revoke);
  });
});

describe("privilegios del TOTP: activos desde su migración", () => {
  it("las columnas y la tabla existen en la migración del TOTP", () => {
    const totp = leer008("prisma/migrations/20261121060000_totp/migration.sql");
    expect(totp).toContain('CREATE TABLE "codigo_recuperacion"');
    for (const columna of ['"totpSecreto"', '"totpActivadoEn"', '"totpUltimoPaso"', '"presesionHash"', '"usadoEn"', '"anuladoEn"']) expect(totp).toContain(columna);
  });

  it("no hay ningún GRANT comentado: lo preparado quedó activo", () => {
    const crudo = leer008("docker/migrador/privilegios.sql");
    expect(crudo).not.toMatch(/^\s*--\s*GRANT/m);
  });

  it("los códigos de recuperación no se borran: ni DELETE ni UPDATE de su hash", () => {
    expect(sql).not.toMatch(/GRANT[^;]*DELETE[^;]*codigo_recuperacion/);
    expect(sql).not.toMatch(/GRANT UPDATE \([^)]*"codigoHash"/);
  });
});

// inv_precios (servicio de precios, PR 3): los permisos de la lista única (permisos-precios.ts), todos por columna,
// solo si el rol existe (el despliegue de hoy no depende de él) y partiendo de cero en cada corrida.
describe("privilegios de inv_precios", () => {
  const esquema = leer008("prisma/schema.prisma").replace(/\/\/.*$/gm, "");
  const modelos = new Map([...esquema.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)].map((m) => [m[1]!, m[2]!]));
  const mapa = new Map([...modelos].map(([nombre, cuerpo]) => [/@@map\("([a-z_]+)"\)/.exec(cuerpo)?.[1] ?? nombre, nombre]));
  /** Columnas escalares de la tabla (los campos de relación son de otro modelo; ninguno de estos lleva @map de campo). */
  const columnas = (tabla: string): string[] => {
    const cuerpo = modelos.get(mapa.get(tabla) ?? "") ?? "";
    expect(cuerpo, tabla).not.toBe("");
    return cuerpo
      .split("\n")
      .map((l) => /^\s+(\w+)\s+(\w+)(\[\])?/.exec(l))
      .filter((m): m is RegExpExecArray => m !== null && !modelos.has(m[2]!) && !m[3])
      .map((m) => m[1]!);
  };

  const aPrecios: Permiso[] = [...sql.matchAll(/GRANT\s+([A-Z]+)\s*(?:\(([^)]*)\))?\s+ON\s+TABLE\s+public\.([a-z_]+)\s+TO\s+inv_precios\s*;/g)].map((m) => ({
    tabla: m[3]!,
    privilegio: m[1]! as Permiso["privilegio"],
    columnas: m[2] ? m[2].split(",").map((c) => c.trim().replace(/^"|"$/g, "")) : [],
  }));
  // De tabla completa, las únicas excepciones son el DELETE de precio_intradia, el de precio_negocio y el de correccion_precio_intradia (no existe por columna): los frena su disparador.
  const sinColumnas = [...sql.matchAll(/GRANT\s+([A-Z]+\s+ON\s+TABLE\s+public\.[a-z_]+)\s+TO\s+inv_precios/g)].map((m) => m[1]!.replace(/\s+/g, " "));

  it("exactamente los permisos de la lista única, todos por columna salvo el DELETE de precio_intradia, el de precio_negocio y el de correccion_precio_intradia", () => {
    expect(filasPermisos(aPrecios)).toEqual(filasPermisos(PERMISOS_PRECIOS));
    expect(sinColumnas).toEqual(["DELETE ON TABLE public.precio_intradia", "DELETE ON TABLE public.precio_negocio", "DELETE ON TABLE public.correccion_precio_intradia"]);
  });

  it("todo GRANT a inv_precios tiene la forma de la lista (nada se escapa del análisis)", () => {
    expect([...sql.matchAll(/GRANT[^;]*\bTO\s+inv_precios\b/g)]).toHaveLength(aPrecios.length);
    expect(sql).not.toMatch(/EXECUTE\s+format\s*\(\s*'GRANT[^']*inv_precios/);
  });

  it("solo esas 15 tablas; INSERT y UPDATE solo en precio_cierre, valor_unidad_fondo, valor_serie_oficial y (INSERT) precio_intradia, precio_negocio, correccion_precio_intradia y dividendo_yahoo; DELETE solo en esas tres; UPDATE solo de \"reemplazadoEn\"", () => {
    expect([...new Set(PERMISOS_PRECIOS.map((p) => p.tabla))].sort()).toEqual(
      ["calendario_bvc", "certificacion", "certificacion_posicion", "correccion_precio_intradia", "dividendo_yahoo", "instrumento", "lote", "plan_version", "precio_cierre", "precio_intradia", "precio_negocio", "regla_plan", "simbolo_precio", "valor_serie_oficial", "valor_unidad_fondo"],
    );
    for (const p of PERMISOS_PRECIOS.filter((x) => x.privilegio !== "SELECT")) expect(["precio_cierre", "valor_unidad_fondo", "valor_serie_oficial", "precio_intradia", "precio_negocio", "correccion_precio_intradia", "dividendo_yahoo"], p.tabla).toContain(p.tabla);
    expect(PERMISOS_PRECIOS.filter((x) => x.privilegio === "DELETE").map((p) => p.tabla)).toEqual(["precio_intradia", "precio_negocio", "correccion_precio_intradia"]);
    expect(PERMISOS_PRECIOS.filter((x) => x.privilegio === "UPDATE").map((p) => p.tabla).sort()).toEqual(["precio_cierre", "valor_serie_oficial", "valor_unidad_fondo"]);
    for (const p of PERMISOS_PRECIOS.filter((x) => x.privilegio === "UPDATE")) expect(p.columnas).toEqual(["reemplazadoEn"]);
  });

  it("lo que inserta nace vigente: el INSERT no incluye \"reemplazadoEn\"", () => {
    for (const p of PERMISOS_PRECIOS.filter((x) => x.privilegio === "INSERT")) expect(p.columnas, p.tabla).not.toContain("reemplazadoEn");
  });

  it("nada de cantidades, costos, montos, filas crudas, correos ni nombres; de lote, solo \"instrumentoId\"", () => {
    const prohibidas = /^(cantidad.*|costo.*|comision|valorMercado|saldo.*|encargo|crudo|unidades|nombre|nitFondo|email|claveHash|totpSecreto|notaCosto)$/;
    for (const p of PERMISOS_PRECIOS) for (const c of p.columnas) expect(c, `${p.tabla}.${c}`).not.toMatch(prohibidas);
    expect(PERMISOS_PRECIOS.filter((p) => p.tabla === "lote")).toEqual([{ tabla: "lote", privilegio: "SELECT", columnas: ["instrumentoId"] }]);
  });

  it("cada columna existe en su modelo; el SELECT de precio_cierre es la tabla entera (create() hace RETURNING de todas)", () => {
    for (const p of PERMISOS_PRECIOS) for (const c of p.columnas) expect(columnas(p.tabla), `${p.tabla}.${c}`).toContain(c);
    expect([...PRECIO_CIERRE_COLUMNAS].sort()).toEqual(columnas("precio_cierre").sort());
    expect([...PRECIO_INTRADIA_COLUMNAS].sort()).toEqual(columnas("precio_intradia").sort());
    expect([...PRECIO_NEGOCIO_COLUMNAS].sort()).toEqual(columnas("precio_negocio").sort());
    expect([...CORRECCION_PRECIO_INTRADIA_COLUMNAS].sort()).toEqual(columnas("correccion_precio_intradia").sort());
    expect([...DIVIDENDO_YAHOO_COLUMNAS].sort()).toEqual(columnas("dividendo_yahoo").sort());
  });

  it("si el rol no existe no se hace nada y el despliegue sigue: va en la plantilla IF EXISTS, sin ELSE, sin RAISE y sin SQL dinámico (B, VB del Líder 09-12)", () => {
    expect(sql).toMatch(/IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'inv_precios'\) THEN/);
    expect(sql).not.toMatch(/\bRAISE\b|\bELSE\b|\bEXECUTE\b|\bDECLARE\b|\bFOR\b/);
  });

  it("parte de cero en cada corrida: REVOKE ALL de cada tabla y secuencia, dentro de la guarda y antes de dar nada", () => {
    const guarda = sql.indexOf("IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_precios') THEN");
    const tablas = sql.indexOf("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_precios;");
    const secuencias = sql.indexOf("REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM inv_precios;");
    const primerGrant = sql.search(/GRANT[^;]*TO\s+inv_precios/);
    expect(guarda).toBeGreaterThanOrEqual(0);
    expect(tablas).toBeGreaterThan(guarda);
    expect(secuencias).toBeGreaterThan(guarda);
    expect(primerGrant).toBeGreaterThan(Math.max(tablas, secuencias));
  });

  // El disparador precio_cierre_insercion es SECURITY INVOKER: lee la certificación con los privilegios de quien
  // inserta. Si se le quitaran a inv_precios, cada cierre fallaría (falla cerrada), pero el servicio dejaría de guardar.
  it("le da las columnas que lee el disparador de integridad (precio de valoración del día de corte)", () => {
    const migracion = readdirSync(ruta008("prisma/migrations")).find((c) => c.endsWith("_precios_integridad"));
    expect(migracion).toBeDefined();
    const disparador = leer008(`prisma/migrations/${migracion}/migration.sql`);
    expect(disparador).toContain('SELECT p."precioValoracion" INTO ref');
    expect(disparador).toContain('FROM public."certificacion_posicion" p JOIN public."certificacion" c ON c."id" = p."certificacionId"');
    expect(disparador).toContain('WHERE p."instrumentoId" = NEW."instrumentoId" AND c."fechaCorte" = NEW."fecha";');
    const filas = filasPermisos(PERMISOS_PRECIOS);
    for (const f of ["certificacion.id", "certificacion.fechaCorte", "certificacion_posicion.certificacionId", "certificacion_posicion.instrumentoId", "certificacion_posicion.precioValoracion"]) {
      expect(filas).toContain(`${f} SELECT`);
    }
  });
});

// La TRM por el servicio (migración *_series_trm_precios): inv_precios lee, inserta y retira la serie oficial por columna. Sin DELETE ni TRUNCATE;
// "reemplazadoEn" solo se actualiza (la inserción nace vigente). inv_app y los demás roles no cambian.
describe("privilegios de inv_precios sobre valor_serie_oficial (la TRM del servicio)", () => {
  const deSerie = [...sql.matchAll(/GRANT\s+([A-Z]+)\s*(?:\(([^)]*)\))?\s+ON\s+TABLE\s+public\.valor_serie_oficial\s+TO\s+(\w+)\s*;/g)].map((m) => ({
    privilegio: m[1]!,
    columnas: m[2] ? m[2].split(",").map((c) => c.trim().replace(/^"|"$/g, "")) : [],
    rol: m[3]!,
  }));

  it("tres GRANT por columna a inv_precios: SELECT de las ocho, INSERT de siete (sin reemplazadoEn) y UPDATE solo de reemplazadoEn", () => {
    expect(deSerie.filter((g) => g.rol === "inv_precios")).toEqual([
      { rol: "inv_precios", privilegio: "SELECT", columnas: ["id", "serie", "desde", "hasta", "valor", "fuente", "traidoEn", "reemplazadoEn"] },
      { rol: "inv_precios", privilegio: "INSERT", columnas: ["id", "serie", "desde", "hasta", "valor", "fuente", "traidoEn"] },
      { rol: "inv_precios", privilegio: "UPDATE", columnas: ["reemplazadoEn"] },
    ]);
  });

  it("ningún otro rol escribe valor_serie_oficial (solo leen), y a inv_precios nunca DELETE, TRUNCATE ni de tabla completa", () => {
    expect(deSerie.filter((g) => g.rol !== "inv_precios" && g.privilegio !== "SELECT")).toEqual([]);
    expect(sql).not.toMatch(/GRANT[^;]*\b(DELETE|TRUNCATE|ALL)\b[^;]*public\.valor_serie_oficial[^;]*TO\s+inv_precios/);
    expect(sql).not.toMatch(/GRANT\s+(SELECT|INSERT|UPDATE)\s+ON\s+TABLE\s+public\.valor_serie_oficial\s+TO\s+inv_precios/);
  });

  it("las columnas existen en el esquema de Prisma", () => {
    const esquema = leer008("prisma/schema.prisma").replace(/\/\/.*$/gm, "");
    const cuerpo = /model ValorSerieOficial \{([\s\S]*?)\n\}/.exec(esquema)![1]!;
    for (const c of ["id", "serie", "desde", "hasta", "valor", "fuente", "traidoEn", "reemplazadoEn"]) expect(cuerpo, c).toMatch(new RegExp(`^\\s+${c}\\s`, "m"));
  });

  it("el comentario de cabecera dice el riesgo residual de la TRM (clave de inv_precios: TRM falsa dentro de la banda o retiro de TRM vigentes)", () => {
    const cabecera = leer008("docker/migrador/privilegios.sql").replace(/\s*--\s*/g, " ");
    expect(cabecera).toMatch(/valor_serie_oficial/);
    expect(cabecera).toMatch(/insertar una TRM falsa dentro de la banda/);
    expect(cabecera).toMatch(/retirar TRM vigentes y dejar días sin vigencia/);
    expect(cabecera).toMatch(/la base no puede cotejar con la SFC/);
  });
});

// Fase E (E8): la configuración de la IA. El dueño la escribe desde /edicion/ia, que corre como inv_app: solo INSERT,
// POR COLUMNA con todas las de config_ia MENOS "creadaEn" (la pone la base, como en el plan), y nada más. Es de solo
// inserción por su disparador: un cambio es una versión nueva.
describe("privilegios de la configuración de la IA (config_ia)", () => {
  const grantsConfig = [...sql.matchAll(/GRANT\s+([A-Z]+)\s*(?:\(([^)]*)\))?\s+ON\s+TABLE\s+public\.config_ia\s+TO\s+inv_app\s*;/g)];

  it("un solo GRANT a inv_app: INSERT por columna, con todas las columnas del esquema menos creadaEn", () => {
    expect(grantsConfig).toHaveLength(1);
    expect(grantsConfig[0]![1]).toBe("INSERT");
    const columnas = grantsConfig[0]![2]!.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const delEsquema = columnasDe("config_ia");
    expect(delEsquema).toContain("creadaEn");
    expect([...columnas].sort()).toEqual(delEsquema.filter((c) => c !== "creadaEn").sort());
    expect(sql).not.toMatch(/GRANT\s+(?!INSERT\s*\()[^;]*\bpublic\.config_ia\b[^;]*TO\s+inv_app/);
  });

  it("va después del REVOKE ALL de cada corrida", () => {
    const revoke = sql.indexOf("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_app;");
    expect(revoke).toBeGreaterThan(-1);
    expect(sql.search(/GRANT INSERT \([^)]*\) ON TABLE public\.config_ia TO inv_app;/)).toBeGreaterThan(revoke);
  });

  it("su migración la hace de solo inserción", () => {
    const sqls = migracionesTexto();
    expect(sqls).toMatch(/CREATE TRIGGER "config_ia_solo_insercion" BEFORE UPDATE OR DELETE ON "config_ia"/);
  });
});

// Fase E (O5): la tarifa de comisión. El dueño la carga desde /edicion/tarifas, que corre como inv_app: solo INSERT, POR
// COLUMNA con todas las de tarifa_comision MENOS "creadaEn" (la pone la base), y nada más. Ni inv_ia ni inv_precios.
describe("privilegios de la tarifa de comisión (tarifa_comision)", () => {
  const grantsTarifa = [...sql.matchAll(/GRANT\s+([A-Z]+)\s*(?:\(([^)]*)\))?\s+ON\s+TABLE\s+public\.tarifa_comision\s+TO\s+(\w+)\s*;/g)];

  it("un solo GRANT, a inv_app: INSERT por columna, con todas las columnas del esquema menos creadaEn", () => {
    expect(grantsTarifa).toHaveLength(1);
    expect(grantsTarifa[0]![1]).toBe("INSERT");
    expect(grantsTarifa[0]![3]).toBe("inv_app");
    const columnas = grantsTarifa[0]![2]!.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const delEsquema = columnasDe("tarifa_comision");
    expect(delEsquema).toContain("creadaEn");
    expect([...columnas].sort()).toEqual(delEsquema.filter((c) => c !== "creadaEn").sort());
    expect(sql).not.toMatch(/GRANT[^;]*\bpublic\.tarifa_comision\b[^;]*TO\s+inv_(ia|precios)/);
  });

  it("va después del REVOKE ALL de cada corrida", () => {
    const revoke = sql.indexOf("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_app;");
    expect(revoke).toBeGreaterThan(-1);
    expect(sql.search(/GRANT INSERT \([^)]*\) ON TABLE public\.tarifa_comision TO inv_app;/)).toBeGreaterThan(revoke);
  });

  it("su migración la hace de solo inserción", () => {
    expect(migracionesTexto()).toMatch(/CREATE TRIGGER "tarifa_comision_solo_insercion" BEFORE UPDATE OR DELETE ON "tarifa_comision"/);
  });
});

// Precios cada minuto: precio_intradia. El servicio (inv_precios) inserta, lee y depura; la app y la IA solo leen; nadie edita.
describe("privilegios de precio_intradia", () => {
  const grantsA = (rol: string) =>
    [...sql.matchAll(new RegExp(`GRANT\\s+([A-Z]+)\\s*(?:\\(([^)]*)\\))?\\s+ON\\s+TABLE\\s+public\\.precio_intradia\\s+TO\\s+${rol}\\s*;`, "g"))].map((m) => `${m[1]} ${m[2] ?? ""}`.trim());

  it("inv_precios: SELECT de todas las columnas, INSERT de todas menos traidoEn (la pone la base) y DELETE de tabla; nunca UPDATE", () => {
    const todas = PRECIO_INTRADIA_COLUMNAS.map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c));
    expect(grantsA("inv_precios").sort()).toEqual(
      [`SELECT ${todas.join(", ")}`, `INSERT ${todas.filter((c) => c !== '"traidoEn"').join(", ")}`, "DELETE"].sort(),
    );
  });

  it("inv_app no la nombra en ningún GRANT: solo lee, por el SELECT general; sin INSERT, UPDATE ni DELETE", () => {
    expect(sql).not.toMatch(/GRANT[^;]*\bpublic\.precio_intradia\b[^;]*\bTO\s+inv_app\b/);
  });

  it("inv_ia: solo SELECT, por columna", () => {
    expect(grantsA("inv_ia").map((g) => g.split(" ")[0])).toEqual(["SELECT"]);
  });

  it("su migración la protege: UPDATE nunca y DELETE solo de lo viejo (disparador precio_intradia_retiro)", () => {
    const migraciones = migracionesTexto();
    expect(migraciones).toMatch(/CREATE TRIGGER "precio_intradia_retiro" BEFORE UPDATE OR DELETE ON "precio_intradia"/);
    expect(migraciones).toMatch(/CREATE TRIGGER "precio_intradia_insercion" BEFORE INSERT ON "precio_intradia"/);
  });

  it("la única salida del disparador de retiro es el dueño con inv.reversion = 'on' (la marca sola no basta)", () => {
    const m = migracionesTexto();
    const cuerpo = /CREATE FUNCTION "inv_precio_intradia_retiro"\(\)[\s\S]*?\$\$;/.exec(m)?.[0] ?? "";
    expect(cuerpo).toMatch(/current_setting\('inv\.reversion', true\) = 'on'\s+AND pg_has_role\(/);
    expect(cuerpo).toMatch(/pg_has_role\(\(SELECT c\.relowner FROM pg_catalog\.pg_class c WHERE c\.oid = TG_RELID\), 'USAGE'\)/);
  });
});

// El último negocio de la meta de Yahoo: precio_negocio. Mismo reparto que precio_intradia, sin "conRetraso": el servicio
// (inv_precios) inserta, lee y depura; la app lee con el SELECT general; las alertas (inv_alertas) leen por columna; la IA, nada.
describe("privilegios de precio_negocio", () => {
  const grantsA = (rol: string) =>
    [...sql.matchAll(new RegExp(`GRANT\\s+([A-Z]+)\\s*(?:\\(([^)]*)\\))?\\s+ON\\s+TABLE\\s+public\\.precio_negocio\\s+TO\\s+${rol}\\s*;`, "g"))].map((m) => `${m[1]} ${m[2] ?? ""}`.trim());
  const q = (cs: readonly string[]) => cs.map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c));

  it("inv_precios: SELECT de todas las columnas, INSERT de todas menos traidoEn (la pone la base) y DELETE de tabla; nunca UPDATE", () => {
    expect(grantsA("inv_precios").sort()).toEqual(
      [`SELECT ${q(PRECIO_NEGOCIO_COLUMNAS).join(", ")}`, `INSERT ${q(PRECIO_NEGOCIO_COLUMNAS.filter((c) => c !== "traidoEn")).join(", ")}`, "DELETE"].sort(),
    );
  });

  it("inv_alertas: solo SELECT, por columna y sin la llave ni conRetraso", () => {
    expect(grantsA("inv_alertas")).toEqual([`SELECT ${q(["instrumentoId", "instante", "precio", "fuente", "traidoEn"]).join(", ")}`]);
  });

  it("inv_ia no la nombra (la IA no lee el último negocio) e inv_app solo la lee, por el SELECT general", () => {
    expect(grantsA("inv_ia")).toEqual([]);
    expect(sql).not.toMatch(/GRANT[^;]*\bpublic\.precio_negocio\b[^;]*\bTO\s+inv_app\b/);
  });

  it("su migración la protege: UPDATE nunca y DELETE solo de lo viejo; la inserción acota fuente, hora y día", () => {
    const m = migracionesTexto();
    expect(m).toMatch(/CREATE TRIGGER "precio_negocio_retiro" BEFORE UPDATE OR DELETE ON "precio_negocio"/);
    expect(m).toMatch(/CREATE TRIGGER "precio_negocio_insercion" BEFORE INSERT ON "precio_negocio"/);
    expect(m).toMatch(/CONSTRAINT "precio_negocio_precio_chk" CHECK|ADD CONSTRAINT "precio_negocio_precio_chk" CHECK/);
    expect(m).toMatch(/ADD CONSTRAINT "precio_negocio_fuente_chk" CHECK/);
    expect(m).toMatch(/ADD CONSTRAINT "precio_negocio_instrumentoId_fkey" FOREIGN KEY[^;]*ON DELETE RESTRICT/);
  });

  it("la migración nace con lock_timeout de 5 s, es posterior a la última de antes y trae sus dos funciones sin SECURITY DEFINER y con search_path fijo", () => {
    const dirs = readdirSync(ruta008("prisma/migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    const nueva = dirs.find((d) => d.endsWith("_precio_negocio"));
    expect(nueva).toBeDefined();
    expect(dirs.indexOf(nueva!)).toBeGreaterThan(dirs.indexOf("20261126120000_precio_intradia"));
    const texto = leer008(`prisma/migrations/${nueva!}/migration.sql`);
    expect(texto).toContain("SET LOCAL lock_timeout = '5s';");
    for (const f of ["inv_precio_negocio_insercion", "inv_precio_negocio_retiro"]) {
      const cuerpo = new RegExp(`CREATE FUNCTION "${f}"\\(\\) RETURNS trigger LANGUAGE plpgsql\\s+SET search_path = pg_catalog, public, pg_temp AS \\$\\$`).exec(texto);
      expect(cuerpo, f).not.toBeNull();
    }
    expect(texto.replace(/--.*$/gm, "")).not.toMatch(/SECURITY DEFINER/);
  });
});

// Las correcciones registradas del pedido final: correccion_precio_intradia. El servicio (inv_precios) lee, inserta (sin "observadaEn") y depura;
// la app lee con el SELECT general; las alertas (inv_alertas) leen tres columnas; la IA, nada.
describe("privilegios de correccion_precio_intradia", () => {
  const T = "correccion_precio_intradia";
  const grantsA = (rol: string) =>
    [...sql.matchAll(new RegExp(`GRANT\\s+([A-Z]+)\\s*(?:\\(([^)]*)\\))?\\s+ON\\s+TABLE\\s+public\\.${T}\\s+TO\\s+${rol}\\s*;`, "g"))].map((m) => `${m[1]} ${m[2] ?? ""}`.trim());
  const q = (cs: readonly string[]) => cs.map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c));

  it("inv_precios: SELECT de todas las columnas, INSERT de todas menos observadaEn (la pone la base) y DELETE de tabla; nunca UPDATE", () => {
    expect(grantsA("inv_precios").sort()).toEqual(
      [`SELECT ${q(CORRECCION_PRECIO_INTRADIA_COLUMNAS).join(", ")}`, `INSERT ${q(CORRECCION_PRECIO_INTRADIA_COLUMNAS.filter((c) => c !== "observadaEn")).join(", ")}`, "DELETE"].sort(),
    );
  });

  it("inv_alertas: solo SELECT de la barra, la secuencia y el precio", () => {
    expect(grantsA("inv_alertas")).toEqual([`SELECT ${q(["precioIntradiaId", "secuencia", "precio"]).join(", ")}`]);
  });

  it("inv_ia no la nombra e inv_app solo la lee, por el SELECT general", () => {
    expect(grantsA("inv_ia")).toEqual([]);
    expect(sql).not.toMatch(new RegExp(`GRANT[^;]*\\bpublic\\.${T}\\b[^;]*\\bTO\\s+inv_app\\b`));
  });

  it("su migración la protege: UPDATE nunca y DELETE solo de lo viejo; la inserción acota fuente, barra, secuencia y precio anterior", () => {
    const dirs = readdirSync(ruta008("prisma/migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    const nueva = dirs.find((d) => d.endsWith("_correccion_precio_intradia"));
    expect(nueva).toBeDefined();
    const m = leer008(`prisma/migrations/${nueva!}/migration.sql`);
    expect(m).toMatch(new RegExp(`CREATE TRIGGER "${T}_retiro" BEFORE UPDATE OR DELETE ON "${T}"`));
    expect(m).toMatch(new RegExp(`CREATE TRIGGER "${T}_insercion" BEFORE INSERT ON "${T}"`));
    for (const c of ["precio_chk", "secuencia_chk", "cambio_chk", "fuente_chk"]) expect(m, c).toMatch(new RegExp(`ADD CONSTRAINT "${T}_${c}" CHECK`));
    expect(m).toMatch(new RegExp(`ADD CONSTRAINT "${T}_precioIntradiaId_fkey" FOREIGN KEY[^;]*ON DELETE RESTRICT`));
    expect(m).toMatch(new RegExp(`CREATE UNIQUE INDEX "${T}_precioIntradiaId_secuencia_key"`));
  });

  it("la migración nace con lock_timeout de 5 s, es posterior a la de precio_negocio (20261127170000), y trae sus dos funciones sin SECURITY DEFINER y con search_path fijo", () => {
    const dirs = readdirSync(ruta008("prisma/migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    const nueva = dirs.find((d) => d.endsWith("_correccion_precio_intradia"));
    expect(nueva).toBeDefined();
    expect(dirs.indexOf(nueva!)).toBeGreaterThan(dirs.indexOf("20261127170000_precio_negocio"));
    // Después de ella van, en orden: las dos de D1 (decreto_registrado_por, decretos_integridad), las dos del frente R (M1 el valor del enum y M2 las CHECK de
    // config_ia, solo local), la de D2 (dividendo_yahoo) la de D1 (decretos_cadena) y las dos de la moneda USD (DIV-USD: el valor del enum y los CHECK de COP). R solo toca config_ia y el enum: no depende de D1 ni de D2.
    expect(dirs.slice(dirs.indexOf(nueva!) + 1).map((d) => d.replace(/^\d+_/, ""))).toEqual(["decreto_registrado_por", "decretos_integridad", "tipo_resumen_recomendacion", "config_ia_recomendacion", "dividendo_yahoo", "decretos_cadena", "moneda_usd", "moneda_usd_solo_decretos", "accion_plan_no_comprar_vender_tocar", "decision_sin_acciones_por_lado", "orden_puesta_en", "simulacion_guardada", "umbrales_senales", "umbrales_senales_banda_tolerancia", "series_trm_precios", "decretos_referencia_emisor", "movimientos_esperados", "comision_dividendo_tipos", "comision_dividendo_check"]);
    expect(nueva! > "20261127170000").toBe(true);
    const texto = leer008(`prisma/migrations/${nueva!}/migration.sql`);
    expect(texto).toContain("SET LOCAL lock_timeout = '5s';");
    for (const f of [`inv_${T}_insercion`, `inv_${T}_retiro`]) {
      const cuerpo = new RegExp(`CREATE FUNCTION "${f}"\\(\\) RETURNS trigger LANGUAGE plpgsql\\s+SET search_path = pg_catalog, public, pg_temp AS \\$\\$`).exec(texto);
      expect(cuerpo, f).not.toBeNull();
    }
    expect(texto.replace(/--.*$/gm, "")).not.toMatch(/SECURITY DEFINER/);
  });

  it("la inserción acota con la base lo que el cliente dice: fuente, barra de hoy o de ayer, instante copiado, secuencia y precio anterior; y serializa por barra", () => {
    const nueva = readdirSync(ruta008("prisma/migrations")).find((d) => d.endsWith("_correccion_precio_intradia"))!;
    const texto = leer008(`prisma/migrations/${nueva}/migration.sql`).replace(/--.*$/gm, "");
    const cuerpo = new RegExp(`CREATE FUNCTION "inv_${T}_insercion"\\(\\)[\\s\\S]*?\\$\\$;`).exec(texto)?.[0] ?? "";
    expect(cuerpo).toMatch(/pg_advisory_xact_lock\(pg_catalog\.hashtext\('correccion_precio_intradia'\), pg_catalog\.hashtext\(NEW\."precioIntradiaId"\)\)/);
    expect(cuerpo).toMatch(/p\."id" = NEW\."precioIntradiaId" AND p\."fuente" = 'yahoo'/);
    expect(texto).toMatch(/CHECK \("secuencia" BETWEEN 1 AND 10\)/);
    expect(cuerpo).toMatch(/NEW\."observadaEn" := clock_timestamp\(\)/);
    expect(cuerpo).toMatch(/'yahoo'/);
    expect(cuerpo).toMatch(/NEW\."secuencia"/);
    expect(cuerpo).toMatch(/NEW\."precioAnterior"/);
    expect(cuerpo).toMatch(/pg_has_role\(\(SELECT c\.relowner FROM pg_catalog\.pg_class c WHERE c\.oid = TG_RELID\), 'USAGE'\)/);
  });
});

// El historial de dividendos de Yahoo: dividendo_yahoo. Solo inserción y PERMANENTE (sin retención): el servicio (inv_precios) lee e inserta
// (sin "traidoEn"), sin DELETE ni UPDATE; la app lee con el SELECT general; la IA y las alertas no la nombran.
describe("privilegios de dividendo_yahoo", () => {
  const T = "dividendo_yahoo";
  const grantsA = (rol: string) =>
    [...sql.matchAll(new RegExp(`GRANT\\s+([A-Z]+)\\s*(?:\\(([^)]*)\\))?\\s+ON\\s+TABLE\\s+public\\.${T}\\s+TO\\s+${rol}\\s*;`, "g"))].map((m) => `${m[1]} ${m[2] ?? ""}`.trim());
  const q = (cs: readonly string[]) => cs.map((c) => (/[A-Z]/.test(c) ? `"${c}"` : c));
  const migracion = () => {
    const dirs = readdirSync(ruta008("prisma/migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    const nueva = dirs.find((d) => d.endsWith("_dividendo_yahoo"));
    expect(nueva).toBeDefined();
    return { dirs, nueva: nueva!, texto: leer008(`prisma/migrations/${nueva!}/migration.sql`) };
  };

  it("inv_precios: SELECT de todas las columnas e INSERT de todas menos traidoEn (la pone la base); nunca DELETE ni UPDATE", () => {
    expect(grantsA("inv_precios").sort()).toEqual([`SELECT ${q(DIVIDENDO_YAHOO_COLUMNAS).join(", ")}`, `INSERT ${q(DIVIDENDO_YAHOO_COLUMNAS.filter((c) => c !== "traidoEn")).join(", ")}`].sort());
    expect(sql).not.toMatch(new RegExp(`GRANT\\s+(DELETE|UPDATE|TRUNCATE)[^;]*\\bpublic\\.${T}\\b`));
  });

  it("inv_ia e inv_alertas no la nombran e inv_app solo la lee, por el SELECT general", () => {
    expect(grantsA("inv_ia")).toEqual([]);
    expect(grantsA("inv_alertas")).toEqual([]);
    expect(sql).not.toMatch(new RegExp(`GRANT[^;]*\\bpublic\\.${T}\\b[^;]*\\bTO\\s+inv_app\\b`));
  });

  it("su migración la protege: todo UPDATE y todo DELETE se rechaza; la inserción acota fuente, hora de traída, futuro y antigüedad", () => {
    const { texto } = migracion();
    const sinComentarios = texto.replace(/--.*$/gm, "");
    expect(sinComentarios).toMatch(new RegExp(`CREATE TRIGGER "${T}_retiro" BEFORE UPDATE OR DELETE ON "${T}"`));
    expect(sinComentarios).toMatch(new RegExp(`CREATE TRIGGER "${T}_insercion" BEFORE INSERT ON "${T}"`));
    expect(sinComentarios).toMatch(new RegExp(`ADD CONSTRAINT "${T}_valor_chk" CHECK \\("valor" > 0 AND "valor" <= 10000000\\)`));
    expect(sinComentarios).toMatch(new RegExp(`ADD CONSTRAINT "${T}_fuente_chk" CHECK`));
    expect(sinComentarios).toMatch(new RegExp(`ADD CONSTRAINT "${T}_instrumentoId_fkey" FOREIGN KEY[^;]*ON DELETE RESTRICT`));
    expect(sinComentarios).toMatch(new RegExp(`CREATE UNIQUE INDEX "${T}_instrumentoId_instante_valor_fuente_key" ON "${T}"\\("instrumentoId", "instante", "valor", "fuente"\\)`));
    const insercion = new RegExp(`CREATE FUNCTION "inv_${T}_insercion"\\(\\)[\\s\\S]*?\\$\\$;`).exec(sinComentarios)?.[0] ?? "";
    expect(insercion).toMatch(/NEW\."traidoEn" := clock_timestamp\(\)/);
    expect(insercion).toMatch(/'yahoo:div'/);
    expect(insercion).toMatch(/NEW\."instante" > now\(\) \+ interval '1 minute'/);
    expect(insercion).toMatch(/NEW\."instante" < now\(\) - interval '6 years'/);
    // Candado por especie (serializa las inserciones de una especie: ningún interbloqueo entre eventos), tope de 5 valores por (especie, instante) y de 2.000 filas
    // por especie; repetir un valor ya guardado no cuenta.
    expect(insercion).toMatch(/pg_catalog\.pg_advisory_xact_lock\(pg_catalog\.hashtext\('dividendo_yahoo'\), pg_catalog\.hashtext\(NEW\."instrumentoId"\)\)/);
    expect(insercion).toMatch(/NOT EXISTS[\s\S]*d\."valor" = NEW\."valor"[\s\S]*>= 5/);
    expect(insercion).toMatch(/dividendo_yahoo: demasiados valores para el mismo evento/);
    expect(insercion).toMatch(/>= 2000/);
    expect(insercion).toMatch(/dividendo_yahoo: demasiadas filas para la especie \(tope 2000\)/);
    const retiro = new RegExp(`CREATE FUNCTION "inv_${T}_retiro"\\(\\)[\\s\\S]*?\\$\\$;`).exec(sinComentarios)?.[0] ?? "";
    expect(retiro).toMatch(/current_setting\('inv\.reversion', true\) = 'on'/);
    expect(retiro).not.toMatch(/interval/); // sin retención: el historial es permanente
  });

  it("la migración nace con lock_timeout de 5 s, es posterior a la de correccion_precio_intradia (20261127190000), trae sus dos funciones sin SECURITY DEFINER y con search_path fijo, y dice el riesgo residual", () => {
    const { dirs, nueva, texto } = migracion();
    expect(nueva > "20261127190000").toBe(true);
    expect(dirs.indexOf(nueva)).toBeGreaterThan(dirs.indexOf("20261127190000_correccion_precio_intradia"));
    expect(texto).toContain("SET LOCAL lock_timeout = '5s';");
    for (const f of [`inv_${T}_insercion`, `inv_${T}_retiro`]) {
      expect(new RegExp(`CREATE FUNCTION "${f}"\\(\\) RETURNS trigger LANGUAGE plpgsql\\s+SET search_path = pg_catalog, public, pg_temp AS \\$\\$`).exec(texto), f).not.toBeNull();
    }
    expect(texto.replace(/--.*$/gm, "")).not.toMatch(/SECURITY DEFINER/);
    expect(texto).toMatch(/Riesgo residual/);
  });

  it("privilegios.sql la cita con su migración y el comentario la describe como permanente y sin DELETE", () => {
    const crudo = leer008("docker/migrador/privilegios.sql");
    expect(crudo).toMatch(/dividendo_yahoo \(el historial de dividendos de Yahoo, migración \d{14}_dividendo_yahoo\)/);
    expect(crudo).toMatch(/dividendo_yahoo[^]*?sin DELETE ni UPDATE/);
  });
});

/** El texto de todas las migraciones, juntas. */
function migracionesTexto(): string {
  const dir = ruta008("prisma/migrations");
  return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => leer008(`prisma/migrations/${d.name}/migration.sql`)).join("\n");
}

// D-038 R1 · simulacion_guardada: la auditoría de cada «Simular» del dueño. inv_app inserta POR COLUMNA sin "numero" ni "creadaEn" (los pone
// la base) y no puede editar ni borrar; inv_lectura (el rol de lectura del Líder, VB 04-12) lee SOLO esa tabla; inv_ia, inv_precios e
// inv_alertas no la leen (un jsonb no admite permisos por columna). Que muerdan en PostgreSQL lo prueba
// tests/integracion/operar/simulacion-guardada-tabla.test.ts.
describe("privilegios de la tabla simulacion_guardada (D-038)", () => {
  const crudo = leer008("docker/migrador/privilegios.sql");
  const T = "simulacion_guardada";
  const delEsquema = (() => {
    const esquema = leer008("prisma/schema.prisma").replace(/\/\/.*$/gm, "");
    const cuerpo = /model SimulacionGuardada \{([\s\S]*?)\n\}/.exec(esquema)?.[1] ?? "";
    return cuerpo.split("\n").map((l) => /^\s+(\w+)\s+(\w+)(\[\])?/.exec(l)).filter((m): m is RegExpExecArray => m !== null && m[2] !== "Usuario" && !m[3]).map((m) => m[1]!);
  })();

  it("la lista única trae todas las columnas del modelo (control positivo: el modelo existe y la lista no se quedó atrás)", () => {
    expect([...SIMULACION_GUARDADA_COLUMNAS].sort()).toEqual([...delEsquema].sort());
  });

  it("inv_app: INSERT por columna con todas menos numero y creadaEn, y nada más sobre la tabla (el SELECT llega por el GRANT SELECT ON ALL TABLES)", () => {
    const m = [...sql.matchAll(/GRANT\s+INSERT\s*\(([^)]*)\)\s+ON\s+TABLE\s+public\.simulacion_guardada\s+TO\s+inv_app\s*;/g)];
    expect(m).toHaveLength(1);
    const columnas = m[0]![1]!.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    expect([...columnas].sort()).toEqual([...SIMULACION_GUARDADA_INSERT].sort());
    expect(columnas).not.toContain("numero");
    expect(columnas).not.toContain("creadaEn");
    expect(PERMISOS_APP_SIMULACIONES).toHaveLength(1);
    expect([...sql.matchAll(/GRANT[^;]*\bpublic\.simulacion_guardada\b[^;]*TO\s+inv_app\b/g)]).toHaveLength(1);
    expect(sql).not.toMatch(/GRANT[^;]*(UPDATE|DELETE|TRUNCATE|REFERENCES|TRIGGER|ALL)[^;]*\bpublic\.simulacion_guardada\b/);
  });

  it("la secuencia del número llega a inv_app por el USAGE de todas las secuencias (ON ALL SEQUENCES) (no hay GRANT aparte)", () => {
    expect(sql).toMatch(/GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO inv_app;/);
    expect(sql).not.toMatch(/GRANT[^;]*SEQUENCE[^;]*simulacion_guardada/);
  });

  it.each(ROLES_SIN_SIMULACIONES)("%s no tiene ningún GRANT sobre la tabla (parte de cero con REVOKE ALL de todas las tablas)", (rol) => {
    expect(sql).not.toMatch(new RegExp(`GRANT[^;]*\\bpublic\\.${T}\\b[^;]*TO\\s+${rol}\\b`));
    expect(sql).toContain(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${rol};`);
  });

  describe("inv_lectura (VB del Líder, 04-12)", () => {
    it("va en privilegios.sql con el patrón de los demás: solo si el rol existe y, si no existe, no se hace nada (sin ELSE ni RAISE, B del 09-12)", () => {
      expect(sql).toMatch(/IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'inv_lectura'\) THEN/);
      const bloque = sql.slice(sql.indexOf("IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_lectura')"));
      expect(bloque).not.toMatch(/\bRAISE\b|\bELSE\b|\bEXECUTE\b/);
    });

    // ALTO-1 (D-038 R1b): sin USAGE del esquema el SELECT de la tabla da 42501 (PUBLIC no tiene USAGE sobre public: lo revoca crear-roles-prod.sql).
    it("parte de cero (REVOKE ALL de cada tabla, de cada secuencia y del esquema) y recibe EXACTAMENTE dos GRANT: USAGE del esquema y SELECT de la tabla de simulaciones", () => {
      const tablas = sql.indexOf("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_lectura;");
      const secuencias = sql.indexOf("REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM inv_lectura;");
      const esquema = sql.indexOf("REVOKE ALL ON SCHEMA public FROM inv_lectura;");
      expect(tablas).toBeGreaterThan(0);
      expect(secuencias).toBeGreaterThan(0);
      expect(esquema).toBeGreaterThan(Math.max(tablas, secuencias));
      const grants = [...sql.matchAll(/GRANT[^;]*\bTO\s+inv_lectura\b[^;]*;/g)];
      expect(grants.map((g) => g[0].replace(/\s+/g, " "))).toEqual(["GRANT USAGE ON SCHEMA public TO inv_lectura;", `GRANT SELECT ON TABLE public.${T} TO inv_lectura;`]);
      expect(grants[0]!.index!).toBeGreaterThan(esquema);
    });

    // El chequeo final con has_schema_privilege y su RAISE EXCEPTION salieron en B (VB del Líder, 09-12): una sola forma de plantilla, sin SELECT ni RAISE.
    // Lo cubren el 6b de lectura (t4) y la matriz-candado de E3b (privilegios de ESQUEMA de los 5 roles), no esta prueba de texto.
    it("el chequeo final de has_schema_privilege y su RAISE EXCEPTION ya no están (B): el USAGE se da con el GRANT y el CREATE nunca", () => {
      expect(sql).not.toMatch(/has_schema_privilege|RAISE EXCEPTION/);
      const esquema = sql.indexOf("REVOKE ALL ON SCHEMA public FROM inv_lectura;");
      expect(esquema).toBeGreaterThan(-1);
      expect(sql.indexOf("GRANT USAGE ON SCHEMA public TO inv_lectura;")).toBeGreaterThan(esquema);
      expect(sql).not.toMatch(/GRANT[^;]*\bCREATE\b[^;]*ON SCHEMA/);
    });

    it("es idempotente: el bloque del rol no crea ni altera nada (solo REVOKE y GRANT)", () => {
      const bloque = sql.slice(sql.indexOf("IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_lectura')"));
      expect(bloque).not.toMatch(/CREATE ROLE|ALTER ROLE|CREATE |ALTER /);
    });

    it("nunca un GRANT de otra cosa, ni de secuencia, ni por EXECUTE, ni WITH GRANT OPTION, ni la membresía de un rol", () => {
      expect(sql).not.toMatch(/EXECUTE\s+format\s*\(\s*'GRANT[^']*inv_lectura/);
      expect(sql).not.toMatch(/GRANT[^;]*SEQUENCE[^;]*inv_lectura/);
      expect(sql).not.toMatch(/GRANT[^;]*inv_lectura[^;]*GRANT OPTION/);
      expect(sql).not.toMatch(/GRANT\s+inv_lectura\s+TO|GRANT\s+\w+\s+TO\s+inv_lectura\s*;/);
    });

    it("la cabecera lo documenta", () => {
      expect(crudo).toMatch(/inv_lectura \(el rol de lectura del Líder/);
    });
  });

  // BAJO-5 (D-038 R1b): el riesgo residual de inv_app con la tabla, escrito junto a sus permisos.
  describe("riesgo residual de inv_app sobre simulacion_guardada (comentario)", () => {
    const cab = crudo.slice(crudo.indexOf("Simulaciones guardadas (D-038"), crudo.indexOf("inv_lectura (el rol de lectura del"));
    it("dice que con la clave de inv_app se insertan simulaciones falsas a nombre del DUENO y se gastan números (nextval)", () => {
      expect(cab).toMatch(/Riesgo residual de inv_app/);
      expect(cab).toMatch(/simulaciones falsas a nombre del DUENO/);
      expect(cab).toMatch(/nextval/);
    });
    it("dice que no se puede fijar la fecha, ni editar, ni borrar", () => {
      expect(cab).toMatch(/no se puede fijar la fecha, ni editar, ni borrar/);
    });
    it("dice que la familia también entra como inv_app y que la lectura de simulaciones solo la protege la app", () => {
      expect(cab).toMatch(/familia también entra como inv_app/);
      expect(cab).toMatch(/solo la protege la app/);
      expect(cab).toMatch(/Mis simulaciones/);
    });
  });
});

// D-039 F6 · umbral_senal_version: inv_app la LEE (SELECT general) y la ESCRIBE solo con INSERT por columna, SIN "creadaEn" (la pone la base); no tiene UPDATE, DELETE,
// TRUNCATE, REFERENCES ni TRIGGER. Ningún otro rol recibe nada de ella (inv_lectura incluido: el valor del umbral queda copiado en cada señal guardada).
// Que muerda en PostgreSQL lo prueba tests/integracion/umbrales-senales-privilegios.test.ts.
describe("privilegios de la tabla umbral_senal_version (D-039 F6: inv_app lee e INSERTa por columna, sin creadaEn)", () => {
  const T = "umbral_senal_version";
  const concedeAApp = (texto: string): string[] => [...texto.replace(/--.*$/gm, "").matchAll(/GRANT[^;]*\bumbral_senal_version\b[^;]*\bTO\s+inv_app\b[^;]*;/g)].map((m) => m[0]);
  const concedeInsertAApp = (texto: string): boolean => concedeAApp(texto).some((g) => /GRANT\s+(INSERT|ALL)\b/.test(g));
  const COLUMNAS_F6 = ["id", "version", "dividendoDiasAviso", "comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", "puntasBandaToleranciaPct", "motivo", "autorId"];

  it("la lista de lo que inv_app recibe sobre la tabla es UN INSERT por columna con las 10 columnas, sin creadaEn", () => {
    expect(PERMISOS_APP_UMBRALES_SENALES).toEqual([{ tabla: T, privilegio: "INSERT", columnas: COLUMNAS_F6 }]);
    expect(PERMISOS_APP_UMBRALES_SENALES[0]!.columnas).not.toContain("creadaEn");
  });

  it("privilegios.sql trae un único GRANT a inv_app sobre la tabla: INSERT por columna con esas 10 columnas, sin creadaEn", () => {
    const g = concedeAApp(sql);
    expect(g).toHaveLength(1);
    const m = /^GRANT\s+INSERT\s*\(([^)]*)\)\s+ON\s+TABLE\s+public\.umbral_senal_version\s+TO\s+inv_app\s*;$/.exec(g[0]!);
    expect(m, g[0]).not.toBeNull();
    const columnas = m![1]!.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    expect(columnas).toEqual(COLUMNAS_F6);
    expect(columnas).not.toContain("creadaEn");
  });

  it("inv_app SÍ la lee: el GRANT SELECT ON ALL TABLES da SELECT a inv_app en cada tabla (incluida esta); el único GRANT que la nombra es el INSERT por columna", () => {
    expect(sql).toContain("GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_app;");
    expect(grants).toContain("SELECT ALL TABLES");
    expect(grants.filter((g) => g.endsWith(" umbral_senal_version"))).toHaveLength(1);
  });

  it("UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER y ALL siguen prohibidos: ningún GRANT de esos sobre la tabla", () => {
    expect(sql).not.toMatch(/GRANT[^;]*\b(UPDATE|DELETE|TRUNCATE|REFERENCES|TRIGGER|ALL)\b[^;]*\bpublic\.umbral_senal_version\b/);
    expect(concedeAApp(sql).filter((g) => !/^GRANT\s+INSERT\s*\(/.test(g))).toEqual([]);
  });

  it("control positivo del detector: con un GRANT UPDATE, ALL o un INSERT con creadaEn, SÍ lo ve (y el de otra tabla, no)", () => {
    expect(concedeInsertAApp(`${sql}\n GRANT ALL ON TABLE public.umbral_senal_version TO inv_app;`)).toBe(true);
    expect(concedeAApp(`${sql}\n GRANT UPDATE (motivo) ON TABLE public.umbral_senal_version TO inv_app;`)).toHaveLength(2);
    expect(concedeAApp(`${sql}\n GRANT INSERT ("creadaEn") ON TABLE public.umbral_senal_version TO inv_app;`)).toHaveLength(2);
    expect(concedeInsertAApp(`${sql}\n GRANT SELECT ON TABLE public.otra TO inv_app;`)).toBe(concedeInsertAApp(sql));
    expect(concedeAApp(`${sql}\n GRANT SELECT ON TABLE public.otra TO inv_app;`)).toHaveLength(1);
  });

  it.each(ROLES_SIN_UMBRALES_SENALES)("%s no recibe nada de la tabla: ni GRANT con su nombre ni lista que la cite", (rol) => {
    expect([...sql.matchAll(new RegExp(`GRANT[^;]*\\bumbral_senal_version\\b[^;]*\\bTO\\s+${rol}\\b`, "g"))]).toEqual([]);
    expect(sql).not.toMatch(new RegExp(`GRANT[^;]*\\bTO\\s+${rol}\\b[^;]*\\bumbral_senal_version\\b`));
  });

  it("sin GRANT SELECT de tabla entera sobre ella (el único SELECT es el SELECT general ON ALL TABLES de inv_app)", () => {
    expect(sql).not.toMatch(new RegExp(`GRANT\\s+SELECT[^;]*ON\\s+TABLE\\s+public\\.${T}\\b`));
  });

  it("el GRANT INSERT de umbral_senal_version va después del REVOKE ALL ON ALL TABLES (si no, el REVOKE lo quitaría en cada corrida)", () => {
    const revoke = sql.indexOf("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_app;");
    expect(revoke).toBeGreaterThan(-1);
    const grant = sql.search(/GRANT INSERT \([^)]*\) ON TABLE public\.umbral_senal_version TO inv_app;/);
    expect(grant).toBeGreaterThan(revoke);
  });

  it("el comentario de privilegios.sql cita la migración, dice que inv_lectura no tiene nada y que la lista va sin creadaEn", () => {
    const crudoSql = leer008("docker/migrador/privilegios.sql");
    const ini = crudoSql.indexOf("Umbrales de las señales (D-039");
    const bloque = crudoSql.slice(ini, crudoSql.indexOf("inv_lectura (el rol de lectura del"));
    expect(ini).toBeGreaterThan(-1);
    expect(bloque).toMatch(/umbral_senal_version[^\n]*20\d{12}_umbrales_senales|20\d{12}_umbrales_senales[^\n]*umbral_senal_version/);
    expect(bloque).toMatch(/inv_lectura[^\n]*umbral_senal_version|umbral_senal_version[^\n]*inv_lectura/);
    expect(bloque).toMatch(/sin "creadaEn"/);
    expect(bloque).not.toMatch(/no inserta hasta F6|NO tiene INSERT|SOLO la LEE/);
  });

  // El riesgo residual de inv_app con la tabla, escrito junto a sus permisos (patrón del BAJO-5 de D-038).
  describe("riesgo residual de inv_app sobre umbral_senal_version (comentario)", () => {
    const crudo = leer008("docker/migrador/privilegios.sql");
    const cab = crudo.slice(crudo.indexOf("Umbrales de las señales (D-039"), crudo.indexOf("inv_lectura (el rol de lectura del"));
    it("el bloque nombra el riesgo residual de inv_app: versiones falsas firmadas como el DUENO", () => {
      expect(cab).toMatch(/Riesgo residual de inv_app/);
      expect(cab).toMatch(/versiones falsas firmadas como el DUENO/);
    });
    it("dice que se gastan números de versión y que no se puede fijar la fecha, ni editar, ni borrar", () => {
      expect(cab).toMatch(/números de versión/);
      expect(cab).toMatch(/no se puede fijar la fecha, ni editar, ni borrar/);
    });
  });
});
