/**
 * RTL guard: fail if UI code uses physical-direction Tailwind classes.
 * Use logical ones instead so Arabic (rtl) and English (ltr) mirror for free:
 *   ml-/mr- -> ms-/me-   pl-/pr- -> ps-/pe-   left-/right- -> start-/end-
 *   text-left/right -> text-start/end   rounded-l/r -> rounded-s/e   border-l/r -> border-s/e
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const PHYSICAL = /^-?(m[lr]|p[lr]|left|right|text-left|text-right|rounded-[lr]|rounded-(tl|tr|bl|br)|border-[lr]|scroll-[mp][lr])(-|$)/;
const CLASS_ATTR = /className=(?:"([^"]*)"|\{`([^`]*)`\})/g;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx|jsx)$/.test(p) ? [p] : [];
  });
}

let failures = 0;
for (const file of walk("src")) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    for (const m of line.matchAll(CLASS_ATTR)) {
      const classes = (m[1] ?? m[2] ?? "").split(/\s+/);
      for (const c of classes) {
        const base = c.split(":").pop() ?? "";
        if (PHYSICAL.test(base)) {
          console.error(`${file}:${i + 1}  "${c}" is physical; use a logical class (ms/me, ps/pe, start/end, text-start/end, rounded-s/e, border-s/e).`);
          failures++;
        }
      }
    }
  });
}
if (failures) {
  console.error(`\n${failures} physical-direction class(es) found.`);
  process.exit(1);
}
console.log("RTL check passed: no physical-direction classes.");
