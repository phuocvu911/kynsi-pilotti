import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is not set; point it at a PostgreSQL test database");
}
export const databaseURL = process.env.TEST_DATABASE_URL;
// The test replaces the owner's login, so it must never reach a real database.
if (!new URL(databaseURL).pathname.endsWith("_test")) {
  throw new Error("TEST_DATABASE_URL must name a database that ends in _test");
}

// Replaces the login in the test database, with the same command used for the real one.
export function setOwner(email: string, password: string) {
  execFileSync("go", ["run", "./cmd/set-owner", "-email", email], {
    cwd: fileURLToPath(new URL("../../api", import.meta.url)),
    env: { ...process.env, DATABASE_URL: databaseURL },
    input: `${password}\n`,
  });
}
