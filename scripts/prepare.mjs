import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

try {
  require.resolve('vite/package.json');
  require.resolve('esbuild/package.json');
} catch {
  console.log('revu: build tools not installed, skipping build (fine for `pi install`).');
  process.exit(0);
}

execSync('npm run build', { stdio: 'inherit' });
