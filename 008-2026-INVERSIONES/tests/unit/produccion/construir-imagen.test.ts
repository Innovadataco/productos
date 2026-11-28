// construir-imagen.sh <sha>: en el Mac, desde `git archive` (nunca la carpeta de trabajo), con
// npm audit de producción, buildx linux/amd64 sin attestations, las dos imágenes con la etiqueta revision,
// y opcionalmente el .tar con su sha256 para verificarlo en el VPS antes de `docker load`.
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { carpetaTemporal, correr, crearFalsos, crearRepo, entorno, rutaEnPath } from "./falsos";

// Cada prueba corre scripts de bash con varios procesos: con la suite en paralelo puede pasar de 5 s.
vi.setConfig({ testTimeout: 60_000 });

const COPIAR = ["scripts/construir-imagen.sh", "scripts/produccion-comun.sh", "Dockerfile", ".dockerignore", "package.json", "package-lock.json"];

const GB_EN_KB = 1024 * 1024;
// Anota «modo ruta» de cada archivo del contexto (último argumento de buildx) en FALSO_MODOS; stat GNU y, si no, BSD.
const MODOS = `find "\${!#}" -type f | while IFS= read -r f; do printf '%s %s\\n' "$(stat -c %a "$f" 2>/dev/null || stat -f %Lp "$f")" "$f"; done >>"$FALSO_MODOS"`;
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
  // colima ssh -- sudo fstrim ...: se registra y responde FALSO_FSTRIM_SALIDA con el código FALSO_FSTRIM_RC (nunca toca la VM real).
  const salidaFstrim = `printf '%s\\n' "\${FALSO_FSTRIM_SALIDA:-}"; exit "\${FALSO_FSTRIM_RC:-0}"`;
  if (opciones.colima) escribir("colima", `${REGISTRO}\ncase " $* " in *" fstrim "*) ${salidaFstrim} ;; esac\n${salidaDf}`);
  // Sin Colima en la prueba: un doble que solo registra y sale con 127, para que el colima real del Mac nunca reciba una llamada.
  if (!opciones.colima) escribir("colima", `${REGISTRO}\nexit 127`);
  escribir("df", `${REGISTRO}\n${salidaDf}`);
  escribir(
    "docker",
    `case "\${1:-} \${2:-}" in
  "image ls") ${REGISTRO}; printf '%b' "\${FALSO_IMAGENES_LS:-}"; exit 0 ;;
  "image rm") ${REGISTRO}; [ "\${FALSO_RM_FALLA:-}" != "\${3:-}" ] || exit 1; exit 0 ;;
esac
case "\${1:-}" in
  buildx) [ -z "\${FALSO_MODOS:-}" ] || ${MODOS} ;;
  info) ${REGISTRO}; [ "\${FALSO_INFO_RC:-0}" = 0 ] || exit "$FALSO_INFO_RC"; printf '%s\\n' "\${FALSO_DOCKER_ROOT-}"; exit 0 ;;
  ps)
    ${REGISTRO}
    [ -z "\${FALSO_PS_FALLA:-}" ] || exit 1
    for a in "$@"; do
      case "$a" in ancestor=*) printf '%b' "\${FALSO_ANCESTROS:-}" | grep -qxF -- "\${a#ancestor=}" && printf 'cid%s\\n' "$$" ;; esac
    done
    exit 0 ;;
esac
exec "$FALSO_FIJOS/docker" "$@"`,
  );
}

type Extra = Record<string, string | ((sha: string) => string)>;

