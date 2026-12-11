#!/usr/bin/env node
// Start a new product from this kit:  npm run new-product -- "Clinic Bot" ../clinic-bot
// Copies the kit (without node_modules, data, .git), sets the product name, and prints next steps.
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, basename, join } from 'node:path';

const [name, target] = process.argv.slice(2);
if (!name || !target) { console.error('Usage: npm run new-product -- "Product Name" ../folder'); process.exit(1); }
const dest = resolve(target);
if (existsSync(dest)) { console.error(`${dest} already exists.`); process.exit(1); }
const skip = new Set(['node_modules', 'data', '.git', 'dist', 'backups', '.env']);
cpSync(process.cwd(), dest, { recursive: true, filter: (src) => !skip.has(basename(src)) });
const slug = basename(dest).toLowerCase().replace(/[^a-z0-9-]/g, '-');
const pkgPath = join(dest, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
pkg.name = slug; pkg.description = `${name} (built on mavko-kit ${pkg.version})`; pkg.version = '0.1.0';
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
const env = readFileSync(join(dest, '.env.example'), 'utf8').replace(/^APP_NAME=.*$/m, `APP_NAME=${name}`);
writeFileSync(join(dest, '.env.example'), env);
writeFileSync(join(dest, 'KIT_VERSION'), `mavko-kit ${JSON.parse(readFileSync('package.json', 'utf8')).version}\n`);
console.log(`\nCreated ${name} in ${dest}\n\nNext:\n  1. Fill in docs/CHECKLIST.md for this product (if it doesn't pass, stop here)\n  2. cd ${target} && git init && npm install\n  3. copy .env.example to .env and set AUTH_SECRET\n  4. npm run dev:api  (and in a second terminal)  npm run dev:web\n  5. Put the product's bot logic in apps/worker/src/handlers.ts\n`);
