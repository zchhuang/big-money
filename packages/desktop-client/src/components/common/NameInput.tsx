import { useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import { InitialFocus } from '@actual-app/components/initial-focus';
import { Input } from '@actual-app/components/input';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

type NameInputProps = {
  label: string;
  defaultName?: string;
  placeholder?: string;
  /**
   * Saves the name, without spaces around it. Gives back why it cannot be
   * used, which keeps the field open.
   */
  onSave: (name: string) => Promise<string | null>;
  /**
   * The field is no longer needed: saved, left as it was, or given up.
   * `isLeaving` when that came from pressing elsewhere.
   */
  onClose: (isLeaving: boolean) => void;
  /** Stays open, emptied, for the next name. */
  isRepeated?: boolean;
};

/** A name being typed in place. Enter or leaving it saves, Escape does not. */
export function NameInput({
  label,
  defaultName = '',
  placeholder,
  onSave,
  onClose,
  isRepeated = false,
}: NameInputProps) {
  const problemId = useId();
  const [name, setName] = useState(defaultName);
  const [problem, setProblem] = useState<string | null>(null);
  // Leaving the field must not save again what a key saved or gave up.
  const isSettled = useRef(false);

  async function save(isLeaving: boolean) {
    if (isSettled.current) return;
    isSettled.current = true;
    const typed = name.trim();
    if (typed && typed !== defaultName) {
      const found = await onSave(typed);
      if (found || (isRepeated && !isLeaving)) {
        isSettled.current = false;
        setProblem(found);
        if (!found) setName('');
        return;
      }
    }
    onClose(isLeaving);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      void save(false);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      isSettled.current = true;
      onClose(false);
    }
  }

  return (
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
      <InitialFocus>
        <Input
          aria-label={label}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? problemId : undefined}
          value={name}
          placeholder={placeholder}
          onChangeValue={value => {
            setName(value);
            setProblem(null);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => void save(true)}
        />
      </InitialFocus>
      {problem && (
        <Text
          id={problemId}
          role="alert"
          style={{ fontSize: 12, color: theme.errorText }}
        >
          {problem}
        </Text>
      )}
    </View>
  );
}
