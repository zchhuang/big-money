import { useState } from 'react';
import type { FormEvent } from 'react';
import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { spacing } from '@actual-app/components/tokens';

type AiTextSettingProps = {
  id: string;
  /** What is saved now; a secret passes an empty string. */
  saved: string;
  type?: 'text' | 'password';
  inputMode?: 'numeric' | 'url';
  placeholder?: string;
  isPrimary?: boolean;
  isDisabled: boolean;
  /** Saves the typed value; resolves to whether it was accepted. */
  onSave: (value: string) => Promise<boolean>;
};

/** One typed setting with its own Save, which waits until it differs. */
export function AiTextSetting({
  id,
  saved,
  type = 'text',
  inputMode,
  placeholder,
  isPrimary = false,
  isDisabled,
  onSave,
}: AiTextSettingProps) {
  // Null while untouched, so that a saved value shows through.
  const [typed, setTyped] = useState<string | null>(null);
  const value = typed ?? saved;
  const canSave = !isDisabled && value.trim() !== '' && value.trim() !== saved;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (canSave && (await onSave(value.trim()))) setTyped(null);
  }

  return (
    <form
      onSubmit={event => void submit(event)}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: spacing.xs,
        maxWidth: 440,
      }}
    >
      <Input
        id={id}
        type={type}
        inputMode={inputMode}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        onChangeValue={setTyped}
        style={{ flex: '1 1 200px', minWidth: 0 }}
      />
      <Button
        type="submit"
        variant={isPrimary ? 'primary' : 'normal'}
        isDisabled={!canSave}
      >
        <Trans>Save</Trans>
      </Button>
    </form>
  );
}
