import { useEffect } from 'react';
import { useLocation } from 'react-router';

import { isSettingsAnchor, settingElementId } from './settingsAnchors';

/** Some settings wait for the server before they appear. */
const GIVE_UP_AFTER_MS = 5000;

/**
 * Scrolls to the setting named in the address (`#server-backups`) and focuses
 * it, so its outline shows which one was meant.
 */
export function useScrollToSetting() {
  const { key, hash } = useLocation();

  useEffect(() => {
    const anchor = hash.slice(1);
    if (!isSettingsAnchor(anchor)) return;

    const show = () => {
      const element = document.getElementById(settingElementId(anchor));
      if (!element) return false;
      element.scrollIntoView({ block: 'center' });
      element.focus({ preventScroll: true });
      return true;
    };

    const observer = new MutationObserver(() => {
      if (show()) observer.disconnect();
    });
    // After the search window has closed and given focus back.
    const start = setTimeout(() => {
      if (!show()) {
        observer.observe(document.body, { childList: true, subtree: true });
      }
    }, 50);
    const stop = setTimeout(() => observer.disconnect(), GIVE_UP_AFTER_MS);

    return () => {
      clearTimeout(start);
      clearTimeout(stop);
      observer.disconnect();
    };
  }, [key, hash]);
}
