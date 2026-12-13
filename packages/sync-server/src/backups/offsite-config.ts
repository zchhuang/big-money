import { readFileSync } from 'node:fs';

import { BackupError } from './models';

// The optional off-site copy (W8.2 M3): an S3-compatible bucket that mirrors
// BACKUP_DIR. The access key is a secret: it comes from the environment or a
// file the container runtime mounts (a Docker or Podman secret), and the
// server never writes it anywhere, logs it, or puts it in an error.

export type OffsiteConfig = {
  /** The bucket's S3 endpoint, `https://…` (http only for localhost). */
  endpoint: URL;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
};

const VARIABLES = [
  'BACKUP_S3_ENDPOINT',
  'BACKUP_S3_BUCKET',
  'BACKUP_S3_REGION',
  'BACKUP_S3_ACCESS_KEY_ID',
  'BACKUP_S3_SECRET_ACCESS_KEY',
] as const;

type Variable = (typeof VARIABLES)[number];

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function invalid(detail: string): never {
  throw new BackupError('offsite-config-invalid', detail);
}

/**
 * A variable's value, from `NAME` or the file `NAME_FILE` names, never both.
 * Only the variable's name ever goes into an error.
 */
function readVariable(
  env: NodeJS.ProcessEnv,
  name: Variable,
  readFile: (path: string) => string,
): string | null {
  const direct = env[name]?.trim() || null;
  const file = env[`${name}_FILE`]?.trim() || null;
  if (direct && file) invalid(`Set ${name} or ${name}_FILE, not both.`);
  if (!file) return direct;
  let value: string;
  try {
    value = readFile(file).trim();
  } catch {
    invalid(`${name}_FILE names a file the server can't read.`);
  }
  if (!value) invalid(`${name}_FILE names an empty file.`);
  return value;
}

/**
 * The off-site settings, or null when none is set. Refuses a partial or
 * unsafe configuration, so the server stops at start rather than run
 * without the off-site copy the owner asked for.
 */
export function readOffsiteConfig(
  env: NodeJS.ProcessEnv = process.env,
  readFile: (path: string) => string = path => readFileSync(path, 'utf8'),
): OffsiteConfig | null {
  const values = Object.fromEntries(
    VARIABLES.map(name => [name, readVariable(env, name, readFile)]),
  ) as Record<Variable, string | null>;
  const set = VARIABLES.filter(name => values[name] !== null);
  if (set.length === 0) return null;
  const missing = VARIABLES.filter(name => values[name] === null);
  if (missing.length > 0) invalid(`Missing: ${missing.join(', ')}.`);
  if (!env.BACKUP_DIR?.trim()) {
    invalid('The off-site copy mirrors BACKUP_DIR, so set BACKUP_DIR too.');
  }

  let endpoint: URL;
  try {
    endpoint = new URL(values.BACKUP_S3_ENDPOINT ?? '');
  } catch {
    invalid('BACKUP_S3_ENDPOINT is not a URL.');
  }
  const local = LOCAL_HOSTS.has(endpoint.hostname);
  if (
    !(
      endpoint.protocol === 'https:' ||
      (endpoint.protocol === 'http:' && local)
    )
  ) {
    invalid(
      'BACKUP_S3_ENDPOINT must start with https:// (http:// only for localhost).',
    );
  }
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  ) {
    invalid('BACKUP_S3_ENDPOINT must be only a scheme, host, port and path.');
  }
  const bucket = values.BACKUP_S3_BUCKET ?? '';
  // S3's bucket naming rules, which B2 and R2 follow.
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    invalid('BACKUP_S3_BUCKET is not a valid bucket name.');
  }
  const region = values.BACKUP_S3_REGION ?? '';
  if (!/^[a-z0-9-]{1,32}$/.test(region)) {
    invalid(
      'BACKUP_S3_REGION is not a region name, such as us-west-004 or auto.',
    );
  }
  return {
    endpoint,
    bucket,
    region,
    accessKeyId: values.BACKUP_S3_ACCESS_KEY_ID ?? '',
    secretAccessKey: values.BACKUP_S3_SECRET_ACCESS_KEY ?? '',
  };
}
