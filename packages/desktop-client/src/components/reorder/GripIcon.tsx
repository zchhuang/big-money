/** Six dots: something to drag by. */
export function GripIcon() {
  return (
    <svg
      width={6}
      height={10}
      viewBox="0 0 6 10"
      fill="currentColor"
      aria-hidden="true"
    >
      {[1, 5, 9].flatMap(y =>
        [1, 5].map(x => <circle key={`${x}-${y}`} cx={x} cy={y} r={1} />),
      )}
    </svg>
  );
}
