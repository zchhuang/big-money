import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { Query } from '@actual-app/core/shared/query';

import { useCategories } from '#hooks/useCategories';
import { aqlQuery } from '#queries/aqlQuery';

import { rowsOf } from './checks';
import { PickList } from './PickList';

type CategoryPickListProps = {
  pickedId: string | undefined;
  getOthers: () => Promise<Query>;
  onPick: (id: string) => void;
  onMore: () => void;
};

async function countByCategory(query: Query): Promise<Record<string, number>> {
  const { data } = await aqlQuery(
    rowsOf(query)
      .groupBy('category')
      .select(['category', { count: { $count: '$id' } }]),
  );
  return Object.fromEntries(
    (data as { category: string | null; count: number }[]).flatMap(
      ({ category, count }) => (category ? [[category, count]] : []),
    ),
  );
}

/** Every category, with how many of the page's transactions are in it. */
export function CategoryPickList({
  pickedId,
  getOthers,
  onPick,
  onMore,
}: CategoryPickListProps) {
  const { t } = useTranslation();
  const { data: { grouped } = { grouped: [] } } = useCategories();
  const [counts, setCounts] = useState<Record<string, number> | null>(null);

  // Counted once, when the list opens.
  const count = useEffectEvent(async () => countByCategory(await getOthers()));
  useEffect(() => {
    let isOpen = true;
    count().then(
      found => {
        if (isOpen) setCounts(found);
      },
      // The list works without them.
      () => undefined,
    );
    return () => {
      isOpen = false;
    };
  }, []);

  return (
    <PickList
      placeholder={t('Find a category')}
      emptyText={t('No categories')}
      pickedId={pickedId}
      onPick={onPick}
      more={{ text: t('Several or others…'), onPress: onMore }}
      groups={grouped.map(group => ({
        heading: group.name,
        items: (group.categories ?? [])
          // A hidden one is listed while something is in it.
          .filter(({ id, hidden }) => !(hidden || group.hidden) || counts?.[id])
          .map(({ id, name }) => ({
            id,
            text: name,
            ...(counts && { count: counts[id] ?? 0 }),
          })),
      }))}
    />
  );
}
