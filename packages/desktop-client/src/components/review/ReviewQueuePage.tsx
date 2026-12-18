import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { ReviewQueueItem } from '@actual-app/core/server/categorization/app';
import { format as formatDate } from '@actual-app/core/shared/months';

import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page } from '#components/Page';
import { useAccounts } from '#hooks/useAccounts';
import { useCategories } from '#hooks/useCategories';
import { useDateFormat } from '#hooks/useDateFormat';
import { useFormat } from '#hooks/useFormat';
import { useSelected } from '#hooks/useSelected';
import { pushModal } from '#modals/modalsSlice';
import { useDispatch } from '#redux';

import { AutomaticReviewSection } from './AutomaticReviewSection';
import { FewCategoriesNotice } from './FewCategoriesNotice';
import { HeldReviewSection } from './HeldReviewSection';
import { NewCategorySuggestions } from './NewCategorySuggestions';
import { PaysBackPicker } from './PaysBackPicker';
import { isBankRow } from './refundReviewModel';
import { RefundReviewSection } from './RefundReviewSection';
import { ReviewAiNotice } from './ReviewAiNotice';
import { ReviewKeyLegend } from './ReviewKeyLegend';
import { describeReviewOutcome, describeReviewProblem } from './reviewMessages';
import {
  actionTargets,
  focusAfterRemoval,
  hasSuggestion,
  hasTooFewCategories,
  moveFocus,
  newCategoryGroups,
} from './reviewQueueModel';
import { ReviewQueueRow } from './ReviewQueueRow';
import { ReviewRowResult } from './ReviewRowResult';
import { ReviewSplitEditor } from './ReviewSplitEditor';
import { TransferReviewSection } from './TransferReviewSection';
import { useRefundReview } from './useRefundReview';
import { useReviewQueue } from './useReviewQueue';

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/**
 * The review queue (W3.1, DESIGN.md section 5): every uncategorized
 * transaction in open budget accounts, cleared from the keyboard. Choices go
 * through the same engine as `actual categorize`, so corrections, suggestions
 * and undo follow the same rules in both; each keeps its own feedback.
 */
