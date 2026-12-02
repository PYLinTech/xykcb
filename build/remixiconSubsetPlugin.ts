import { promises as fs } from 'node:fs';
import path from 'node:path';
import subsetFont from 'subset-font';
import type { Plugin } from 'vite';

const SOURCE_EXTENSIONS = new Set(['.vue', '.ts', '.tsx', '.js', '.jsx']);
const EXCLUDED_DIRS = new Set(['node_modules', '.git', 'dist', '__tests__', 'remixicon']);
const ICON_DEF_REGEX = /^\.(ri-[a-z0-9-]+):before\s*\{\s*content:\s*"\\([0-9a-fA-F]+)";\s*\}/gm;
const ICON_USAGE_REGEX = /\bri-[a-z0-9-]+\b/g;

async function collectSourceFiles(dir: string, out: string[]): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      await collectSourceFiles(path.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
        out.push(path.join(dir, entry.name));
      }
    }
  }
}

export async function generateRemixiconSubset(
  rootDir: string
): Promise<{ iconCount: number; cssBytes: number; woff2Bytes: number; skipped: boolean }> {
  const remixDir = path.join(rootDir, 'src', 'assets', 'remixicon');
  const fullCssPath = path.join(remixDir, 'remixicon.css');
  const fullWoff2Path = path.join(remixDir, 'remixicon.woff2');
  const subsetCssPath = path.join(remixDir, 'remixicon.subset.css');
  const legacyWoff2Path = path.join(remixDir, 'remixicon.subset.woff2');

  const fullCss = await fs.readFile(fullCssPath, 'utf8');
  const iconMap = new Map<string, string>();
  ICON_DEF_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ICON_DEF_REGEX.exec(fullCss)) !== null) {
    iconMap.set(match[1]!, match[2]!.toLowerCase());
  }

  const files: string[] = [];
  await collectSourceFiles(path.join(rootDir, 'src'), files);

  const usedSet = new Set<string>();
  for (const file of files) {
    const content = await fs.readFile(file, 'utf8');
    ICON_USAGE_REGEX.lastIndex = 0;
    let tokenMatch: RegExpExecArray | null;
    while ((tokenMatch = ICON_USAGE_REGEX.exec(content)) !== null) {
      const name = tokenMatch[0];
      if (iconMap.has(name)) {
        usedSet.add(name);
      }
    }
  }

  const iconNames = Array.from(usedSet).sort();
  const signature = `/* xykcb-remixicon-subset: ${iconNames.join(',')} */`;

  await fs.rm(legacyWoff2Path, { force: true }).catch(() => undefined);

  try {
    const existingCss = await fs.readFile(subsetCssPath, 'utf8');
    if (existingCss.startsWith(signature) && existingCss.includes('data:font/woff2;base64,')) {
      return {
        iconCount: iconNames.length,
        cssBytes: Buffer.byteLength(existingCss, 'utf8'),
        woff2Bytes: 0,
        skipped: true,
      };
    }
  } catch {
    // Regenerate when missing
  }

  const fullWoff2 = await fs.readFile(fullWoff2Path);
  const subsetText = iconNames
    .map((name) => String.fromCodePoint(parseInt(iconMap.get(name)!, 16)))
    .join('');

  const subsetWoff2 = await subsetFont(fullWoff2, subsetText, { targetFormat: 'woff2' });
  const dataUri = `data:font/woff2;base64,${subsetWoff2.toString('base64')}`;

  const rules = iconNames
    .map((name) => `.${name}:before { content: "\\${iconMap.get(name)!}"; }`)
    .join('\n');

  const subsetCss = `${signature}
@font-face {
  font-family: "remixicon";
  src: url("${dataUri}") format("woff2");
  font-display: block;
}

[class^="ri-"], [class*=" ri-"] {
  font-family: 'remixicon' !important;
  font-style: normal;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

${rules}
`;

  await fs.writeFile(subsetCssPath, subsetCss, 'utf8');

  return {
    iconCount: iconNames.length,
    cssBytes: Buffer.byteLength(subsetCss, 'utf8'),
    woff2Bytes: subsetWoff2.byteLength,
    skipped: false,
  };
}

export function remixiconSubsetPlugin(): Plugin {
  let rootDir = process.cwd();
  return {
    name: 'xykcb-remixicon-subset',
    configResolved(config) {
      rootDir = config.root;
    },
    async buildStart() {
      await generateRemixiconSubset(rootDir);
    },
  };
}
