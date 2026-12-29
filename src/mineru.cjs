"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");

const windows = process.platform === "win32";
const executable = windows ? "mineru-kit.exe" : "mineru-kit";
const problem = (code) => Object.assign(new Error(code), { mineru: code });
const codeOf = (err) => err.mineru || "failed";

function pages({ start, end }) {
  if (end === null && Number.isSafeInteger(start) && start > 0)
    return start === 1 ? "all" : start + "-r1";
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 1 ||
    end < start
  )
    throw problem("pages");
  return start === end ? String(start) : start + "-" + end;
}

async function findTool(custom) {
  const dirs = (process.env.PATH || "").split(path.delimiter);
  const home = os.homedir();
  // Finder-launched programs usually do not inherit the interactive shell PATH.
  dirs.push(path.join(home, ".local", "bin"));
  if (process.env.UV_TOOL_BIN_DIR) dirs.push(process.env.UV_TOOL_BIN_DIR);
  if (windows) {
    for (const parent of [
      process.env.APPDATA && path.join(process.env.APPDATA, "Python"),
      process.env.LOCALAPPDATA &&
        path.join(process.env.LOCALAPPDATA, "Programs", "Python"),
    ].filter(Boolean)) {
      for (const name of (await fs.readdir(parent).catch(() => []))
        .sort()
        .reverse())
        if (/^Python\d+$/i.test(name))
          dirs.push(path.join(parent, name, "Scripts"));
    }
    if (process.env.LOCALAPPDATA)
      dirs.push(path.join(process.env.LOCALAPPDATA, "Python", "bin"));
  } else dirs.push("/opt/homebrew/bin", "/usr/local/bin", "/usr/bin");
  const candidates = custom
    ? [custom]
    : [...new Set(dirs)]
        .filter(path.isAbsolute)
        .map((dir) => path.join(dir, executable));
  for (const file of candidates) {
    if (
      !path.isAbsolute(file) ||
      /[\0\r\n]/.test(file) ||
      (windows ? !/\.exe$/i.test(file) : false)
    )
      continue;
    try {
      await fs.access(file, fs.constants.X_OK);
      if ((await fs.stat(file)).isFile()) return file;
    } catch {}
  }
  throw problem("missing");
}

function failure(text) {
  if (
    /page_range_invalid|invalid page|page (range|number).*(invalid|out of|exceed)|no pages selected|页码|页范围/i.test(
      text,
    )
  )
    return "pages";
  if (
    /models? download|models? (?:repo|file|directory).*?(missing|not ready|not found)|model_not_found|missing (?:local )?model|模型.*(?:缺失|下载|不存在|未就绪)|\.onnx.*not found/i.test(
      text,
    )
  )
    return "models";
  if (/no such (?:option|command)|unrecognized arguments/i.test(text))
    return "version";
  if (/result_packaging_failed|no space left|disk full/i.test(text))
    return "save";
  return "failed";
}

function run(file, args, signal) {
  const probe = args[0] === "version";
  const env = { ...process.env };
  for (const key of Object.keys(env))
    if (
      /^(MINERU_(API|REMOTE|ROUTER)_.*|ELECTRON_RUN_AS_NODE|NODE_OPTIONS|PYTHONPATH|PYTHONHOME)$/i.test(
        key,
      )
    )
      delete env[key];
  Object.assign(env, {
    MINERU_MODEL_SOURCE: "local",
    MINERU_UPDATE_CHECK_ENABLED: "false",
    MINERU_TELEMETRY_DISABLED: "1",
    ORT_DISABLE_TELEMETRY: "1",
    HF_HUB_DISABLE_TELEMETRY: "1",
    HF_HUB_OFFLINE: "1",
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
    NO_COLOR: "1",
  });
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      shell: false,
      windowsHide: true,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      signal,
      ...(probe ? { timeout: 20000 } : {}),
    });
    // Keep diagnostic output separate from the version command's JSON.
    let stdout = "",
      stderr = "";
    child.stdout.setEncoding("utf8").on("data", (part) => {
      stdout = (stdout + part).slice(-16384);
    });
    child.stderr.setEncoding("utf8").on("data", (part) => {
      stderr = (stderr + part).slice(-16384);
    });
    child.on("error", (err) =>
      reject(
        problem(["ENOENT", "EACCES"].includes(err.code) ? "missing" : "failed"),
      ),
    );
    child.on("close", (status) =>
      status === 0
        ? resolve(stdout)
        : reject(problem(failure(stdout + "\n" + stderr))),
    );
  });
}

async function detect(custom, signal) {
  const file = await findTool(custom);
  const text = await run(file, ["version", "--json"], signal);
  let version;
  try {
    version = JSON.parse(text)?.mineru_version;
  } catch {
    throw problem("version");
  }
  if (typeof version !== "string" || !/^4\.\d+/.test(version))
    throw problem("version");
  return { file, version };
}

async function parse(custom, pdf, range, signal, save) {
  const pageRange = pages(range);
  const { file } = await detect(custom, signal);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bibliotheca-"));
  try {
    const output = path.join(dir, "result.zip");
    await run(
      file,
      [
        "parse",
        pdf,
        "--pages",
        pageRange,
        "--tier",
        "basic",
        "--format",
        "zip",
        "-o",
        output,
      ],
      signal,
    );
    const stat = await fs.lstat(output).catch(() => null);
    if (!stat?.isFile() || stat.size < 22 || stat.size > 256 * 1024 * 1024)
      throw problem("invalid");
    const zip = await fs.readFile(output);
    signal?.throwIfAborted();
    try {
      return save(zip);
    } catch (err) {
      throw problem(err.code ? "save" : "invalid");
    }
  } finally {
    await fs
      .rm(dir, { recursive: true, force: true, maxRetries: 3 })
      .catch(() => {});
  }
}

// The CLI is a machine preference. Never execute a path read from an imported library.
function settings(folder) {
  const io = require("node:fs");
  const config = path.join(folder, "MinerU.json");
  function preferences() {
    try {
      const raw = JSON.parse(io.readFileSync(config, "utf8"));
      return {
        file:
          typeof raw.file === "string" && path.isAbsolute(raw.file)
            ? raw.file
            : "",
        mode: raw.mode === "local" ? "local" : "cloud",
      };
    } catch {
      return { file: "", mode: "cloud" };
    }
  }
  function save(file, mode = preferences().mode) {
    if (typeof file !== "string" || (file && !path.isAbsolute(file)))
      throw problem("missing");
    if (!file && mode === "cloud") return io.rmSync(config, { force: true });
    const stage = config + "." + require("node:crypto").randomUUID();
    try {
      io.writeFileSync(stage, JSON.stringify({ file, mode }), {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
      io.renameSync(stage, config);
    } finally {
      io.rmSync(stage, { force: true });
    }
  }
  function defaultMode(mode) {
    const current = preferences();
    if (mode === undefined) return current.mode;
    if (mode !== "local" && mode !== "cloud") throw problem("invalid");
    if (current.mode !== mode) save(current.file, mode);
    return mode;
  }
  return { read: () => preferences().file, save, defaultMode };
}
module.exports = { detect, findTool, parse, codeOf, pages, settings };
