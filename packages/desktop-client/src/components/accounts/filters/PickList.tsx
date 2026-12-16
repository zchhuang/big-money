import { useState } from 'react';

import { Input } from '@actual-app/components/input';
import { Menu } from '@actual-app/components/menu';
import type { MenuItem } from '@actual-app/components/menu';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';

export type PickGroup = {
  heading?: string;
  items: { id: string; text: string; count?: number }[];
};

type PickListProps = {
  /** What to type: "Find a category". */
  placeholder: string;
  groups: PickGroup[];
  /** The one in use. */
  pickedId?: string;
  emptyText: string;
  onPick: (id: string) => void;
  /** An action under the list, whatever is typed. */
  more?: { text: string; onPress: () => void };
};

const MORE = 'more-choices';

/** A long list to pick one from, by typing part of its name or by arrow keys. */
export function PickList({
  placeholder,
  groups,
  pickedId,
  emptyText,
  onPick,
  more,
}: PickListProps) {
  const [typed, setTyped] = useState('');
  const wanted = typed.trim().toLocaleLowerCase();
  const matching = groups
    .map(group => ({
      ...group,
      items: group.items.filter(item =>
        item.text.toLocaleLowerCase().includes(wanted),
      ),
    }))
    .filter(group => group.items.length > 0);

  const items: MenuItem[] = [];
  for (const { heading, items: choices } of matching) {
    if (heading) items.push({ type: Menu.label, name: heading, text: heading });
    for (const { id, text, count } of choices) {
      items.push({ name: id, text, key: count?.toString() });
    }
  }
  const isEmpty = items.length === 0;
  if (more) items.push(Menu.line, { name: MORE, text: more.text });
  const counts = new Map(
    groups.flatMap(group => group.items.map(item => [item.id, item.count])),
  );

  return (
    <View style={{ maxHeight: 'min(420px, 60vh)' }}>
      <Menu
        style={{ minHeight: 0, overflowY: 'auto' }}
        header={
          <View
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 1,
              flexShrink: 0,
              padding: spacing.sm,
              backgroundColor: theme.menuBackground,
            }}
          >
            <Input
              autoFocus
              aria-label={placeholder}
              placeholder={placeholder}
              value={typed}
              onChangeValue={setTyped}
              onKeyDown={e => {
                const first = matching[0]?.items[0];
                if (e.key === 'Enter' && wanted && first) {
                  e.preventDefault();
                  e.stopPropagation();
                  onPick(first.id);
                }
              }}
            />
          </View>
        }
        items={items}
        getItemStyle={({ name }) => ({
          flexShrink: 0,
          ...(name === pickedId && { color: theme.menuItemTextSelected }),
          ...(counts.get(name) === 0 && { color: theme.pageTextSubdued }),
        })}
        onMenuSelect={name => {
          if (name === MORE) more?.onPress();
          else onPick(name);
        }}
        footer={
          isEmpty && (
            <View style={{ padding: 10, color: theme.pageTextSubdued }}>
              {emptyText}
            </View>
          )
        }
      />
    </View>
  );
}
