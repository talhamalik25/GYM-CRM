"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { Check, ChevronDown, Globe2, LoaderCircle, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  AVAILABLE_LOCALES,
  COUNTRIES,
  getCountry,
  getLocale,
  searchCountries,
} from "../../config/locales.js";
import { useLocalePreferences } from "./locale-provider.js";

const mobileViewportQuery = "(max-width: 767px)";

function subscribeToViewport(callback) {
  if (typeof window === "undefined") return () => {};
  const mediaQuery = window.matchMedia(mobileViewportQuery);
  mediaQuery.addEventListener("change", callback);
  return () => mediaQuery.removeEventListener("change", callback);
}

function getMobileViewport() {
  if (typeof window === "undefined") return false;
  return window.matchMedia(mobileViewportQuery).matches;
}

function getServerViewport() {
  return false;
}

function CountryFlag({ country, className = "" }) {
  if (!country?.code) return null;
  return (
    <Image
      src={`/flags/${country.code.toLowerCase()}.svg`}
      alt=""
      aria-hidden="true"
      width={24}
      height={16}
      className={`h-3.5 w-5 shrink-0 rounded-[2px] border border-line/60 object-cover shadow-2xs ${className}`}
      unoptimized
      priority={false}
    />
  );
}

export default function LanguageSwitcher({ className = "", triggerClassName = "" }) {
  const tCommon = useTranslations("common");
  const {
    locale: activeLocale,
    countryCode: activeCountryCode,
    changeLocale,
    setCountry,
  } = useLocalePreferences();

  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("languages"); // "languages" | "countries"
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const searchInputRef = useRef(null);
  const panelRef = useRef(null);
  const isMobile = useSyncExternalStore(subscribeToViewport, getMobileViewport, getServerViewport);

  const currentCountry = getCountry(activeCountryCode) || COUNTRIES[0];
  const currentLanguage = getLocale(activeLocale) || getLocale("en-US");
  const languageCode = (currentLanguage?.locale.split("-")[0] || "en").toUpperCase();
  const filteredCountries = useMemo(() => searchCountries(query), [query]);

  // Handle outside click, escape key, and body scroll lock
  useEffect(() => {
    if (!open) return undefined;

    const previousBodyOverflow = document.body.style.overflow;
    if (isMobile) {
      document.body.style.overflow = "hidden";
    }

    if (activeTab === "countries") {
      searchInputRef.current?.focus();
    }

    function dismissOutside(event) {
      if (!rootRef.current?.contains(event.target)) {
        closeSelector();
      }
    }

    function handleDialogKeys(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeSelector();
        return;
      }

      if (!isMobile || event.key !== "Tab") return;
      const focusable = [
        ...(panelRef.current?.querySelectorAll(
          "button:not(:disabled), input:not(:disabled), [tabindex='0']"
        ) || []),
      ].filter((el) => el.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", handleDialogKeys);

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", handleDialogKeys);
    };
  }, [isMobile, open, activeTab]);

  function closeSelector() {
    setOpen(false);
    setQuery("");
    setError("");
    triggerRef.current?.focus();
  }

  function toggleSelector() {
    setOpen((prev) => !prev);
    setError("");
    setQuery("");
  }

  async function selectLanguage(nextLocale) {
    if (saving) return;
    if (nextLocale === activeLocale) {
      closeSelector();
      return;
    }

    setSaving(true);
    setError("");
    try {
      await changeLocale(nextLocale);
      closeSelector();
    } catch (selectionError) {
      setError(selectionError.message || "Could not change language.");
    } finally {
      setSaving(false);
    }
  }

  async function selectCountry(country) {
    if (saving) return;

    setSaving(true);
    setError("");
    try {
      // Set country preference for currency and regional formatting.
      // Country selection NEVER automatically changes language!
      setCountry(country.code);
      closeSelector();
    } catch (selectionError) {
      setError(selectionError.message || "Could not update region.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div ref={rootRef} className={`relative min-w-0 ${className}`}>
      {/* Selector Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        aria-label={`${tCommon("language")}: ${currentLanguage?.nativeName || "English"}. ${tCommon("country")}: ${currentCountry.countryName}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="fitivo-locale-selector"
        onClick={toggleSelector}
        className={`group flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-ink shadow-2xs transition-colors hover:border-line-strong hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none sm:gap-2 sm:px-3 ${triggerClassName}`}
      >
        <Globe2 size={15} aria-hidden="true" className="shrink-0 text-ink-muted group-hover:text-ink" />
        <span className="truncate text-xs font-medium text-ink">
          <span className="hidden sm:inline">{currentLanguage?.nativeName || "English"}</span>
          <span className="sm:hidden font-semibold">{languageCode}</span>
        </span>
        <ChevronDown
          size={13}
          strokeWidth={2}
          aria-hidden="true"
          className={`shrink-0 text-ink-subtle transition-transform duration-200 motion-reduce:transition-none ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <>
          {/* Mobile Backdrop */}
          <div
            className="fixed inset-0 z-[99] bg-slate-950/40 backdrop-blur-xs md:hidden"
            aria-hidden="true"
            onClick={closeSelector}
          />

          {/* Unified Dropdown / Mobile Sheet Dialog */}
          <section
            id="fitivo-locale-selector"
            ref={panelRef}
            role="dialog"
            aria-modal={isMobile ? "true" : undefined}
            aria-label="Language and Region preferences"
            className="fixed inset-x-0 bottom-0 z-[100] flex max-h-[85dvh] flex-col overflow-hidden rounded-t-3xl border-t border-line bg-surface pb-[max(1rem,env(safe-area-inset-bottom))] text-ink shadow-2xl md:absolute md:inset-x-auto md:bottom-auto md:right-0 md:top-[calc(100%+0.5rem)] md:w-80 md:max-h-[min(30rem,80vh)] md:rounded-2xl md:border md:pb-2 md:shadow-xl rtl:md:right-auto rtl:md:left-0"
          >
            {/* Header (visible on mobile bottom sheet) */}
            <header className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3.5 md:hidden">
              <div className="flex items-center gap-2">
                <Globe2 size={16} className="text-brand shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-bold text-ink">
                  {tCommon("language")} &amp; {tCommon("country")}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeSelector}
                className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-subtle hover:bg-surface-raised hover:text-ink transition-colors"
                aria-label="Close selector"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            {/* Segmented Tab Controls: Language vs Country */}
            <div className="shrink-0 p-2.5 border-b border-line/60">
              <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-surface-raised p-1 text-xs font-semibold">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "languages"}
                  onClick={() => setActiveTab("languages")}
                  className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-brand ${
                    activeTab === "languages"
                      ? "bg-surface text-ink font-bold shadow-2xs"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <Globe2 size={13} aria-hidden="true" />
                  <span>{tCommon("language")}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "countries"}
                  onClick={() => setActiveTab("countries")}
                  className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-brand ${
                    activeTab === "countries"
                      ? "bg-surface text-ink font-bold shadow-2xs"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <CountryFlag country={currentCountry} />
                  <span>{tCommon("country")}</span>
                </button>
              </div>
            </div>

            {saving && (
              <p className="flex shrink-0 items-center gap-2 px-4 py-2 text-xs font-medium text-brand" role="status">
                <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Applying preference…
              </p>
            )}
            {error && <p role="alert" className="px-4 py-2 text-xs text-danger">{error}</p>}

            {/* TAB 1: Languages List */}
            {activeTab === "languages" && (
              <div
                role="tabpanel"
                className="min-h-0 flex-1 overflow-y-auto px-2 py-2 space-y-0.5 overscroll-contain max-h-[min(55vh,20rem)]"
              >
                {AVAILABLE_LOCALES.map((localeItem) => {
                  const isSelected = localeItem.locale === activeLocale;
                  return (
                    <button
                      key={localeItem.locale}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => selectLanguage(localeItem.locale)}
                      className={`group flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand motion-reduce:transition-none rtl:text-right ${
                        isSelected
                          ? "bg-brand-soft text-brand-soft-text font-medium"
                          : "text-ink-muted hover:bg-surface-raised hover:text-ink"
                      }`}
                    >
                      <div className="min-w-0 flex-1 truncate">
                        <span className="text-sm font-semibold text-ink">{localeItem.nativeName}</span>
                        {localeItem.nativeName !== localeItem.languageName && (
                          <span className="text-xs text-ink-subtle ml-2 rtl:ml-0 rtl:mr-2">
                            ({localeItem.languageName})
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-[11px] font-mono uppercase text-ink-subtle">
                          {localeItem.locale.split("-")[0]}
                        </span>
                        {isSelected && (
                          <Check size={16} strokeWidth={2.5} className="text-brand shrink-0" aria-hidden="true" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* TAB 2: Country / Region List with Search */}
            {activeTab === "countries" && (
              <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
                <div className="shrink-0 p-2 border-b border-line/60">
                  <label className="relative block">
                    <span className="sr-only">{tCommon("searchCountryOrLanguage")}</span>
                    <Search
                      size={14}
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle rtl:left-auto rtl:right-3"
                    />
                    <input
                      ref={searchInputRef}
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={tCommon("searchCountryOrLanguage")}
                      className="h-9 w-full rounded-xl border border-line bg-surface-raised/40 py-1.5 pl-8 pr-3 text-xs text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-brand focus:ring-1 focus:ring-brand rtl:pl-3 rtl:pr-8"
                    />
                  </label>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 space-y-0.5 overscroll-contain max-h-[min(50vh,17rem)]">
                  {filteredCountries.length ? (
                    filteredCountries.map((country) => {
                      const isSelected = country.code === currentCountry.code;
                      return (
                        <button
                          key={country.code}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => selectCountry(country)}
                          className={`group flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand motion-reduce:transition-none rtl:text-right ${
                            isSelected
                              ? "bg-brand-soft text-brand-soft-text font-medium"
                              : "text-ink-muted hover:bg-surface-raised hover:text-ink"
                          }`}
                        >
                          <CountryFlag country={country} />
                          <span className="min-w-0 flex-1 truncate text-xs text-ink">
                            <span className="font-semibold">{country.countryName}</span>
                            <span className="text-ink-subtle ml-1.5 font-normal">({country.currency})</span>
                          </span>
                          {isSelected && (
                            <Check size={16} strokeWidth={2.5} className="shrink-0 text-brand" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })
                  ) : (
                    <p className="px-3 py-8 text-center text-xs text-ink-subtle">
                      {tCommon("noCountriesFound")}
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
