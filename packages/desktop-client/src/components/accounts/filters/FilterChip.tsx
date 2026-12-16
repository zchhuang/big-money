import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Dialog } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgExpandArrow } from '@actual-app/components/icons/v0';
import { SvgRemove } from '@actual-app/components/icons/v2';
import { Popover } from '@actual-app/components/popover';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { RuleConditionEntity } from '@actual-app/core/types/models';

import { FilterEditor } from '#components/filters/FiltersMenu';
import { shouldCloseFilter } from '#components/filters/shouldCloseFilter';

import { filterButtonStyle } from './filterButtonStyle';

type FilterChipProps = {
  /** What the button filters by: "Date". */
  name: string;
  /** What it is set to, when it is: "This month". */
  value: ReactNode;
  onClear: () => void;
  /** The choices, given what closes them and what opens the editor. */
  children: (menu: { close: () => void; openEditor: () => void }) => ReactNode;
  /** A filter to start editing from, for what the choices leave out. */
  editing?: RuleConditionEntity;
  onEdit?: (condition: RuleConditionEntity) => void;
};

/** A filter with a button of its own, which says what it is set to. */
export function FilterChip({
  name,
  value,
  onClear,
  children,
  editing,
  onEdit,
}: FilterChipProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<'menu' | 'editor' | null>(null);
  const close = () => setOpen(null);
  const isSet = value !== null;

  return (
    <View style={{ flexDirection: 'row', flexShrink: 0, maxWidth: 180 }}>
      <Button
        ref={triggerRef}
        aria-haspopup="dialog"
        aria-expanded={open !== null}
        onPress={() => setOpen('menu')}
        style={{
          ...filterButtonStyle(isSet, isNarrowWidth),
          flexShrink: 1,
          ...(isSet && { borderTopRightRadius: 0, borderBottomRightRadius: 0 }),
        }}
      >
        {isSet ? (
          <>
            <span style={styles.visuallyHidden}>{name}: </span>
            <span style={styles.ellipsisText}>{value}</span>
          </>
        ) : (
          <>
            {name}
            <SvgExpandArrow
              width={7}
              height={7}
              style={{ flexShrink: 0, marginLeft: spacing.sm }}
            />
          </>
        )}
      </Button>
      {isSet && (
        <Button
          aria-label={t('Clear the filter: {{name}}', { name })}
          onPress={onClear}
          style={{
            ...filterButtonStyle(true, isNarrowWidth),
            flexShrink: 0,
            padding: `0 ${isNarrowWidth ? spacing.md : spacing.sm}px`,
            borderLeft: 0,
            borderTopLeftRadius: 0,
            borderBottomLeftRadius: 0,
          }}
        >
          <SvgRemove width={8} height={8} />
        </Button>
      )}
      <Popover
        triggerRef={triggerRef}
        placement="bottom start"
        isOpen={open === 'menu'}
        onOpenChange={isOpen => {
          // Opening the editor closes this one too.
          if (!isOpen) setOpen(now => (now === 'menu' ? null : now));
        }}
        style={{ minWidth: 220, maxWidth: 320 }}
      >
        <Dialog aria-label={name} style={{ outline: 'none' }}>
          {children({ close, openEditor: () => setOpen('editor') })}
        </Dialog>
      </Popover>
      {editing && onEdit && (
        <Popover
          triggerRef={triggerRef}
          placement="bottom start"
          isOpen={open === 'editor'}
          onOpenChange={isOpen => {
            if (!isOpen) close();
          }}
          shouldCloseOnInteractOutside={shouldCloseFilter}
          style={{ width: 275, padding: 15, color: theme.menuItemText }}
          data-testid="filters-menu-tooltip"
        >
          <FilterEditor
            field={editing.field}
            op={editing.op}
            value={editing.value}
            options={editing.options}
            onSave={onEdit}
            onClose={close}
          />
        </Popover>
      )}
    </View>
  );
}
