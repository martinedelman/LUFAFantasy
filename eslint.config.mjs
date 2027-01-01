import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  {
    ignores: [
      "**/.next/**",
      "**/node_modules/**",
      "**/dist/**",
      "**/coverage/**",
      "packages/database/src/generated/**",
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    // Reglas de React Compiler que eslint-config-next 16 activa como error. El código
    // existente todavía no las cumple, así que quedan como aviso hasta corregirlo.
    files: ["**/*.{js,jsx,mjs,ts,tsx,mts,cts}"],
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/purity": "warn",
    },
  },
  {
    files: ["packages/**/*.{ts,tsx}"],
    rules: {
      "@next/next/no-html-link-for-pages": "off",
    },
  },
  {
    // TODO: quitar este override cuando PrismaCommerceRepository quede tipado
    // correctamente (tarea aparte; no forma parte de la migración a Handy).
    files: ["packages/database/src/repositories/commerce/PrismaCommerceRepository.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
];

export default eslintConfig;
