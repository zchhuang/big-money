/** The colored key beside a series' name; the name carries the meaning. */
export function Swatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block',
        flexShrink: 0,
        width: 10,
        height: 10,
        borderRadius: 2,
        backgroundColor: color,
      }}
    />
  );
}
