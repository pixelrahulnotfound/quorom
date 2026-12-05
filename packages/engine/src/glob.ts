function escapeRegex(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function globToRegExp(glob: string): RegExp {
  let out = '';
  let i = 0;
  while (i < glob.length) {
    const ch = glob[i]!;
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        i += 2;
        if (glob[i] === '/') {
          out += '(?:.*/)?';
          i += 1;
        } else {
          out += '.*';
        }
      } else {
        out += '[^/]*';
        i += 1;
      }
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }
    if (ch === '{') {
      const end = glob.indexOf('}', i);
      if (end !== -1) {
        const options = glob
          .slice(i + 1, end)
          .split(',')
          .map((part) => escapeRegex(part));
        out += `(?:${options.join('|')})`;
        i = end + 1;
        continue;
      }
    }
    out += escapeRegex(ch);
    i += 1;
  }
  return new RegExp(`^${out}$`);
}

export function matchesGlob(path: string, glob: string): boolean {
  if (!glob) return false;
  return globToRegExp(glob).test(path);
}

export function matchesAnyGlob(path: string, globs: string[]): boolean {
  return globs.some((glob) => matchesGlob(path, glob));
}

export const TEST_FILE_GLOBS = [
  '**/*.test.*',
  '**/*.spec.*',
  '**/test/**',
  '**/tests/**',
  '**/__tests__/**',
  '**/*_test.go',
  '**/test_*.py',
  '**/*_test.py',
];

export function isTestPath(path: string): boolean {
  return matchesAnyGlob(path, TEST_FILE_GLOBS);
}

export const DOC_FILE_GLOBS = ['**/*.md', '**/*.mdx', '**/*.txt', '**/*.rst', 'docs/**', '**/LICENSE', '**/NOTICE'];

export function isDocPath(path: string): boolean {
  return matchesAnyGlob(path, DOC_FILE_GLOBS);
}

export const LOCKFILE_GLOBS = [
  '**/*.lock',
  '**/package-lock.json',
  '**/pnpm-lock.yaml',
  '**/yarn.lock',
  '**/Cargo.lock',
  '**/go.sum',
  '**/poetry.lock',
];

export function isLockfilePath(path: string): boolean {
  return matchesAnyGlob(path, LOCKFILE_GLOBS);
}

export const DEPENDENCY_MANIFESTS = [
  'package.json',
  '**/package.json',
  'requirements.txt',
  '**/requirements.txt',
  'pyproject.toml',
  '**/pyproject.toml',
  'go.mod',
  '**/go.mod',
  'Cargo.toml',
  '**/Cargo.toml',
  'pom.xml',
  '**/pom.xml',
  'build.gradle',
  '**/build.gradle',
];

export function isDependencyManifest(path: string): boolean {
  return matchesAnyGlob(path, DEPENDENCY_MANIFESTS);
}
