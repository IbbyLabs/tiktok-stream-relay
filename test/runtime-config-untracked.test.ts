import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const RUNTIME_FILES = [
  "config/addon-links.json",
  "config/runtime-secrets.json",
  "config/settings.json",
];
const inGit = fs.existsSync(path.join(root, ".git"));
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });

test(
  "runtime data in config/ is never tracked",
  { skip: !inGit && "not a git checkout" },
  () => {
    const tracked = git("ls-files", "--", ...RUNTIME_FILES).trim();
    assert.equal(tracked, "", `tracked runtime files:\n${tracked}`);
  },
);

test(
  "runtime data in config/ is gitignored, the trending list is not",
  { skip: !inGit && "not a git checkout" },
  () => {
    const ignored = git(
      "check-ignore",
      "--no-index",
      ...RUNTIME_FILES,
      "config/.settings.json.tmp-1-x",
    )
      .trim()
      .split("\n");
    assert.deepEqual(ignored, [
      ...RUNTIME_FILES,
      "config/.settings.json.tmp-1-x",
    ]);
    assert.throws(() =>
      git("check-ignore", "--no-index", "config/trending-sounds.json"),
    );
  },
);

test("the image copies only the trending list from config/", () => {
  const dockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
  assert.doesNotMatch(
    dockerfile,
    /COPY\s+(--from=\S+\s+)?\S*config\s+\.\/config/,
    "copies the whole config folder",
  );
  assert.match(
    dockerfile,
    /COPY config\/trending-sounds\.json \.\/config\/trending-sounds\.json/,
  );
  const dockerignore = fs.readFileSync(
    path.join(root, ".dockerignore"),
    "utf8",
  );
  for (const file of RUNTIME_FILES)
    assert.ok(dockerignore.includes(file), `.dockerignore misses ${file}`);
});
