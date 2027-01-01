/**
 * The moves that send an alert, on one line, as account-notifications-b-v3.html draws them in How alerts work: a tick in the middle for the
 * price they start from, a red dot at each fall and a green dot at each rise, each in its true place. It takes the signed
 * list the alerts themselves use, so a changed size moves its dot. Only the two ends are named under it, so the page also
 * says the sizes in words, from the same list (`moveSizes`).
 */

const listed = (sizes: number[]) => (sizes.length > 1 ? `${sizes.slice(0, -1).join(', ')} and ${sizes[sizes.length - 1]}%` : `${sizes[0]}%`);

/** The sizes in words, smallest first and said once whichever way they go: "5, 10, 15 and 20%". */
export const moveSizes = (moves: number[]) => listed([...new Set(moves.map(Math.abs))].sort((a, b) => a - b));

/** `start` is the price every move is counted from ("What you paid"). It names the tick. */
export function MoveScale({ moves, start }: { moves: number[]; start: string }) {
  const most = Math.max(...moves.map(Math.abs));
  // The largest move stands a tenth of the way in from its end, so the words under it stay on the card.
  const at = (move: number) => `${50 + (move / most) * 40}%`;
  const inOrder = [...moves].sort((a, b) => a - b);
  const falls = inOrder.filter((move) => move < 0).map(Math.abs).reverse();
  const rises = inOrder.filter((move) => move > 0);
  const said = [falls.length ? `down ${listed(falls)}` : '', rises.length ? `up ${listed(rises)}` : ''].filter(Boolean).join(', ');
  const label = `${said}, counted from ${start.charAt(0).toLowerCase()}${start.slice(1)}`;
  const words = [
    ...(falls.length ? [{ at: at(inOrder[0]!), text: `${inOrder[0]}%` }] : []),
    { at: '50%', text: start },
    ...(rises.length ? [{ at: at(inOrder[inOrder.length - 1]!), text: `+${inOrder[inOrder.length - 1]}%` }] : []),
  ];
  return (
    <div data-move-scale role="img" aria-label={label.charAt(0).toUpperCase() + label.slice(1)} className="px-[4px] pb-[32px] pt-[14px]">
      <div className="relative h-[2px] bg-line-strong">
        <span className="absolute top-1/2 -ml-px h-[16px] w-[2px] -translate-y-1/2 bg-ink-3" style={{ left: '50%' }} />
        {inOrder.map((move) => (
          <span
            key={move}
            data-move={move}
            className={`absolute top-1/2 h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-panel ${move < 0 ? 'bg-negative' : 'bg-positive'}`}
            style={{ left: at(move) }}
          />
        ))}
        {words.map((word) => (
          <span key={word.text} className="absolute top-full mt-[10px] -translate-x-1/2 whitespace-nowrap text-small tabular-nums text-ink-3" style={{ left: word.at }}>
            {word.text}
          </span>
        ))}
      </div>
    </div>
  );
}
