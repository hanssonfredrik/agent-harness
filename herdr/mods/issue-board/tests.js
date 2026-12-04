import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, readTextFile, checking } from "herdr";
import * as fs from "fs/promises";
import { agentDir, icon, spinner, ago } from "./lib.js";

// Test runs on this machine, read from the logs agents write to issue-agent/runs/<name>.log
// (Vitest output, best with --reporter=verbose so each test prints a line as it ends).
// No process list is read: only what a run itself wrote there.
export const runsDir = () => `${agentDir()}/runs`;

// A log that has not grown for this long and has no summary line is a run that was stopped.
const QUIET_MS = 3 * 60_000;
const SHOWN = 8;

export function parseLog(text) {
  const lines = text.split(/\r?\n/);
  const where = /^\s*RUN\s+v\S+\s+(.+)$/.exec(lines.find((l) => /^\s*RUN\s+v/.test(l)) ?? "")?.[1] ?? "";
  const norm = where.replace(/\\/g, "/");
  const tree = /\/\.claude\/worktrees\/([^/]+)/.exec(norm)?.[1] ?? "main";
  const pkg = /\/((?:services|apps|packages)\/[^/]+)\/?$/.exec(norm)?.[1] ?? norm.split("/").pop() ?? "";
  const passed = lines.filter((l) => /^\s*✓ /.test(l)).length;
  const failures = lines.filter((l) => /^\s*× /.test(l)).map((l) => l.replace(/^\s*× /, "").replace(/\s+\d+ms$/, ""));
  const summary = lines.find((l) => /^\s*Tests\s+\d/.test(l))?.trim().replace(/^Tests\s+/, "") ?? null;
  const total = summary ? Number(/\((\d+)\)\s*$/.exec(summary)?.[1] ?? NaN) || null : null;
  const skipped = lines.filter((l) => /^\s*↓ /.test(l)).length;
  const root = norm.replace(/^.*?([A-Za-z]:\/)/, "$1");
  const files = lines.find((l) => /^\s*Test Files\s+\d/.test(l))?.trim().replace(/^Test Files\s+/, "") ?? null;
  return { pkg, tree, root, passed, skipped, failures: [...new Set(failures)], summary, files, total };
}

const HISTORY = "issue-board.tests.history";
const history = () => { try { return JSON.parse(localStorage.getItem(HISTORY) ?? "{}"); } catch { return {}; } };

// it( and test( lines in a package's test folder: a guess at a whole package's total before any run of it ended.
const counted = {};
async function countTests(root) {
  if (!root || counted[root] !== undefined) return counted[root];
  counted[root] = null;
  let n = 0;
  const walk = async (dir) => {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      if (e.name === "node_modules") continue;
      const path = `${dir}/${e.name}`;
      if (e.isDirectory()) await walk(path);
      else if (/\.test\.(ts|tsx|mts)$/.test(e.name))
        n += ((await readTextFile(path)).match(/^\s*(it|test)(\.each\([^\n]*?\))?(\.(skipIf|runIf)\([^\n]*?\))?\(/gm) ?? []).length;
    }
  };
  try { await walk(`${root}/test`); counted[root] = n || null; } catch {}
  return counted[root];
}

