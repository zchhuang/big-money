import { useResponsive } from '@actual-app/components/hooks/useResponsive';

import { useNavigate } from '#hooks/useNavigate';

/** Opens a category's transactions in `month`. */
export function useShowActivity(month: string) {
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  return (categoryId: string) => {
    if (isNarrowWidth) {
      void navigate(`/categories/${categoryId}?month=${month}`);
      return;
    }
    void navigate('/accounts', {
      state: {
        goBack: true,
        filterConditions: [
          { field: 'category', op: 'is', value: categoryId, type: 'id' },
          {
            field: 'date',
            op: 'is',
            value: month,
            options: { month: true },
            type: 'date',
          },
        ],
        categoryId,
      },
    });
  };
}
