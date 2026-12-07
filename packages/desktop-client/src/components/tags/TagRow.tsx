import React, { memo, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgArrowThinRight } from '@actual-app/components/icons/v1';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import type { TagEntity } from '@actual-app/core/types/models';

import {
  Cell,
  CellButton,
  InputCell,
  Row,
  SelectCell,
} from '#components/table';
import { useContextMenu } from '#hooks/useContextMenu';
import { useNavigate } from '#hooks/useNavigate';
import { useProperFocus } from '#hooks/useProperFocus';
import { useSelectedDispatch, useSelectedItems } from '#hooks/useSelected';
import {
  useDeleteTagsMutation,
  useHideTagsMutation,
  useRenameTagMutation,
  useUnhideTagsMutation,
  useUpdateTagMutation,
} from '#tags';

import { TagEditor } from './TagEditor';

type TagRowProps = {
  tag: TagEntity;
  hovered?: boolean;
  onHover: (id?: string) => void;
  focusedField: string | null;
  onEdit: (id: string | null, field?: string) => void;
};

export const TagRow = memo(
  ({ tag, hovered, onHover, focusedField, onEdit }: TagRowProps) => {
    const { t } = useTranslation();
    const { isNarrowWidth } = useResponsive();
    const dispatchSelected = useSelectedDispatch();
    const selectedIds = useSelectedItems();
    const selected = selectedIds.has(tag.id);
    const borderColor = selected ? theme.tableBorderSelected : 'none';

    const colorButtonRef = useRef(null);
    useProperFocus(colorButtonRef, focusedField === 'color');
    const resetButtonRef = useRef(null);
    useProperFocus(resetButtonRef, focusedField === 'select');

    const triggerRef = useRef(null);
    const navigate = useNavigate();
    const { mutate: updateTag } = useUpdateTagMutation();
    const { mutate: renameTag } = useRenameTagMutation();
    const { mutate: deleteTags } = useDeleteTagsMutation();
    const { mutate: hideTags } = useHideTagsMutation();
    const { mutate: unhideTags } = useUnhideTagsMutation();

    const onUpdate = (description: string) => {
      updateTag({ tag: { ...tag, description } });
    };

    const onRename = (name: string) => {
      const trimmed = name.trim();
      if (!trimmed || trimmed === tag.tag) {
        return;
      }
      renameTag({ id: tag.id, tag: trimmed });
    };

    // Enter must be handled here: the navigator would otherwise move editing
    // to the next row's tag field, which after the list re-sorts is an
    // unrelated tag
    const onRenameKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        onRename(e.currentTarget.value);
        onEdit(null);
      }
    };

    const onShowActivity = () => {
      const filterConditions = [
        {
          field: 'notes',
          op: 'hasTags',
          value: `#${tag.tag}`,
          type: 'string',
        },
      ];
      void navigate('/accounts', {
        state: {
          goBack: true,
          filterConditions,
        },
      });
    };

    const contextActionIds = selected ? Array.from(selectedIds) : [tag.id];
    // The other actions apply to every id above, so renaming — which edits a
    // single row — is only offered when that is the one tag
    const isSingleTagAction = contextActionIds.length === 1;

    useContextMenu({
      triggerRef,
      items: [
        isSingleTagAction && {
          name: 'rename',
          text: t('Rename'),
          onClick: () => onEdit(tag.id, 'tag'),
        },
        {
          name: 'delete',
          text: t('Delete'),
          onClick: () => deleteTags({ ids: contextActionIds }),
        },
        tag.hidden
          ? {
              name: 'unhide',
              text: t('Unhide'),
              onClick: () => unhideTags({ ids: contextActionIds }),
            }
          : {
              name: 'hide',
              text: t('Hide'),
              onClick: () => hideTags({ ids: contextActionIds }),
            },
      ],
    });

    return (
      <Row
        ref={triggerRef}
        data-test-id={tag.id}
        height={isNarrowWidth ? 105 : undefined}
        style={{
          ...(isNarrowWidth
            ? {
                display: 'grid',
                gridTemplateColumns: '44px minmax(0, 1fr) 44px',
                gridTemplateRows: '52px 52px',
              }
            : {}),
          borderColor,
          backgroundColor: selected
            ? theme.tableRowBackgroundHighlight
            : hovered
              ? theme.tableRowBackgroundHover
              : theme.tableBackground,
        }}
        collapsed
        onMouseEnter={() => onHover(tag.id)}
        onMouseLeave={() => onHover()}
      >
        <SelectCell
          exposed={
            isNarrowWidth || hovered || selected || focusedField === 'select'
          }
          style={isNarrowWidth ? { width: 44, gridRow: '1 / 3' } : undefined}
          buttonProps={{ 'aria-label': t('Select {{tag}}', { tag: tag.tag }) }}
          focused={focusedField === 'select'}
          onSelect={e => {
            dispatchSelected({
              type: 'select',
              id: tag.id,
              isRangeSelect: e.shiftKey,
            });
          }}
          selected={selected}
        />

        {focusedField === 'tag' ? (
          <InputCell
            width={isNarrowWidth ? 'flex' : 250}
            name="tag"
            textAlign="flex"
            exposed
            value={tag.tag}
            inputProps={{
              onUpdate: onRename,
              onKeyDownCapture: onRenameKeyDown,
            }}
          />
        ) : (
          <Cell
            width={isNarrowWidth ? 'flex' : 250}
            plain
            style={{
              padding: '4px',
              display: 'block',
              minWidth: 0,
              overflow: 'hidden',
            }}
          >
            <TagEditor tag={tag} ref={colorButtonRef} />
          </Cell>
        )}

        <InputCell
          width="flex"
          name="description"
          style={
            isNarrowWidth
              ? { gridColumn: '2 / 4', gridRow: 2, minWidth: 0, minHeight: 44 }
              : undefined
          }
          textAlign="flex"
          exposed={focusedField === 'description'}
          onExpose={name => onEdit(tag.id, name)}
          value={tag.description || t('No description')}
          valueStyle={{
            opacity: tag.hidden ? 0.5 : undefined,
            fontStyle: !tag.description ? 'italic' : undefined,
            color: !tag.description ? theme.tableTextLight : undefined,
          }}
          inputProps={{
            value: tag.description || '',
            onUpdate,
            placeholder: t('No description'),
          }}
        />

        <Cell
          width="auto"
          style={{
            padding: isNarrowWidth ? 0 : '0 10px',
            ...(isNarrowWidth ? { gridColumn: 3, gridRow: 1 } : {}),
          }}
          plain
        >
          {isNarrowWidth ? (
            <Button
              variant="bare"
              onPress={onShowActivity}
              aria-label={t('View transactions for {{tag}}', { tag: tag.tag })}
            >
              <SvgArrowThinRight width={16} height={16} />
            </Button>
          ) : (
            <CellButton
              style={{
                borderRadius: 4,
                padding: '3px 6px',
                backgroundColor: theme.tableBackground,
                border: '1px solid ' + theme.tableBackground,
                color: theme.tableText,
                fontSize: 12,
                cursor: 'pointer',
                opacity: tag.hidden ? 0.5 : undefined,
                ':hover': { backgroundColor: theme.tableRowBackgroundHover },
              }}
              onSelect={onShowActivity}
            >
              <Text style={{ paddingRight: 5 }}>
                <Trans>View Transactions</Trans>
              </Text>
              <SvgArrowThinRight style={{ width: 8, height: 8 }} />
            </CellButton>
          )}
        </Cell>
      </Row>
    );
  },
);

TagRow.displayName = 'TagRow';
