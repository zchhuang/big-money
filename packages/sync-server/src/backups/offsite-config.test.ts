import { readOffsiteConfig } from './offsite-config';

// A made-up secret, so a test can look for it in every message.
const SECRET = 'fixture-secret-0f3a9c';

const valid = {
  BACKUP_DIR: '/backups',
  BACKUP_S3_ENDPOINT: 'https://s3.us-west-004.backblazeb2.com',
  BACKUP_S3_BUCKET: 'demo-big-money-backups',
  BACKUP_S3_REGION: 'us-west-004',
  BACKUP_S3_ACCESS_KEY_ID: 'fixture-key-id',
  BACKUP_S3_SECRET_ACCESS_KEY: SECRET,
};

function errorOf(env: NodeJS.ProcessEnv, readFile?: (path: string) => string) {
  try {
    readOffsiteConfig(env, readFile);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('expected the configuration to be refused');
}

describe('the off-site settings', () => {
  it('are off when no BACKUP_S3_ variable is set', () => {
    expect(readOffsiteConfig({ BACKUP_DIR: '/backups' })).toBeNull();
  });

  it('read a complete https configuration', () => {
    const config = readOffsiteConfig(valid);
    expect(config?.endpoint.href).toBe(
      'https://s3.us-west-004.backblazeb2.com/',
    );
    expect(config).toMatchObject({
      bucket: 'demo-big-money-backups',
      region: 'us-west-004',
      accessKeyId: 'fixture-key-id',
      secretAccessKey: SECRET,
    });
  });

  it('read the secret from a mounted secret file', () => {
    const { BACKUP_S3_SECRET_ACCESS_KEY: _, ...rest } = valid;
    const config = readOffsiteConfig(
      { ...rest, BACKUP_S3_SECRET_ACCESS_KEY_FILE: '/run/secrets/s3' },
      path => (path === '/run/secrets/s3' ? `${SECRET}\n` : ''),
    );
    expect(config?.secretAccessKey).toBe(SECRET);
  });

  it('allow http only for a bucket on this machine', () => {
    expect(
      readOffsiteConfig({
        ...valid,
        BACKUP_S3_ENDPOINT: 'http://localhost:9000',
      })?.endpoint.host,
    ).toBe('localhost:9000');
    expect(
      readOffsiteConfig({
        ...valid,
        BACKUP_S3_ENDPOINT: 'http://127.0.0.1:9000',
      })?.endpoint.host,
    ).toBe('127.0.0.1:9000');
  });

  it.each([
    [
      'a plain-http remote endpoint',
      { BACKUP_S3_ENDPOINT: 'http://s3.example.com' },
      'must start with https://',
    ],
    [
      'an endpoint that is not a URL',
      { BACKUP_S3_ENDPOINT: 'not a url' },
      'not a URL',
    ],
    [
      'credentials in the endpoint',
      { BACKUP_S3_ENDPOINT: `https://user:${SECRET}@s3.example.com` },
      'only a scheme, host, port and path',
    ],
    [
      'a bad bucket name',
      { BACKUP_S3_BUCKET: 'Bad_Bucket' },
      'BACKUP_S3_BUCKET',
    ],
    ['a bad region', { BACKUP_S3_REGION: 'us west' }, 'BACKUP_S3_REGION'],
    [
      'a missing setting',
      { BACKUP_S3_REGION: '' },
      'Missing: BACKUP_S3_REGION',
    ],
    ['no BACKUP_DIR to mirror', { BACKUP_DIR: '' }, 'set BACKUP_DIR too'],
    [
      'both a value and a file',
      { BACKUP_S3_SECRET_ACCESS_KEY_FILE: '/run/secrets/s3' },
      'not both',
    ],
  ])(
    'refuse %s, saying which setting and never the secret',
    (_case, change, says) => {
      const message = errorOf({ ...valid, ...change }, () => SECRET);
      expect(message).toContain('so the server did not start');
      expect(message).toContain(says);
      expect(message).not.toContain(SECRET);
    },
  );

  it('refuse a secret file it cannot read, or an empty one', () => {
    const { BACKUP_S3_SECRET_ACCESS_KEY: _, ...rest } = valid;
    const env = {
      ...rest,
      BACKUP_S3_SECRET_ACCESS_KEY_FILE: '/run/secrets/s3',
    };
    expect(
      errorOf(env, () => {
        throw new Error(`EACCES ${SECRET}`);
      }),
    ).toContain("names a file the server can't read");
    expect(errorOf(env, () => '  \n')).toContain('names an empty file');
  });
});
