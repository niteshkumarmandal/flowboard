import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import prettier from "eslint-config-prettier";

export default tseslint.config(
    // Folders ESLint must skip.
    { ignores: ["**/dist/**", "**/node_modules/**", "**/coverage/**"] },

    // Base rule sets: JavaScript recommended + TypeScript recommended.
    js.configs.recommended,
    ...tseslint.configs.recommended,

    // Custom rule: unused variables are errors, BUT names starting with "_" are allowed.
    // (That's why we named the unused Express params "_req" and "_next".)
    {
        rules: {
            "@typescript-eslint/no-unused-vars": [
                "error",
                { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
            ],
        },
    },

    // Backend files run in Node.
    {
        files: ["apps/api/**/*.ts"],
        languageOptions: { globals: globals.node },
    },

    // Frontend files run in the browser and use React hooks.
    {
        files: ["apps/web/**/*.{ts,tsx}"],
        languageOptions: { globals: globals.browser },
        plugins: { "react-hooks": reactHooks },
        rules: {
            "react-hooks/rules-of-hooks": "error", // hooks only at the top level of components
            "react-hooks/exhaustive-deps": "warn", // useEffect must list what it uses
        },
    },

    // MUST BE LAST: switches off any rule that conflicts with Prettier.
    prettier,
);