export const tests = {
  init(v, cx) {
    v.runs = null;
    v.error = false;
    v.shown = "";
    if (checking()) return;
    const load = async (cx) => {
      if (v.loading) return;
      v.loading = true;
      try {
        let names = [];
        try { names = (await fs.readdir(runsDir())).filter((f) => f.endsWith(".log")); } catch { names = []; }
        const withTimes = [];
        for (const name of names) {
          try {
            const st = await fs.stat(`${runsDir()}/${name}`);
            withTimes.push({ name, mtime: st.mtimeMs, started: st.birthtimeMs || st.ctimeMs || st.mtimeMs });
          } catch {}
        }
        withTimes.sort((a, b) => b.mtime - a.mtime);
        const runs = [];
        for (const f of withTimes.slice(0, SHOWN)) {
          const log = parseLog(await readTextFile(`${runsDir()}/${f.name}`));
          const done = Boolean(log.summary);
          const state = done ? (log.failures.length || /failed/.test(log.summary) ? "failed" : "passed")
            : Date.now() - f.mtime > QUIET_MS ? "stopped" : "running";
          const h = history();
          if (done && log.total && h[f.name]?.at !== f.mtime) {
            h[f.name] = { total: log.total, ms: f.mtime - f.started, at: f.mtime };
            localStorage.setItem(HISTORY, JSON.stringify(h));
          }
          const ended = log.passed + log.failures.length + log.skipped;
          let expected = null;
          let guess = false;
          let left = null;
          if (state === "running") {
            if (h[f.name]?.total) {
              expected = h[f.name].total;
              left = Math.max(0, h[f.name].ms - (Date.now() - f.started));
            } else {
              expected = await countTests(log.root);
              guess = true;
            }
            if (expected && ended > expected) expected = ended;
            // No earlier run to go by: the pace so far.
            if (left === null && expected && ended > 0) left = ((Date.now() - f.started) / ended) * (expected - ended);
          }
          runs.push({ ...f, ...log, state, ended, expected, guess, left, path: `${runsDir()}/${f.name}` });
        }
        v.runs = runs;
        v.error = false;
      } catch {
        v.error = true;
      }
      v.loading = false;
      const shown = JSON.stringify([v.runs?.map((r) => [r.name, r.state, r.ended, r.expected, r.left != null ? Math.round(r.left / 10000) : null, r.summary]), v.error]);
      if (shown !== v.shown) { v.shown = shown; cx.notify(); }
    };
    cx.spawn((cx) => load(cx));
    cx.timer.every(3000, (cx) => { cx.spawn((cx) => load(cx)); });
  },

  running(v) {
    return (v.runs ?? []).filter((r) => r.state === "running").length;
  },

  render(v) {
    const t = theme();
    const row = (r) => {
      const live = r.state === "running";
      const color = live ? t.working : r.state === "passed" ? t.ansi2 : r.state === "failed" ? t.ansi1 : t.muted;
      const word = live
        ? r.expected ? `${r.ended} of ${r.guess ? "about " : ""}${r.expected}` : `${r.ended} done`
        : r.state === "passed" ? "Passed" : r.state === "failed" ? "Failed" : "Stopped";
      const when = live ? ago(Date.now() - r.started) : `${ago(r.mtime - r.started)} · ${ago(Date.now() - r.mtime)} ago`;
      const detail = r.summary
        ?? (live ? `${r.passed} passed${r.failures.length ? ` · ${r.failures.length} failed` : ""}${r.left != null ? ` · about ${ago(r.left)} left` : ""}` : "No summary in the log");
      return v_flex().id(`test-${r.name}`).mx(8).px(8).py(8).gap(3).flex_none().rounded(8).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => cx.open_url(`file:///${r.path}`))
        .child(h_flex().gap(10).items_start()
          .child(div().pt(2).child(live ? spinner(14, color) : icon(r.state === "passed" ? "check" : r.state === "failed" ? "x" : "minus", 14, color)))
          .child(v_flex().flex_1().min_w(0).gap(3)
            .child(h_flex().gap(8).items_center()
              .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(r.pkg || r.name))
              .child(div().flex_none().text_size(11).font_semibold().text_color(color).child(word)))
            .child(div().w_full().truncate().text_size(11.5).text_color(t.muted).child(detail))
            .child(h_flex().gap(8).text_size(11).text_color(t.dim)
              .child(div().flex_1().min_w(0).truncate().child(`${r.tree} · ${r.name.replace(/\.log$/, "")}`))
              .child(div().flex_none().child(when)))
            .when(live && Boolean(r.expected), (el) => el.child(h_flex().w_full().h(4).mt(2).rounded(2).bg(t.raised).overflow_hidden()
              .child(div().h_full().w(Math.round(Math.min(1, r.ended / r.expected) * 270)).rounded(2).bg(r.failures.length ? t.ansi1 : t.working))))
            .children(r.failures.slice(0, 4).map((f, i) => div().id(`fail-${r.name}-${i}`).w_full().truncate().text_size(11).text_color(t.ansi1).child(`× ${f}`)))
            .when(r.failures.length > 4, (el) => el.child(div().text_size(11).text_color(t.dim).child(`and ${r.failures.length - 4} more`)))));
    };
    const note = v.error ? "Test logs can't be read." : "No test runs yet. Agents log them to issue-agent/runs.";
    return v.runs
      ? v_flex().id("tests-scroll").flex_1().min_h(0).overflow_y_scrollbar()
        .children(v.runs.length && !v.error ? v.runs.map(row) : [div().px(14).whitespace_normal().text_size(12).text_color(t.dim).child(note)])
      : h_flex().flex_1().items_center().justify_center().gap(8).text_size(12).text_color(t.muted)
        .child(spinner(13, t.muted)).child("Loading test runs");
  },
};
