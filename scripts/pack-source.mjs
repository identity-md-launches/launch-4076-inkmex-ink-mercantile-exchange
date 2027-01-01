// Packs the site's own source next to the export, so the footer can always offer it.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'

const files = [
  'src', 'public', 'scripts', 'index.html', 'package.json', 'package-lock.json', 'tsconfig.json',
  'vite.config.ts', 'README.md', 'DESIGN.md', 'VALIDATION.md', 'LICENSE', '.gitignore',
].filter((f) => existsSync(f))
const out = 'dist/source/inkmex-source.tar.gz'
mkdirSync('dist/source', { recursive: true })
execFileSync('tar', ['--sort=name', '--owner=0', '--group=0', '--numeric-owner', '--mtime=2027-01-01 00:00Z', '--transform=s,^,inkmex/,', '-czf', out, ...files])
console.log(`${out} ${(statSync(out).size / 1024).toFixed(0)} KB`)
