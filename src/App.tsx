import { DockHint } from "./components/dockhint/DockHint";
import { Overlay } from "./components/overlay/Overlay";
import { OverlayControls } from "./components/overlay/OverlayControls";
import { Toolbar } from "./components/toolbar/Toolbar";

const WINDOW_KIND = new URLSearchParams(window.location.search).get("window");

export default function App() {
  if (WINDOW_KIND === "overlay") return <Overlay />;
  if (WINDOW_KIND === "overlay-controls") return <OverlayControls />;
  if (WINDOW_KIND === "dockhint") return <DockHint />;
  return <Toolbar />;
}
