// construir-imagen.sh <sha>: en el Mac, desde `git archive` (nunca la carpeta de trabajo), con
// npm audit de producción, buildx linux/amd64 sin attestations, las dos imágenes con la etiqueta revision,
// y opcionalmente el .tar con su sha256 para verificarlo en el VPS antes de `docker load`.
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { carpetaTemporal, correr, crearFalsos, crearRepo, entorno } from "./falsos";

// Cada prueba corre scripts de bash con varios procesos: con la suite en paralelo puede pasar de 5 s.
vi.setConfig({ testTimeout: 60_000 });

const COPIAR = ["scripts/construir-imagen.sh", "scripts/produccion-comun.sh", "Dockerfile", ".dockerignore", "package.json", "package-lock.json"];

const GB_EN_KB = 1024 * 1024;
const REGISTRO = 'printf \'%s\\n\' "$(basename "$0")$(for a in "$@"; do printf \'\\t%s\' "$a"; done)" >>"$FALSO_REGISTRO"';

/**
 * Dobles propios de esta prueba, en la carpeta `bin` de la prueba (tapan a los versionados): uname, colima y df con el
 * espacio libre de FALSO_DF_KB (y FALSO_DF_RC), y un docker que atiende `image ls`, `image rm` y `ps -a` (limpieza) y
 * le pasa todo lo demás al docker versionado. Nada de esto toca el Docker real.
 */
function instalarDobles(bin: string, opciones: { uname: "Darwin" | "Linux"; colima: boolean }) {
  const escribir = (nombre: string, cuerpo: string) => {
    const ruta = path.join(bin, nombre);
    writeFileSync(ruta, `#!/usr/bin/env bash\n{ set +x; } 2>/dev/null\n${cuerpo}\n`);
    chmodSync(ruta, 0o755);
  };
  const salidaDf = `[ "\${FALSO_DF_RC:-0}" = 0 ] || exit "$FALSO_DF_RC"
printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/falso 900000000 1 %s 1%% /var/lib/docker\\n' "\${FALSO_DF_KB:-52428800}"`;
  escribir("uname", `printf '%s\\n' ${opciones.uname}`);
  if (opciones.colima) escribir("colima", `${REGISTRO}\n${salidaDf}`);
  escribir("df", `${REGISTRO}\n${salidaDf}`);
  escribir(
    "docker",
    `case "\${1:-} \${2:-}" in
  "image ls") ${REGISTRO}; printf '%b' "\${FALSO_IMAGENES_LS:-}"; exit 0 ;;
  "image rm") ${REGISTRO}; [ "\${FALSO_RM_FALLA:-}" != "\${3:-}" ] || exit 1; exit 0 ;;
esac
case "\${1:-}" in
  ps) ${REGISTRO}; printf '%b' "\${FALSO_CONTENEDORES:-}"; exit 0 ;;
esac
exec "$FALSO_FIJOS/docker" "$@"`,
  );
}

function preparar(extra: Record<string, string> = {}, opciones: { uname: "Darwin" | "Linux"; colima: boolean } = { uname: "Darwin", colima: true }) {
  const repo = crearRepo(COPIAR, { "comprometido.txt": "sí\n" });
  // Cambio sin commit en la carpeta de trabajo: NO debe entrar al contexto de la imagen.
  writeFileSync(path.join(repo.dir008, "sin-commit.txt"), "no\n");
  const tmp = carpetaTemporal("construir");
  const falsos = crearFalsos(tmp);
  instalarDobles(falsos.bin, opciones);
  const contexto = path.join(tmp, "contexto.txt");
  const env = entorno(falsos, { FALSO_SHA: repo.sha, FALSO_ID: `sha256:${"a".repeat(64)}`, FALSO_CONTEXTO: contexto, FALSO_FIJOS: falsos.fijos, TMPDIR: tmp, ...extra });
  return { repo, tmp, falsos, contexto, env, script: path.join(repo.dir008, "scripts/construir-imagen.sh") };
}

