/**
 * media/*.jpg → WebP at 480 and 735 px wide → public/media/photos/<name>-<width>.webp.
 * Photos already built are left alone, so their bytes stay the same; they are
 * cached for a year, so give a changed photo a new name.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = `${root}public/media/photos`;

await mkdir(out, { recursive: true });
for (const file of await readdir(`${root}media`)) {
  if (!/\.(jpe?g|png)$/i.test(file)) continue;
  for (const width of [480, 735]) {
    const path = `${out}/${file.replace(/\.[^.]+$/, "")}-${width}.webp`;
    if (existsSync(path)) continue;
    await sharp(`${root}media/${file}`)
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(path);
    console.log(path);
  }
}
