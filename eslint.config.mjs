import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated Prisma contracts and historical snapshots are not authored source.
    "src/prisma/contract.d.ts",
    "migrations/snapshots/**",
    // Superseded API/component implementations retained for reference, not shipped.
    "src/legacy-api/**",
    "src/features/dashboard/AppsClient.tsx",
    "src/features/dashboard/NotificationsClient.tsx",
    "src/features/dashboard/SecurityClient.tsx",
    "src/features/dashboard/SettingsClient.tsx",
    "src/features/dashboard/Sidebar.tsx",
    "src/features/dashboard/TwoFactorModal.tsx",
  ]),
]);

export default eslintConfig;