export function ReviewQueuePage() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const location = useLocation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const dateFormat = useDateFormat() || 'MM/dd/yyyy';
  const { data: categories, isPlaceholderData: isLoadingCategories } =
    useCategories();
  const { data: accounts = [] } = useAccounts();
  const review = useReviewQueue();
  const refunds = useRefundReview();
  const items = review.queue?.items ?? [];

  const [focusedId, setFocusedId] = useState<string | null>(null);
  // Drops rows that leave the queue, like every list with checkboxes.
  const selection = useSelected('review', items, []);
  const selectedItems = items.filter(item => selection.items.has(item.id));
  const selected = new Set(selectedItems.map(item => item.id));
  const [splittingId, setSplittingId] = useState<string | null>(null);
  const [payingBackId, setPayingBackId] = useState<string | null>(null);
  const refundRegionRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const previousItems = useRef<ReviewQueueItem[]>([]);
  // Whether the pointer, not the keyboard, was used last in the list.
  const isPointing = useRef(false);

  // Keep focus on rows that are still in the queue.
  const { queue } = review;
  useEffect(() => {
    const current = queue?.items ?? [];
    const ids = new Set(current.map(item => item.id));
    const before = previousItems.current;
    setFocusedId(focused => focusAfterRemoval(before, current, focused));
    setSplittingId(id => (id && ids.has(id) ? id : null));
    setPayingBackId(id => (id && ids.has(id) ? id : null));
    previousItems.current = current;
  }, [queue]);

  // Cmd/Ctrl+Z here undoes the queue's last change from this visit, before
  // the app's own undo sees it. Otherwise the app's undo runs.
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'z' &&
        !isTyping(event.target) &&
        review.undoable &&
        !review.isBusy
      ) {
        event.preventDefault();
        event.stopPropagation();
        void review.undo();
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  const categoryList = categories?.list ?? [];
  function categoryName(id: string) {
    return categoryList.find(c => c.id === id)?.name ?? t('Unknown category');
  }
  function accountName(id: string) {
    return accounts.find(a => a.id === id)?.name ?? '';
  }
  const money = (value: number) => format(value, 'financial');
  const parse = (text: string) => format.fromEdit(text);

  function refocusList() {
    if (!isNarrowWidth) listRef.current?.focus({ preventScroll: true });
  }

  /** `onClose` puts focus back where the choice began; the queue by default. */
  function chooseCategory(
    onSelect: (id: string) => void,
    title: string,
    onClose: () => void = refocusList,
  ) {
    dispatch(
      pushModal({
        modal: {
          name: 'category-autocomplete',
          options: {
            title,
            closeOnSelect: true,
            canCreate: true,
            showManageCategories: true,
            onSelect: id => {
              if (id) onSelect(id);
            },
            onClose,
          },
        },
      }),
    );
  }

  function categorize(targets: ReviewQueueItem[]) {
    if (targets.length === 0) return;
    const title =
      targets.length === 1
        ? targets[0].merchant || t('Choose category')
        : t('Categorize {{count}} transactions', { count: targets.length });
    chooseCategory(
      category =>
        void review.categorize(
          targets.map(item => ({ id: item.id, category })),
        ),
      title,
    );
  }

  // Says which suggestion was on screen: another may have replaced it since.
  function shownSuggestions(targets: ReviewQueueItem[]) {
    return targets.flatMap(item =>
      hasSuggestion(item) && item.suggestion
        ? [{ id: item.id, shown: item.suggestion.category }]
        : [],
    );
  }

  function accept(targets: ReviewQueueItem[]) {
    const shown = shownSuggestions(targets);
    if (shown.length > 0) void review.categorize(shown);
  }

  function dismiss(targets: ReviewQueueItem[]) {
    const shown = shownSuggestions(targets);
    if (shown.length > 0) void review.dismiss(shown);
  }

  /** Selects or clears a row or, with Shift, every row from the last one. */
  function toggle(id: string, isRangeSelect = false) {
    selection.dispatch({ type: 'select', id, isRangeSelect });
  }

  function clearSelection() {
    selection.dispatch({ type: 'select-none' });
  }

  function onListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Queue keys act on the cursor row, so they apply only while the list
    // itself has focus. A button reached with Tab, or the split editor, may
    // belong to another row: its keys stay its own.
    if (event.target !== event.currentTarget) return;
    if (event.metaKey || event.ctrlKey) {
      if (event.key.toLowerCase() === 'a' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        selection.dispatch({ type: 'select-all' });
      }
      return;
    }
    const targets = actionTargets(items, focusedId, selected);
    const focused = items.find(item => item.id === focusedId);
    const key = event.key;
    // Like the buttons, actions wait for the last one to finish: a repeated
    // key must not resend a change already made.
    if (review.isBusy && ['Enter', 'c', 'a', 'd', 's', 'z'].includes(key)) {
      event.preventDefault();
      return;
    }
    let handled = true;
    if (key === 'ArrowDown' || key === 'j') {
      setFocusedId(moveFocus(items, focusedId, 1));
    } else if (key === 'ArrowUp' || key === 'k') {
      setFocusedId(moveFocus(items, focusedId, -1));
    } else if ((key === 'x' || key === ' ') && focused) {
      toggle(focused.id);
    } else if (key === 'Enter' || key === 'c') {
      categorize(targets);
    } else if (key === 'a') {
      accept(targets);
    } else if (key === 'd') {
      dismiss(targets);
    } else if (key === 's' && focused && !focused.parentId) {
      setSplittingId(focused.id);
    } else if (key === 'z' && !event.shiftKey && review.undoable) {
      void review.undo();
    } else if (key === 'Escape' && selected.size > 0) {
      clearSelection();
    } else {
      handled = false;
    }
    if (handled) event.preventDefault();
  }

  // The keyboard cursor is kept in view. A pointer is already on its row, and
  // moving the list under a press would lose the click.
  useEffect(() => {
    if (focusedId && !isPointing.current) {
      document
        .getElementById(`review-row-${focusedId}`)
        ?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [focusedId]);

  const suggestions = items.filter(hasSuggestion);
  const selectedSuggestions = selectedItems.filter(hasSuggestion);
  const undo = review.undoable;
  const size = isNarrowWidth ? 'large' : undefined;
  const statusText = review.problem
    ? describeReviewProblem(t, review.problem)
    : review.outcome
      ? describeReviewOutcome(t, review.outcome)
      : '';

  function acceptLabel(count: number) {
    return count === 1
      ? t('Accept 1 suggestion')
      : t('Accept {{count}} suggestions', { count });
  }

  const header = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 10,
        padding: isNarrowWidth ? '12px 0' : '4px 0 14px',
      }}
    >
      <View style={{ gap: 2 }}>
        <Text style={{ fontSize: 15, fontWeight: 600, color: theme.pageText }}>
          <Trans>Review queue</Trans>
        </Text>
        <Text
          style={{ ...styles.tnum, fontSize: 12, color: theme.pageTextSubdued }}
        >
          {review.queue
            ? items.length === 0
              ? t('All caught up')
              : items.length === 1
                ? t('1 needs a category')
                : t('{{count}} need a category', { count: items.length })
            : t('Loading…')}
          {review.isAskingAi && ` · ${t('asking AI…')}`}
        </Text>
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 8,
          alignItems: 'center',
        }}
      >
        {undo && (
          <Button
            variant="normal"
            size={size}
            isDisabled={review.isBusy}
            onPress={() => void review.undo()}
          >
            {undo.split
              ? t('Undo split')
              : undo.count === 1
                ? t('Undo 1 change')
                : t('Undo {{count}} changes', { count: undo.count })}
          </Button>
        )}
        {suggestions.length > 0 && (
          <Button
            variant="normal"
            size={size}
            isDisabled={review.isBusy}
            onPress={() => accept(suggestions)}
          >
            {acceptLabel(suggestions.length)}
          </Button>
        )}
        {items.length > 0 && (
          <Button
            variant="primary"
            size={size}
            isDisabled={review.isBusy || review.autoTarget !== null}
            onPress={() =>
              void review.categorizeAutomatically(
                'all',
                items.map(item => item.id),
              )
            }
          >
            {review.autoTarget === 'all' ? (
              <Trans>Categorizing…</Trans>
            ) : (
              <Trans>Categorize all</Trans>
            )}
          </Button>
        )}
      </View>
    </View>
  );

  const selectionBar = selected.size > 0 && (
    <View
      role="toolbar"
      aria-label={t('Selected transactions')}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
        padding: '8px 12px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
        ...(isNarrowWidth && {
          position: 'fixed',
          left: 10,
          right: 10,
          bottom: `calc(${MOBILE_NAV_HEIGHT}px + env(safe-area-inset-bottom) + 10px)`,
          zIndex: 10,
          boxShadow: `0 4px 16px ${theme.floatingShadow}`,
        }),
      }}
    >
      <Text
        style={{ ...styles.tnum, color: theme.pageText, marginRight: 'auto' }}
      >
        {t('{{count}} selected', { count: selected.size })}
      </Text>
      <Button
        variant="normal"
        size={size}
        isDisabled={review.isBusy}
        onPress={() => categorize(selectedItems)}
      >
        <Trans>Choose category</Trans>
      </Button>
      {selectedSuggestions.length > 0 && (
        <Button
          variant="normal"
          size={size}
          isDisabled={review.isBusy}
          onPress={() => accept(selectedSuggestions)}
        >
          {acceptLabel(selectedSuggestions.length)}
        </Button>
      )}
      <Button variant="bare" size={size} onPress={clearSelection}>
        <Trans>Clear</Trans>
      </Button>
    </View>
  );

  return (
    <Page
      width="reading"
      header={
        isNarrowWidth ? (
          <MobilePageHeader title={t('Review')} privacyToggle />
        ) : (
          t('Review')
        )
      }
    >
      <View
        style={{
          // Grow with the rows; the page scrolls, the queue never squeezes.
          flexShrink: 0,
          gap: 10,
          paddingBottom: isNarrowWidth ? 140 : 20,
        }}
      >
        <TransferReviewSection
          accountName={accountName}
          formatDate={date => formatDate(date, dateFormat)}
          format={money}
          isNarrow={isNarrowWidth}
          chooseCategory={chooseCategory}
          confirm={(message, onConfirm) =>
            dispatch(
              pushModal({
                modal: {
                  name: 'confirm-delete',
                  options: { message, onConfirm },
                },
              }),
            )
          }
        />
        <RefundReviewSection
          review={refunds}
          categoryName={categoryName}
          formatDate={date => formatDate(date, dateFormat)}
          format={money}
          isNarrow={isNarrowWidth}
          onChanged={() => void review.reload()}
          regionRef={refundRegionRef}
        />
        <HeldReviewSection
          accountName={accountName}
          formatDate={date => formatDate(date, dateFormat)}
          format={money}
          isNarrow={isNarrowWidth}
        />
        <AutomaticReviewSection
          isOpenAtFirst={!!location.state?.showAutomatic}
          accountName={accountName}
          categoryName={categoryName}
          formatDate={date => formatDate(date, dateFormat)}
          format={money}
          isNarrow={isNarrowWidth}
          chooseCategory={chooseCategory}
          onChanged={() => void review.reload()}
        />
        {header}
        {selectionBar}
        <Text
          role="status"
          aria-live="polite"
          style={{
            fontSize: 13,
            // Reserved, so a message does not push the rows down.
            minHeight: 18,
            color: review.problem ? theme.errorText : theme.pageTextSubdued,
          }}
        >
          {statusText}
        </Text>
        {items.length > 0 && (
          <ReviewAiNotice
            stopped={review.aiStopped}
            hasAsked={review.hasAskedForAi}
          />
        )}
        {categories &&
          !isLoadingCategories &&
          hasTooFewCategories(items, categories.list) && (
            <FewCategoriesNotice />
          )}
        <NewCategorySuggestions
          suggested={newCategoryGroups(items)}
          isBusy={review.isBusy}
          isNarrow={isNarrowWidth}
          onAdd={(group, name) => void review.addCategory(group, name)}
          onDecline={group => void review.declineCategory(group)}
        />

        {review.queue && items.length === 0 ? (
          <View
            style={{
              padding: 20,
              gap: 6,
              border: `1px solid ${theme.tableBorder}`,
              borderRadius: 6,
              backgroundColor: theme.tableBackground,
            }}
          >
            <Text style={{ color: theme.pageText, fontWeight: 600 }}>
              <Trans>Nothing to review</Trans>
            </Text>
            <Text style={{ color: theme.pageTextSubdued }}>
              <Trans>
                Every transaction in your open budget accounts has a category.
                New ones that arrive without a category will wait for you here.
              </Trans>
            </Text>
          </View>
        ) : (
          <View
            innerRef={listRef}
            role="listbox"
            aria-multiselectable
            aria-label={t('Transactions that need a category')}
            aria-activedescendant={
              focusedId ? `review-row-${focusedId}` : undefined
            }
            tabIndex={0}
            onKeyDown={onListKeyDown}
            onPointerDownCapture={() => {
              isPointing.current = true;
            }}
            onKeyDownCapture={() => {
              isPointing.current = false;
            }}
            onFocus={event => {
              // Not for a button in a row: the cursor is for the list's keys.
              if (event.target !== event.currentTarget) return;
              setFocusedId(id => id ?? moveFocus(items, null, 1));
            }}
            style={{
              border: `1px solid ${theme.tableBorder}`,
              borderRadius: 6,
              overflow: 'hidden',
              backgroundColor: theme.tableBackground,
              outline: 'none',
              ':focus-visible': { borderColor: theme.brand },
            }}
          >
            {items.map(item => (
              <ReviewQueueRow
                key={item.id}
                item={item}
                accountName={accountName(item.account)}
                dateText={formatDate(item.date, dateFormat)}
                suggestedCategoryName={
                  item.suggestion
                    ? categoryName(item.suggestion.category)
                    : null
                }
                isFocused={item.id === focusedId}
                isSelected={selected.has(item.id)}
                isNarrow={isNarrowWidth}
                isBusy={review.isBusy}
                format={money}
                onPointAt={() => setFocusedId(item.id)}
                onFocus={() => {
                  setFocusedId(item.id);
                  refocusList();
                }}
                onToggleSelect={isRange => toggle(item.id, isRange)}
                onChooseCategory={() => categorize([item])}
                isCategorizing={review.autoTarget === item.id}
                canCategorize={review.autoTarget === null}
                onCategorize={() =>
                  void review.categorizeAutomatically(item.id, [item.id])
                }
                onAccept={() => accept([item])}
                onDismiss={() => dismiss([item])}
                onSplit={() => {
                  setPayingBackId(null);
                  setSplittingId(item.id);
                }}
                onPaysBack={
                  refunds.isAvailable &&
                  item.amount > 0 &&
                  !item.parentId &&
                  isBankRow(item.importedId)
                    ? () => {
                        setSplittingId(null);
                        setPayingBackId(item.id);
                      }
                    : undefined
                }
              >
                {review.rowOutcome?.id === item.id && !hasSuggestion(item) && (
                  <ReviewRowResult
                    item={item}
                    result={review.rowOutcome}
                    problem={review.problem}
                    isNarrow={isNarrowWidth}
                  />
                )}
                {payingBackId === item.id && (
                  <PaysBackPicker
                    inflowId={item.id}
                    amount={item.amount}
                    formatDate={date => formatDate(date, dateFormat)}
                    format={money}
                    isNarrow={isNarrowWidth}
                    isBusy={refunds.isBusy}
                    onPick={purchaseId => {
                      setPayingBackId(null);
                      // The inflow takes the purchase's category, so it
                      // leaves the queue. Focus goes to the message, with
                      // its Undo, above the queue.
                      void refunds
                        .pick(purchaseId, item.id)
                        .then(() => review.reload())
                        .then(() => refundRegionRef.current?.focus());
                    }}
                    onCancel={() => {
                      setPayingBackId(null);
                      refocusList();
                    }}
                  />
                )}
                {splittingId === item.id && (
                  <ReviewSplitEditor
                    total={item.amount}
                    isNarrow={isNarrowWidth}
                    isBusy={review.isBusy}
                    format={money}
                    parse={parse}
                    categoryName={categoryName}
                    onChooseCategory={onSelect =>
                      chooseCategory(onSelect, t('Category for this part'))
                    }
                    onSplit={lines => {
                      setSplittingId(null);
                      void review.split(item.id, lines);
                      refocusList();
                    }}
                    onCancel={() => {
                      setSplittingId(null);
                      refocusList();
                    }}
                  />
                )}
              </ReviewQueueRow>
            ))}
          </View>
        )}

        {!isNarrowWidth && items.length > 0 && <ReviewKeyLegend />}
      </View>
    </Page>
  );
}
