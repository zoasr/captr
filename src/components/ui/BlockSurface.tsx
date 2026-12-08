/**
 * Rigid block surface behind a panel or translation card: one straight-edged
 * rectangle with a 6px radius and a translucent dark fill (see --block-* in
 * island.css), so the screen behind the block stays faintly visible while
 * the text on it stays on near-black. Content sits in the HTML layer above
 * (`.block-backed`, `.translation-chip`). Replaces the old SVG goo surface.
 */
export function BlockSurface() {
  return <div className="block-surface transition-opacity duration-200" aria-hidden="true" />;
}
