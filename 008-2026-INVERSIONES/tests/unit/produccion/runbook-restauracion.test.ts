// Candado del runbook §6: la prueba de restauración mensual dice el comando que funciona en el Mac y sus avisos.
// Modelo vigente (decisión de Jelk, 22-12, verificada por el Líder): 008 usa la MISMA clave de respaldos que PI y BI.
// La pública es INV_AGE_PUBLICA; la privada compartida vive en un archivo en modo 600 del Mac
// (~/.config/idc-respaldos/respaldo-idc.age.key) y entra por redirección (`< "$K"`), no por el portapapeles. La clave
// vieja de 008 (inversiones-008.age.key) queda solo para respaldos hasta el diario del 22-12-2026. Exponer la
// compartida compromete tres productos: rotarla es capa común y la registra el Líder. Si alguien vuelve a poner
// `pbpaste`, afirma «solo 008», quita un aviso o el §2/el .env de ejemplo contradicen el modelo, falla.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ruta008 } from "./falsos";

const RUNBOOK = readFileSync(ruta008("docs/despliegue/produccion.md"), "utf8");

/** El bloque de la prueba mensual: desde su título hasta la sección siguiente (## 7). */
function pruebaMensual(): string {
  const inicio = RUNBOOK.indexOf("**Prueba de restauración mensual**");
  const fin = RUNBOOK.indexOf("\n## 7 ", inicio);
  expect(inicio, "falta la prueba de restauración mensual en el §6").toBeGreaterThan(-1);
  expect(fin, "la prueba mensual debe quedar dentro del §6").toBeGreaterThan(inicio);
  return RUNBOOK.slice(inicio, fin);
}

/** Lo que no puede aparecer en ningún lado del §6 (ni en la prueba mensual): el portapapeles y las frases de la clave a la antigua. */
const PROHIBIDOS: ReadonlyArray<string | RegExp> = [
  "pbpaste",
  "pbcopy",
  "Portapapeles Universal",
  /historial del portapapeles/,
  "nunca en un archivo",
  "nunca se guarda en un archivo",
  /clave maestra/i,
  /gestor de contraseñas/i,
  /no tiene otra copia/,
  /historial/i,
  /zsh/i,
];

function sinProhibidos(texto: string): void {
  for (const p of PROHIBIDOS) {
    if (typeof p === "string") expect(texto).not.toContain(p);
    else expect(texto).not.toMatch(p);
  }
}

/** Solo los bloques ```sh, unidos. */
function bloquesSh(texto: string): string {
  return [...texto.matchAll(/```sh\n([\s\S]*?)```/g)].map((m) => m[1] ?? "").join("\n");
}

/** El texto sin sus bloques ```sh (la prosa y el código en línea). */
function sinBloquesSh(texto: string): string {
  return texto.replace(/```sh\n[\s\S]*?```/g, "");
}

/** El paso `n` de la prueba mensual: desde «n. **» hasta el paso siguiente. */
function paso(n: number): string {
  const b = pruebaMensual();
  const inicio = b.indexOf(`\n${n}. **`);
  const fin = b.indexOf(`\n${n + 1}. **`, inicio);
  expect(inicio, `falta el paso ${n} de la prueba mensual`).toBeGreaterThan(-1);
  expect(fin, `el paso ${n} debe terminar antes del ${n + 1}`).toBeGreaterThan(inicio);
  return b.slice(inicio, fin);
}

/** La viñeta «**Copias de la privada:**» de la prueba mensual: hasta la línea en blanco, la siguiente viñeta de primer nivel («\n- ») o el siguiente paso numerado. */
function copiasDeLaPrivada(): string {
  const b = pruebaMensual();
  const inicio = b.indexOf("**Copias de la privada:**");
  expect(inicio, "falta la viñeta «Copias de la privada» en la prueba mensual").toBeGreaterThan(-1);
  const resto = b.slice(inicio);
  const corte = resto.search(/\n\n|\n- |\n\d+\. /);
  return corte === -1 ? resto : resto.slice(0, corte);
}

