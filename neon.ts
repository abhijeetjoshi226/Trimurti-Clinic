// Neon config: declares the clinic API as a Neon Function on this branch.
// Deploy with: neon deploy --env .env.local
import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  functions: {
    clinic: {
      name: "trimurti clinic api",
      source: "server/index.ts",
      env: {
        JWT_SECRET: { value: process.env.JWT_SECRET, required: true },
      },
    },
  },
});
