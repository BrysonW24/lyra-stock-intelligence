import { SUPPORT_EMAIL } from './rows';

/** The support address as words. Where it does not fit on one line it goes onto the next after the @, never in the middle of a word. */
export function SupportAddress() {
  const at = SUPPORT_EMAIL.indexOf('@') + 1;
  return (
    <>
      {SUPPORT_EMAIL.slice(0, at)}
      <wbr />
      {SUPPORT_EMAIL.slice(at)}
    </>
  );
}