describe("construir-imagen.sh", () => {
  it("construye runner y migrador para linux/amd64 desde git archive del sha y por stdout imprime solo el ID", async () => {
    const { repo, falsos, contexto, env, script } = preparar();
    const r = await correr(script, [repo.sha], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe(`sha256:${"a".repeat(64)}\n`);
    const builds = falsos.llamadas().filter((l) => l[0] === "docker" && l[1] === "buildx");
    expect(builds).toHaveLength(3);
    for (const [target, etiqueta] of [["runner", "inv-008-app"], ["migrador", "inv-008-migrador"], ["vigia", "inv-008-vigia"]]) {
      const b = builds.find((l) => l.includes(target))!;
      expect(b).toEqual(
        expect.arrayContaining(["--platform", "linux/amd64", "--target", target, "--build-arg", `APP_VERSION=${repo.sha}`, "--provenance=false", "--sbom=false", "--load", "-t", `${etiqueta}:${repo.sha}`]),
      );
      expect(b.at(-1)).not.toBe(repo.dir008);
    }
    const listado = readFileSync(contexto, "utf8");
    expect(listado).toContain("comprometido.txt");
    expect(listado).toContain("Dockerfile");
    expect(listado).not.toContain("sin-commit.txt");
  });

  it("corre npm audit de producción en la copia y aborta antes del build si hay vulnerabilidades altas", async () => {
    const { repo, falsos, env, script } = preparar({ FALSO_AUDIT_RC: "1" });
    expect((await correr(script, [repo.sha], env)).status).not.toBe(0);
    const audit = falsos.llamadas().find((l) => l[0] === "npm")!;
    expect(audit).toEqual(["npm", "audit", "--omit=dev", "--audit-level=high"]);
    expect(falsos.llamadas().some((l) => l[1] === "buildx")).toBe(false);
  });

  for (const [nombre, sha] of [
    ["corto", "abc1234"],
    ["en mayúsculas", "A".repeat(40)],
    ["que no existe", "f".repeat(40)],
    ["con opciones", "--help"],
  ]) {
    it(`rechaza un sha ${nombre} sin construir nada`, async () => {
      const { falsos, env, script } = preparar();
      expect((await correr(script, [sha], env)).status).not.toBe(0);
      expect(falsos.llamadas().filter((l) => l[0] === "docker")).toEqual([]);
    });
  }

  it("aborta si la imagen no trae la etiqueta revision del sha", async () => {
    const { repo, env, script } = preparar({ FALSO_SHA: "0".repeat(40) });
    expect((await correr(script, [repo.sha], env)).status).not.toBe(0);
  });

  it("--guardar deja el .tar con las tres imágenes y su sha256 en la carpeta pedida", async () => {
    const { repo, tmp, falsos, env, script } = preparar();
    const destino = path.join(tmp, "envio");
    const r = await correr(script, [repo.sha, "--guardar", destino], env);
    expect(r.status, r.stderr).toBe(0);
    const tar = path.join(destino, `inv-008-${repo.sha}.tar`);
    expect(existsSync(tar)).toBe(true);
    expect(readFileSync(`${tar}.sha256`, "utf8")).toMatch(new RegExp(`^[0-9a-f]{64}  inv-008-${repo.sha}\\.tar\\n$`));
    expect(falsos.llamadas().find((l) => l[1] === "save")).toEqual(
      expect.arrayContaining(["save", "-o", tar, `inv-008-app:${repo.sha}`, `inv-008-migrador:${repo.sha}`, `inv-008-vigia:${repo.sha}`]),
    );
    expect(r.stdout).toBe(`sha256:${"a".repeat(64)}\n`);
  });

  it("no deja la copia temporal del código al terminar", async () => {
    const { repo, tmp, env, script } = preparar();
    await correr(script, [repo.sha], env);
    const restos = readFileSync(path.join(tmp, "contexto.txt"), "utf8");
    expect(restos.length).toBeGreaterThan(0);
    expect(readdirSync(tmp).filter((n) => n.startsWith("inv-008-imagen."))).toEqual([]);
  });

  describe("espacio libre del almacén de Docker (antes de construir)", () => {
    const construyo = (falsos: ReturnType<typeof preparar>["falsos"]) => falsos.llamadas().some((l) => l[0] === "docker" && l[1] === "buildx");

    it("con 9 GB libres se detiene con un mensaje que pide limpiar, sin construir ni borrar nada", async () => {
      const { repo, falsos, env, script } = preparar({ FALSO_DF_KB: String(9 * GB_EN_KB) });
      const r = await correr(script, [repo.sha], env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/9 GB/);
      expect(r.stderr).toMatch(/10 GB/);
      expect(r.stderr).toMatch(/limpie/i);
      expect(construyo(falsos)).toBe(false);
      expect(falsos.llamadas().some((l) => l[1] === "rm" || l[2] === "rm")).toBe(false);
    });

    it("con 11 GB libres construye", async () => {
      const { repo, falsos, env, script } = preparar({ FALSO_DF_KB: String(11 * GB_EN_KB) });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(falsos.llamadas().filter((l) => l[1] === "buildx")).toHaveLength(3);
    });

    it("con justo 10 GB libres construye (el umbral es «menos de 10»)", async () => {
      const { repo, env, script } = preparar({ FALSO_DF_KB: String(10 * GB_EN_KB) });
      expect((await correr(script, [repo.sha], env)).status).toBe(0);
    });

    it("en el Mac mide con colima ssh -- df -P /var/lib/docker (no con el df del Mac)", async () => {
      const { repo, falsos, env, script } = preparar();
      await correr(script, [repo.sha], env);
      const llamadas = falsos.llamadas();
      expect(llamadas).toContainEqual(["colima", "ssh", "--", "df", "-P", "/var/lib/docker"]);
      expect(llamadas.some((l) => l[0] === "df")).toBe(false);
    });

    it("en Linux sin colima mide con df -P /var/lib/docker directo", async () => {
      const { repo, falsos, env, script } = preparar({ FALSO_DF_KB: String(9 * GB_EN_KB) }, { uname: "Linux", colima: false });
      const r = await correr(script, [repo.sha], env);
      expect(falsos.llamadas()).toContainEqual(["df", "-P", "/var/lib/docker"]);
      expect(falsos.llamadas().some((l) => l[0] === "colima")).toBe(false);
      expect(r.status).not.toBe(0);
      expect(construyo(falsos)).toBe(false);
      const ok = preparar({ FALSO_DF_KB: String(11 * GB_EN_KB) }, { uname: "Linux", colima: false });
      expect((await correr(ok.script, [ok.repo.sha], ok.env)).status).toBe(0);
    });

    for (const [nombre, opciones] of [
      ["en el Mac", { uname: "Darwin", colima: true }],
      ["en Linux", { uname: "Linux", colima: false }],
    ] as const) {
      it(`si el comando de medir falla ${nombre}, se detiene: no construye a ciegas`, async () => {
        const { repo, falsos, env, script } = preparar({ FALSO_DF_RC: "1" }, opciones);
        const r = await correr(script, [repo.sha], env);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/no se pudo medir/i);
        expect(construyo(falsos)).toBe(false);
      });
    }

    it("si df responde algo que no es un número, se detiene", async () => {
      const { repo, falsos, env, script } = preparar({ FALSO_DF_KB: "mucho" });
      expect((await correr(script, [repo.sha], env)).status).not.toBe(0);
      expect(construyo(falsos)).toBe(false);
    });

    it("INV_ESPACIO_MIN_GB puede subir el umbral: con 11 GB y mínimo 20 se detiene", async () => {
      const { repo, falsos, env, script } = preparar({ FALSO_DF_KB: String(11 * GB_EN_KB), INV_ESPACIO_MIN_GB: "20" });
      const r = await correr(script, [repo.sha], env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/20 GB/);
      expect(construyo(falsos)).toBe(false);
    });

    for (const bajo of ["1", "0", "9"]) {
      it(`INV_ESPACIO_MIN_GB=${bajo} no baja el umbral de 10 GB: con 9 GB se detiene`, async () => {
        const { repo, falsos, env, script } = preparar({ FALSO_DF_KB: String(9 * GB_EN_KB), INV_ESPACIO_MIN_GB: bajo });
        expect((await correr(script, [repo.sha], env)).status).not.toBe(0);
        expect(construyo(falsos)).toBe(false);
      });
    }

    it("INV_ESPACIO_MIN_GB que no es un entero se rechaza sin construir", async () => {
      const { repo, falsos, env, script } = preparar({ INV_ESPACIO_MIN_GB: "-5" });
      expect((await correr(script, [repo.sha], env)).status).not.toBe(0);
      expect(construyo(falsos)).toBe(false);
    });
  });

  describe("limpieza de imágenes de 008 después de un build exitoso", () => {
    const PROD = "9a72351c";
    const largo = (n: number | string) => String(n).repeat(40).slice(0, 40);
    const fecha = (dia: number) => `2026-11-${String(dia).padStart(2, "0")} 10:00:00 +0000 UTC`;
    const fila = (repo: string, tag: string, id: string, dia: number) => `${repo}|${tag}|${id}|${fecha(dia)}`;
    // Las filas salen desordenadas a propósito: la limpieza ordena por fecha de creación, no por el orden del listado.
    function almacen() {
      const filas: string[] = [];
      for (const [repo, letra] of [["inv-008-app", "a"], ["inv-008-migrador", "b"], ["inv-008-vigia", "c"]] as const) {
        for (let n = 6; n >= 1; n--) filas.push(fila(repo, n === 1 && repo === "inv-008-app" ? PROD + "0".repeat(32) : largo(n) , `${letra}${n}`.padEnd(12, "0"), n));
      }
      filas.push(fila("pi-app", largo("e"), "eee000000000", 1));
      filas.push(fila("inv-008-app-otro", largo("e"), "eee100000000", 1));
      filas.push(fila("inv-008-precios", largo("e"), "eee200000000", 1));
      filas.push(fila("otro/inv-008-app", largo("e"), "eee300000000", 1));
      return filas.sort().reverse();
    }
    const borrados = (falsos: ReturnType<typeof preparar>["falsos"]) =>
      falsos.llamadas().filter((l) => l[0] === "docker" && l[1] === "image" && l[2] === "rm").map((l) => l.slice(3));

    it("deja las 3 últimas de cada repositorio, más la de producción y la que usa un contenedor; no toca lo ajeno", async () => {
      const { repo, falsos, env, script } = preparar({
        INV_TAG_PRODUCCION: PROD,
        FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n",
        FALSO_CONTENEDORES: `inv-008-migrador:${largo(2)}\\npi-app:${largo("e")}\\n`,
      });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toBe(`sha256:${"a".repeat(64)}\\n`);
      expect(borrados(falsos).map((a) => a[0]).sort()).toEqual(
        [
          `inv-008-app:${largo(2)}`, `inv-008-app:${largo(3)}`, // app: 4, 5 y 6 son las 3 últimas; la 1 es la de producción
          `inv-008-migrador:${largo(1)}`, `inv-008-migrador:${largo(3)}`, // migrador: la 2 la usa un contenedor
          `inv-008-vigia:${largo(1)}`, `inv-008-vigia:${largo(2)}`, `inv-008-vigia:${largo(3)}`,
        ].sort(),
      );
    });

    it("borra sin -f ni --force, una referencia repositorio:etiqueta por llamada, y nunca limpia caché, volúmenes ni prune", async () => {
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n" });
      await correr(script, [repo.sha], env);
      const rm = borrados(falsos);
      expect(rm.length).toBeGreaterThan(0);
      for (const args of rm) {
        expect(args).toHaveLength(1);
        expect(args[0]).toMatch(/^inv-008-(app|migrador|vigia):[0-9a-f]{40}$/);
      }
      const todo = falsos.llamadas().filter((l) => l[0] === "docker").flat();
      expect(todo).not.toContain("-f");
      expect(todo).not.toContain("--force");
      expect(todo).not.toContain("prune");
      expect(todo).not.toContain("volume");
      expect(todo).not.toContain("builder");
    });

    it("la limpieza va después del build", async () => {
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n" });
      await correr(script, [repo.sha], env);
      const ll = falsos.llamadas().map((l) => l.slice(0, 3).join(" "));
      expect(ll.lastIndexOf("docker buildx build")).toBeLessThan(ll.indexOf("docker image rm"));
    });

    it("sin INV_TAG_PRODUCCION no limpia nada, avisa, y el build igual termina bien", async () => {
      const { repo, falsos, env, script } = preparar({ FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n" });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(borrados(falsos)).toEqual([]);
      expect(r.stderr).toMatch(/INV_TAG_PRODUCCION/);
    });

    it("con un INV_TAG_PRODUCCION que no es un sha hexadecimal tampoco limpia", async () => {
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: "latest", FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n" });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(borrados(falsos)).toEqual([]);
    });

    it("si no se puede saber qué contenedores usan imágenes (ps falla), no borra nada", async () => {
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n" });
      // El ps del doble no falla: se reemplaza por uno que sí.
      writeFileSync(path.join(falsos.bin, "docker"), `#!/usr/bin/env bash\n{ set +x; } 2>/dev/null\n${REGISTRO}\n[ "\${1:-}" != ps ] || exit 1\n[ "\${1:-} \${2:-}" != "image ls" ] || { printf '%b' "$FALSO_IMAGENES_LS"; exit 0; }\nexec "$FALSO_FIJOS/docker" "$@"\n`);
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(borrados(falsos)).toEqual([]);
    });

    it("un rm que falla se registra y se sigue: el script termina bien e imprime el ID", async () => {
      const { repo, falsos, env, script } = preparar({
        INV_TAG_PRODUCCION: PROD,
        FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n",
        FALSO_RM_FALLA: `inv-008-app:${largo(2)}`,
      });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toBe(`sha256:${"a".repeat(64)}\\n`);
      expect(r.stderr).toContain(`inv-008-app:${largo(2)}`);
      expect(borrados(falsos)).toHaveLength(7); // las 7 se intentaron, aunque una falló
    });

    it("si el build falla no limpia nada", async () => {
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n", FALSO_BUILD_RC: "1" });
      expect((await correr(script, [repo.sha], env)).status).not.toBe(0);
      expect(borrados(falsos)).toEqual([]);
    });

    it("no toca imágenes <none> ni etiquetas vacías", async () => {
      const filas = [...almacen(), fila("inv-008-app", "<none>", "ddd000000000", 1), fila("inv-008-app", "", "ddd100000000", 1)];
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: filas.join("\\n") + "\\n" });
      await correr(script, [repo.sha], env);
      for (const [ref] of borrados(falsos)) expect(ref).toMatch(/:[0-9a-f]{40}$/);
    });
  });
});
