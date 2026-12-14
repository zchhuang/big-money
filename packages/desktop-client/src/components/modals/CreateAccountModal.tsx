import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { InitialFocus } from '@actual-app/components/initial-focus';
import { Paragraph } from '@actual-app/components/paragraph';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { Modal, ModalCloseButton, ModalHeader } from '#components/common/Modal';
import { useNavigate } from '#hooks/useNavigate';
import { pushModal } from '#modals/modalsSlice';
import { useDispatch } from '#redux';

/**
 * Add account: connect through Plaid (on Connections, the one connect flow),
 * or keep an account by hand. Actual's own bank-sync providers are not
 * offered in Big Money.
 */
export function CreateAccountModal() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const buttonStyle = { padding: '10px 0', fontSize: 15, fontWeight: 600 };
  const noteStyle = { fontSize: 15, color: theme.pageTextSubdued };

  return (
    <Modal name="add-account">
      {({ state }) => (
        <>
          <ModalHeader
            title={t('Add account')}
            rightContent={<ModalCloseButton onPress={() => state.close()} />}
          />
          <View style={{ maxWidth: 500, gap: 24, color: theme.pageText }}>
            <View style={{ gap: 10 }}>
              <InitialFocus>
                <Button
                  variant="primary"
                  style={buttonStyle}
                  onPress={() => {
                    state.close();
                    void navigate('/connections');
                  }}
                >
                  <Trans>Connect an account</Trans>
                </Button>
              </InitialFocus>
              <Paragraph style={noteStyle}>
                <Trans>
                  Connect a bank, card, brokerage or loan through Plaid. Its
                  accounts and transactions then stay current on their own.
                </Trans>
              </Paragraph>
            </View>

            <View style={{ gap: 10 }}>
              <Button
                style={buttonStyle}
                onPress={() =>
                  dispatch(pushModal({ modal: { name: 'add-local-account' } }))
                }
              >
                <Trans>Add an account by hand</Trans>
              </Button>
              <Paragraph style={noteStyle}>
                <Trans>
                  Enter its transactions yourself, or import a file from your
                  bank (OFX, QFX, QIF or CSV) from the account's page.
                </Trans>
              </Paragraph>
            </View>
          </View>
        </>
      )}
    </Modal>
  );
}
