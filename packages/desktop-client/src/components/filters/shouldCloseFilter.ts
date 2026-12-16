let isDatepickerClick = false;

/** Whether a press outside a filter's window closes it. */
export function shouldCloseFilter(element: Element): boolean {
  // Datepicker selections for some reason register 2x clicks. The window
  // stays open after a date is picked, so the selection and the event after
  // it are ignored.
  if (element instanceof HTMLElement && element.dataset.pikaYear) {
    isDatepickerClick = true;
    return false;
  }
  if (isDatepickerClick) {
    isDatepickerClick = false;
    return false;
  }
  return !element.closest(
    '[data-testid="account-autocomplete-modal"], [data-testid="payee-autocomplete-modal"], [data-testid="category-autocomplete-modal"]',
  );
}
