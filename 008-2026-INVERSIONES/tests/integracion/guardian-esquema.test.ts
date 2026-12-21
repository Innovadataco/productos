// Guardián del esquema (scripts/verificar-esquema.sql) contra la base de PRUEBAS, en el Mac y en el CI.
// Cada caso rompe algo DENTRO de una transacción, corre el guardián en esa misma transacción y la deshace
// siempre: la base queda como estaba. Solo toca el catálogo (sin datos). Dos casos (UPDATE pg_index y
// DISABLE TRIGGER ALL) exigen que el usuario de DATABASE_URL_TEST sea superusuario, como en el compose y en el CI.
// Escenario que cierra (database-reviewer, D1): un DROP INDEX o una migración futura que quite un índice
// único, una FK o le cambie el ON DELETE, y el guardián pasaba igual (la reimportación duplicaría filas).
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearGuardianTras, guardian } from "./apoyo/guardian";

const db = new PrismaClient();
const guardianTras = crearGuardianTras(db);

beforeAll(async () => {
  const nombreBase = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombreBase.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombreBase}»: solo bases *_test`);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("guardián del esquema en la base recién migrada", () => {
  it("pasa sin cambios (definiciones exactas de PostgreSQL 16)", async () => {
    expect(await guardianTras([])).toBeNull();
  });

  it("pasa aunque la conexión traiga otro search_path (fija el suyo: sin falsos positivos por nombres calificados)", async () => {
    expect(await guardianTras(["SET LOCAL search_path = pg_catalog"])).toBeNull();
  });
});

describe("guardián del esquema: índices únicos de Prisma (idempotencia)", () => {
  it.each([
    ["fila_fuente", "fila_fuente_tipoFuente_claveNatural_ocurrencia_key"],
    ["orden", "orden_filaFuenteId_key"],
    ["dividendo", "dividendo_filaFuenteId_key"],
    ["movimiento_caja", "movimiento_caja_filaFuenteId_key"],
    ["certificacion", "certificacion_fechaCorte_key"],
    ["lote", "lote_ordenId_key"],
    ["evento_corporativo", "evento_corporativo_tipo_origenId_destinoId_fecha_key"],
    ["codigo_recuperacion", "codigo_recuperacion_codigoHash_key"],
    ["token_acceso", "token_acceso_tokenHash_key"],
  ])("falla si se borra el índice único de %s (%s)", async (_tabla, indice) => {
    expect(await guardianTras([`DROP INDEX "${indice}"`])).toContain(indice);
  });

  it("falla si un índice único queda inválido o sin terminar (indisvalid, indisready)", async () => {
    const invalido = `UPDATE pg_index SET indisvalid = false WHERE indexrelid = '"orden_filaFuenteId_key"'::regclass`;
    expect(await guardianTras([invalido])).toContain("orden_filaFuenteId_key");
    const sinTerminar = `UPDATE pg_index SET indisready = false WHERE indexrelid = '"lote_ordenId_key"'::regclass`;
    expect(await guardianTras([sinTerminar])).toContain("lote_ordenId_key");
  });

  it("falla si cualquier índice del esquema queda inválido, aunque no sea único", async () => {
    const invalido = `UPDATE pg_index SET indisvalid = false WHERE indexrelid = '"orden_instrumentoId_fechaOperacion_idx"'::regclass`;
    expect(await guardianTras([invalido])).toContain("orden_instrumentoId_fechaOperacion_idx");
  });
});

describe("guardián del esquema: llaves foráneas y su ON DELETE", () => {
  it("falla si se borra una FK", async () => {
    expect(await guardianTras(['ALTER TABLE "orden" DROP CONSTRAINT "orden_instrumentoId_fkey"'])).toContain("orden_instrumentoId_fkey");
  });

  it("falla si una FK cambia su ON DELETE", async () => {
    const romper = [
      'ALTER TABLE "orden" DROP CONSTRAINT "orden_instrumentoId_fkey"',
      'ALTER TABLE "orden" ADD CONSTRAINT "orden_instrumentoId_fkey" FOREIGN KEY ("instrumentoId") REFERENCES "instrumento"("id") ON DELETE CASCADE ON UPDATE RESTRICT',
    ];
    expect(await guardianTras(romper)).toContain("orden_instrumentoId_fkey");
  });

  it("falla si una FK queda sin validar (NOT VALID)", async () => {
    const romper = [
      'ALTER TABLE "lote" DROP CONSTRAINT "lote_ordenId_fkey"',
      'ALTER TABLE "lote" ADD CONSTRAINT "lote_ordenId_fkey" FOREIGN KEY ("ordenId") REFERENCES "orden"("id") ON DELETE RESTRICT ON UPDATE RESTRICT NOT VALID',
    ];
    expect(await guardianTras(romper)).toContain("lote_ordenId_fkey");
  });

  it("falla si se borra una llave primaria", async () => {
    expect(await guardianTras(['ALTER TABLE "fila_de_carga" DROP CONSTRAINT "fila_de_carga_pkey"'])).toContain("fila_de_carga_pkey");
  });

  it("falla si los disparadores internos de las FK de una tabla quedan deshabilitados", async () => {
    expect(await guardianTras(['ALTER TABLE "lote" DISABLE TRIGGER ALL'])).toContain("disparadores deshabilitados en lote");
  });

  it("falla si una FK se queda sin índice que empiece por sus columnas (p. ej. si se borra el suyo)", async () => {
    expect(await guardianTras(['DROP INDEX "dividendo_eventoId_idx"'])).toContain("dividendo_eventoId_fkey");
  });
});

describe("guardián del esquema: disparadores exactos (UPDATE OF, WHEN, sobrantes)", () => {
  const recrear = (definicion: string) => ['DROP TRIGGER "orden_solo_insercion" ON "orden"', definicion];

  it("falla si el disparador pasa a UPDATE OF una columna (deja editar las demás)", async () => {
    const romper = recrear('CREATE TRIGGER "orden_solo_insercion" BEFORE UPDATE OF "estado" OR DELETE ON "orden" FOR EACH ROW EXECUTE FUNCTION "inv_solo_insercion"()');
    expect(await guardianTras(romper)).toContain("orden_solo_insercion");
  });

  it("falla si el disparador gana un WHEN que nunca se cumple", async () => {
    const romper = recrear(
      'CREATE TRIGGER "orden_solo_insercion" BEFORE UPDATE OR DELETE ON "orden" FOR EACH ROW WHEN (OLD."estado" IS NULL) EXECUTE FUNCTION "inv_solo_insercion"()',
    );
    expect(await guardianTras(romper)).toContain("orden_solo_insercion");
  });

  it("falla si aparece un disparador que no está en la lista", async () => {
    const romper = ['CREATE TRIGGER "intruso" BEFORE UPDATE ON "usuario" FOR EACH ROW EXECUTE FUNCTION "inv_solo_insercion"()'];
    expect(await guardianTras(romper)).toContain("intruso");
  });

  it("falla si falta el disparador de transiciones de usuario (D2)", async () => {
    expect(await guardianTras(['DROP TRIGGER "usuario_transiciones" ON "usuario"'])).toContain("usuario_transiciones");
  });
});

describe("guardián del esquema: CHECK nuevos con NOT VALID", () => {
  const nuevos: ReadonlyArray<readonly [string, string]> = [
    ["evento_corporativo", "evento_corporativo_origen_destino_chk"],
    ["evento_corporativo", "evento_corporativo_razon_chk"],
    ["dividendo", "dividendo_retencion_chk"],
    ["dividendo", "dividendo_tasa_retencion_chk"],
    ["orden", "orden_fechas_chk"],
  ];

  it("pasa con los CHECK nuevos sin validar (como quedan sobre datos existentes) y también ya validados", async () => {
    expect(await guardianTras([])).toBeNull();
    expect(await guardianTras(nuevos.map(([tabla, chk]) => `ALTER TABLE "${tabla}" VALIDATE CONSTRAINT "${chk}"`))).toBeNull();
  });

  it("falla si un CHECK nuevo cambia de definición", async () => {
    const romper = ['ALTER TABLE "orden" DROP CONSTRAINT "orden_fechas_chk"', 'ALTER TABLE "orden" ADD CONSTRAINT "orden_fechas_chk" CHECK (true) NOT VALID'];
    expect(await guardianTras(romper)).toContain("orden_fechas_chk");
  });

  it("sigue exigiendo validados los CHECK de antes", async () => {
    const romper = [
      'ALTER TABLE "orden" DROP CONSTRAINT "orden_montos_chk"',
      'ALTER TABLE "orden" ADD CONSTRAINT "orden_montos_chk" CHECK ("precioUnitario" >= 0 AND "totalInvertido" >= 0 AND "comision" >= 0 AND "totalEstimado" >= 0) NOT VALID',
    ];
    expect(await guardianTras(romper)).toContain("orden_montos_chk");
  });
});

// Integridad de los precios frente a inv_precios (migración *_precios_integridad): los 4 disparadores y sus 3
// funciones. Una función que pase a SECURITY DEFINER eximiría a todos (dentro, current_user sería el dueño), y el md5
// del código no lo ve: el guardián mira también prosecdef y proconfig, y que haya una sola función con cada nombre.
describe("guardián del esquema: integridad de los precios", () => {
  const disparadores: ReadonlyArray<readonly [string, string]> = [
    ["precio_cierre", "precio_cierre_insercion"],
    ["precio_cierre", "precio_cierre_retiro"],
    ["valor_unidad_fondo", "valor_unidad_fondo_insercion"],
    ["valor_unidad_fondo", "valor_unidad_fondo_retiro"],
  ];

  it.each(disparadores)("falla si falta %s.%s", async (tabla, disparador) => {
    expect(await guardianTras([`DROP TRIGGER "${disparador}" ON "${tabla}"`])).toContain(disparador);
  });

  it.each(disparadores)("falla si %s.%s queda deshabilitado o solo para réplica", async (tabla, disparador) => {
    expect(await guardianTras([`ALTER TABLE "${tabla}" DISABLE TRIGGER "${disparador}"`])).toContain(disparador);
    expect(await guardianTras([`ALTER TABLE "${tabla}" ENABLE REPLICA TRIGGER "${disparador}"`])).toContain(disparador);
  });

  it("falla si el retiro pasa a UPDATE OF una columna (dejaría reabrir con las demás)", async () => {
    const romper = [
      'DROP TRIGGER "precio_cierre_retiro" ON "precio_cierre"',
      'CREATE TRIGGER "precio_cierre_retiro" BEFORE UPDATE OF "precio" OR DELETE ON "precio_cierre" FOR EACH ROW EXECUTE FUNCTION "inv_retiro_vigente"()',
    ];
    expect(await guardianTras(romper)).toContain("precio_cierre_retiro");
  });

  it("falla si a valor_unidad_fondo le sobra un disparador", async () => {
    const romper = ['CREATE TRIGGER "intruso_fondo" BEFORE INSERT ON "valor_unidad_fondo" FOR EACH ROW EXECUTE FUNCTION "inv_valor_unidad_fondo_insercion"()'];
    expect(await guardianTras(romper)).toContain("intruso_fondo");
  });

  it("falla si cambia el código de una función (deja pasar todo)", async () => {
    const romper = [
      `CREATE OR REPLACE FUNCTION "inv_precio_cierre_insercion"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$ BEGIN RETURN NEW; END; $$`,
    ];
    expect(await guardianTras(romper)).toContain("inv_precio_cierre_insercion");
  });

  it.each(["inv_precio_cierre_insercion", "inv_valor_unidad_fondo_insercion", "inv_retiro_vigente"])(
    "falla si %s pasa a SECURITY DEFINER (eximiría a todos) o cambia su search_path",
    async (funcion) => {
      expect(await guardianTras([`ALTER FUNCTION "${funcion}"() SECURITY DEFINER`])).toContain(funcion);
      expect(await guardianTras([`ALTER FUNCTION "${funcion}"() SET search_path = public, pg_catalog, pg_temp`])).toContain(funcion);
      expect(await guardianTras([`ALTER FUNCTION "${funcion}"() SET search_path = pg_catalog, public`])).toContain(funcion);
      expect(await guardianTras([`ALTER FUNCTION "${funcion}"() RESET search_path`])).toContain(funcion);
    },
  );

  it("falla si una función de antes gana un SET o pasa a SECURITY DEFINER", async () => {
    expect(await guardianTras(['ALTER FUNCTION "inv_solo_insercion"() SECURITY DEFINER'])).toContain("inv_solo_insercion");
    expect(await guardianTras(['ALTER FUNCTION "inv_solo_insercion"() SET search_path = public'])).toContain("inv_solo_insercion");
  });

  // La sobrecarga trae el mismo SET y un md5 que ordena DESPUÉS del de la función real: así ni el min(md5) ni el
  // min(proconfig) la delatan, y solo la cuenta por nombre la frena (lo mostró una mutación que quitaba esa cuenta).
  it("falla si aparece otra función con el mismo nombre (una sobrecarga), aunque traiga el mismo SET", async () => {
    const cuerpo = " SELECT x + 0 ";
    const [orden] = await db.$queryRawUnsafe<Array<{ despues: boolean }>>(
      `SELECT md5('${cuerpo}') > (SELECT md5(prosrc) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'inv_retiro_vigente') AS despues`,
    );
    expect(orden).toEqual({ despues: true });
    const romper = [`CREATE FUNCTION "inv_retiro_vigente"(x int) RETURNS int LANGUAGE sql SET search_path = pg_catalog, public, pg_temp AS $$${cuerpo}$$`];
    expect(await guardianTras(romper)).toContain("inv_retiro_vigente");
  });
});

// Datos oficiales (fase C, C1, migración *_datos_oficiales): las series y los decretos son de solo inserción y retiro
// para TODOS los roles (inv_solo_retiro, sin exención del dueño); sin sus disparadores, su función, su exclusión o sus
// claves vigentes, la historia se podría reescribir o duplicar sin que nada lo frene.
describe("guardián del esquema: datos oficiales", () => {
  const disparadores: ReadonlyArray<readonly [string, string]> = [
    ["valor_serie_oficial", "valor_serie_oficial_retiro"],
    ["dividendo_decretado", "dividendo_decretado_retiro"],
  ];

  it.each(disparadores)("falla si falta %s.%s o queda deshabilitado", async (tabla, disparador) => {
    expect(await guardianTras([`DROP TRIGGER "${disparador}" ON "${tabla}"`])).toContain(disparador);
    expect(await guardianTras([`ALTER TABLE "${tabla}" DISABLE TRIGGER "${disparador}"`])).toContain(disparador);
  });

  it("falla si inv_solo_retiro cambia de código, pasa a SECURITY DEFINER o cambia su search_path", async () => {
    expect(await guardianTras([`CREATE OR REPLACE FUNCTION "inv_solo_retiro"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$ BEGIN RETURN COALESCE(NEW, OLD); END; $$`])).toContain("inv_solo_retiro");
    expect(await guardianTras(['ALTER FUNCTION "inv_solo_retiro"() SECURITY DEFINER'])).toContain("inv_solo_retiro");
    expect(await guardianTras(['ALTER FUNCTION "inv_solo_retiro"() SET search_path = public, pg_catalog'])).toContain("inv_solo_retiro");
    expect(await guardianTras(['ALTER FUNCTION "inv_solo_retiro"() RESET search_path'])).toContain("inv_solo_retiro");
  });

  it("falla si el disparador deja de pasarle la columna de la hora del registro", async () => {
    const romper = [
      'DROP TRIGGER "valor_serie_oficial_retiro" ON "valor_serie_oficial"',
      'CREATE TRIGGER "valor_serie_oficial_retiro" BEFORE INSERT OR UPDATE OR DELETE ON "valor_serie_oficial" FOR EACH ROW EXECUTE FUNCTION "inv_solo_retiro"(\'otra\')',
    ];
    expect(await guardianTras(romper)).toContain("valor_serie_oficial_retiro");
  });

  it.each([
    ['ALTER TABLE "valor_serie_oficial" DROP CONSTRAINT "valor_serie_oficial_sin_solape_excl"', "valor_serie_oficial_sin_solape_excl"],
    ['DROP INDEX "valor_serie_oficial_vigente_key"', "valor_serie_oficial_vigente_key"],
    ['DROP INDEX "dividendo_decretado_vigente_key"', "dividendo_decretado_vigente_key"],
    ['DROP INDEX "dividendo_decretado_version_key"', "dividendo_decretado_version_key"],
    ['ALTER TABLE "dividendo_decretado" DROP CONSTRAINT "dividendo_decretado_referencia_chk"', "dividendo_decretado_referencia_chk"],
    // INV-SPEC-17 / D-042 (migración de F3: el guardián y scripts/verificar-esquema.sql lo nombran): sin este CHECK cualquier texto pasaría por dominio del emisor.
    ['ALTER TABLE "instrumento" DROP CONSTRAINT "instrumento_dominio_emisor_chk"', "instrumento_dominio_emisor_chk"],
  ])("falla si se quita una regla (%s)", async (romper, nombre) => {
    expect(await guardianTras([romper])).toContain(nombre);
  });

  it("falla si dividendo_viejas_nulas_chk queda sin validar (no está en la lista de los que nacen NOT VALID)", async () => {
    const romper = [
      'ALTER TABLE "dividendo" DROP CONSTRAINT "dividendo_viejas_nulas_chk"',
      'ALTER TABLE "dividendo" ADD CONSTRAINT "dividendo_viejas_nulas_chk" CHECK ("montoBruto" IS NULL AND "retencion" IS NULL AND "tasaRetencion" IS NULL AND "decretadoId" IS NULL) NOT VALID',
    ];
    expect(await guardianTras(romper)).toContain("dividendo_viejas_nulas_chk");
  });

  it("falla si la FK de la fila cruda del decreto deja de ser RESTRICT", async () => {
    const romper = [
      'ALTER TABLE "dividendo_decretado" DROP CONSTRAINT "dividendo_decretado_filaFuenteId_fkey"',
      'ALTER TABLE "dividendo_decretado" ADD CONSTRAINT "dividendo_decretado_filaFuenteId_fkey" FOREIGN KEY ("filaFuenteId") REFERENCES "fila_fuente"("id") ON DELETE CASCADE ON UPDATE RESTRICT',
    ];
    expect(await guardianTras(romper)).toContain("dividendo_decretado_filaFuenteId_fkey");
  });

  it("falla si la FK de quién registró el decreto (D1) se quita o deja de ser RESTRICT", async () => {
    expect(await guardianTras(['ALTER TABLE "dividendo_decretado" DROP CONSTRAINT "dividendo_decretado_registradoPorId_fkey"'])).toContain("dividendo_decretado_registradoPorId_fkey");
    const romper = [
      'ALTER TABLE "dividendo_decretado" DROP CONSTRAINT "dividendo_decretado_registradoPorId_fkey"',
      'ALTER TABLE "dividendo_decretado" ADD CONSTRAINT "dividendo_decretado_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE RESTRICT',
    ];
    expect(await guardianTras(romper)).toContain("dividendo_decretado_registradoPorId_fkey");
  });
});

// Fase E (E3): resumen_ia. Si una migración o un DROP le quita la unicidad de los PUBLICADO, la solo inserción, la hora
// que pone la base o un CHECK, o si la función del instante cambia, el despliegue se detiene.
describe("guardián del esquema: resumen_ia", () => {
  it.each([
    ["el índice único parcial de los PUBLICADO", ['DROP INDEX "resumen_ia_publicado_key"'], "resumen_ia_publicado_key"],
    ["el disparador de solo inserción", ['DROP TRIGGER "resumen_ia_solo_insercion" ON "resumen_ia"'], "resumen_ia_solo_insercion"],
    ["el disparador del instante", ['DROP TRIGGER "resumen_ia_instante" ON "resumen_ia"'], "resumen_ia_instante"],
    ["el CHECK del texto y el estado", ['ALTER TABLE "resumen_ia" DROP CONSTRAINT "resumen_ia_estado_chk"'], "resumen_ia_estado_chk"],
    ["el CHECK de la puerta de VISTA_NO_CIEGA", ['ALTER TABLE "resumen_ia" DROP CONSTRAINT "resumen_ia_puerta_chk"'], "resumen_ia_puerta_chk"],
    ["la llave primaria", ['ALTER TABLE "resumen_ia" DROP CONSTRAINT "resumen_ia_pkey"'], "resumen_ia_pkey"],
  ])("falla si se borra %s", async (_n, romper, nombre) => {
    expect(await guardianTras(romper)).toContain(nombre);
  });

  // Sin depender de las filas que dejaron otras pruebas: el índice cambia de predicado o deja de ser único.
  it.each([
    ["cambia de predicado", 'CREATE UNIQUE INDEX "resumen_ia_publicado_key" ON "resumen_ia" ("tipo", "fechaNegocio", "hechosHash", "promptHash", "modeloDigest") WHERE false'],
    ["deja de ser único", 'CREATE INDEX "resumen_ia_publicado_key" ON "resumen_ia" ("tipo", "fechaNegocio", "hechosHash", "promptHash", "modeloDigest") WHERE "estado" = \'PUBLICADO\''],
  ])("falla si el índice de los PUBLICADO %s", async (_n, recrear) => {
    expect(await guardianTras(['DROP INDEX "resumen_ia_publicado_key"', recrear])).toContain("resumen_ia_publicado_key");
  });

  it("falla si la función del instante cambia de código o pasa a SECURITY DEFINER", async () => {
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_resumen_ia_instante"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$`;
    expect(await guardianTras([reemplazo])).toContain("inv_resumen_ia_instante");
    expect(await guardianTras(['ALTER FUNCTION "inv_resumen_ia_instante"() SECURITY DEFINER'])).toContain("inv_resumen_ia_instante");
  });

  it("falla si el disparador de solo inserción queda deshabilitado", async () => {
    expect(await guardianTras(['ALTER TABLE "resumen_ia" DISABLE TRIGGER "resumen_ia_solo_insercion"'])).toContain("resumen_ia");
  });
});

