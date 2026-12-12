import { MobileBackButton } from '#components/mobile/MobileBackButton';
import { useNavigate } from '#hooks/useNavigate';

/** Back to the phone's More page, where Alerts is listed. */
export function InboxBackButton() {
  const navigate = useNavigate();
  return <MobileBackButton onPress={() => navigate('/more')} />;
}
