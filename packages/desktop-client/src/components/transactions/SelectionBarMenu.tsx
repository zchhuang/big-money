import { Dialog, DialogTrigger } from 'react-aria-components';

import { Button } from '@actual-app/components/button';
import { SvgCheveronDown } from '@actual-app/components/icons/v1';
import { Menu } from '@actual-app/components/menu';
import type { MenuItem } from '@actual-app/components/menu';
import { Popover } from '@actual-app/components/popover';

type SelectionBarMenuProps<Name> = {
  label: string;
  items: Array<MenuItem<Name>>;
  onSelect: (name: Name) => void;
};

export function SelectionBarMenu<Name extends string>({
  label,
  items,
  onSelect,
}: SelectionBarMenuProps<Name>) {
  return (
    <DialogTrigger>
      <Button variant="bare">
        {label}
        <SvgCheveronDown width={14} height={14} style={{ marginLeft: 2 }} />
      </Button>
      <Popover placement="top start" style={{ minWidth: 200 }}>
        <Dialog aria-label={label}>
          <Menu slot="close" items={items} onMenuSelect={onSelect} />
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
