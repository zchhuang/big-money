import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import type { EquityDocumentInfo } from '@actual-app/core/types/models';

import { useLocale } from '#hooks/useLocale';

import { describeEquityError } from './equityText';
import { useEquityChange } from './useEquityChange';

const TYPES: ReadonlyArray<EquityDocumentInfo['type']> = [
  'application/pdf',
  'image/png',
  'image/jpeg',
];
const MAX_BYTES = 10 * 1024 * 1024;

function isDocumentType(type: string): type is EquityDocumentInfo['type'] {
  return (TYPES as readonly string[]).includes(type);
}

function sizeText(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function base64Of(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

type GrantDocumentsProps = {
  grantId: string;
  documents: readonly EquityDocumentInfo[];
};

/**
 * The documents kept with a grant: encrypted on the owner's server, opened
 * only here, and never read by the app or an AI.
 */
export function GrantDocuments({ grantId, documents }: GrantDocumentsProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const input = useRef<HTMLInputElement>(null);
  const { run, isWorking, error } = useEquityChange();
  const [openError, setOpenError] = useState<string | null>(null);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!isDocumentType(file.type)) {
      await run(async () => ({ error: 'invalid-equity-document-type' }), {
        changesValue: false,
      });
      return;
    }
    if (file.size > MAX_BYTES) {
      await run(async () => ({ error: 'equity-document-too-large' }), {
        changesValue: false,
      });
      return;
    }
    const content = await base64Of(file);
    const type = file.type;
    await run(
      () =>
        send('equity-document-add', {
          grantId,
          document: { name: file.name, type, content },
        }),
      { changesValue: false },
    );
  }

  async function open(id: string) {
    setOpenError(null);
    const result = await send('equity-document-get', { id }).catch(() => ({
      error: 'network-failure',
    }));
    if ('error' in result) {
      setOpenError(describeEquityError(t, result.error));
      return;
    }
    const document = result.data;
    const bytes = Uint8Array.from(atob(document.content), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: document.type }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  return (
    <View style={{ gap: 8 }}>
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        <Trans>
          Documents are encrypted on your server and are never read by the app
          or sent to AI.
        </Trans>
      </span>
      {documents.length > 0 && (
        <ul
          aria-label={t('Documents')}
          style={{ listStyle: 'none', margin: 0, padding: 0 }}
        >
          {documents.map(document => (
            <li
              key={document.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: '6px 0',
                borderTop: `1px solid ${theme.tableBorder}`,
              }}
            >
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                {document.name}
              </span>
              <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
                {sizeText(document.size)} ·{' '}
                {monthUtils.format(
                  document.addedAt.slice(0, 10),
                  'MMM d, yyyy',
                  locale,
                )}
              </span>
              <Button variant="bare" onPress={() => void open(document.id)}>
                <Trans>Open</Trans>
              </Button>
              <Button
                variant="bare"
                isDisabled={isWorking}
                aria-label={t('Remove {{name}}', { name: document.name })}
                onPress={() =>
                  void run(
                    () => send('equity-document-remove', { id: document.id }),
                    { changesValue: false },
                  )
                }
              >
                <Trans>Remove</Trans>
              </Button>
            </li>
          ))}
        </ul>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <input
          ref={input}
          type="file"
          accept={TYPES.join(',')}
          onChange={event => void upload(event)}
          style={{ display: 'none' }}
          aria-hidden
          tabIndex={-1}
        />
        <Button isDisabled={isWorking} onPress={() => input.current?.click()}>
          {isWorking ? (
            <Trans>Keeping…</Trans>
          ) : (
            <Trans>Add grant document</Trans>
          )}
        </Button>
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>PDF, PNG or JPEG, up to 10 MB</Trans>
        </span>
      </View>
      {(error ?? openError) && (
        <p role="alert" style={{ color: theme.errorText, margin: 0 }}>
          {error ?? openError}
        </p>
      )}
    </View>
  );
}
