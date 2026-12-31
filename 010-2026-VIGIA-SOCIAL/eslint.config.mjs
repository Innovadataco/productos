/**
 * ESLint (flat config) de 010, copia de la de 008 · solo los dos grupos de reglas del frente «lint»:
 *  - react-hooks: `rules-of-hooks` como error (un hook mal llamado es un defecto real) y `exhaustive-deps` como warn
 *    (todavía sin error, para no romper el CI mientras se limpian los avisos por rebanadas);
 *  - jsx-a11y: el conjunto «recommended».
 * No hay reglas de estilo ni de tipos: el estilo no se discute aquí y los tipos los revisa `npm run typecheck`.
 * typescript-eslint entra solo como analizador (parser) para poder leer TS/TSX.
 */
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";
import tseslint from "typescript-eslint";

export default [
  {
    // Lo generado o de terceros: ni se lee ni se avisa. (`**/` porque la config puede correr desde otra carpeta.)
    ignores: ["**/.next/**", "**/.next-vitrina/**", "**/node_modules/**", "**/coverage/**", "**/next-env.d.ts", "**/playwright-report/**", "**/test-results/**"],
  },
  {
    files: ["**/*.{ts,tsx,mjs,js}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaFeatures: { jsx: true }, sourceType: "module" },
    },
    // Sin esto, ESLint avisa de cada `eslint-disable` que ya no apaga nada: ruido que no pedimos todavía.
    linterOptions: { reportUnusedDisableDirectives: "off" },
  },
  {
    ...jsxA11y.flatConfigs.recommended,
    files: ["**/*.{ts,tsx,js,mjs}"],
  },
  {
    // Una región con scroll (`role="region"` y nombre accesible) recibe foco A PROPÓSITO para que el teclado la
    // desplace: axe lo exige (`scrollable-region-focusable`). Por eso `region` se admite junto a `tabpanel`.
    files: ["**/*.{ts,tsx,js,mjs}"],
    rules: { "jsx-a11y/no-noninteractive-tabindex": ["error", { roles: ["tabpanel", "region"] }] },
  },
  {
    // `role="list"` en un ul/ol con `list-style: none` es A PROPÓSITO: Safari con VoiceOver deja de anunciar como lista un ul/ol sin viñetas, y el rol explícito
    // lo conserva. Por eso se admite aquí UNA vez (ul y ol), sin un `eslint-disable` por línea; en cualquier otro elemento, un rol redundante sigue siendo error.
    files: ["**/*.{ts,tsx,js,mjs}"],
    rules: { "jsx-a11y/no-redundant-roles": ["error", { ul: ["list"], ol: ["list"] }] },
  },
  {
    files: ["**/*.{ts,tsx,js,mjs}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
  {
    // Solo src/db/ habla con Prisma: fuera de ahí, los datos se piden con `conCliente` (src/db/con-cliente.ts).
    files: ["src/**/*.{ts,tsx,js,mjs}"],
    ignores: ["src/db/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "@prisma/client", message: "Solo src/db/ importa Prisma: use conCliente." }],
          patterns: [
            {
              group: ["@prisma/client/*", ".prisma/client*", "**/db/prisma", "**/db/prisma.*"],
              message: "El cliente global de Prisma no sale de src/db/: use conCliente.",
            },
          ],
        },
      ],
    },
  },
];
