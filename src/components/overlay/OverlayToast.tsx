type Props = { text: string; state: string };

/** Sileo-style status pill: state token drives the badge and title colour. */
export function OverlayToast({ text, state }: Props) {
  return (
    <div className="overlay-toast" data-state={state}>
      <span className="toast-dot" />
      {text}
    </div>
  );
}