/** Una viñeta de la prueba mensual: desde su marca hasta la línea en blanco, la siguiente viñeta de primer nivel o el siguiente paso numerado. */
function vineta(marca: string): string {
  const b = pruebaMensual();
  const inicio = b.indexOf(marca);
  expect(inicio, `falta la viñeta «${marca}» en la prueba mensual`).toBeGreaterThan(-1);
  const resto = b.slice(inicio);
  const corte = resto.search(/\n\n|\n- |\n\d+\. /);
  return corte === -1 ? resto : resto.slice(0, corte);
}

/** El párrafo «**Clave de `age`.**» del §2, hasta la línea «**Rotación:**». */
function claveAgeS2(): string {
  const inicio = RUNBOOK.indexOf("**Clave de `age`.**");
  const fin = RUNBOOK.indexOf("**Rotación:**", inicio);
  expect(inicio, "falta el párrafo «Clave de age» del §2").toBeGreaterThan(-1);
  expect(fin, "el párrafo «Clave de age» debe terminar en «Rotación»").toBeGreaterThan(inicio);
  return RUNBOOK.slice(inicio, fin);
}

/** Todo el §6: desde su título hasta la sección siguiente (## 7). */
function seccion6(): string {
  const inicio = RUNBOOK.indexOf("## 6 ·");
  const fin = RUNBOOK.indexOf("\n## 7 ", inicio);
  expect(inicio, "falta el §6 en el runbook").toBeGreaterThan(-1);
  expect(fin, "el §6 debe terminar antes del §7").toBeGreaterThan(inicio);
  return RUNBOOK.slice(inicio, fin);
}

