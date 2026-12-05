import { motion, useReducedMotion } from "motion/react";
import { DEFAULT_TRANSLATION_CONFIG } from "@/constants";
import { spring } from "@/lib/motion";
import type { InstalledPackage, TranslationConfig } from "@/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChevronIcon } from "@/components/ui/Icons";
import { GooSurface } from "@/components/ui/GooSurface";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "cn";

type Props = {
  config: TranslationConfig;
  onConfigChange: (patch: Partial<TranslationConfig>) => void;
  source: string;
  target: string;
  installed: InstalledPackage[];
  installBusy: boolean;
  onInstall: () => void;
};

export function OptionsPanel({
  config,
  onConfigChange,
  source,
  target,
  installed,
  installBusy,
  onInstall,
}: Props) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={{ opacity: 0, y: -8, filter: "blur(5px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
      transition={reduce ? { duration: 0.08 } : spring}
      className="island-surface goo-backed absolute inset-x-0 top-0 bottom-0 z-10 overflow-clip p-3"
    >
      <GooSurface headerHeight={28} />
      <div className="relative flex flex-col gap-2">
        <Label className="gap-2">
          <span className="w-[92px] shrink-0 text-[10px] uppercase tracking-wide text-island-faint">
            Provider
          </span>
          <div className="relative min-w-0 flex-1">
            <select
              value={config.provider}
              onChange={(e) => {
                const provider = e.target.value as TranslationConfig["provider"];
                onConfigChange({
                  provider,
                  endpoint:
                    provider === "libretranslate"
                      ? "https://translate.argosopentech.com"
                      : provider === "openai"
                        ? DEFAULT_TRANSLATION_CONFIG.endpoint
                        : config.endpoint,
                });
              }}
              className="h-7 w-full appearance-none rounded-[8px] border border-[#3a4658] bg-[#070b12] px-2 pr-6 text-[11px] text-island-ink outline-none focus:border-brand/60 focus:ring-2 focus:ring-brand/25"
            >
              <option value="local">Local models</option>
              <option value="openai">OpenAI-compatible</option>
              <option value="libretranslate">LibreTranslate</option>
            </select>
            <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-island-faint">
              <ChevronIcon />
            </span>
          </div>
        </Label>

        {config.provider !== "local" && (
          <>
            <Label>
              <span className="w-[92px] shrink-0 text-[10px] uppercase tracking-wide text-island-faint">
                Endpoint
              </span>
              <Input
                type="text"
                value={config.endpoint}
                placeholder={
                  config.provider === "openai"
                    ? "https://api.openai.com/v1"
                    : "https://translate.argosopentech.com"
                }
                onChange={(e) => onConfigChange({ endpoint: e.target.value })}
              />
            </Label>
            {config.provider === "openai" && (
              <Label>
                <span className="w-[92px] shrink-0 text-[10px] uppercase tracking-wide text-island-faint">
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
            <Label>
              <span className="w-[92px] shrink-0 text-[10px] uppercase tracking-wide text-island-faint">
                API key
              </span>
              <Input
                type="password"
                value={config.apiKey}
                placeholder="Optional for public servers"
                autoComplete="off"
                onChange={(e) => onConfigChange({ apiKey: e.target.value })}
              />
            </Label>
            <p className="pl-[100px] text-[9px] text-island-faint">
              Stored in the system keychain, never in settings.json.
            </p>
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
              {installBusy ? "Installing…" : `Install ${source} → ${target || "target"}`}
            </Button>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[9px] tracking-wide text-island-faint uppercase">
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
      </div>
    </motion.div>
  );
}
