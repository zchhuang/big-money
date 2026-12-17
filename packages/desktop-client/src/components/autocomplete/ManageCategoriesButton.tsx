import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';

import { useNavigate } from '#hooks/useNavigate';

/** Under a category menu: to the page where categories are changed. */
export function ManageCategoriesButton() {
  const navigate = useNavigate();
  return (
    <Button
      variant="menu"
      onPress={() => void navigate('/settings/categories')}
    >
      <Trans>Edit categories</Trans>
    </Button>
  );
}