// Fase E (E8): config_ia. Si una migración o un DROP le quita la solo inserción, la hora que pone la base, la unicidad
// de la versión o una CHECK, o si la función del instante cambia, el despliegue se detiene.
describe("guardián del esquema: config_ia", () => {
  it.each([
    ["el disparador de solo inserción", ['DROP TRIGGER "config_ia_solo_insercion" ON "config_ia"'], "config_ia_solo_insercion"],
    ["el disparador del instante", ['DROP TRIGGER "config_ia_instante" ON "config_ia"'], "config_ia_instante"],
    ["la unicidad de la versión", ['DROP INDEX "config_ia_version_key"'], "config_ia_version_key"],
    ["la CHECK de lo que exige cada modo", ['ALTER TABLE "config_ia" DROP CONSTRAINT "config_ia_usa_chk"'], "config_ia_usa_chk"],
    ["la CHECK del tope", ['ALTER TABLE "config_ia" DROP CONSTRAINT "config_ia_tope_chk"'], "config_ia_tope_chk"],
    ["la CHECK del modelo de la nube", ['ALTER TABLE "config_ia" DROP CONSTRAINT "config_ia_modelo_nube_chk"'], "config_ia_modelo_nube_chk"],
    ["la llave del autor", ['ALTER TABLE "config_ia" DROP CONSTRAINT "config_ia_autorId_fkey"'], "config_ia_autorId_fkey"],
  ])("falla si se borra %s", async (_n, romper, nombre) => {
    expect(await guardianTras(romper)).toContain(nombre);
  });

  it("falla si la CHECK del tope se afloja (otro techo)", async () => {
    const otra = 'ALTER TABLE "config_ia" ADD CONSTRAINT "config_ia_tope_chk" CHECK ("topeMensualUsd" IS NULL OR "topeMensualUsd" >= 0)';
    expect(await guardianTras(['ALTER TABLE "config_ia" DROP CONSTRAINT "config_ia_tope_chk"', otra])).toContain("config_ia_tope_chk");
  });

  it("falla si la función del instante cambia de código o pasa a SECURITY DEFINER", async () => {
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_config_ia_instante"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$`;
    expect(await guardianTras([reemplazo])).toContain("inv_config_ia_instante");
    expect(await guardianTras(['ALTER FUNCTION "inv_config_ia_instante"() SECURITY DEFINER'])).toContain("inv_config_ia_instante");
  });

  it("falla si el disparador de solo inserción queda deshabilitado", async () => {
    expect(await guardianTras(['ALTER TABLE "config_ia" DISABLE TRIGGER "config_ia_solo_insercion"'])).toContain("config_ia");
  });
});

