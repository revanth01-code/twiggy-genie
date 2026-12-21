import tseslint from "typescript-eslint";

export default [
  {
    ignores: ["**/node_modules/**", "**/.next/**", "**/dist/**", "**/out/**", "**/coverage/**"]
  },
  ...tseslint.configs.recommended
];
