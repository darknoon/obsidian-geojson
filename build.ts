import { watch } from 'node:fs';
import { resolve } from 'node:path';

const args = new Set(process.argv.slice(2));
const isProduction = args.has('--production');
const isWatch = args.has('--watch');

const EXTERNALS = [
  'obsidian',
  'electron',
  '@codemirror/state',
  '@codemirror/view',
  '@codemirror/language',
  '@lezer/common',
  '@lezer/highlight',
  '@lezer/lr',
  'fs',
  'path',
  'os',
  'crypto',
  'http',
  'https',
  'stream',
  'url',
  'util',
  'zlib',
];

async function build(): Promise<void> {
  const start = performance.now();
  const result = await Bun.build({
    entrypoints: ['src/main.ts'],
    outdir: '.',
    naming: 'main.js',
    target: 'browser',
    format: 'cjs',
    external: EXTERNALS,
    loader: { '.css': 'text' },
    minify: isProduction,
    sourcemap: isProduction ? 'none' : 'inline',
  });

  if (!result.success) {
    console.error('Build failed:');
    for (const log of result.logs) console.error(log);
    if (!isWatch) process.exit(1);
    return;
  }

  const ms = (performance.now() - start).toFixed(0);
  console.log(`[build] main.js (${isProduction ? 'prod' : 'dev'}) in ${ms}ms`);
}

await build();

if (isWatch) {
  let pending: ReturnType<typeof setTimeout> | null = null;
  const trigger = (): void => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      pending = null;
      build().catch((err) => console.error('[build] error:', err));
    }, 50);
  };
  watch(resolve('src'), { recursive: true }, trigger);
  console.log('[build] watching src/ for changes...');
}
