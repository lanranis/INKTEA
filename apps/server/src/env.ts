import fs from 'node:fs';
import path from 'node:path';

/**
 * Parse a .env file into key-value pairs.
 * Supports comments (#), optional `export ` prefix, and single/double quoted values.
 */
export function parseEnvContent(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = withoutExport.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = withoutExport.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = withoutExport.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\t/g, '\t')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
    } else {
      // Strip unquoted trailing inline comment (` # ...`)
      const hashIdx = value.search(/\s+#/);
      if (hashIdx !== -1) {
        value = value.slice(0, hashIdx).trim();
      }
    }

    result[key] = value;
  }

  return result;
}

/**
 * Load `.env.local` and `.env` from apps/server and monorepo root into `process.env`.
 * Priority: existing shell env > apps/server/.env.local > apps/server/.env > root/.env.local > root/.env
 */
export function loadServerEnv(serverRoot: string): string[] {
  const repoRoot = path.resolve(serverRoot, '../..');
  const candidates = [
    path.join(serverRoot, '.env.local'),
    path.join(serverRoot, '.env'),
    path.join(repoRoot, '.env.local'),
    path.join(repoRoot, '.env')
  ];

  const loaded: string[] = [];
  const seen = new Set<string>();

  for (const filePath of candidates) {
    const normalized = path.resolve(filePath);
    if (seen.has(normalized)) continue;
    seen.add(normalized);

    if (!fs.existsSync(normalized)) continue;
    try {
      const content = fs.readFileSync(normalized, 'utf8');
      const parsed = parseEnvContent(content);
      for (const [k, v] of Object.entries(parsed)) {
        if (process.env[k] === undefined) {
          process.env[k] = v;
        }
      }
      loaded.push(normalized);
    } catch {
      // Ignore unreadable env file
    }
  }

  return loaded;
}
