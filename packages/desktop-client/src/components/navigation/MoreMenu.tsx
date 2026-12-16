import { useState } from 'react';
import { Button, Dialog, DialogTrigger } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { SvgDotsHorizontalTriple } from '@actual-app/components/icons/v1';
import { Popover } from '@actual-app/components/popover';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { css, cx } from '@emotion/css';

import { MoreCount } from './MoreCount';
import { MorePagesList } from './MorePagesList';
import type { NavigationLink } from './navigationModel';
import { navigationTabClassName } from './navigationTabStyle';

type MoreMenuProps = {
  links: readonly NavigationLink[];
  /** The open page, when it is one of `links`. */
  current: NavigationLink | null;
};

/**
 * The "…" after the desktop tabs: a list of links to every page that is not a
 * tab. With one of them open, it carries that page's name and the tab mark.
 */
export function MoreMenu({ links, current }: MoreMenuProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={setIsOpen}>
      <Button
        data-current={current ? true : undefined}
        className={cx(
          navigationTabClassName,
          css({
            gap: 6,
            padding: '0 6px',
            minWidth: 32,
            justifyContent: 'center',
            fontSize: 'inherit',
            fontFamily: 'inherit',
            backgroundColor: 'transparent',
            borderWidth: '0 0 2px',
            '&[data-focus-visible]': {
              outline: `2px solid ${theme.brand}`,
              outlineOffset: -2,
            },
          }),
        )}
      >
        {current?.label}
        <SvgDotsHorizontalTriple
          aria-hidden="true"
          style={{
            width: 16,
            height: 16,
            flexShrink: 0,
            // The icon's dots are drawn top to bottom.
            transform: 'rotateZ(90deg)',
          }}
        />
        <span style={styles.visuallyHidden}>
          {current ? t(', current page. More pages') : t('More pages')}
        </span>
        <MoreCount links={links} />
      </Button>
      <Popover placement="bottom start" style={{ minWidth: 190 }}>
        <Dialog aria-label={t('More pages')} style={{ outline: 'none' }}>
          <MorePagesList
            links={links}
            current={current}
            onFollow={() => setIsOpen(false)}
          />
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