describe("runbook §6 · prueba de restauración mensual", () => {
  it("identifica la clave derivando la pública desde el archivo (< \"$K\"), sin mostrarla", () => {
    const b = pruebaMensual();
    expect(b).toContain("--entrypoint age-keygen");
    expect(b).toMatch(/age-keygen[^\n]*\s-y\b/);
    expect(b).toMatch(/age-keygen[^\n]*\s-y\s*< "\$K"\s*$/m);
    expect(b).not.toContain("printf 'AGE-SECRET-KEY-'");
  });

  it("verifica con solo conteos (tablas con datos, orden y lote), sin red y en amd64", () => {
    const b = pruebaMensual();
    expect(b).toContain("--network none");
    expect(b).toContain("--platform linux/amd64");
    expect(b).toContain("age -d -i -");
    expect(b).toContain("pg_restore -f -");
    expect(b).toMatch(/tablas con datos/);
    expect(b).toContain('"public.orden"');
    expect(b).toContain('"public.lote"');
  });

  it("trabaja en una carpeta 700 del home (Docker Desktop no ve /private/tmp) y la borra al terminar", () => {
    const b = pruebaMensual();
    expect(b).toContain("umask 077");
    expect(b).toMatch(/mkdir -m 700 ~\//);
    expect(b).toMatch(/rm -rf ~\//);
    expect(b).toContain("/private/tmp");
  });

  it("sin portapapeles ni frases viejas de la clave en toda la prueba mensual (PROHIBIDOS)", () => {
    sinProhibidos(pruebaMensual());
  });

  it("qué clave es: la misma de PI y BI para los respaldos nuevos, la compartida en el Mac y la vieja solo para los anteriores", () => {
    const b = pruebaMensual();
    expect(b).toContain("Terminal de macOS");
    expect(b).toMatch(/nunca en una sesión de Claude/);
    expect(b).toContain("la misma de PI y BI");
    expect(b).toContain("respaldo-idc.age.key");
    expect(b).toContain("inversiones-008.age.key");
    expect(b).toContain("~/.config/idc-respaldos/");
    expect(b).toMatch(/\b600\b/);
    expect(b).toContain("INV_AGE_PUBLICA");
    expect(b).toContain("/etc/idc-respaldos/age.pub");
    expect(b).toMatch(/verificado por el Líder, 22-12/i);
    expect(b).toContain("previsto, por verificar");
    expect(b).toContain("23-12");
    expect(b).toMatch(/hasta el respaldo diario del 22-12-2026/);
    expect(b).toMatch(/clave vieja/);
    expect(b).toMatch(/la compartida/);
    expect(b).toMatch(/Los siguientes[^\n]*se espera/);
    expect(b).toMatch(/Los siguientes[^\n]*previsto, por verificar/);
    expect(b).not.toMatch(/no es la (clave )?de PI y BI/i);
    expect(b).not.toMatch(/\bno la de PI y BI/i);
    expect(b.replace(vineta("**Si se expone la vieja"), "")).not.toMatch(/solo[^\n]*respaldos de 008/i);
  });

  it("si se expone la compartida: tres productos, capa común, la registra el Líder; no basta con cambiarla; no promete «solo 008»", () => {
    const b = pruebaMensual();
    expect(b).toMatch(/tres productos/);
    expect(b).toMatch(/capa común/);
    expect(b).toMatch(/la registra el Líder/);
    expect(b).toMatch(/no basta con cambiarla/);
    expect(b).toMatch(/tratar como expuestos/);
    expect(b).not.toContain("PI y BI no cambian");
    expect(b.replace(vineta("**Si se expone la vieja"), "")).not.toMatch(/solo[^\n]*respaldos de 008/i);
  });

  it.each(["**Si se expone la compartida", "**Si se expone la vieja"])(
    "%s: avisar de inmediato al Líder y a Jelk; los ya copiados fuera del VPS se dan por conocidos",
    (marca) => {
      const v = vineta(marca);
      expect(v).toContain("avise de inmediato al Líder y a Jelk");
      expect(v).toMatch(/ya copiados fuera del VPS/);
      expect(v).toMatch(/se da por conocido/);
    },
  );

  it("si se expone la vieja: compromete los respaldos de 008 anteriores y nombra el archivo", () => {
    const v = vineta("**Si se expone la vieja");
    expect(v).toContain("inversiones-008.age.key");
    expect(v).toMatch(/compromete[^\n]*respaldos de 008/);
    expect(v).toContain("incluidos los extras de ese día cifrados con la vieja");
    expect(v).toMatch(/anteriores al cambio de clave del 22-12-2026/);
    expect(v).not.toMatch(/hasta el diario del 22-12-2026/);
  });

  it("cuidados del archivo (valen para los dos): carpeta 700, archivo 600, sin Time Machine, sincronización ni dotfiles; y su bloque no abre nada", () => {
    const b = pruebaMensual();
    const c = vineta("**Cuidados");
    expect(c).toContain("cada archivo de la carpeta");
    expect(c).not.toContain("los dos archivos");
    expect(c).toContain("chmod 700 ~/.config/idc-respaldos");
    expect(c).toContain("chmod 600");
    expect(c).toContain("fdesetup status");
    expect(c).toContain("umask 077");
    expect(c).toMatch(/no abra[^\n]*editor/i);
    expect(b).toContain("mkdir -p -m 700 ~/.config/idc-respaldos");
    expect(b).toContain("drwx------");
    expect(b).toContain("-rw-------");
    expect(b).toContain("Time Machine");
    expect(b).toMatch(/sincroniz/i);
    expect(b).toMatch(/dotfiles/i);
    expect(b).toContain("FileVault");
    const bloque = [...b.matchAll(/```sh\n([\s\S]*?)```/g)]
      .map((m) => m[1] ?? "")
      .find((x) => x.includes("mkdir -p -m 700 ~/.config/idc-respaldos"));
    expect(bloque, "el bloque de los cuidados debe mostrar mkdir -p -m 700").toBeDefined();
    expect(bloque).not.toContain('< "$K"');
    expect(bloque).not.toContain("docker run");
  });

  it("la valla del mkdir -p -m 700 va sangrada 2 espacios dentro de la lista", () => {
    expect(pruebaMensual()).toMatch(/\n  ```sh\n  mkdir -p -m 700 ~\/\.config\/idc-respaldos\n  ```/);
  });

  it("Time Machine: excluir la carpeta es una recomendación (con su motivo), no una regla", () => {
    const b = pruebaMensual();
    expect(b).toMatch(/si se excluye[^\n]*Mac se pierde/i);
    expect(b).toMatch(/si se incluye[^\n]*disco de respaldo/i);
    expect(b).toMatch(/se recomienda[^\n]*Time Machine/i);
    expect(b).not.toMatch(/(debe|hay que|siempre)[^\n]*(excluir|fuera de)[^\n]*Time Machine/i);
  });

  it("copias de la privada: una sola clave compartida, la copia fuera del Mac es dato del Líder sin decir dónde está", () => {
    const c = copiasDeLaPrivada();
    expect(c).toContain("una sola clave para PI, BI y 008");
    expect(c).toContain("respaldo-idc.age.key");
    expect(c).toContain("copia fuera del Mac");
    expect(c).toContain("en poder de Jelk");
    expect(c).toContain("dato del Líder, no verificado por nosotros");
    expect(c).not.toMatch(/iCloud/i);
    expect(c).not.toMatch(/gestor de contraseñas/i);
    expect(c).not.toMatch(/\bnota\b/i);
    for (const prohibido of [/llavero/i, /1Password|Bitwarden/i, /\bUSB\b/i, /disco externo/i, /caja fuerte/i, /\bnube\b/i, /\bDrive\b/i]) {
      expect(c).not.toMatch(prohibido);
    }
  });

  it("copias de la privada: la clave vieja no tiene otra copia, es un riesgo aceptado y temporal mientras haya respaldos anteriores al 23-12", () => {
    const c = copiasDeLaPrivada();
    expect(c).toContain("inversiones-008.age.key");
    expect(c).toContain("dato del Líder, 22-12");
    expect(c).toContain("no se guarda ninguna copia de esta clave a propósito");
    expect(c).not.toMatch(/no tiene otra copia/);
    expect(c).not.toMatch(/historial/i);
    expect(c).not.toMatch(/zsh/i);
    expect(c).not.toMatch(/borr/i);
    expect(c).toMatch(/riesgo aceptado/);
    expect(c).toMatch(/temporal/);
    expect(c).toMatch(/anteriores al 23-12/);
    expect(c).toMatch(/retención/);
    expect(c).not.toMatch(/(sí|si) tiene otra copia/i);
  });

  it("paso 1: K por defecto es la compartida (en el bloque); la vieja va solo en la prosa, para respaldos hasta el 22-12-2026", () => {
    const p = paso(1);
    expect(bloquesSh(p)).toMatch(/^\s*K=~\/\.config\/idc-respaldos\/respaldo-idc\.age\.key\s*$/m);
    expect(bloquesSh(p)).not.toContain("inversiones-008.age.key");
    const prosa = sinBloquesSh(p);
    expect(prosa).toContain("`K=~/.config/idc-respaldos/inversiones-008.age.key`");
    expect(prosa).toMatch(/hasta el 22-12-2026/);
    expect(p).toContain("ls -ld ~/.config/idc-respaldos");
    expect(p).toContain("ls -l ~/.config/idc-respaldos");
    expect(p).toContain("antes de cada prueba");
    expect(p).not.toContain("el primer comando la borra");
    expect(p).toMatch(/el bloque la borra/);
    expect(p).toContain("Un `@` al final del modo es normal");
    expect(p).toContain("atributos extendidos de macOS");
  });

  it("paso 2: distingue el archivo ausente del que no tiene el formato de age, y la pública que debe coincidir", () => {
    const p = paso(2);
    expect(p).toMatch(/no existe/);
    expect(p).toMatch(/formato de `age`/);
    expect(p).toContain("INV_AGE_PUBLICA");
    expect(p).toContain("ESTADO");
    expect(p).toMatch(/primeros y últimos caracteres/);
    expect(p).toContain("la pública completa no está allí");
    expect(p).not.toMatch(/igual a la que anota/);
  });

  it("la sesión: al cerrar la pestaña no quedan activos umask, V, D ni K", () => {
    expect(pruebaMensual()).toContain("Así no quedan activos `umask`, `V`, `D` ni `K`");
  });

  it("todo docker run pasa por D, que va sin red; los montajes son de solo lectura y la clave entra por < \"$K\"", () => {
    const b = pruebaMensual();
    const comandos = bloquesSh(b);
    expect(comandos.match(/docker run/g)).toHaveLength(1);
    expect(comandos).toMatch(/D=\(docker run --rm -i --network none --platform linux\/amd64\)/);
    const montajes = [...b.matchAll(/-v (\S+)/g)].map((m) => m[1]);
    expect(montajes.length).toBeGreaterThan(0);
    for (const m of montajes) expect(m).toMatch(/:ro$/);
    expect(b).not.toMatch(/age -d -i (?!- )/);
    expect(b).toContain("shasum -a 256 -c");
    expect(comandos).toMatch(/^\s*K=~\/\.config\/idc-respaldos\/respaldo-idc\.age\.key\s*$/m);
    expect(comandos).toMatch(/age-keygen[^\n]*\s-y\s*< "\$K"/);
    expect(comandos).toMatch(/age -d -i -[\s\S]*?echo "FALLÓ: la prueba no pasó"'\s*< "\$K"/);
    expect(comandos.match(/< "\$K"/g)).toHaveLength(2);
  });

  it("los bloques sh no muestran, ni leen a la vista, ni montan la clave", () => {
    const comandos = bloquesSh(pruebaMensual());
    expect(comandos).not.toContain('cat "$K"');
    expect(comandos).not.toContain("$(cat");
    expect(comandos).not.toContain('-i "$K"');
    for (const m of comandos.matchAll(/-v (\S+)/g)) expect(m[1]).not.toContain("idc-respaldos");
  });

  it("un fallo de age o de pg_restore no sale como un resultado (sin pipefail, el awk imprimía ceros)", () => {
    const b = pruebaMensual();
    expect(b).toContain("set -o pipefail");
    expect(b).toContain('FALLÓ: no se leyó ninguna tabla');
    expect(b).toContain('|| echo "FALLÓ: la prueba no pasó"');
  });

  it("fija las frecuencias del CEO: la ligera mensual, la real de (A) trimestral (la primera antes de 2027-02-21) y (B) al cambiar el esquema", () => {
    const b = pruebaMensual();
    expect(b).toMatch(/\*\*Mensual:\*\*/);
    expect(b).toMatch(/\*\*Trimestral:\*\*[^\n]*caso \(A\)[^\n]*`ok`/);
    expect(b).toContain("antes de 2027-02-21");
    expect(b).toMatch(/\*\*Caso \(B\):\*\*[^\n]*cambie el esquema de respaldo/);
    expect(b).not.toContain("su frecuencia la decide el CEO");
  });

  it("los bloques para pegar no llevan comentarios # (zsh interactivo no los reconoce por defecto)", () => {
    const bloques = [...pruebaMensual().matchAll(/```sh\n([\s\S]*?)```/g)].map((m) => m[1] ?? "");
    expect(bloques.length).toBeGreaterThanOrEqual(4);
    for (const bloque of bloques) expect(bloque).not.toMatch(/\s#\s/);
  });
});

describe("runbook §6 · restauración completa (caso A) y nota de deuda", () => {
  it("en todo el §6 no queda portapapeles ni frases viejas de la clave (PROHIBIDOS)", () => {
    sinProhibidos(seccion6());
  });

  it("el caso (A) define K con la compartida, dice cuándo cambiarla por la vieja y mete la clave con < \"$K\"", () => {
    const s6 = seccion6();
    const inicio = s6.indexOf("**(A)");
    const fin = s6.indexOf("**(B)", inicio);
    expect(inicio, "falta el caso (A)").toBeGreaterThan(-1);
    expect(fin, "el caso (A) debe terminar antes del (B)").toBeGreaterThan(inicio);
    const a = s6.slice(inicio, fin);
    expect(bloquesSh(a)).toMatch(/^\s*K=~\/\.config\/idc-respaldos\/respaldo-idc\.age\.key\s*$/m);
    expect(bloquesSh(a)).toMatch(/age -d -i -[\s\S]*?< "\$K"/);
    expect(bloquesSh(a)).toContain('< "$K"');
    expect(a).not.toMatch(/age -d -i (?!- )/);
    const prosa = sinBloquesSh(a);
    expect(prosa).toMatch(/hasta el 22-12-2026/);
    expect(prosa).toContain("inversiones-008.age.key");
  });

  it("la nota de deuda propone sumar 008 a prueba-restauracion.sh (del Líder) y no escribe el conteo esperado", () => {
    const s6 = seccion6();
    const inicio = s6.indexOf("**Deuda (propuesta de 008):**");
    expect(inicio, "falta el párrafo «Deuda (propuesta de 008)»").toBeGreaterThan(-1);
    const corte = s6.indexOf("\n\n", inicio);
    const nota = corte === -1 ? s6.slice(inicio) : s6.slice(inicio, corte);
    expect(nota).toContain("prueba-restauracion.sh");
    expect(nota).toMatch(/008/);
    expect(nota).toMatch(/del Líder/);
    expect(nota).toMatch(/conteo[\s\S]{0,200}no (va|se escribe|figura|aparece|está)[\s\S]{0,120}documento/i);
  });

  it("el §6 no trae cifras de conteo concretas (son datos de producción)", () => {
    const s6 = seccion6();
    expect(s6).not.toMatch(/orden: \d+/);
    expect(s6).not.toMatch(/lote: \d+/);
    expect(s6).not.toMatch(/tablas con datos: \d+/);
  });
});

describe("runbook §2 y .env de ejemplo · la clave de age coincide con el modelo compartido", () => {
  it("el documento no dice que la privada «no se guarda en disco»", () => {
    expect(RUNBOOK).not.toContain("no se guarda en disco");
  });

  it("el párrafo «Clave de age» del §2: archivo 600 de la compartida en el Mac, nunca al VPS, sin el gestor de contraseñas directo", () => {
    const p = claveAgeS2();
    expect(p).toContain("~/.config/idc-respaldos/");
    expect(p).toContain("modo 600");
    expect(p).toContain("respaldo-idc.age.key");
    expect(p).toContain("nace en el Mac y **nunca** va al VPS");
    expect(p).not.toContain("directo al gestor de contraseñas");
    expect(p).not.toMatch(/sigue fuera del VPS, \*\*nunca\*\*/);
    expect(p).toContain("no genera una clave propia");
    expect(p).toContain("capa común");
    expect(p).toContain("la registra el Líder");
    expect(p).toContain("INV_AGE_PUBLICA");
    expect(p).not.toContain("age-keygen");
    expect(p).not.toMatch(/gestor de contraseñas/i);
  });

  it("ni la guía ni el .env de ejemplo traen valores de clave (privada o pública de age)", () => {
    const ejemplo = readFileSync(ruta008("docs/despliegue/env-inversiones-production.example"), "utf8");
    for (const texto of [RUNBOOK, ejemplo]) {
      expect(texto).not.toMatch(/AGE-SECRET-KEY-1[A-Z0-9]{20,}/);
      expect(texto).not.toMatch(/age1[a-z0-9]{40,}/);
    }
  });

  it("el .env de ejemplo manda a la guía para la privada: archivo 600, no el gestor de Jelk", () => {
    const ejemplo = readFileSync(ruta008("docs/despliegue/env-inversiones-production.example"), "utf8");
    expect(ejemplo).not.toContain("vive en el gestor de contraseñas de Jelk");
    expect(ejemplo).toContain("archivo 600");
    expect(ejemplo).toContain("produccion.md");
  });
});
