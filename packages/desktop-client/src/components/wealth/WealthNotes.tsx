import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

/** What the figures above leave out, in words. */
export function WealthNotes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <View
      role="note"
      style={{ gap: 2, fontSize: 12, color: theme.pageTextSubdued }}
    >
      {notes.map(note => (
        <span key={note}>{note}</span>
      ))}
    </View>
  );
}
