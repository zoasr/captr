import { Overlay } from "./components/overlay/Overlay";
import { Toolbar } from "./components/toolbar/Toolbar";

const IS_OVERLAY = new URLSearchParams(window.location.search).get("window") === "overlay";

export default function App() {
  return IS_OVERLAY ? <Overlay /> : <Toolbar />;
}
