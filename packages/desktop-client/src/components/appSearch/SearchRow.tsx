import type { ComponentProps, ReactNode } from 'react';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';
import { Command } from 'cmdk';

import type { SearchDestination } from './useSearchDestinations';

const itemClassName = css({
  padding: '8px 12px',
  cursor: 'pointer',
  fontSize: 14,
  borderRadius: 4,
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  '@media (max-width: 730px)': { minHeight: 44 },
  '& > svg': { flexShrink: 0 },
  // Avoid showing mouse hover styles when using keyboard navigation
  '[data-cmdk-list]:not([data-cmdk-list-nav-active]) &:hover': {
    backgroundColor: theme.menuItemBackgroundHover,
    color: theme.menuItemTextHover,
  },
  "&[data-selected='true']": {
    backgroundColor: theme.menuItemBackgroundHover,
    color: theme.menuItemTextHover,
  },
});

type SearchRowProps = {
  name: string;
  /** The other word that found the row, when it was not the name. */
  keyword?: string | null;
  Icon: SearchDestination['Icon'];
  /** Shown at the end of the row, such as a balance. */
  detail?: ReactNode;
} & Pick<ComponentProps<typeof Command.Item>, 'value' | 'onSelect'>;

export function SearchRow({
  name,
  keyword,
  Icon,
  detail,
  ...props
}: SearchRowProps) {
  return (
    <Command.Item {...props} className={itemClassName}>
      <Icon width={16} height={16} />
      <Text
        style={{
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {name}
        {keyword && (
          <Text style={{ marginLeft: 8, color: theme.pageTextSubdued }}>
            {keyword}
          </Text>
        )}
      </Text>
      {detail && (
        <Text style={{ flexShrink: 0, color: theme.pageTextSubdued }}>
          {detail}
        </Text>
      )}
    </Command.Item>
  );
}
