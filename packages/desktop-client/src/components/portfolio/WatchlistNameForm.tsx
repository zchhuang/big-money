import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { View } from '@actual-app/components/view';

/** A list's name, for a new list or a new name for one. */
export function WatchlistNameForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: string;
  submitLabel: string;
  onSubmit: (name: string) => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial);
  const submit = () => {
    if (name.trim()) onSubmit(name.trim());
  };
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 8,
      }}
    >
      <Input
        aria-label={t('List name')}
        placeholder={t('List name')}
        value={name}
        maxLength={60}
        autoFocus
        onChangeValue={setName}
        onEnter={submit}
        style={{ width: 220 }}
      />
      <Button variant="primary" onPress={submit} isDisabled={!name.trim()}>
        {submitLabel}
      </Button>
      {onCancel && (
        <Button onPress={onCancel}>
          <Trans>Cancel</Trans>
        </Button>
      )}
    </View>
  );
}
