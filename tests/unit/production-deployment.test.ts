// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";

const a = "a".repeat(40);
const b = "b".repeat(40);
let bin: string;

beforeAll(() => {
  bin = mkdtempSync(join(tmpdir(), "yukimiru-deploy-"));
  writeFileSync(
    join(bin, "gh"),
    `#!/bin/sh
      test "$GH_TOKEN" = "test-token" || exit 1
      test "$*" = "api repos/owner/front/git/ref/heads/main --jq .object.sha" || exit 1
      echo "$MAIN_SHA"
      exit "$GH_STATUS"
    `,
    { mode: 0o755 },
  );
  for (const command of ["aws", "npx"]) {
    writeFileSync(
      join(bin, command),
      `#!/bin/sh
        test -z "$GH_TOKEN" || exit 1
        echo "${command} $*"
      `,
      { mode: 0o755 },
    );
  }
});

afterAll(() => rmSync(bin, { recursive: true, force: true }));

function deploy(
  stage: "upload" | "switch",
  target: string,
  main: string,
  { attempt = 1, ghStatus = 0 } = {},
) {
  return spawnSync("/bin/bash", ["scripts/deploy-production.sh", stage], {
    encoding: "utf8",
    env: {
      PATH: bin,
      NODE_ENV: "test",
      GITHUB_REPOSITORY: "owner/front",
      GITHUB_SHA: target,
      GITHUB_RUN_ATTEMPT: String(attempt),
      GH_TOKEN: "test-token",
      CLOUDFLARE_ACCOUNT_ID: "test-account",
      MAIN_SHA: main,
      GH_STATUS: String(ghStatus),
    },
  });
}

test("publishes B and blocks both a late A and a retry of A before writing to R2", () => {
  const upload = deploy("upload", b, b);
  expect(upload.status).toBe(0);
  expect(upload.stdout).toContain(
    "aws s3 sync out/_next/static/ s3://yukimiru-web-front/assets/_next/static/",
  );
  const release = deploy("switch", b, b);
  expect(release.status).toBe(0);
  expect(release.stdout.trim()).toBe(
    "npx wrangler deploy --var EDGE_DEVICE_ID:roof-01 --var EDGE_ENABLED:false",
  );

  for (const attempt of [1, 2]) {
    const stale = deploy("upload", a, b, { attempt });
    expect(stale.status).toBe(1);
    expect(stale.stdout).toBe("");
    expect(stale.stderr).toContain(
      `Stopping upload for ${a} because main is now ${b}`,
    );
  }
});

test("does not switch to A if main advances while uploading A", () => {
  expect(deploy("upload", a, a).status).toBe(0);
  const release = deploy("switch", a, b);
  expect(release.status).toBe(1);
  expect(release.stdout).toBe("");
  expect(release.stderr).toContain(
    `Stopping switch for ${a} because main is now ${b}`,
  );
});

test.each(["upload", "switch"] as const)(
  "blocks %s on a failed main lookup or an invalid SHA",
  (stage) => {
    for (const [main, ghStatus] of [
      [a, 1],
      ["", 0],
      ["invalid", 0],
    ] as const) {
      const result = deploy(stage, a, main, { ghStatus });
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain("Cannot verify the current main SHA");
    }
  },
);
