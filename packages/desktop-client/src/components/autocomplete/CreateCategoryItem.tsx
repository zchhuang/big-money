import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgAdd, SvgCheveronLeft } from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { css } from '@emotion/css';

import type { CreateItem } from './createCategoryItems';

type CreateCategoryItemProps = {
  create: CreateItem['create'];
  highlighted: boolean;
  embedded?: boolean;
};

/** One line of a category menu that leads to a new category. */
export function CreateCategoryItem({
  create,
  highlighted,
  embedded,
  ...props
}: CreateCategoryItemProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const iconSize = isNarrowWidth ? 14 : 8;
  const isNotice = create.kind === 'hidden';

  function describe(): { label: string; hint?: string; detail?: string } {
    const interpolation = { escapeValue: false };
    switch (create.kind) {
      case 'standard':
        return {
          label: t('Create category "{{name}}"', {
            name: create.name,
            interpolation,
          }),
          detail: t('Standard category, in {{group}}', {
            group: create.groupName,
            interpolation,
          }),
        };
      case 'named':
        return {
          label: t('Create category "{{name}}"', {
            name: create.name,
            interpolation,
          }),
        };
      case 'in-group':
        return {
          label: create.groupName,
          hint: create.isSuggested ? t('Suggested') : undefined,
        };
      case 'back':
        return { label: t('Back to categories') };
      case 'hidden':
        return {
          label: t(
            '"{{name}}" already exists, but it is hidden. To use it, show it again in Settings, under Categories.',
            { name: create.name, interpolation },
          ),
        };
      default:
        throw new Error('Unknown item');
    }
  }
  const { label, hint, detail } = describe();
  const Icon =
    create.kind === 'back'
      ? SvgCheveronLeft
      : create.kind === 'standard' || create.kind === 'named'
        ? SvgAdd
        : null;

  return (
    <button
      type="button"
      data-testid={`create-category-${create.kind}`}
      data-highlighted={highlighted || undefined}
      className={css({
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        width: '100%',
        textAlign: 'left',
        border: 'none',
        font: 'inherit',
        padding: '4px 9px',
        paddingLeft: create.kind === 'in-group' ? 20 : 9,
        borderRadius: embedded ? 4 : 0,
        backgroundColor:
          highlighted && !isNotice
            ? theme.menuAutoCompleteBackgroundHover
            : 'transparent',
        color: isNotice
          ? theme.pageTextSubdued
          : highlighted
            ? theme.menuAutoCompleteItemTextHover
            : theme.menuAutoCompleteItemText,
        ...(isNarrowWidth && {
          ...styles.mobileMenuItem,
          ...((isNotice || detail) && { height: 'auto' }),
        }),
        ...(isNarrowWidth &&
          create.kind === 'in-group' && {
            borderRadius: 0,
            borderTop: `1px solid ${theme.pillBorder}`,
          }),
      })}
      {...props}
      aria-disabled={isNotice || undefined}
    >
      {Icon && (
        <Icon width={iconSize} height={iconSize} style={{ flexShrink: 0 }} />
      )}
      {isNotice ? (
        <Text>{label}</Text>
      ) : (
        <View style={{ flex: '0 1 auto', minWidth: 0 }}>
          <TextOneLine>{label}</TextOneLine>
          {detail && (
            <TextOneLine
              style={{
                fontSize: isNarrowWidth ? 13 : 11,
                color: theme.pageTextSubdued,
              }}
            >
              {detail}
            </TextOneLine>
          )}
        </View>
      )}
      {hint && (
        <Text
          style={{
            flexShrink: 0,
            marginLeft: 'auto',
            color: theme.pageTextSubdued,
          }}
        >
          {hint}
        </Text>
      )}
    </button>
  );
}
