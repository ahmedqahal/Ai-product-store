import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/media/[file]/route";
import { resizedImage } from "@/lib/media/resize";
import { photoProps } from "@/lib/media/sizes";
import { saveImage } from "@/lib/media/uploads";

let dir: string;
let file: string;
const before = process.env.UPLOAD_DIR;
const get = (name: string, q = "") => GET(new Request(`http://x/media/${name}${q}`), { params: Promise.resolve({ file: name }) });

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "op-media-"));
  process.env.UPLOAD_DIR = dir;
  // Stored lying on its side, with the camera's "turn me" note (orientation 6).
  const photo = await sharp({ create: { width: 2000, height: 1200, channels: 3, background: "#b45309" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const saved = await saveImage(photo);
  if ("error" in saved) throw new Error(saved.error);
  file = saved.file;
});
afterAll(async () => {
  if (before === undefined) delete process.env.UPLOAD_DIR;
  else process.env.UPLOAD_DIR = before;
  await fs.rm(dir, { recursive: true, force: true });
});

describe("smaller copies of photos", () => {
  it("serves an upright WebP of the asked width and keeps the original", async () => {
    const res = await get(file, "?w=480");
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(await sharp(Buffer.from(await res.arrayBuffer())).metadata()).toMatchObject({ width: 480, height: 800, format: "webp" });
    expect((await get(file)).headers.get("content-type")).toBe("image/jpeg");
  });

  it("never enlarges, and makes each copy once", async () => {
    const [a, b] = await Promise.all([resizedImage(file, 1600), resizedImage(file, 1600)]);
    expect(a).toBe(b);
    expect((await sharp(a!).metadata()).width).toBe(1200);
    expect((await fs.readdir(path.join(dir, "sized"))).filter((f) => f.includes("1600"))).toHaveLength(1);
  });

  it("ignores widths that aren't on the list and refuses other paths", async () => {
    expect((await get(file, "?w=481")).headers.get("content-type")).toBe("image/jpeg");
    expect((await get("..%2F..%2Fsecret", "?w=480")).status).toBe(404);
  });

  it("falls back to the original, briefly cached, when a photo can't be read", async () => {
    const saved = await saveImage(new Uint8Array([0xff, 0xd8, 0xff, ...Array(40).fill(1)]));
    if ("error" in saved) throw new Error(saved.error);
    const res = await get(saved.file, "?w=480");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("max-age=300");
  });

  it("leaves photos on other hosts alone", () => {
    expect(photoProps("https://cdn.example.test/a.jpg", "100vw")).toEqual({ src: "https://cdn.example.test/a.jpg" });
  });
});
