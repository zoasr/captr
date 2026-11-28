import { LANGUAGES } from "@/constants";
import { ChevronIcon } from "./Icons";

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
};

/** Native select: its OS popup is not clipped by the small Tauri window. */
export function LanguageSelect({ label, value, onChange, placeholder, className }: Props) {
  return (
    <div className={`relative min-w-0 flex-1 ${className ?? ""}`}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 w-full appearance-none rounded-[9px] border border-white/10 bg-black/25 pl-2 pr-5 text-[11px] font-medium text-island-ink outline-none transition-colors hover:border-white/20 focus:border-brand/60 focus:ring-2 focus:ring-brand/25"
      >
        {placeholder && <option value="">{placeholder}</option>}
        {LANGUAGES.map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
      <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-island-faint">
        <ChevronIcon />
      </span>
    </div>
  );
}
