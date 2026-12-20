import { useEffect, useState, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { ExternalLink, LoaderCircle } from "lucide-react";
import { DEFAULT_TRANSLATION_CONFIG } from "@/constants";
import { panelMotionClass, panelOpenClass, usePresence } from "@/lib/motion";
import type { InstalledPackage, OcrEnginePref, ThemePref, TranslationConfig, UpdateChannel } from "@/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BlockSurface } from "@/components/ui/BlockSurface";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Select, SelectColorDot, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "cn";

type ProviderOption = {
  value: TranslationConfig["provider"];
  label: string;
  hint: string;
  badge: string;
  badgeClass: string;
  color: string;
};

const PROVIDER_GROUPS: { label: string; providers: ProviderOption[] }[] = [
  {
    label: "Local",
    providers: [
      { value: "local", label: "Local models", hint: "Offline · installed Argos packages", badge: "Offline", badgeClass: "border-emerald-300/30 text-emerald-200", color: "var(--state-success)" },
    ],
  },
  {
    label: "Completely free",
    providers: [
      { value: "libretranslate", label: "LibreTranslate", hint: "Public server or self-hosted", badge: "Optional key", badgeClass: "border-sky-300/30 text-sky-200", color: "var(--provider-libretranslate)" },
      { value: "mymemory", label: "MyMemory", hint: "Free tier · email raises daily limit", badge: "Free", badgeClass: "border-emerald-300/30 text-emerald-200", color: "var(--state-warning)" },
      { value: "google-gtx", label: "Google Translate (unofficial)", hint: "Unofficial endpoint · may break or be blocked", badge: "Unofficial", badgeClass: "border-amber-300/40 text-amber-200", color: "var(--state-error)" },
      { value: "lingva", label: "Lingva", hint: "Public instances flaky · self-host best", badge: "Self-host", badgeClass: "border-violet-300/30 text-violet-200", color: "var(--color-brand-deep)" },
    ],
  },
  {
    label: "Paid",
    providers: [
      { value: "openai", label: "OpenAI-compatible", hint: "Any OpenAI-compatible endpoint", badge: "API key", badgeClass: "border-sky-300/30 text-sky-200", color: "var(--provider-openai)" },
      { value: "google-cloud", label: "Google Cloud Translation", hint: "Google Cloud Translation API", badge: "API key", badgeClass: "border-sky-300/30 text-sky-200", color: "var(--provider-google-cloud)" },
      { value: "deepl", label: "DeepL", hint: "DeepL API · free tier", badge: "API key", badgeClass: "border-sky-300/30 text-sky-200", color: "var(--provider-deepl)" },
    ],
  },
];

/** Where to get/register an API key, for providers that use one. Kept in sync with the Rust allowlist in `commands/open_url.rs`. */
const PROVIDER_KEY_PAGES: Partial<Record<TranslationConfig["provider"], string>> = {
  openai: "https://platform.openai.com/api-keys",
  libretranslate: "https://portal.libretranslate.com",
  "google-cloud": "https://console.cloud.google.com/apis/library/translate.googleapis.com",
  deepl: "https://www.deepl.com/pro-api",
};

/** Human label for a stored accelerator (`ctrl+shift+KeyT` → `Ctrl+Shift+T`).
 *  Case-insensitive because the Rust side returns its own canonical casing. */
function formatShortcut(accelerator: string): string {
  return accelerator
    .split("+")
    .map((part) => {
      const p = part.trim().toLowerCase();
      if (p === "ctrl" || p === "control") return "Ctrl";
      if (p === "shift") return "Shift";
      if (p === "alt") return "Alt";
      if (p === "super" || p === "meta" || p === "command" || p === "cmd") return "Win";
      if (p.startsWith("key")) return p.slice(3).toUpperCase();
      if (p.startsWith("digit")) return p.slice(5);
      if (p.startsWith("numpad")) return `Num${p.slice(6)}`;
      if (p === "space") return "Space";
      if (p.startsWith("arrow")) return p.slice(5).replace(/^./, (c) => c.toUpperCase());
      if (/^f\d{1,2}$/.test(p)) return p.toUpperCase();
      return part.trim();
    })
    .join("+");
}

async function openKeyPage(url: string) {
  try {
    await invoke("open_external_url", { url });
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

const PROVIDERS = PROVIDER_GROUPS.flatMap((group) => group.providers);

/** OCR engine choices (`value` is the wire pref sent to the worker). */
const OCR_ENGINES = [
  { value: "auto", label: "Auto", hint: "Windows OCR if installed, else built-in" },
  { value: "windows", label: "Windows OCR", hint: "Fastest · needs the language pack installed" },
  { value: "builtin", label: "Built-in OCR", hint: "ppocr models · best accuracy on small/code text" },
] as const;

/** Update release channels (`off` disables checks). */
const UPDATE_CHANNELS = [
  { value: "alpha", label: "Alpha", hint: "Prereleases first" },
  { value: "beta", label: "Beta", hint: "Beta + release candidates" },
  { value: "stable", label: "Stable", hint: "Stable releases only" },
  { value: "off", label: "Off", hint: "Never check for updates" },
] as const;

const PROVIDER_ENDPOINTS: Partial<Record<TranslationConfig["provider"], string>> = {
  openai: DEFAULT_TRANSLATION_CONFIG.endpoint,
  libretranslate: "https://libretranslate.com",
  mymemory: "https://api.mymemory.translated.net",
  "google-gtx": "https://translate.googleapis.com",
  "google-cloud": "https://translation.googleapis.com",
  deepl: "https://api-free.deepl.com",
  lingva: "https://lingva.dialectapp.org",
};

type Props = {
  open: boolean;
  config: TranslationConfig;
  onConfigChange: (patch: Partial<TranslationConfig>) => void;
  source: string;
  target: string;
  installed: InstalledPackage[];
  installBusy: boolean;
  onInstall: () => void;
  /** Stored capture accelerator (`ctrl+shift+KeyT`); "" = disabled. */
  shortcut: string;
  /** Register + persist a new accelerator; rejects when registration fails. */
  onShortcutChange: (shortcut: string) => Promise<void>;
  ocrEngine: OcrEnginePref;
  /** Engine choice is stored per source language (see `source`). */
  onOcrEngineChange: (engine: OcrEnginePref) => void;
  /** True when the current source language has its own stored override. */
  ocrEngineOverridden: boolean;
  onClearOcrEngineOverride: () => void;
  /** Promote the current effective engine to the global default. */
  onMakeOcrEngineDefault: () => void;
  /** Install the Windows OCR pack for `source` (elevated/UAC). */
  onInstallOcrPack: () => void;
  ocrPackBusy: boolean;
  /** Lets the toolbar grow its window so the popup gets its natural height. */
  onDropdownOpenChange?: (open: boolean) => void;
  /** Live reachability of the selected online provider, from the prepare probe. */
  serviceState?: "checking" | "ready" | "unavailable" | "idle";
  theme: ThemePref;
  onThemeChange: (theme: ThemePref) => void;
  overlayOpacity: number;
  onOverlayOpacityChange: (value: number) => void;
  overlayFontScale: number;
  onOverlayFontScaleChange: (value: number) => void;
  overlayBackdrop: boolean;
  onOverlayBackdropChange: (value: boolean) => void;
  updateChannel: UpdateChannel;
  onUpdateChannelChange: (channel: UpdateChannel) => void;
  onCheckForUpdates: () => void;
  updateChecking: boolean;
};

export function OptionsPanel({
  open,
  config,
  onConfigChange,
  source,
  target,
  installed,
  installBusy,
  onInstall,
  shortcut,
  onShortcutChange,
  ocrEngine,
  onOcrEngineChange,
  ocrEngineOverridden,
  onClearOcrEngineOverride,
  onMakeOcrEngineDefault,
  onInstallOcrPack,
  ocrPackBusy,
  onDropdownOpenChange,
  serviceState,
  theme,
  onThemeChange,
  overlayOpacity,
  onOverlayOpacityChange,
  overlayFontScale,
  onOverlayFontScaleChange,
  overlayBackdrop,
  onOverlayBackdropChange,
  updateChannel,
  onUpdateChannelChange,
  onCheckForUpdates,
  updateChecking,
}: Props) {
  const { mounted, entered } = usePresence(open);
  const [recording, setRecording] = useState(false);
  const [shortcutError, setShortcutError] = useState("");
  const [appVersion, setAppVersion] = useState("");
  useEffect(() => {
    getVersion().then(setAppVersion).catch(() => {});
  }, []);

  async function applyShortcut(next: string) {
    setShortcutError("");
    try {
      await onShortcutChange(next);
    } catch (e) {
      setShortcutError(String(e));
    }
  }

  // Recorder: the focused input captures the next combo as a
  // `global-hotkey` accelerator built from `KeyboardEvent.code`
  // (`KeyT`, `Digit1`, `F9`, …), which is exactly the format Rust parses.
  function onShortcutKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!recording) return;
    if (e.key === "Escape") {
      e.preventDefault();
      setRecording(false);
      setShortcutError("");
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      setRecording(false);
      void applyShortcut("");
      return;
    }
    // Pure modifier press: keep waiting for the main key.
    if (/^(Control|Shift|Alt|Meta)(Left|Right)$/.test(e.code)) return;
    e.preventDefault();
    if (!e.code) return;
    const mods = [
      e.ctrlKey ? "ctrl" : null,
      e.altKey ? "alt" : null,
      e.shiftKey ? "shift" : null,
      e.metaKey ? "super" : null,
    ].filter(Boolean);
    const isFKey = /^F([1-9]|1[0-2])$/.test(e.code);
    // A bare letter would hijack typing system-wide; require Ctrl/Alt/Win,
    // or a bare F-key.
    if (!isFKey && !mods.some((m) => m !== "shift")) {
      setShortcutError("Pick Ctrl/Alt/Win + a key, or a bare F-key.");
      return;
    }
    setRecording(false);
    void applyShortcut([...mods, e.code].join("+"));
  }
  const needsApiKey =
    config.provider === "openai" ||
    config.provider === "libretranslate" ||
    config.provider === "google-cloud" ||
    config.provider === "deepl";
  const isMyMemory = config.provider === "mymemory";
  const keyPageUrl = PROVIDER_KEY_PAGES[config.provider];
  if (!mounted) return null;
  return (
    <div
      data-open={entered ? true : undefined}
      className={`${panelMotionClass} ${panelOpenClass} transition-[opacity,transform,scale,translate,grid-template-rows,margin-top,margin-bottom] -translate-y-2 data-open:translate-y-0 island-surface block-backed relative z-10 overflow-clip -mt-[2px] -mb-[2px] data-open:mt-0 data-open:mb-0 grid grid-rows-[0fr] data-open:grid-rows-[1fr]`}
    >
      <BlockSurface />
      <div className="min-h-0 overflow-hidden">
      <div className="relative flex flex-col gap-2 p-3">
        <div className="flex items-center gap-2">
          <span className="w-[92px] shrink-0 text-[10px] text-island-faint">
            OCR engine
          </span>
          <Select
            items={OCR_ENGINES}
            value={ocrEngine}
            onOpenChange={onDropdownOpenChange}
            onValueChange={(engine) => {
              if (engine) onOcrEngineChange(engine as OcrEnginePref);
            }}
          >
            <SelectTrigger
              aria-label="OCR engine"
              size="sm"
              className="h-7 min-w-0 flex-1 rounded-[8px] border-[var(--select-trigger-edge)] bg-[var(--select-trigger-fill)] px-2 text-[11px] text-island-ink focus-visible:border-brand/60 focus-visible:ring-2 focus-visible:ring-brand/25 dark:bg-[var(--select-trigger-fill)]"
            >
              <SelectValue>
                {(value: string | null) => {
                  const engine = OCR_ENGINES.find((e) => e.value === value);
                  return <span className="min-w-0 flex-1 truncate text-left">{engine?.label}</span>;
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent
              align="start"
              alignItemWithTrigger={false}
              className="w-max min-w-56 max-w-[calc(100vw-16px)] border border-white/10 bg-[var(--select-popup-fill)] text-island-ink [&_[data-slot=select-item]]:text-[11px]"
            >
              {OCR_ENGINES.map((engine) => (
                <SelectItem key={engine.value} value={engine.value} className="py-1.5 pr-10">
                  <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="truncate">{engine.label}</span>
                    <span className="truncate text-[9px] font-normal text-island-faint">{engine.hint}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="pl-[100px] text-[9px] text-island-faint">
          Applies to source language “{source}” only.
          {ocrEngineOverridden && (
            <>
              {" "}
              <Button
                variant="link"
                size="xs"
                className="h-auto p-0 text-[10px]"
                onClick={onClearOcrEngineOverride}
              >
                Clear override
              </Button>
            </>
          )}{" "}
          <Button
            variant="link"
            size="xs"
            className="h-auto p-0 text-[10px]"
            onClick={onMakeOcrEngineDefault}
          >
            Make default for all languages
          </Button>
        </p>
        {ocrEngine !== "builtin" && (
          <p className="pl-[100px] text-[9px] text-island-faint">
            Windows OCR needs its language pack for “{source}”. Missing it?{" "}
            <Button
              variant="link"
              size="xs"
              className="h-auto p-0 text-[10px]"
              onClick={onInstallOcrPack}
              disabled={ocrPackBusy}
            >
              <ExternalLink className="size-3" aria-hidden="true" />
              {ocrPackBusy ? "Installing…" : "Install pack (admin)"}
            </Button>{" "}
            or{" "}
            <Button
              variant="link"
              size="xs"
              className="h-auto p-0 text-[10px]"
              onClick={() => void openKeyPage("ms-settings:regionlanguage")}
            >
              Open language settings
            </Button>{" "}
            → Add a language → tick “Optical character recognition”. In Auto, Captr uses the
            built-in engine until the pack is installed.
          </p>
        )}

        <div className="flex items-center gap-2">
          <span className="w-[92px] shrink-0 text-[10px] text-island-faint">
            Provider
          </span>
          <Select
            items={PROVIDERS}
            value={config.provider}
            onOpenChange={onDropdownOpenChange}
            onValueChange={(provider) => {
              if (!provider) return;
              onConfigChange({
                provider,
                endpoint: PROVIDER_ENDPOINTS[provider] ?? config.endpoint,
              });
            }}
          >
            <SelectTrigger
              aria-label="Provider"
              size="sm"
              className="h-7 min-w-0 flex-1 rounded-[8px] border-[var(--select-trigger-edge)] bg-[var(--select-trigger-fill)] px-2 text-[11px] text-island-ink focus-visible:border-brand/60 focus-visible:ring-2 focus-visible:ring-brand/25 dark:bg-[var(--select-trigger-fill)]"
            >
              <SelectValue>
                {(value: string | null) => {
                  const provider = PROVIDERS.find((p) => p.value === value);
                  if (!provider) return null;
                  return (
                    <>
                      <SelectColorDot color={provider.color} />
                      <span className="min-w-0 flex-1 truncate text-left">{provider.label}</span>
                    </>
                  );
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent
              align="start"
              alignItemWithTrigger={false}
              className="w-max min-w-56 max-w-[calc(100vw-16px)] border border-white/10 bg-[var(--select-popup-fill)] text-island-ink [&_[data-slot=select-item]]:text-[11px]"
            >
              {PROVIDER_GROUPS.map((group) => (
                <SelectGroup key={group.label}>
                  <SelectLabel className="text-[9px] text-island-faint">{group.label}</SelectLabel>
                  {group.providers.map((provider) => {
                    // The selected online provider reports its live probe result
                    // instead of its static badge (local keeps "Offline").
                    const liveBadge =
                      provider.value === config.provider && serviceState && serviceState !== "idle"
                        ? {
                            checking: { text: "Checking…", cls: "border-white/15 text-island-muted" },
                            ready: { text: "Online", cls: "border-emerald-300/30 text-emerald-200" },
                            unavailable: { text: "Unavailable", cls: "border-rose-300/40 text-rose-200" },
                          }[serviceState]
                        : null;
                    return (
                      <SelectItem key={provider.value} value={provider.value} className="py-1.5 pr-10">
                        <SelectColorDot color={provider.color} />
                        <span className="flex min-w-0 flex-1 flex-col leading-tight">
                          <span className="truncate">{provider.label}</span>
                          <span className="truncate text-[9px] font-normal text-island-faint">{provider.hint}</span>
                        </span>
                        <span className={cn("shrink-0 rounded-full border px-1.5 py-px text-[8px] font-medium", liveBadge?.cls ?? provider.badgeClass)}>
                          {liveBadge?.text ?? provider.badge}
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-[92px] shrink-0 text-[10px] text-island-faint">
            Shortcut
          </span>
          <Input
            type="text"
            readOnly
            aria-label="Capture shortcut"
            value={
              recording
                ? "Press a combo… (Esc to cancel)"
                : shortcut
                  ? formatShortcut(shortcut)
                  : "None — click to set"
            }
            onFocus={() => setRecording(true)}
            onBlur={() => setRecording(false)}
            onKeyDown={onShortcutKeyDown}
            className={cn("flex-1", {
              "border-brand/60 ring-2 ring-brand/25": recording,
            })}
          />
          {shortcut && !recording && (
            <Button
              variant="link"
              size="xs"
              className="h-auto shrink-0 p-0 text-[10px]"
              onClick={() => void applyShortcut("")}
            >
              Clear
            </Button>
          )}
        </div>
        <p
          className={cn("pl-[100px] text-[9px]", {
            "text-rose-300": shortcutError,
            "text-island-faint": !shortcutError,
          })}
        >
          {shortcutError ||
            "Starts capture from anywhere. Click the field, then press a combo; Backspace clears."}
        </p>

        {config.provider !== "local" && (
          <>
            <Label>
              <span className="w-[92px] shrink-0 text-[10px] text-island-faint">
                Endpoint
              </span>
              <Input
                type="text"
                value={config.endpoint}
                placeholder={PROVIDER_ENDPOINTS[config.provider]}
                onChange={(e) => onConfigChange({ endpoint: e.target.value })}
              />
            </Label>
            {(config.provider === "google-gtx" || config.provider === "lingva") && (
              <p className="pl-[100px] text-[9px] text-island-faint">
                {config.provider === "google-gtx"
                  ? "Unofficial Google endpoint — may break or be blocked."
                  : "Public instances are often down; self-hosted instance recommended."}
              </p>
            )}
            {config.provider === "openai" && (
              <Label>
                <span className="w-[92px] shrink-0 text-[10px] text-island-faint">
                  Model
                </span>
                <Input
                  type="text"
                  value={config.model}
                  placeholder="gpt-4o-mini"
                  onChange={(e) => onConfigChange({ model: e.target.value })}
                />
              </Label>
            )}
            {(needsApiKey || isMyMemory) && (
              <>
                <Label>
                  <span className="w-[92px] shrink-0 text-[10px] text-island-faint">
                    {isMyMemory ? "Email" : "API key"}
                  </span>
                  <Input
                    type={isMyMemory ? "email" : "password"}
                    value={config.apiKey}
                    placeholder={
                      isMyMemory
                        ? "Optional — 50k chars/day with email (5k without)"
                        : config.provider === "libretranslate"
                          ? "Optional for public servers"
                          : "Required"
                    }
                    autoComplete="off"
                    onChange={(e) => onConfigChange({ apiKey: e.target.value })}
                  />
                </Label>
                <p className="pl-[100px] text-[9px] text-island-faint">
                  Stored in the system keychain, never in settings.json.
                </p>
                {keyPageUrl && (
                  <p className="pl-[100px]">
                    <Button
                      variant="link"
                      size="xs"
                      className="h-auto p-0 text-[10px]"
                      onClick={() => void openKeyPage(keyPageUrl)}
                    >
                      <ExternalLink className="size-3" aria-hidden="true" />
                      Get an API key
                    </Button>
                  </p>
                )}
              </>
            )}
          </>
        )}

        {config.provider === "local" && (
          <>
            <Button
              variant="island"
              size="sm"
              className={cn("h-8 w-full text-[11px]", {
                hidden: installed.some(
                  (pkg) => `${pkg.sourceLanguage}-${pkg.targetLanguage}` === `${source}-${target}`,
                ),
              })}
              onClick={onInstall}
              disabled={!target || installBusy}
            >
              {installBusy ? (
                <>
                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                  {"Installing…"}
                </>
              ) : (
                `Install ${source} → ${target || "target"}`
              )}
            </Button>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[9px] text-island-faint">
                Installed
              </span>
              {installed.length === 0 ? (
                <span className="text-[10px] text-island-muted">No local language packages</span>
              ) : (
                installed.map((pkg) => (
                  <Badge
                    key={`${pkg.sourceLanguage}-${pkg.targetLanguage}`}
                    variant="outline"
                    className="border-white/10 bg-white/[0.04] px-1.5 text-[9px] text-island-muted"
                  >
                    {pkg.sourceLanguage} → {pkg.targetLanguage}
                  </Badge>
                ))
              )}
            </div>
          </>
        )}

        <div className="mt-1 flex flex-col gap-2 border-t border-[var(--control-divider)] pt-2">
          <div className="flex items-center gap-2">
            <span className="w-[92px] shrink-0 text-[10px] text-island-faint">Theme</span>
            <div className="flex flex-1 gap-1 rounded-[5px] border border-[var(--control-border)] bg-[var(--control-bg)] p-[2px]">
              {(["dark", "light", "system"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onThemeChange(mode)}
                  aria-pressed={theme === mode}
                  className={cn(
                    "h-6 flex-1 rounded-[4px] text-[10px] font-medium capitalize transition-colors",
                    theme === mode
                      ? "bg-[color-mix(in_oklch,var(--panel-accent)_22%,transparent)] text-[var(--panel-accent)]"
                      : "text-island-muted hover:text-island-ink",
                  )}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span id="overlay-opacity-label" className="w-[92px] shrink-0 text-[10px] text-island-faint">Card opacity</span>
            <Slider
              min={50}
              max={100}
              step={5}
              aria-labelledby="overlay-opacity-label"
              value={[Math.round(overlayOpacity * 100)]}
              onValueChange={(value) => onOverlayOpacityChange((Array.isArray(value) ? value[0] : value) / 100)}
              className="flex-1 [&_[data-slot=slider-range]]:bg-[var(--panel-accent)]"
            />
            <span className="w-8 text-right text-[10px] text-island-muted tabular-nums">
              {Math.round(overlayOpacity * 100)}%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span id="overlay-font-scale-label" className="w-[92px] shrink-0 text-[10px] text-island-faint">Text size</span>
            <Slider
              min={85}
              max={140}
              step={5}
              aria-labelledby="overlay-font-scale-label"
              value={[Math.round(overlayFontScale * 100)]}
              onValueChange={(value) => onOverlayFontScaleChange((Array.isArray(value) ? value[0] : value) / 100)}
              className="flex-1 [&_[data-slot=slider-range]]:bg-[var(--panel-accent)]"
            />
            <span className="w-8 text-right text-[10px] text-island-muted tabular-nums">
              {Math.round(overlayFontScale * 100)}%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="w-[92px] shrink-0 text-[10px] text-island-faint">Live scrim</span>
            <button
              type="button"
              role="switch"
              aria-checked={overlayBackdrop}
              onClick={() => onOverlayBackdropChange(!overlayBackdrop)}
              className={cn(
                "flex h-6 items-center gap-1.5 rounded-[5px] border px-2 text-[10px] font-medium transition-colors",
                overlayBackdrop
                  ? "border-[color-mix(in_oklch,var(--panel-accent)_40%,transparent)] bg-[color-mix(in_oklch,var(--panel-accent)_18%,transparent)] text-[var(--panel-accent)]"
                  : "border-[var(--control-border)] bg-[var(--control-bg)] text-island-muted hover:text-island-ink",
              )}
            >
              {overlayBackdrop ? "On · subtle dim" : "Off"}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="w-[92px] shrink-0 text-[10px] text-island-faint">Updates</span>
            <Select
              items={UPDATE_CHANNELS}
              value={updateChannel}
              onOpenChange={onDropdownOpenChange}
              onValueChange={(channel) => {
                if (channel) onUpdateChannelChange(channel as UpdateChannel);
              }}
            >
              <SelectTrigger
                aria-label="Update channel"
                size="sm"
                className="h-7 min-w-0 flex-1 rounded-[8px] border-[var(--select-trigger-edge)] bg-[var(--select-trigger-fill)] px-2 text-[11px] text-island-ink focus-visible:border-brand/60 focus-visible:ring-2 focus-visible:ring-brand/25 dark:bg-[var(--select-trigger-fill)]"
              >
                <SelectValue>
                  {(value: string | null) => {
                    const channel = UPDATE_CHANNELS.find((c) => c.value === value);
                    return <span className="min-w-0 flex-1 truncate text-left">{channel?.label}</span>;
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent
                align="start"
                alignItemWithTrigger={false}
                className="w-max min-w-56 max-w-[calc(100vw-16px)] border border-white/10 bg-[var(--select-popup-fill)] text-island-ink [&_[data-slot=select-item]]:text-[11px]"
              >
                {UPDATE_CHANNELS.map((channel) => (
                  <SelectItem key={channel.value} value={channel.value} className="py-1.5 pr-10">
                    <span className="flex min-w-0 flex-1 flex-col leading-tight">
                      <span className="truncate">{channel.label}</span>
                      <span className="truncate text-[9px] font-normal text-island-faint">{channel.hint}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="island"
              size="sm"
              className="h-7 shrink-0 px-2 text-[10px]"
              disabled={updateChannel === "off" || updateChecking}
              onClick={onCheckForUpdates}
            >
              {updateChecking ? (
                <>
                  <LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> Checking…
                </>
              ) : (
                "Check now"
              )}
            </Button>
          </div>
          <p className="pl-[100px] text-[9px] text-island-faint">
            {appVersion ? `Current version ${appVersion}. ` : ""}
            {UPDATE_CHANNELS.find((c) => c.value === updateChannel)?.hint}.
          </p>
        </div>
      </div>
      </div>
    </div>
  );
}
