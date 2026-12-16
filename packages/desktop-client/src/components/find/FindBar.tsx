import { useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import {
  SvgCheveronDown,
  SvgCheveronUp,
} from '@actual-app/components/icons/v1';
import { SvgRemove } from '@actual-app/components/icons/v2';
import { Input } from '@actual-app/components/input';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { FIND_IGNORE_ATTRIBUTE } from './findMatches';
import { useFindMatches } from './useFindMatches';

type FindBarProps = {
  inputRef: RefObject<HTMLInputElement | null>;
  /** The page, without the navigation around it. */
  contentRef: RefObject<HTMLElement | null>;
  onClose: () => void;
};

/** Finds words and figures on the page that is open. */
export function FindBar({ inputRef, contentRef, onClose }: FindBarProps) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const { count, index, step } = useFindMatches(contentRef, text);
  const hasText = text.trim() !== '';

  const onKeyDown = (e: KeyboardEvent) => {
    const isFindNext = e.key === 'g' && (e.metaKey || e.ctrlKey);
    const isEnter = e.key === 'Enter' && e.target === inputRef.current;
    if (isFindNext || isEnter) {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
    // The page's own shortcuts are not for what is typed here.
    if (!(e.metaKey || e.ctrlKey)) e.stopPropagation();
  };

  return (
    <View
      role="search"
      aria-label={t('Find on this page')}
      {...{ [FIND_IGNORE_ATTRIBUTE]: true }}
      onKeyDown={onKeyDown}
      style={{
        position: 'fixed',
        top: 60,
        right: 10,
        zIndex: 2000,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        padding: 6,
        backgroundColor: theme.menuBackground,
        border: `1px solid ${theme.menuBorder}`,
        borderRadius: 6,
        boxShadow: styles.cardShadow,
      }}
    >
      <Input
        ref={inputRef}
        autoFocus
        aria-label={t('Find on this page')}
        placeholder={t('Find on this page')}
        value={text}
        onChangeValue={setText}
        style={{ width: 200 }}
      />
      <Text
        role="status"
        style={{
          ...styles.tnum,
          minWidth: 76,
          textAlign: 'center',
          fontSize: 12,
          color: theme.pageTextSubdued,
        }}
      >
        {hasText &&
          (count > 0
            ? t('{{current}} of {{total}}', {
                current: index + 1,
                total: count,
              })
            : t('No matches'))}
      </Text>
      <Button
        variant="bare"
        aria-label={t('Previous match')}
        isDisabled={count === 0}
        onPress={() => step(-1)}
      >
        <SvgCheveronUp width={14} height={14} />
      </Button>
      <Button
        variant="bare"
        aria-label={t('Next match')}
        isDisabled={count === 0}
        onPress={() => step(1)}
      >
        <SvgCheveronDown width={14} height={14} />
      </Button>
      <Button variant="bare" aria-label={t('Close find')} onPress={onClose}>
        <SvgRemove width={8} height={8} style={{ margin: 3 }} />
      </Button>
    </View>
  );
}
