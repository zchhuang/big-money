import { t } from 'i18next';

import { pushModal } from '#modals/modalsSlice';
import type { AppDispatch } from '#redux/store';

/** Asks for a file from a bank, then opens what is in it to import. */
export async function importFile(
  accountId: string,
  dispatch: AppDispatch,
  onImported?: () => void,
) {
  const files = await window.Actual.openFileDialog({
    filters: [
      {
        name: t('Financial files'),
        extensions: ['qif', 'ofx', 'qfx', 'csv', 'tsv', 'xml'],
      },
    ],
  });
  if (!files?.length) return;
  dispatch(
    pushModal({
      modal: {
        name: 'import-transactions',
        options: {
          accountId,
          filename: files[0],
          onImported: (didChange: boolean) => {
            if (didChange) onImported?.();
          },
        },
      },
    }),
  );
}