function preparar(extra: Extra = {}, opciones: { uname: "Darwin" | "Linux"; colima: boolean } = { uname: "Darwin", colima: true }) {
  const repo = crearRepo(COPIAR, { "comprometido.txt": "sí\n" });
  // Cambio sin commit en la carpeta de trabajo: NO debe entrar al contexto de la imagen.
  writeFileSync(path.join(repo.dir008, "sin-commit.txt"), "no\n");
  const tmp = carpetaTemporal("construir");
  const falsos = crearFalsos(tmp);
  instalarDobles(falsos.bin, opciones);
  const contexto = path.join(tmp, "contexto.txt");
  const resueltos = Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, typeof v === "function" ? v(repo.sha) : v]));
  const env = entorno(falsos, { DOCKER_HOST: "", DOCKER_CONTEXT: "", FALSO_SHA: repo.sha, FALSO_ID: `sha256:${"a".repeat(64)}`, FALSO_CONTEXTO: contexto, FALSO_FIJOS: falsos.fijos, TMPDIR: tmp, ...resueltos });
  return { repo, tmp, falsos, contexto, env, script: path.join(repo.dir008, "scripts/construir-imagen.sh") };
}

describe("candado: las pruebas nunca llegan a un colima ni a un docker reales", () => {
  for (const opciones of [
    { uname: "Darwin", colima: true },
    { uname: "Darwin", colima: false },
    { uname: "Linux", colima: true },
    { uname: "Linux", colima: false },
  ] as const) {
    it(`con ${opciones.uname} y colima ${opciones.colima}, colima y docker salen de los dobles`, () => {
      const { falsos, env } = preparar({}, opciones);
      for (const nombre of ["colima", "docker"]) {
        const ruta = rutaEnPath(env, nombre);
        expect(ruta, nombre).not.toBe("");
        expect([falsos.bin, falsos.fijos].some((d) => path.dirname(ruta) === d), `${nombre} resuelve a ${ruta}`).toBe(true);
      }
    });
  }

  it("el doble de colima ausente sale con 127 y deja registrada la llamada", () => {
    const { falsos, env } = preparar({}, { uname: "Linux", colima: false });
    const r = spawnSync(path.join(falsos.bin, "colima"), ["ssh", "--", "true"], { env: env as NodeJS.ProcessEnv });
    expect(r.status).toBe(127);
    expect(falsos.llamadas()).toContainEqual(["colima", "ssh", "--", "true"]);
  });
});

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

    it("en el Mac mide con colima ssh -- df -Pk /var/lib/docker (no con el df del Mac)", async () => {
      const { repo, falsos, env, script } = preparar();
      await correr(script, [repo.sha], env);
      const llamadas = falsos.llamadas();
      expect(llamadas).toContainEqual(["colima", "ssh", "--", "df", "-Pk", "/var/lib/docker"]);
      expect(llamadas.some((l) => l[0] === "df")).toBe(false);
    });

    it("en Linux sin colima mide con df -Pk /var/lib/docker directo", async () => {
      const { repo, falsos, env, script } = preparar({ FALSO_DF_KB: String(9 * GB_EN_KB) }, { uname: "Linux", colima: false });
      const r = await correr(script, [repo.sha], env);
      expect(falsos.llamadas()).toContainEqual(["df", "-Pk", "/var/lib/docker"]);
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

    describe("data-root real y Docker apuntado a otro lado", () => {
      const raiz = ["docker", "info", "--format", "{{.DockerRootDir}}"];
      it("en el Mac mide la ruta que dice docker info (DockerRootDir), no una fija", async () => {
        const { repo, falsos, env, script } = preparar({ FALSO_DOCKER_ROOT: "/mnt/datos/docker" });
        const r = await correr(script, [repo.sha], env);
        expect(r.status, r.stderr).toBe(0);
        expect(falsos.llamadas()).toContainEqual(raiz);
        expect(falsos.llamadas()).toContainEqual(["colima", "ssh", "--", "df", "-Pk", "/mnt/datos/docker"]);
      });

      it("en Linux mide esa ruta con df -Pk directo", async () => {
        const { repo, falsos, env, script } = preparar({ FALSO_DOCKER_ROOT: "/srv/docker" }, { uname: "Linux", colima: false });
        const r = await correr(script, [repo.sha], env);
        expect(r.status, r.stderr).toBe(0);
        expect(falsos.llamadas()).toContainEqual(["df", "-Pk", "/srv/docker"]);
      });

      for (const [nombre, extra] of [
        ["docker info falla", { FALSO_INFO_RC: "1" }],
        ["docker info responde vacío", { FALSO_DOCKER_ROOT: "" }],
      ] as const) {
        it(`si ${nombre}, cae a /var/lib/docker`, async () => {
          const { repo, falsos, env, script } = preparar({ ...extra });
          const r = await correr(script, [repo.sha], env);
          expect(r.status, r.stderr).toBe(0);
          expect(falsos.llamadas()).toContainEqual(["colima", "ssh", "--", "df", "-Pk", "/var/lib/docker"]);
        });
      }

      for (const mala of ["relativa/docker", "/var/lib/do cker", "/a;b", "/x$(id)", "/x`id`", "/x\ty", "/"]) {
        it(`una ruta rara (${JSON.stringify(mala)}) detiene el script antes de medir y de construir`, async () => {
          const { repo, falsos, env, script } = preparar({ FALSO_DOCKER_ROOT: mala });
          const r = await correr(script, [repo.sha], env);
          expect(r.status).not.toBe(0);
          expect(falsos.llamadas().some((l) => l[0] === "colima" || l[0] === "df")).toBe(false);
          expect(construyo(falsos)).toBe(false);
        });
      }

      for (const variable of ["DOCKER_HOST", "DOCKER_CONTEXT"]) {
        it(`en el Mac, con ${variable} puesta, se detiene antes de medir: mediría un disco y construiría en otro`, async () => {
          const { repo, falsos, env, script } = preparar({ [variable]: "otro" });
          const r = await correr(script, [repo.sha], env);
          expect(r.status).not.toBe(0);
          expect(r.stderr).toContain(variable);
          expect(falsos.llamadas().some((l) => l[0] === "colima" || l[0] === "df")).toBe(false);
          expect(construyo(falsos)).toBe(false);
        });
      }

      it("en Linux DOCKER_HOST no se revisa (el df es directo)", async () => {
        const { repo, env, script } = preparar({ DOCKER_HOST: "unix:///run/docker.sock" }, { uname: "Linux", colima: false });
        expect((await correr(script, [repo.sha], env)).status).toBe(0);
      });
    });
  });

  describe("limpieza de imágenes de 008 después de un build exitoso", () => {
    const PROD = "9a72351c" + "0".repeat(32);
    const INV_REPOS = ["inv-008-app", "inv-008-migrador", "inv-008-vigia"] as const;
    const largo = (n: number | string) => String(n).repeat(40).slice(0, 40);
    const fecha = (dia: number) => `2026-11-${String(dia).padStart(2, "0")} 10:00:00 +0000 UTC`;
    const fila = (repo: string, tag: string, id: string, dia: number) => `${repo}|${tag}|${id}|${fecha(dia)}`;
    // Las filas salen desordenadas a propósito: la limpieza ordena por fecha de creación, no por el orden del listado.
    function almacen() {
      const filas: string[] = [];
      for (const [repo, letra] of [["inv-008-app", "a"], ["inv-008-migrador", "b"], ["inv-008-vigia", "c"]] as const) {
        for (let n = 6; n >= 1; n--) filas.push(fila(repo, n === 1 && repo === "inv-008-app" ? PROD : largo(n), `${letra}${n}`.padEnd(12, "0"), n));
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
        FALSO_ANCESTROS: `inv-008-migrador:${largo(2)}\\npi-app:${largo("e")}\\n`,
      });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toBe(`sha256:${"a".repeat(64)}\n`);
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
      for (const prohibido of ["--force", "prune", "volume", "builder", "system"]) expect(todo).not.toContain(prohibido);
      for (const args of rm) expect(args).not.toContain("-f");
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

    for (const [nombre, tag] of [
      ["un tag de 8 hex", "9a72351c"],
      ["un tag de 39 hex", "9a".repeat(19) + "9"],
      ["un tag de 41 hex", "9a".repeat(20) + "9"],
      ["un tag de 40 caracteres con mayúsculas", "9A".repeat(20)],
    ] as const) {
      it(`con ${nombre} en INV_TAG_PRODUCCION no limpia y avisa`, async () => {
        const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: tag, FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n" });
        const r = await correr(script, [repo.sha], env);
        expect(r.status, r.stderr).toBe(0);
        expect(borrados(falsos)).toEqual([]);
        expect(r.stderr).toMatch(/INV_TAG_PRODUCCION/);
      });
    }

    for (const faltante of INV_REPOS) {
      it(`con 40 hex que no existe como ${faltante}:<tag> no limpia y avisa cuál falta`, async () => {
        const { repo, falsos, env, script } = preparar({
          INV_TAG_PRODUCCION: PROD,
          FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n",
          FALSO_IMAGEN_FALTA: `${faltante}:${PROD}`,
        });
        const r = await correr(script, [repo.sha], env);
        expect(r.status, r.stderr).toBe(0);
        expect(r.stdout).toBe(`sha256:${"a".repeat(64)}\n`);
        expect(borrados(falsos)).toEqual([]);
        expect(r.stderr).toContain(`${faltante}:${PROD}`);
      });
    }

    it("con 40 hex que existe en los tres repositorios limpia y conserva la de producción", async () => {
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n" });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      const inspeccionadas = falsos.llamadas().filter((l) => l[1] === "image" && l[2] === "inspect").map((l) => l.at(-1));
      for (const nombre of INV_REPOS) expect(inspeccionadas).toContain(`${nombre}:${PROD}`);
      expect(borrados(falsos).length).toBeGreaterThan(0);
      expect(borrados(falsos).map((a) => a[0])).not.toContain(`inv-008-app:${PROD}`);
    });

    it("la imagen recién construida se conserva aunque su CreatedAt sea más vieja que otras 3", async () => {
      const filasNuevas = (sha: string) => INV_REPOS.map((nombre, i) => `${nombre}|${sha}|nuevo${i}00000000|2026-10-15 10:00:00 +0000 UTC`);
      const { repo, falsos, env, script } = preparar({
        INV_TAG_PRODUCCION: PROD,
        FALSO_IMAGENES_LS: (sha: string) => [...almacen(), ...filasNuevas(sha)].join("\\n") + "\\n",
      });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      const refs = borrados(falsos).map((a) => a[0]);
      for (const nombre of INV_REPOS) expect(refs).not.toContain(`${nombre}:${repo.sha}`);
      expect(refs).toHaveLength(8); // lo mismo que sin la nueva: las demás siguen su regla
    });

    it("ordena por instante real, no por el texto de CreatedAt: fechas con distintos offsets", async () => {
      const f = (tag: string, id: string, cuando: string) => `inv-008-app|${tag}|${id}|${cuando}`;
      const filas = [
        f(largo("a"), "aaa000000000", "2026-11-10 23:00:00 -0500 -05"), // 11-11 04:00 UTC: la más nueva
        f(largo("b"), "bbb000000000", "2026-11-11 03:00:00 +0000 UTC"), // 11-11 03:00 UTC
        f(largo("c"), "ccc000000000", "2026-11-11 08:00:00 +0900 JST"), // 11-10 23:00 UTC (como texto parece la más nueva)
        f(largo("d"), "ddd000000000", "2026-11-10 20:00:00 +0000 UTC"), // 11-10 20:00 UTC: la más vieja
        f(largo("e"), "eee000000000", "2026-11-10 23:30:00 -0100 -01"), // 11-11 00:30 UTC
      ];
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: [filas[2], filas[3], filas[0], filas[4], filas[1]].join("\\n") + "\\n" });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(borrados(falsos).map((a) => a[0]).sort()).toEqual([`inv-008-app:${largo("c")}`, `inv-008-app:${largo("d")}`].sort());
    });

    it("un CreatedAt que no se puede leer detiene la limpieza entera (no adivina el orden)", async () => {
      const filas = [...almacen(), "inv-008-app|" + largo("f") + "|fff000000000|ayer por la tarde"];
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: filas.join("\\n") + "\\n" });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(borrados(falsos)).toEqual([]);
      expect(r.stderr).toMatch(/NO se limpian/);
    });

    it("«en uso» se pregunta por candidata con docker ps -a -q --filter ancestor=<repo:tag>: un contenedor creado con inv-008-app (latest implícito) protege inv-008-app:latest", async () => {
      const filas = [...almacen(), fila("inv-008-app", "latest", "lll000000000", 1), fila("inv-008-migrador", "latest", "mmm000000000", 1)];
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: filas.join("\\n") + "\\n", FALSO_ANCESTROS: "inv-008-app:latest\\n" });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(falsos.llamadas()).toContainEqual(["docker", "ps", "-a", "-q", "--filter", "ancestor=inv-008-app:latest"]);
      const refs = borrados(falsos).map((a) => a[0]);
      expect(refs).not.toContain("inv-008-app:latest");
      expect(refs).toContain("inv-008-migrador:latest"); // sin contenedor: la misma regla sí la borra
    });

    it("un tag que ya no es candidato (de las 3 últimas o de producción) no se pregunta ni se borra", async () => {
      const { repo, falsos, env, script } = preparar({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: almacen().join("\\n") + "\\n" });
      await correr(script, [repo.sha], env);
      const preguntadas = falsos.llamadas().filter((l) => l[1] === "ps").map((l) => l.at(-1));
      expect(preguntadas).not.toContain(`ancestor=inv-008-app:${PROD}`);
      expect(preguntadas).not.toContain(`ancestor=inv-008-app:${largo(6)}`);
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
      writeFileSync(path.join(falsos.bin, "docker"), `#!/usr/bin/env bash\n{ set +x; } 2>/dev/null\n${REGISTRO}\n[ "\${1:-}" != ps ] || exit 1\n[ "\${1:-}" != info ] || exit 1\n[ "\${1:-} \${2:-}" != "image ls" ] || { printf '%b' "$FALSO_IMAGENES_LS"; exit 0; }\nexec "$FALSO_FIJOS/docker" "$@"\n`);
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
      expect(r.stdout).toBe(`sha256:${"a".repeat(64)}\n`);
      expect(r.stderr).toContain(`inv-008-app:${largo(2)}`);
      expect(borrados(falsos)).toHaveLength(8); // sin contenedores, las 8 se intentaron, aunque una falló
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

  describe("fstrim de la VM de Colima después de limpiar las imágenes viejas", () => {
    const PROD = "9a72351c" + "0".repeat(32);
    const largo = (n: number) => String(n).repeat(40).slice(0, 40);
    const filas = () =>
      ["inv-008-app", "inv-008-migrador", "inv-008-vigia"].flatMap((repo) =>
        [6, 5, 4, 3, 2].map((n) => `${repo}|${largo(n)}|id${n}|2026-11-0${n} 10:00:00 +0000 UTC`),
      ).concat(["inv-008-app", "inv-008-migrador", "inv-008-vigia"].map((repo) => `${repo}|${PROD}|idprod000000|2026-11-01 10:00:00 +0000 UTC`));
    const base = (extra: Extra = {}) => ({ INV_TAG_PRODUCCION: PROD, FALSO_IMAGENES_LS: filas().join("\\n") + "\\n", ...extra });
    const fstrims = (falsos: ReturnType<typeof preparar>["falsos"]) => falsos.llamadas().filter((l) => l[0] === "colima" && l.includes("fstrim"));

    it("en Colima corre exactamente `colima ssh -- sudo timeout 300 fstrim -v /var/lib/docker`, una sola vez", async () => {
      const { repo, falsos, env, script } = preparar(base());
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(fstrims(falsos)).toEqual([["colima", "ssh", "--", "sudo", "timeout", "300", "fstrim", "-v", "/var/lib/docker"]]);
      expect(r.stdout).toBe(`sha256:${"a".repeat(64)}\n`);
    });

    it("corre después de borrar las imágenes viejas, y en ese orden", async () => {
      const { repo, falsos, env, script } = preparar(base());
      await correr(script, [repo.sha], env);
      const ll = falsos.llamadas().map((l) => l.join(" "));
      const ultimoRm = ll.map((l, i) => (l.startsWith("docker image rm") ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
      const idxTrim = ll.findIndex((l) => l.includes("fstrim"));
      expect(ultimoRm).toBeGreaterThan(-1);
      expect(idxTrim).toBeGreaterThan(ultimoRm);
    });

    it("imprime lo que fstrim liberó", async () => {
      const salida = "/var/lib/docker: 21.3 GiB (22875447296 bytes) trimmed on /dev/vda1";
      const { repo, env, script } = preparar(base({ FALSO_FSTRIM_SALIDA: salida }));
      const r = await correr(script, [repo.sha], env);
      expect(r.stderr).toContain(salida);
      expect(r.stdout).not.toContain("trimmed");
    });

    it("si fstrim falla, avisa con claridad, sale con 0 e imprime el ID de la imagen", async () => {
      const { repo, falsos, env, script } = preparar(base({ FALSO_FSTRIM_RC: "1", FALSO_FSTRIM_SALIDA: "sudo: fallo falso" }));
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toBe(`sha256:${"a".repeat(64)}\n`);
      expect(r.stderr).toMatch(/fstrim/);
      expect(r.stderr).toMatch(/no se pudo|falló/);
      expect(fstrims(falsos)).toHaveLength(1);
    });

    it("si el tope de tiempo vence (timeout sale con 124) avisa, sale con 0 e imprime el ID", async () => {
      const { repo, falsos, env, script } = preparar(base({ FALSO_FSTRIM_RC: "124" }));
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toBe(`sha256:${"a".repeat(64)}\n`);
      expect(r.stderr).toMatch(/no se pudo correr fstrim/);
      expect(r.stderr).toMatch(/300 s/);
      expect(fstrims(falsos)).toHaveLength(1);
    });

    it("usa la misma raíz de Docker que mide el espacio, no una ruta fija", async () => {
      const { repo, falsos, env, script } = preparar(base({ FALSO_DOCKER_ROOT: "/mnt/datos/docker" }));
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(fstrims(falsos)).toEqual([["colima", "ssh", "--", "sudo", "timeout", "300", "fstrim", "-v", "/mnt/datos/docker"]]);
    });

    it("si docker info no da raíz, usa /var/lib/docker", async () => {
      const { repo, falsos, env, script } = preparar(base({ FALSO_INFO_RC: "1" }));
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(fstrims(falsos).map((l) => l.at(-1))).toEqual(["/var/lib/docker"]);
    });

    it("Darwin sin colima en el PATH: se detiene al medir el espacio, sin construir ni correr fstrim", async () => {
      const { repo, falsos, env, script } = preparar(base());
      rmSync(path.join(falsos.bin, "colima"), { force: true });
      // PATH sin el colima real del Mac: solo los dobles y los binarios del sistema (git, tar, awk).
      const sinColima = { ...env, PATH: `${falsos.bin}:${falsos.fijos}:/usr/bin:/bin` };
      expect(rutaEnPath(sinColima, "colima")).toBe("");
      const r = await correr(script, [repo.sha], sinColima);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/no se pudo medir el espacio libre/);
      expect(falsos.llamadas().some((l) => l[1] === "buildx" || l.includes("fstrim"))).toBe(false);
    });

    it("también corre cuando la limpieza se salta (sin INV_TAG_PRODUCCION)", async () => {
      const { repo, falsos, env, script } = preparar({ FALSO_IMAGENES_LS: filas().join("\\n") + "\\n" });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(fstrims(falsos)).toHaveLength(1);
    });

    it("fuera de Colima (Linux, VPS con Docker nativo) no lo corre y lo dice en una línea", async () => {
      const { repo, falsos, env, script } = preparar(base(), { uname: "Linux", colima: true });
      const r = await correr(script, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      expect(fstrims(falsos)).toEqual([]);
      expect(falsos.llamadas().some((l) => l.includes("fstrim"))).toBe(false);
      expect(r.stderr.split("\n").filter((l) => /fstrim/.test(l))).toHaveLength(1);
      expect(r.stderr).toMatch(/fstrim.*(no es Colima|omite|no se corre)/);
    });

    it("si el build falla no corre fstrim", async () => {
      const { repo, falsos, env, script } = preparar(base({ FALSO_BUILD_RC: "1" }));
      expect((await correr(script, [repo.sha], env)).status).not.toBe(0);
      expect(fstrims(falsos)).toEqual([]);
    });
  });

  describe("permisos del contexto de la imagen (el shell del Mac puede tener umask 077)", () => {
    // El script corre bajo `umask 077` (como un shell endurecido), con los dobles de git, docker y colima.
    function conUmask077(extra: Extra = {}) {
      const p = preparar({ ...extra });
      const modos = path.join(p.tmp, "modos.txt");
      const envolvente = path.join(p.tmp, "con-umask-077.sh");
      writeFileSync(envolvente, `umask 077\nexec bash "${p.script}" "$@"\n`);
      return { ...p, modos, envolvente, env: { ...p.env, FALSO_MODOS: modos } };
    }

    it("con umask 077 el contexto que ve docker build queda legible por otros (644), no en 600", async () => {
      const { repo, modos, envolvente, env } = conUmask077();
      const r = await correr(envolvente, [repo.sha], env);
      expect(r.status, r.stderr).toBe(0);
      const filas = readFileSync(modos, "utf8").trim().split("\n").map((l) => l.split(" "));
      expect(filas.length).toBeGreaterThan(3);
      for (const [modo, ruta] of filas) expect(modo, ruta).toMatch(/^[0-7][0-7][4567]$/);
      expect(filas.find(([, ruta]) => ruta.endsWith("/comprometido.txt"))![0]).toBe("644");
    });

    // Un `tar` doble extrae de verdad y después deja un elemento del contexto sin lectura para otros.
    function conTarRestrictivo(objetivo: string, modo: string) {
      const p = conUmask077();
      const tarReal = rutaEnPath({ ...p.env, PATH: process.env.PATH ?? "" }, "tar");
      const doble = path.join(p.falsos.bin, "tar");
      writeFileSync(
        doble,
        `#!/usr/bin/env bash\n"${tarReal}" "$@" || exit $?\nwhile [ $# -gt 0 ]; do [ "$1" = -C ] && d="$2"; shift; done\nchmod ${modo} "$d/008-2026-INVERSIONES/${objetivo}"\n`,
      );
      chmodSync(doble, 0o755);
      return p;
    }

    for (const [nombre, objetivo, modo] of [
      ["un archivo en 600", "package.json", "600"],
      ["una carpeta en 700", "scripts", "700"],
    ]) {
      it(`si tras extraer queda ${nombre}, se detiene con un mensaje claro antes de construir`, async () => {
        const { repo, falsos, envolvente, env } = conTarRestrictivo(objetivo, modo);
        const r = await correr(envolvente, [repo.sha], env);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toContain(objetivo);
        expect(r.stderr).toMatch(/legible|lectura/);
        expect(falsos.llamadas().some((l) => l[1] === "buildx")).toBe(false);
        expect(falsos.llamadas().some((l) => l[0] === "npm")).toBe(false);
      });
    }
  });

});
