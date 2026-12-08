import { LANGUAGES } from "@/constants";
import { Select, SelectColorDot, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

const LANGUAGE_ITEMS = LANGUAGES.map(([value, label]) => ({ value, label }));

/** Rich-option metadata: native-script name and compact trigger code. */
const LANGUAGE_META: Record<string, { native: string; short: string }> = {
  en: { native: "English", short: "EN" },
  ja: { native: "日本語", short: "JA" },
  zh: { native: "简体中文", short: "ZH" },
  "zh-cht": { native: "繁體中文", short: "ZT" },
  ko: { native: "한국어", short: "KO" },
  ar: { native: "العربية", short: "AR" },
  fr: { native: "Français", short: "FR" },
  de: { native: "Deutsch", short: "DE" },
  es: { native: "Español", short: "ES" },
  ru: { native: "Русский", short: "RU" },
  it: { native: "Italiano", short: "IT" },
  pt: { native: "Português", short: "PT" },
  hi: { native: "हिन्दी", short: "HI" },
  tr: { native: "Türkçe", short: "TR" },
};

function languageMeta(code: string) {
  return LANGUAGE_META[code] ?? { native: code, short: code.toUpperCase().slice(0, 2) };
}

/**
 * Availability of a language in the current context, shown as swatch color +
 * text suffix (never color alone):
 * - "ready": usable now (local package installed for this side/pair)
 * - "install": local mode, but no package installed yet
 * - "same": identical to the language on the other side (disabled)
 * - "neutral": no local-availability signal (cloud provider, or not loaded yet)
 */
export type LanguageOptionState = "ready" | "install" | "same" | "neutral";

const STATE_COLORS: Record<LanguageOptionState, string> = {
  ready: "var(--state-success)",
  install: "var(--state-warning)",
  same: "var(--color-island-faint)",
  neutral: "var(--color-island-muted)",
};

const STATE_SUFFIXES: Record<LanguageOptionState, string> = {
  ready: "Installed",
  install: "Install needed",
  same: "Same language",
  neutral: "",
};

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  /** Pill-width trigger: show the short code instead of the full name. */
  compact?: boolean;
  /** Availability swatch/suffix per language code in the current context. */
  stateFor?: (code: string) => LanguageOptionState;
  /** Lets the toolbar grow its window so the popup is not clipped. */
  onOpenChange?: (open: boolean) => void;
};

export function LanguageSelect({ label, value, onChange, placeholder, className, compact, stateFor, onOpenChange }: Props) {
  const placeholderText = placeholder ?? "Select…";
  return (
    <Select
      items={LANGUAGE_ITEMS}
      value={value || null}
      onValueChange={(next) => onChange(next ?? "")}
      onOpenChange={onOpenChange}
    >
      <div className={`relative min-w-0 flex-1 ${className ?? ""}`}>
        <SelectTrigger
          aria-label={label}
          size="sm"
          className="h-7 w-full rounded-[9px] border-white/10 bg-black/25 pr-2 pl-1.5 text-[11px] font-medium text-island-ink hover:border-white/20 focus-visible:border-brand/60 focus-visible:ring-2 focus-visible:ring-brand/25 dark:bg-black/25 dark:hover:bg-black/25"
        >
          <SelectValue placeholder={placeholderText}>
            {(selected: string | null) => {
              if (!selected) return placeholderText;
              const meta = languageMeta(selected);
              const name = LANGUAGE_ITEMS.find((item) => item.value === selected)?.label ?? selected;
              const state = stateFor?.(selected) ?? "neutral";
              return (
                <>
                  <SelectColorDot color={STATE_COLORS[state]} />
                  <span className="min-w-0 flex-1 truncate text-left">{compact ? meta.short : name}</span>
                </>
              );
            }}
          </SelectValue>
        </SelectTrigger>
      </div>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="w-max min-w-48 max-w-[calc(100vw-16px)] border border-white/10 bg-[var(--select-popup-fill)] text-island-ink shadow-lg backdrop-blur-xl [&_[data-slot=select-item]]:text-[11px]"
      >
        {LANGUAGE_ITEMS.map(({ value: code, label: name }) => {
          const meta = languageMeta(code);
          const state = stateFor?.(code) ?? "neutral";
          const suffix = STATE_SUFFIXES[state];
          return (
            <SelectItem key={code} value={code} disabled={state === "same"} className="py-1.5 pr-10">
              <SelectColorDot color={STATE_COLORS[state]} />
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate">{name}</span>
                <span className="truncate text-[9px] font-normal text-island-faint">
                  {suffix ? `${meta.native} · ${suffix}` : meta.native}
                </span>
              </span>
              {state === "install" ? (
                <span className="shrink-0 rounded-[4px] border border-amber-300/40 px-1 py-px text-[8px] font-semibold text-amber-200">
                  Install
                </span>
              ) : (
                <span className="shrink-0 rounded-[4px] border border-white/10 bg-white/[0.06] px-1 py-px text-[8px] font-semibold text-island-muted">
                  {meta.short}
                </span>
              )}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