// Frente B (B5): SIMULACION en config_ia. Las dos CHECK que cambió la migración *_config_ia_simulacion (tareas y usa) están en
// el guardián con la definición nueva, tal como la devuelve pg_get_constraintdef en una base recién migrada. Quien las vuelva
// a la de antes (sin SIMULACION), las afloje (sin el COALESCE que impide que un NULL deje pasar la fila) o las endurezca
// (SIMULACION obligatoria) detiene el despliegue.
describe("guardián del esquema: config_ia con SIMULACION (B5)", () => {
  const leerMigracion = (sufijo: string): string => {
    const dir = fileURLToPath(new URL("../../prisma/migrations/", import.meta.url));
    const carpeta = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.endsWith(sufijo)).map((d) => d.name);
    expect(carpeta, sufijo).toHaveLength(1);
    return readFileSync(`${dir}${carpeta[0]}/migration.sql`, "utf8").replace(/--.*$/gm, "");
  };
  const definicion = (sql: string, nombre: string): string => new RegExp(`ADD CONSTRAINT "${nombre}" CHECK \\(([\\s\\S]*?)\\);\\n`).exec(sql)?.[1] ?? "";
  // Otros archivos de integración dejan filas en config_ia (con y sin SIMULACION) y la nueva CHECK se valida contra ellas: dentro de
  // la transacción que se deshace, se vacía la tabla (la solo inserción se apaga y se vuelve a encender, para que el guardián la vea
  // tal como está). Exige superusuario, como otros casos de este archivo.
  const reemplazar = (nombre: string, check: string): readonly string[] => [
    'ALTER TABLE "config_ia" DISABLE TRIGGER "config_ia_solo_insercion"',
    'DELETE FROM "config_ia"',
    'ALTER TABLE "config_ia" ENABLE TRIGGER "config_ia_solo_insercion"',
    `ALTER TABLE "config_ia" DROP CONSTRAINT "${nombre}"`,
    `ALTER TABLE "config_ia" ADD CONSTRAINT "${nombre}" CHECK (${check})`,
  ];
  const nueva = leerMigracion("_config_ia_recomendacion"); // la vigente: conserva SIMULACION (frente R, M2 solo local)
  const original = leerMigracion("_config_ia");
  const tareasNueva = definicion(nueva, "config_ia_tareas_chk");
  const usaNueva = definicion(nueva, "config_ia_usa_chk");

  it("control: la definición vigente sí es la que tiene la base (el guardián pasa) y no es la de la migración original", async () => {
    expect(tareasNueva).toContain("SIMULACION");
    expect(usaNueva).toContain("COALESCE");
    expect(await guardianTras(reemplazar("config_ia_tareas_chk", tareasNueva))).toBeNull();
    expect(await guardianTras(reemplazar("config_ia_usa_chk", usaNueva))).toBeNull();
  });

  it("el guardián trae las dos definiciones nuevas, con SIMULACION y su COALESCE", () => {
    expect(guardian).toMatch(/\['config_ia', 'config_ia_tareas_chk', 'CHECK [^\n]*''SIMULACION''::text[^\n]*\]/);
    expect(guardian).toMatch(/\['config_ia', 'config_ia_usa_chk', 'CHECK [^\n]*COALESCE\(\(\(\(tareas -> ''SIMULACION''::text\) -> ''activo''::text\) = ''true''::jsonb\), false\)[^\n]*\]/);
  });

  it("falla si config_ia_tareas_chk vuelve a la de antes (sin SIMULACION)", async () => {
    const vieja = definicion(original, "config_ia_tareas_chk");
    expect(vieja).not.toBe("");
    expect(vieja).not.toContain("SIMULACION");
    expect(await guardianTras(reemplazar("config_ia_tareas_chk", vieja))).toContain("config_ia_tareas_chk");
  });

  it("falla si config_ia_usa_chk vuelve a la de antes (sin la cláusula de SIMULACION)", async () => {
    const vieja = definicion(original, "config_ia_usa_chk");
    expect(vieja).not.toBe("");
    expect(await guardianTras(reemplazar("config_ia_usa_chk", vieja))).toContain("config_ia_usa_chk");
  });

  it("falla si a config_ia_usa_chk se le quita el COALESCE de SIMULACION (un NULL dejaría pasar la fila)", async () => {
    const sinCoalesce = usaNueva.replace(/COALESCE\((\(\("tareas"->'SIMULACION'\)->'activo' = 'true'::jsonb\)), false\)/, "$1");
    expect(sinCoalesce).not.toBe(usaNueva);
    expect(await guardianTras(reemplazar("config_ia_usa_chk", sinCoalesce))).toContain("config_ia_usa_chk");
  });

  it("falla si a config_ia_tareas_chk se le quita el COALESCE de SIMULACION (una SIMULACION sin «activo» entraría)", async () => {
    const sinCoalesce = tareasNueva.replace(/COALESCE\((jsonb_typeof\(\("tareas"->'SIMULACION'\)->'activo'\) = 'boolean'), false\)/, "$1");
    expect(sinCoalesce).not.toBe(tareasNueva);
    expect(await guardianTras(reemplazar("config_ia_tareas_chk", sinCoalesce))).toContain("config_ia_tareas_chk");
  });

  it("falla si config_ia_tareas_chk pasa a exigir SIMULACION (las filas de antes dejarían de entrar) o a no exigir las tres", async () => {
    const exigeLasCuatro = tareasNueva.replace("?& ARRAY['DIARIO', 'REGLAS', 'ESCENARIOS']", "?& ARRAY['DIARIO', 'REGLAS', 'ESCENARIOS', 'SIMULACION']");
    expect(exigeLasCuatro).not.toBe(tareasNueva);
    expect(await guardianTras(reemplazar("config_ia_tareas_chk", exigeLasCuatro))).toContain("config_ia_tareas_chk");
    const noExigeEscenarios = tareasNueva.replace("?& ARRAY['DIARIO', 'REGLAS', 'ESCENARIOS']", "?& ARRAY['DIARIO', 'REGLAS']");
    expect(noExigeEscenarios).not.toBe(tareasNueva);
    expect(await guardianTras(reemplazar("config_ia_tareas_chk", noExigeEscenarios))).toContain("config_ia_tareas_chk");
  });
});

// Frente R (R1 y reorientación a local): RECOMENDACION en config_ia. La CHECK de tareas la admite como opcional y con la forma de
// SIMULACION (modelo local ausente, null o válido: D-033, «no nube por ahora»); la de usa ya no exige el tope con nube (D-032) y,
// con la local, exige el modelo de RECOMENDACION activa. Quien devuelva el tope o cambie la forma de RECOMENDACION detiene el despliegue.
describe("guardián del esquema: config_ia con RECOMENDACION (M2 solo local)", () => {
  const dir = fileURLToPath(new URL("../../prisma/migrations/", import.meta.url));
  const leerM = (sufijo: string): string => {
    const c = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.endsWith(sufijo)).map((d) => d.name);
    expect(c, sufijo).toHaveLength(1);
    return readFileSync(`${dir}${c[0]}/migration.sql`, "utf8").replace(/--.*$/gm, "");
  };
  const def = (sql: string, nombre: string): string => new RegExp(`ADD CONSTRAINT "${nombre}" CHECK \\(([\\s\\S]*?)\\);\\n`).exec(sql)?.[1] ?? "";
  const vigente = leerM("_config_ia_recomendacion");
  const anterior = leerM("_config_ia_simulacion");
  const tareasR = def(vigente, "config_ia_tareas_chk");
  const usaR = def(vigente, "config_ia_usa_chk");
  const reemplazar = (nombre: string, check: string): readonly string[] => [
    'ALTER TABLE "config_ia" DISABLE TRIGGER "config_ia_solo_insercion"',
    'DELETE FROM "config_ia"',
    'ALTER TABLE "config_ia" ENABLE TRIGGER "config_ia_solo_insercion"',
    `ALTER TABLE "config_ia" DROP CONSTRAINT "${nombre}"`,
    `ALTER TABLE "config_ia" ADD CONSTRAINT "${nombre}" CHECK (${check})`,
  ];

  it("control: las definiciones de la migración vigente son las de la base (el guardián pasa)", async () => {
    expect(tareasR).toContain("RECOMENDACION");
    expect(usaR).not.toContain("topeMensualUsd");
    expect(await guardianTras(reemplazar("config_ia_tareas_chk", tareasR))).toBeNull();
    expect(await guardianTras(reemplazar("config_ia_usa_chk", usaR))).toBeNull();
  });

  it("el guardián trae las dos definiciones vigentes: tareas con RECOMENDACION local y usa sin el tope y con la cláusula de RECOMENDACION", () => {
    expect(guardian).toMatch(/\['config_ia', 'config_ia_tareas_chk', 'CHECK [^\n]*''RECOMENDACION''::text[^\n]*\]/);
    const linea = /\['config_ia', 'config_ia_usa_chk', 'CHECK [^\n]*\]/.exec(guardian)?.[0] ?? "";
    expect(linea).not.toBe("");
    expect(linea).not.toContain("topeMensualUsd");
    expect(linea).toContain("'RECOMENDACION''::text) -> ''activo''::text");
  });

  it("falla si config_ia_usa_chk pierde la cláusula de RECOMENDACION (una activa en modo local sin modelo entraría)", async () => {
    const sinR = usaR.replace(/ AND NOT \(COALESCE\(\(\("tareas"->'RECOMENDACION'\)->'activo' = 'true'::jsonb\), false\) AND jsonb_typeof\(\("tareas"->'RECOMENDACION'\)->'modeloLocal'\) IS DISTINCT FROM 'string'\)/, "");
    expect(sinR).not.toBe(usaR);
    expect(await guardianTras(reemplazar("config_ia_usa_chk", sinR))).toContain("config_ia_usa_chk");
  });

  it("falla si config_ia_tareas_chk vuelve a la forma «solo nube» (RECOMENDACION sin modelo local)", async () => {
    const i = tareasR.indexOf(`NOT ("tareas" ? 'RECOMENDACION')`);
    const resto = tareasR.slice(i);
    const corte = resto.indexOf(` OR (jsonb_typeof(("tareas"->'RECOMENDACION')->'modeloLocal') = 'string'`);
    expect(corte).toBeGreaterThan(0);
    const cola = `${resto.slice(0, corte)})))`;
    expect(cola).not.toBe(tareasR.slice(i));
    const soloNube = tareasR.slice(0, i) + cola;
    expect(await guardianTras(reemplazar("config_ia_tareas_chk", soloNube))).toContain("config_ia_tareas_chk");
  });

  it("falla si config_ia_usa_chk vuelve a exigir el tope con nube", async () => {
    const vieja = def(anterior, "config_ia_usa_chk");
    expect(vieja).toContain("topeMensualUsd");
    expect(await guardianTras(reemplazar("config_ia_usa_chk", vieja))).toContain("config_ia_usa_chk");
  });

  it("falla si config_ia_tareas_chk vuelve a la de antes (sin RECOMENDACION)", async () => {
    const vieja = def(anterior, "config_ia_tareas_chk");
    expect(vieja).not.toContain("RECOMENDACION");
    expect(await guardianTras(reemplazar("config_ia_tareas_chk", vieja))).toContain("config_ia_tareas_chk");
  });

  it("falla si a RECOMENDACION se le quita el COALESCE (una sin «activo» entraría)", async () => {
    const sinCoalesce = tareasR.replace(/COALESCE\((jsonb_typeof\(\("tareas"->'RECOMENDACION'\)->'activo'\) = 'boolean'), false\)/, "$1");
    expect(sinCoalesce).not.toBe(tareasR);
    expect(await guardianTras(reemplazar("config_ia_tareas_chk", sinCoalesce))).toContain("config_ia_tareas_chk");
  });
});

// Frente B (B5, revisión): el enum TipoResumenIa es parte del esquema: M1 le agrega SIMULACION. Si falta, sobra o cambia de lugar
// una etiqueta, el despliegue se detiene (los valores de un enum no se pueden quitar con un DROP: se vigilan sus etiquetas y su orden).
describe("guardián del esquema: enum TipoResumenIa", () => {
  it("control: en la base recién migrada el guardián pasa con DIARIO, REGLAS, ESCENARIOS y SIMULACION, en ese orden", async () => {
    const etiquetas = await db.$queryRaw<{ e: string }[]>`SELECT e.enumlabel::text AS e FROM pg_enum e WHERE e.enumtypid = to_regtype('"TipoResumenIa"') ORDER BY e.enumsortorder`;
    expect(etiquetas.map((x) => x.e)).toEqual(["DIARIO", "REGLAS", "ESCENARIOS", "SIMULACION", "RECOMENDACION"]);
    expect(await guardianTras([])).toBeNull();
  });

  it.each([
    ["falta SIMULACION (se le cambia el nombre)", [`ALTER TYPE "TipoResumenIa" RENAME VALUE 'SIMULACION' TO 'SIMULACION_X'`]],
    ["falta RECOMENDACION (se le cambia el nombre)", [`ALTER TYPE "TipoResumenIa" RENAME VALUE 'RECOMENDACION' TO 'RECOMENDACION_X'`]],
    ["sobra una etiqueta", [`ALTER TYPE "TipoResumenIa" ADD VALUE 'OTRA'`]],
    ["se cambia el orden de las etiquetas", [
      `ALTER TYPE "TipoResumenIa" RENAME VALUE 'REGLAS' TO 'TMP'`,
      `ALTER TYPE "TipoResumenIa" RENAME VALUE 'RECOMENDACION' TO 'REGLAS'`,
      `ALTER TYPE "TipoResumenIa" RENAME VALUE 'TMP' TO 'RECOMENDACION'`,
    ]],
  ])("falla si %s", async (_n, romper) => {
    expect(await guardianTras(romper)).toContain("TipoResumenIa");
  });
});

// DIV-USD: el enum Moneda (COP y USD, en ese orden) y el CHECK que deja el USD solo para los decretos: si una etiqueta falta, sobra o cambia de
// lugar, o si una tabla pierde su `moneda = 'COP'`, el despliegue se detiene.
describe("guardián del esquema: enum Moneda y el CHECK de COP en las demás tablas", () => {
  it("control: la base recién migrada tiene COP y USD, en ese orden, y el guardián pasa", async () => {
    const etiquetas = await db.$queryRaw<{ e: string }[]>`SELECT e.enumlabel::text AS e FROM pg_enum e WHERE e.enumtypid = to_regtype('"Moneda"') ORDER BY e.enumsortorder`;
    expect(etiquetas.map((x) => x.e)).toEqual(["COP", "USD"]);
    expect(await guardianTras([])).toBeNull();
  });

  it.each([
    ["falta USD (se le cambia el nombre)", [`ALTER TYPE "Moneda" RENAME VALUE 'USD' TO 'USD_X'`]],
    ["sobra una etiqueta", [`ALTER TYPE "Moneda" ADD VALUE 'EUR'`]],
  ])("falla si %s", async (_n, romper) => {
    expect(await guardianTras(romper)).toContain("Moneda");
  });

  it.each(["instrumento", "movimiento_caja", "orden", "dividendo", "ajuste_caja", "precio_cierre"])("falla si %s pierde su CHECK de moneda COP", async (tabla) => {
    expect(await guardianTras([`ALTER TABLE "${tabla}" DROP CONSTRAINT "${tabla}_moneda_cop_chk"`])).toContain(`${tabla}_moneda_cop_chk`);
  });
});

// Fase E (O5): tarifa_comision. Si una migración o un DROP le quita la solo inserción, la hora que pone la base, la
// unicidad de la versión o una CHECK, o si la función del instante cambia, el despliegue se detiene.
describe("guardián del esquema: tarifa_comision", () => {
  it.each([
    ["el disparador de solo inserción", ['DROP TRIGGER "tarifa_comision_solo_insercion" ON "tarifa_comision"'], "tarifa_comision_solo_insercion"],
    ["el disparador del instante", ['DROP TRIGGER "tarifa_comision_instante" ON "tarifa_comision"'], "tarifa_comision_instante"],
    ["la unicidad de la versión", ['DROP INDEX "tarifa_comision_version_key"'], "tarifa_comision_version_key"],
    ["la CHECK de los cargos", ['ALTER TABLE "tarifa_comision" DROP CONSTRAINT "tarifa_comision_cargos_chk"'], "tarifa_comision_cargos_chk"],
    ["la CHECK del porcentaje", ['ALTER TABLE "tarifa_comision" DROP CONSTRAINT "tarifa_comision_porcentaje_chk"'], "tarifa_comision_porcentaje_chk"],
    ["la llave del autor", ['ALTER TABLE "tarifa_comision" DROP CONSTRAINT "tarifa_comision_autorId_fkey"'], "tarifa_comision_autorId_fkey"],
  ])("falla si se borra %s", async (_n, romper, nombre) => {
    expect(await guardianTras(romper)).toContain(nombre);
  });

  it("falla si la CHECK de los montos se afloja (otro techo)", async () => {
    const otra = 'ALTER TABLE "tarifa_comision" ADD CONSTRAINT "tarifa_comision_montos_chk" CHECK ("minimoPorOrden" >= 0 AND "fijoPorOrden" >= 0)';
    expect(await guardianTras(['ALTER TABLE "tarifa_comision" DROP CONSTRAINT "tarifa_comision_montos_chk"', otra])).toContain("tarifa_comision_montos_chk");
  });

  it("falla si la función del instante cambia de código o pasa a SECURITY DEFINER", async () => {
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_tarifa_comision_instante"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$`;
    expect(await guardianTras([reemplazo])).toContain("inv_tarifa_comision_instante");
    expect(await guardianTras(['ALTER FUNCTION "inv_tarifa_comision_instante"() SECURITY DEFINER'])).toContain("inv_tarifa_comision_instante");
  });

  it("falla si el disparador de solo inserción queda deshabilitado", async () => {
    expect(await guardianTras(['ALTER TABLE "tarifa_comision" DISABLE TRIGGER "tarifa_comision_solo_insercion"'])).toContain("tarifa_comision");
  });
});

// Precios cada minuto: precio_intradia. Si una migración o un DROP le quita un disparador, la unicidad, una CHECK, o si
// una de sus funciones cambia o pasa a SECURITY DEFINER, el despliegue se detiene.
describe("guardián del esquema: precio_intradia", () => {
  it.each([
    ["el disparador de la inserción", ['DROP TRIGGER "precio_intradia_insercion" ON "precio_intradia"'], "precio_intradia_insercion"],
    ["el disparador del retiro", ['DROP TRIGGER "precio_intradia_retiro" ON "precio_intradia"'], "precio_intradia_retiro"],
    ["la unicidad (sin duplicados)", ['DROP INDEX "precio_intradia_instrumentoId_instante_fuente_key"'], "precio_intradia_instrumentoId_instante_fuente_key"],
    ["la CHECK del precio", ['ALTER TABLE "precio_intradia" DROP CONSTRAINT "precio_intradia_precio_chk"'], "precio_intradia_precio_chk"],
    ["la CHECK de la fuente", ['ALTER TABLE "precio_intradia" DROP CONSTRAINT "precio_intradia_fuente_chk"'], "precio_intradia_fuente_chk"],
    ["la llave de la especie", ['ALTER TABLE "precio_intradia" DROP CONSTRAINT "precio_intradia_instrumentoId_fkey"'], "precio_intradia_instrumentoId_fkey"],
  ])("falla si se borra %s", async (_n, romper, nombre) => {
    expect(await guardianTras(romper)).toContain(nombre);
  });

  it("falla si la CHECK del precio se afloja", async () => {
    const otra = 'ALTER TABLE "precio_intradia" ADD CONSTRAINT "precio_intradia_precio_chk" CHECK ("precio" > -1)';
    expect(await guardianTras(['ALTER TABLE "precio_intradia" DROP CONSTRAINT "precio_intradia_precio_chk"', otra])).toContain("precio_intradia_precio_chk");
  });

  it("falla si una de sus funciones cambia de código, pierde el search_path o pasa a SECURITY DEFINER", async () => {
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_precio_intradia_retiro"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$ BEGIN RETURN OLD; END; $$`;
    expect(await guardianTras([reemplazo])).toContain("inv_precio_intradia_retiro");
    expect(await guardianTras(['ALTER FUNCTION "inv_precio_intradia_insercion"() SECURITY DEFINER'])).toContain("inv_precio_intradia_insercion");
    expect(await guardianTras(['ALTER FUNCTION "inv_precio_intradia_retiro"() RESET search_path'])).toContain("inv_precio_intradia_retiro");
  });

  it("falla si un disparador queda deshabilitado", async () => {
    expect(await guardianTras(['ALTER TABLE "precio_intradia" DISABLE TRIGGER "precio_intradia_retiro"'])).toContain("precio_intradia");
  });
});

// El último negocio de la meta de Yahoo: precio_negocio. Mismo guardián que precio_intradia: si una migración o un DROP le quita un
// disparador, la unicidad, una CHECK o la llave, o si una de sus funciones cambia, pierde el search_path o pasa a SECURITY DEFINER,
// el despliegue se detiene.
describe("guardián del esquema: precio_negocio", () => {
  it.each([
    ["el disparador de la inserción", ['DROP TRIGGER "precio_negocio_insercion" ON "precio_negocio"'], "precio_negocio_insercion"],
    ["el disparador del retiro", ['DROP TRIGGER "precio_negocio_retiro" ON "precio_negocio"'], "precio_negocio_retiro"],
    ["la unicidad (sin duplicados)", ['DROP INDEX "precio_negocio_instrumentoId_instante_fuente_key"'], "precio_negocio_instrumentoId_instante_fuente_key"],
    ["la CHECK del precio", ['ALTER TABLE "precio_negocio" DROP CONSTRAINT "precio_negocio_precio_chk"'], "precio_negocio_precio_chk"],
    ["la CHECK de la fuente", ['ALTER TABLE "precio_negocio" DROP CONSTRAINT "precio_negocio_fuente_chk"'], "precio_negocio_fuente_chk"],
    ["la llave de la especie", ['ALTER TABLE "precio_negocio" DROP CONSTRAINT "precio_negocio_instrumentoId_fkey"'], "precio_negocio_instrumentoId_fkey"],
    ["la llave primaria", ['ALTER TABLE "precio_negocio" DROP CONSTRAINT "precio_negocio_pkey"'], "precio_negocio_pkey"],
  ])("falla si se borra %s", async (_n, romper, nombre) => {
    expect(await guardianTras(romper)).toContain(nombre);
  });

  it("falla si la CHECK del precio se afloja", async () => {
    const otra = 'ALTER TABLE "precio_negocio" ADD CONSTRAINT "precio_negocio_precio_chk" CHECK ("precio" > -1)';
    expect(await guardianTras(['ALTER TABLE "precio_negocio" DROP CONSTRAINT "precio_negocio_precio_chk"', otra])).toContain("precio_negocio_precio_chk");
  });

  it("falla si una de sus funciones cambia de código, pierde el search_path o pasa a SECURITY DEFINER", async () => {
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_precio_negocio_insercion"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$ BEGIN RETURN NEW; END; $$`;
    expect(await guardianTras([reemplazo])).toContain("inv_precio_negocio_insercion");
    expect(await guardianTras(['ALTER FUNCTION "inv_precio_negocio_insercion"() SECURITY DEFINER'])).toContain("inv_precio_negocio_insercion");
    expect(await guardianTras(['ALTER FUNCTION "inv_precio_negocio_retiro"() RESET search_path'])).toContain("inv_precio_negocio_retiro");
  });

  it("falla si un disparador queda deshabilitado", async () => {
    expect(await guardianTras(['ALTER TABLE "precio_negocio" DISABLE TRIGGER "precio_negocio_retiro"'])).toContain("precio_negocio");
  });
});

// Las correcciones registradas del pedido final: correccion_precio_intradia. Si una migración o un DROP le quita un disparador, la unicidad,
// una CHECK o la llave, o si una de sus funciones cambia, pierde el search_path o pasa a SECURITY DEFINER, el despliegue se detiene.
describe("guardián del esquema: correccion_precio_intradia", () => {
  const T = "correccion_precio_intradia";
  it.each([
    ["el disparador de la inserción", [`DROP TRIGGER "${T}_insercion" ON "${T}"`], `${T}_insercion`],
    ["el disparador del retiro", [`DROP TRIGGER "${T}_retiro" ON "${T}"`], `${T}_retiro`],
    ["la unicidad (cadena lineal)", [`DROP INDEX "${T}_precioIntradiaId_secuencia_key"`], `${T}_precioIntradiaId_secuencia_key`],
    ["la CHECK del precio", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_precio_chk"`], `${T}_precio_chk`],
    ["la CHECK de la secuencia", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_secuencia_chk"`], `${T}_secuencia_chk`],
    ["la CHECK de precio distinto del anterior", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_cambio_chk"`], `${T}_cambio_chk`],
    ["la CHECK de la fuente", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_fuente_chk"`], `${T}_fuente_chk`],
    ["la llave de la barra", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_precioIntradiaId_fkey"`], `${T}_precioIntradiaId_fkey`],
    ["la llave primaria", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_pkey"`], `${T}_pkey`],
  ])("falla si se borra %s", async (_n, romper, nombre) => {
    expect(await guardianTras(romper)).toContain(nombre);
  });

  it("falla si la CHECK del cambio se afloja", async () => {
    const otra = `ALTER TABLE "${T}" ADD CONSTRAINT "${T}_cambio_chk" CHECK (true)`;
    expect(await guardianTras([`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_cambio_chk"`, otra])).toContain(`${T}_cambio_chk`);
  });

  it("falla si una de sus funciones cambia de código, pierde el search_path o pasa a SECURITY DEFINER", async () => {
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_${T}_insercion"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$ BEGIN RETURN NEW; END; $$`;
    expect(await guardianTras([reemplazo])).toContain(`inv_${T}_insercion`);
    expect(await guardianTras([`ALTER FUNCTION "inv_${T}_insercion"() SECURITY DEFINER`])).toContain(`inv_${T}_insercion`);
    expect(await guardianTras([`ALTER FUNCTION "inv_${T}_retiro"() RESET search_path`])).toContain(`inv_${T}_retiro`);
  });

  it("falla si una de sus funciones deja de ser VOLATILE (STABLE o IMMUTABLE congelarían la lectura de la cadena)", async () => {
    expect(await guardianTras([`ALTER FUNCTION "inv_${T}_insercion"() STABLE`])).toContain(`inv_${T}_insercion`);
    expect(await guardianTras([`ALTER FUNCTION "inv_precio_negocio_retiro"() IMMUTABLE`])).toContain("inv_precio_negocio_retiro");
  });

  it("falla si un disparador queda deshabilitado", async () => {
    expect(await guardianTras([`ALTER TABLE "${T}" DISABLE TRIGGER "${T}_retiro"`])).toContain(T);
    expect(await guardianTras([`ALTER TABLE "${T}" DISABLE TRIGGER "${T}_insercion"`])).toContain(T);
  });
});

// Alertas: umbral_version, alerta y alerta_vista. Si una migración o un DROP les quita un disparador, un índice de
// deduplicación, una CHECK o una llave, o si una de sus funciones cambia, pierde el search_path o pasa a SECURITY DEFINER,
// el despliegue se detiene (rojo por mutación: cada caso rompe una cosa y el guardián la nombra).
describe("guardián del esquema: alertas", () => {
  it.each([
    ["el disparador de la inserción de alerta", ['DROP TRIGGER "alerta_insercion" ON "alerta"'], "alerta_insercion"],
    ["la solo inserción de alerta", ['DROP TRIGGER "alerta_solo_insercion" ON "alerta"'], "alerta_solo_insercion"],
    ["la solo inserción de alerta_vista", ['DROP TRIGGER "alerta_vista_solo_insercion" ON "alerta_vista"'], "alerta_vista_solo_insercion"],
    ["el disparador del dueño en alerta_vista", ['DROP TRIGGER "alerta_vista_insercion" ON "alerta_vista"'], "alerta_vista_insercion"],
    ["el disparador del instante de umbral_version", ['DROP TRIGGER "umbral_version_instante" ON "umbral_version"'], "umbral_version_instante"],
    ["la solo inserción de umbral_version", ['DROP TRIGGER "umbral_version_solo_insercion" ON "umbral_version"'], "umbral_version_solo_insercion"],
    ["el índice de deduplicación por clave", ['DROP INDEX "alerta_clave_key"'], "alerta_clave_key"],
    ["el índice de una por decreto", ['DROP INDEX "alerta_decreto_key"'], "alerta_decreto_key"],
    ["la unicidad de la vista por alerta", ['DROP INDEX "alerta_vista_alertaId_key"'], "alerta_vista_alertaId_key"],
    ["la unicidad de la versión de umbrales", ['DROP INDEX "umbral_version_version_key"'], "umbral_version_version_key"],
    ["la CHECK de coherencia por tipo", ['ALTER TABLE "alerta" DROP CONSTRAINT "alerta_coherencia_chk"'], "alerta_coherencia_chk"],
    ["la CHECK de los tipos", ['ALTER TABLE "alerta" DROP CONSTRAINT "alerta_tipo_chk"'], "alerta_tipo_chk"],
    ["la CHECK del rango de cerca", ['ALTER TABLE "umbral_version" DROP CONSTRAINT "umbral_version_cerca_chk"'], "umbral_version_cerca_chk"],
    ["el disparador del autor de umbral_version", ['DROP TRIGGER "umbral_version_autor" ON "umbral_version"'], "umbral_version_autor"],
    ["la CHECK de la referencia", ['ALTER TABLE "alerta" DROP CONSTRAINT "alerta_referencia_chk"'], "alerta_referencia_chk"],
    ["la CHECK de esFechaEx", ['ALTER TABLE "alerta" DROP CONSTRAINT "alerta_esfechaex_chk"'], "alerta_esfechaex_chk"],
    ["la CHECK del dato y su hora de traída", ['ALTER TABLE "alerta" DROP CONSTRAINT "alerta_instante_chk"'], "alerta_instante_chk"],
    ["la llave de la regla", ['ALTER TABLE "alerta" DROP CONSTRAINT "alerta_reglaId_fkey"'], "alerta_reglaId_fkey"],
    ["la llave del decreto", ['ALTER TABLE "alerta" DROP CONSTRAINT "alerta_decretoId_fkey"'], "alerta_decretoId_fkey"],
    ["la llave del usuario de la vista", ['ALTER TABLE "alerta_vista" DROP CONSTRAINT "alerta_vista_usuarioId_fkey"'], "alerta_vista_usuarioId_fkey"],
  ])("falla si se borra %s", async (_n, romper, nombre) => {
    expect(await guardianTras(romper)).toContain(nombre);
  });

  it("falla si un rango se afloja o el índice de la clave cambia (definición exacta)", async () => {
    const otra = 'ALTER TABLE "umbral_version" ADD CONSTRAINT "umbral_version_cerca_chk" CHECK ("alertaCercaPct" >= 0.5 AND "alertaCercaPct" <= 50)';
    expect(await guardianTras(['ALTER TABLE "umbral_version" DROP CONSTRAINT "umbral_version_cerca_chk"', otra])).toContain("umbral_version_cerca_chk");
    // Con la base en la clave, el índice sería más débil (un cruce en el intradía y otro en el cierre entrarían los dos).
    const conBase = 'CREATE UNIQUE INDEX "alerta_clave_key" ON "alerta"("dia", "tipo", COALESCE("instrumentoId", \'-\'), COALESCE("reglaId", \'-\'), COALESCE("sentido", \'-\'), "base") WHERE "tipo" <> \'FECHA_EX\'';
    expect(await guardianTras(['DROP INDEX "alerta_clave_key"', conBase])).toContain("alerta_clave_key");
  });

  it("falla si una de sus funciones cambia de código, pierde el search_path o pasa a SECURITY DEFINER", async () => {
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_alerta_insercion"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$ BEGIN RETURN NEW; END; $$`;
    expect(await guardianTras([reemplazo])).toContain("inv_alerta_insercion");
    expect(await guardianTras(['ALTER FUNCTION "inv_alerta_insercion"() SECURITY DEFINER'])).toContain("inv_alerta_insercion");
    expect(await guardianTras(['ALTER FUNCTION "inv_alerta_vista_insercion"() RESET search_path'])).toContain("inv_alerta_vista_insercion");
    expect(await guardianTras(['ALTER FUNCTION "inv_alerta_vista_insercion"() SECURITY DEFINER'])).toContain("inv_alerta_vista_insercion");
    expect(await guardianTras(['ALTER FUNCTION "inv_umbral_version_instante"() RESET search_path'])).toContain("inv_umbral_version_instante");
    expect(await guardianTras(['ALTER FUNCTION "inv_umbral_version_autor"() RESET search_path'])).toContain("inv_umbral_version_autor");
    expect(await guardianTras(['ALTER FUNCTION "inv_umbral_version_autor"() SECURITY DEFINER'])).toContain("inv_umbral_version_autor");
  });

  it("falla si un disparador queda deshabilitado", async () => {
    for (const [tabla, disparador] of [["alerta", "alerta_insercion"], ["alerta_vista", "alerta_vista_insercion"], ["umbral_version", "umbral_version_instante"]]) {
      expect(await guardianTras([`ALTER TABLE "${tabla}" DISABLE TRIGGER "${disparador}"`])).toContain(tabla);
    }
  });

  it("falla si inv_alertas (o inv_app) es miembro del dueño de las tablas de las alertas", async () => {
    for (const rol of ["inv_alertas", "inv_app"]) {
      const sql = [
        `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${rol}') THEN CREATE ROLE ${rol} NOLOGIN; END IF; END $$`,
        `DO $$ BEGIN EXECUTE format('GRANT %I TO ${rol}', (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'public.alerta'::regclass)); END $$`,
      ];
      const error = await guardianTras(sql);
      expect(error, rol).toMatch(new RegExp(`rol con privilegios del dueño ${rol} en alerta\\b`));
    }
  });
});

// El historial de dividendos de Yahoo: dividendo_yahoo. Si una migración o un DROP le quita un disparador, la unicidad, una CHECK o la llave, o si
// una de sus funciones cambia, pierde el search_path o pasa a SECURITY DEFINER, el despliegue se detiene.
describe("guardián del esquema: dividendo_yahoo", () => {
  const T = "dividendo_yahoo";
  it.each([
    ["el disparador de la inserción", [`DROP TRIGGER "${T}_insercion" ON "${T}"`], `${T}_insercion`],
    ["el disparador del retiro", [`DROP TRIGGER "${T}_retiro" ON "${T}"`], `${T}_retiro`],
    ["la unicidad (sin duplicados)", [`DROP INDEX "${T}_instrumentoId_instante_valor_fuente_key"`], `${T}_instrumentoId_instante_valor_fuente_key`],
    ["la CHECK del valor", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_valor_chk"`], `${T}_valor_chk`],
    ["la CHECK de la fuente", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_fuente_chk"`], `${T}_fuente_chk`],
    ["la llave de la especie", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_instrumentoId_fkey"`], `${T}_instrumentoId_fkey`],
    ["la llave primaria", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_pkey"`], `${T}_pkey`],
  ])("falla si se borra %s", async (_n, romper, nombre) => {
    expect(await guardianTras(romper)).toContain(nombre);
  });

  it("falla si la CHECK del valor se afloja", async () => {
    const otra = `ALTER TABLE "${T}" ADD CONSTRAINT "${T}_valor_chk" CHECK ("valor" > -1)`;
    expect(await guardianTras([`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_valor_chk"`, otra])).toContain(`${T}_valor_chk`);
  });

  it("falla si una de sus funciones cambia de código, pierde el search_path o pasa a SECURITY DEFINER", async () => {
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_${T}_retiro"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$ BEGIN RETURN NEW; END; $$`;
    expect(await guardianTras([reemplazo])).toContain(`inv_${T}_retiro`);
    expect(await guardianTras([`ALTER FUNCTION "inv_${T}_insercion"() SECURITY DEFINER`])).toContain(`inv_${T}_insercion`);
    expect(await guardianTras([`ALTER FUNCTION "inv_${T}_retiro"() RESET search_path`])).toContain(`inv_${T}_retiro`);
    expect(await guardianTras([`ALTER FUNCTION "inv_${T}_insercion"() STABLE`])).toContain(`inv_${T}_insercion`);
  });

  it("falla si un disparador queda deshabilitado", async () => {
    expect(await guardianTras([`ALTER TABLE "${T}" DISABLE TRIGGER "${T}_retiro"`])).toContain(T);
    expect(await guardianTras([`ALTER TABLE "${T}" DISABLE TRIGGER "${T}_insercion"`])).toContain(T);
  });
});

// D-038 R1: simulacion_guardada. Si una migración o un DROP le quita un disparador (el de TRUNCATE y el de solo inserción, sobre todo), el índice del
// número, una CHECK o la llave, o si una de sus funciones cambia, pierde el search_path o pasa a SECURITY DEFINER, o si un disparador se deshabilita,
// el despliegue se detiene («disparador sobrante» incluido: lo que la migración crea y el guardián no lista).
describe("guardián del esquema: simulacion_guardada", () => {
  const T = "simulacion_guardada";
  it.each([
    ["el disparador de TRUNCATE", [`DROP TRIGGER "${T}_sin_truncate" ON "${T}"`], `${T}_sin_truncate`],
    ["el disparador de solo inserción", [`DROP TRIGGER "${T}_solo_insercion" ON "${T}"`], `${T}_solo_insercion`],
    ["el disparador de la inserción (solo el dueño)", [`DROP TRIGGER "${T}_insercion" ON "${T}"`], `${T}_insercion`],
    ["el índice único del número", [`DROP INDEX "${T}_numero_key"`], `${T}_numero_key`],
    ["la CHECK del número", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_numero_chk"`], `${T}_numero_chk`],
    ["la CHECK de la fuente del precio", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_fuente_chk"`], `${T}_fuente_chk`],
    ["la CHECK del tamaño", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_tamano_chk"`], `${T}_tamano_chk`],
    ["la llave del usuario", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_usuarioId_fkey"`], `${T}_usuarioId_fkey`],
    ["la llave primaria", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_pkey"`], `${T}_pkey`],
  ])("falla si se borra %s", async (_n, romper, nombre) => {
    expect(await guardianTras(romper)).toContain(nombre);
  });

  it("falla si se deshabilita el disparador de TRUNCATE o el de solo inserción (también el de la inserción)", async () => {
    for (const d of ["sin_truncate", "solo_insercion", "insercion"]) {
      expect(await guardianTras([`ALTER TABLE "${T}" DISABLE TRIGGER "${T}_${d}"`]), d).toContain(T);
    }
  });

  it("falla si un disparador queda en modo réplica (R): la base lo saltaría con session_replication_role = replica", async () => {
    expect(await guardianTras([`ALTER TABLE "${T}" ENABLE REPLICA TRIGGER "${T}_sin_truncate"`])).toContain(T);
  });

  it("falla si hay un disparador de más sobre la tabla (sobrante)", async () => {
    const sobrante = [
      `CREATE FUNCTION "inv_simulacion_otra"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$`,
      `CREATE TRIGGER "${T}_sobrante" BEFORE INSERT ON "${T}" FOR EACH ROW EXECUTE FUNCTION "inv_simulacion_otra"()`,
    ];
    expect(await guardianTras(sobrante)).toContain(`${T}_sobrante`);
  });

  it("falla si una CHECK se afloja (definición exacta)", async () => {
    const otra = `ALTER TABLE "${T}" ADD CONSTRAINT "${T}_numero_chk" CHECK ("numero" >= 0)`;
    expect(await guardianTras([`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_numero_chk"`, otra])).toContain(`${T}_numero_chk`);
  });

  it("falla si la llave del usuario cambia su ON DELETE (CASCADE borraría la auditoría con el usuario)", async () => {
    const romper = [
      `ALTER TABLE "${T}" DROP CONSTRAINT "${T}_usuarioId_fkey"`,
      `ALTER TABLE "${T}" ADD CONSTRAINT "${T}_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE RESTRICT`,
    ];
    expect(await guardianTras(romper)).toContain(`${T}_usuarioId_fkey`);
  });

  it("falla si una de sus funciones cambia de código, pierde el search_path o pasa a SECURITY DEFINER", async () => {
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_${T}_inmutable"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$ BEGIN RETURN NEW; END; $$`;
    expect(await guardianTras([reemplazo])).toContain(`inv_${T}_inmutable`);
    expect(await guardianTras([`ALTER FUNCTION "inv_${T}_inmutable"() SECURITY DEFINER`])).toContain(`inv_${T}_inmutable`);
    expect(await guardianTras([`ALTER FUNCTION "inv_${T}_insercion"() SECURITY DEFINER`])).toContain(`inv_${T}_insercion`);
    expect(await guardianTras([`ALTER FUNCTION "inv_${T}_inmutable"() RESET search_path`])).toContain(`inv_${T}_inmutable`);
    expect(await guardianTras([`ALTER FUNCTION "inv_${T}_insercion"() RESET search_path`])).toContain(`inv_${T}_insercion`);
  });

  it("falla si un rol de servicio (inv_app, inv_ia, inv_precios, inv_alertas, inv_lectura) es miembro del dueño de la tabla", async () => {
    for (const rol of ["inv_app", "inv_ia", "inv_precios", "inv_alertas", "inv_lectura"]) {
      const sql = [
        `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${rol}') THEN CREATE ROLE ${rol} NOLOGIN; END IF; END $$`,
        `DO $$ BEGIN EXECUTE format('GRANT %I TO ${rol}', (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'public.${T}'::regclass)); END $$`,
      ];
      expect(await guardianTras(sql), rol).toMatch(new RegExp(`rol con privilegios del dueño ${rol} en ${T}\\b`));
    }
  });
});

// D-039 F1 · umbral_senal_version. Cada caso rompe una cosa y el guardián la nombra; y «pasa sin cambios» con la tabla y su v1 sembrada.
describe("guardián del esquema: umbral_senal_version (D-039)", () => {
  const T = "umbral_senal_version";
  it("pasa sin cambios con la tabla presente (la tabla existe y trae su v1)", async () => {
    const v = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${T} WHERE version = 1`);
    expect(Number(v[0]!.n)).toBe(1);
    expect(await guardianTras([])).toBeNull();
  });

  it.each([
    ["la solo inserción", [`DROP TRIGGER "${T}_solo_insercion" ON "${T}"`], `${T}_solo_insercion`],
    ["el disparador de la hora", [`DROP TRIGGER "${T}_instante" ON "${T}"`], `${T}_instante`],
    ["el disparador del autor", [`DROP TRIGGER "${T}_autor" ON "${T}"`], `${T}_autor`],
    ["la unicidad de la versión", [`DROP INDEX "${T}_version_key"`], `${T}_version_key`],
    ["la CHECK de la versión", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_version_chk"`], `${T}_version_chk`],
    ["la CHECK del dividendo", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_dividendo_chk"`], `${T}_dividendo_chk`],
    ["la CHECK de la comisión", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_comision_chk"`], `${T}_comision_chk`],
    ["la CHECK de la historia", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_historia_chk"`], `${T}_historia_chk`],
    ["la CHECK de las puntas", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_puntas_chk"`], `${T}_puntas_chk`],
    ["la CHECK de la banda de las puntas", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_banda_chk"`], `${T}_banda_chk`],
    ["la CHECK de la tolerancia de la banda", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_banda_tolerancia_chk"`], `${T}_banda_tolerancia_chk`],
    ["la CHECK del motivo", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_motivo_chk"`], `${T}_motivo_chk`],
    ["la CHECK del autor nulo solo en la v1", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_autor_chk"`], `${T}_autor_chk`],
    ["la llave del autor", [`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_autorId_fkey"`], `${T}_autorId_fkey`],
  ])("falla si se borra %s", async (_n, romper, nombre) => {
    expect(await guardianTras(romper)).toContain(nombre);
  });

  it("falla si un rango se afloja o la CHECK del autor se cambia (definición exacta)", async () => {
    const floja = `ALTER TABLE "${T}" ADD CONSTRAINT "${T}_comision_chk" CHECK ("comisionPctAviso" >= 0.10 AND "comisionPctAviso" <= 50)`;
    expect(await guardianTras([`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_comision_chk"`, floja])).toContain(`${T}_comision_chk`);
    const autor = `ALTER TABLE "${T}" ADD CONSTRAINT "${T}_autor_chk" CHECK ("autorId" IS NOT NULL OR "version" >= 1)`;
    expect(await guardianTras([`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_autor_chk"`, autor])).toContain(`${T}_autor_chk`);
  });

  it("falla si la CHECK de la tolerancia se afloja (definición exacta) o si falta la columna de la tolerancia", async () => {
    const floja = `ALTER TABLE "${T}" ADD CONSTRAINT "${T}_banda_tolerancia_chk" CHECK ("puntasBandaToleranciaPct" >= 0 AND "puntasBandaToleranciaPct" <= 5)`;
    expect(await guardianTras([`ALTER TABLE "${T}" DROP CONSTRAINT "${T}_banda_tolerancia_chk"`, floja])).toContain(`${T}_banda_tolerancia_chk`);
    expect(await guardianTras([`ALTER TABLE "${T}" DROP COLUMN "puntasBandaToleranciaPct"`])).toContain("puntasBandaToleranciaPct");
  });

  it("falla si una de sus funciones pierde el search_path o pasa a SECURITY DEFINER, o cambia de código", async () => {
    for (const f of ["inv_umbral_senal_version_instante", "inv_umbral_senal_version_autor", "inv_umbral_senal_version_secuencia"]) {
      expect(await guardianTras([`ALTER FUNCTION "${f}"() RESET search_path`])).toContain(f);
      expect(await guardianTras([`ALTER FUNCTION "${f}"() SECURITY DEFINER`])).toContain(f);
    }
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_umbral_senal_version_autor"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$ BEGIN RETURN NEW; END; $$`;
    expect(await guardianTras([reemplazo])).toContain("inv_umbral_senal_version_autor");
  });

  it("falla si se borra el disparador de la secuencia de versiones", async () => {
    expect(await guardianTras([`DROP TRIGGER "${T}_secuencia" ON "${T}"`])).toContain(`${T}_secuencia`);
  });

  it("falla si cambia el tipo de una columna (entero a decimal, o la escala del decimal)", async () => {
    expect(await guardianTras([`ALTER TABLE "${T}" ALTER COLUMN "dividendoDiasAviso" TYPE numeric(5,2)`])).toContain(`${T}.dividendoDiasAviso`);
    expect(await guardianTras([`ALTER TABLE "${T}" ALTER COLUMN "comisionPctAviso" TYPE numeric(6,3)`])).toContain(`${T}.comisionPctAviso`);
    expect(await guardianTras([`ALTER TABLE "${T}" ALTER COLUMN "puntasBandaPct" TYPE double precision`])).toContain(`${T}.puntasBandaPct`);
    expect(await guardianTras([`ALTER TABLE "${T}" ALTER COLUMN "puntasBandaToleranciaPct" TYPE double precision`])).toContain(`${T}.puntasBandaToleranciaPct`);
    expect(await guardianTras([`ALTER TABLE "${T}" ALTER COLUMN "puntasBandaToleranciaPct" TYPE numeric(6,3)`])).toContain(`${T}.puntasBandaToleranciaPct`);
  });

  it("falla si un disparador queda deshabilitado", async () => {
    for (const d of [`${T}_instante`, `${T}_autor`, `${T}_secuencia`, `${T}_solo_insercion`]) {
      expect(await guardianTras([`ALTER TABLE "${T}" DISABLE TRIGGER "${d}"`]), d).toContain(T);
    }
  });

  it("falla si inv_app, inv_alertas, inv_ia, inv_precios o inv_lectura es miembro del dueño de la tabla (exención del dueño)", async () => {
    for (const rol of ["inv_app", "inv_alertas", "inv_lectura"]) {
      const sql = [
        `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${rol}') THEN CREATE ROLE ${rol} NOLOGIN; END IF; END $$`,
        `DO $$ BEGIN EXECUTE format('GRANT %I TO ${rol}', (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'public.${T}'::regclass)); END $$`,
      ];
      expect(await guardianTras(sql), rol).toMatch(new RegExp(`rol con privilegios del dueño ${rol} en ${T}\\b`));
    }
  });
});

// D-039 E3' T1 · privilegios.sql usa `ON ALL TABLES IN SCHEMA public`, que alcanza también a las tablas foráneas (relkind 'f'). El guardián corre
// antes y aborta si hay una en public. Todo dentro de la transacción de guardianTras (ROLLBACK): CREATE FOREIGN DATA WRAPPER sin manejador, el servidor
// y la tabla foránea no necesitan ninguna extensión y no se llegan a consultar.
describe("guardián del esquema: tablas foráneas en public", () => {
  const fdw = ["CREATE FOREIGN DATA WRAPPER fdw_e3_prueba", "CREATE SERVER srv_e3_prueba FOREIGN DATA WRAPPER fdw_e3_prueba"];

  it("falla si hay una tabla foránea en public, y dice cuál", async () => {
    const error = await guardianTras([...fdw, "CREATE FOREIGN TABLE public.foranea_e3_prueba (a integer) SERVER srv_e3_prueba"]);
    expect(error).toContain("tabla foránea en public");
    expect(error).toContain("foranea_e3_prueba");
  });

  it("nombra todas las tablas foráneas de public, ordenadas", async () => {
    const error = await guardianTras([
      ...fdw,
      "CREATE FOREIGN TABLE public.foranea_e3_b (a integer) SERVER srv_e3_prueba",
      "CREATE FOREIGN TABLE public.foranea_e3_a (a integer) SERVER srv_e3_prueba",
    ]);
    expect(error).toContain("foranea_e3_a, foranea_e3_b");
  });

  it("pasa si la tabla foránea está en otro esquema (privilegios.sql solo alcanza a public)", async () => {
    expect(await guardianTras(["CREATE SCHEMA otro_e3_prueba", ...fdw, "CREATE FOREIGN TABLE otro_e3_prueba.foranea_e3_prueba (a integer) SERVER srv_e3_prueba"])).toBeNull();
  });
});

// La TRM por el servicio (migración *_series_trm_precios): el disparador valor_serie_oficial_rol acota a inv_precios y exime al dueño. Sin él, con otra función
// (otro código, SECURITY DEFINER, otro search_path), deshabilitado, o con inv_app o inv_precios como miembros del dueño de la tabla, la serie oficial quedaría abierta.
describe("guardián del esquema: valor_serie_oficial_rol (la TRM de inv_precios)", () => {
  const T = "valor_serie_oficial";
  const D = "valor_serie_oficial_rol";
  const F = "inv_valor_serie_oficial_rol";

  it("pasa sin cambios con el disparador y la función presentes", async () => {
    const filas = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM pg_trigger WHERE tgname = '${D}' AND tgrelid = 'public.${T}'::regclass AND tgenabled = 'O'`);
    expect(Number(filas[0]!.n)).toBe(1);
    expect(await guardianTras([])).toBeNull();
  });

  it("falla si falta el disparador, queda deshabilitado o solo para réplica, o cambia a otros eventos", async () => {
    expect(await guardianTras([`DROP TRIGGER "${D}" ON "${T}"`])).toContain(D);
    expect(await guardianTras([`ALTER TABLE "${T}" DISABLE TRIGGER "${D}"`])).toContain(D);
    expect(await guardianTras([`ALTER TABLE "${T}" ENABLE REPLICA TRIGGER "${D}"`])).toContain(D);
    const soloInsercion = [`DROP TRIGGER "${D}" ON "${T}"`, `CREATE TRIGGER "${D}" BEFORE INSERT ON "${T}" FOR EACH ROW EXECUTE FUNCTION "${F}"()`];
    expect(await guardianTras(soloInsercion)).toContain(D);
  });

  it("falla si a la tabla le sobra un disparador", async () => {
    expect(await guardianTras([`CREATE TRIGGER "intruso_serie" BEFORE INSERT ON "${T}" FOR EACH ROW EXECUTE FUNCTION "${F}"()`])).toContain("intruso_serie");
  });

  it("falla si la función cambia de código, pasa a SECURITY DEFINER o cambia su search_path", async () => {
    const reemplazo = `CREATE OR REPLACE FUNCTION "${F}"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$ BEGIN RETURN NEW; END; $$`;
    expect(await guardianTras([reemplazo])).toContain(F);
    expect(await guardianTras([`ALTER FUNCTION "${F}"() SECURITY DEFINER`])).toContain(F);
    expect(await guardianTras([`ALTER FUNCTION "${F}"() SET search_path = pg_catalog, public, pg_temp`])).toContain(F);
    expect(await guardianTras([`ALTER FUNCTION "${F}"() RESET search_path`])).toContain(F);
  });

  it("falla si inv_app o inv_precios es miembro del dueño de valor_serie_oficial (la exención del dueño sería la de ellos)", async () => {
    for (const rol of ["inv_app", "inv_precios"]) {
      const sql = [
        `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${rol}') THEN CREATE ROLE ${rol} NOLOGIN; END IF; END $$`,
        `DO $$ BEGIN EXECUTE format('GRANT %I TO ${rol}', (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'public.${T}'::regclass)); END $$`,
      ];
      expect(await guardianTras(sql), rol).toMatch(new RegExp(`rol con privilegios del dueño ${rol} en ${T}\\b`));
    }
  });
});

describe("guardián del esquema: la columna \"dominioEmisor\" de instrumento (D-042)", () => {
  it("falla si la columna se borra (la referencia del emisor se compararía contra nada)", async () => {
    expect(await guardianTras(['ALTER TABLE "instrumento" DROP COLUMN "dominioEmisor" CASCADE'])).toMatch(/dominioEmisor|instrumento_dominio_emisor_chk/);
  });

  it("falla si el CHECK del dominio se cambia por uno que lo deja pasar todo (aunque se llame igual)", async () => {
    const romper = ['ALTER TABLE "instrumento" DROP CONSTRAINT "instrumento_dominio_emisor_chk"', 'ALTER TABLE "instrumento" ADD CONSTRAINT "instrumento_dominio_emisor_chk" CHECK (true)'];
    expect(await guardianTras(romper)).toContain("instrumento_dominio_emisor_chk");
  });

  it("falla si el CHECK queda sin validar (NOT VALID)", async () => {
    const romper = [
      'ALTER TABLE "instrumento" DROP CONSTRAINT "instrumento_dominio_emisor_chk"',
      `ALTER TABLE "instrumento" ADD CONSTRAINT "instrumento_dominio_emisor_chk" CHECK ("dominioEmisor" IS NULL OR "dominioEmisor" ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$') NOT VALID`,
    ];
    expect(await guardianTras(romper)).toContain("instrumento_dominio_emisor_chk");
  });

  it("falla si se agrega un disparador sobre instrumento que cambie lo que vale como dominio (la lista de disparadores del guardián es cerrada)", async () => {
    const romper = [
      `CREATE FUNCTION inv_falso_dominio() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$`,
      'CREATE TRIGGER "instrumento_falso_dominio" BEFORE UPDATE ON "instrumento" FOR EACH ROW EXECUTE FUNCTION inv_falso_dominio()',
    ];
    expect(await guardianTras(romper)).toContain("instrumento_falso_dominio");
  });
});
