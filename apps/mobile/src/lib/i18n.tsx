import { BUNDLES, translate, type I18nKey, type Language } from '@qcut/shared';
import { getLocales } from 'react-native-localize';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { setApiLanguage } from './api';
import { prefs } from './storage';
import { APP_BUNDLES, type AppKey } from './strings';

export type TKey = I18nKey | AppKey;
export type Vars = Record<string, string | number | null | undefined>;

interface I18nValue {
  lang: Language;
  setLang: (l: Language) => void;
  t: (key: TKey, vars?: Vars) => string;
  ready: boolean;
  /** The user picked a language at least once (the welcome screen shows the chips until then). */
  chosen: boolean;
}

const fill = (raw: string, vars?: Vars) =>
  vars ? raw.replace(/\{(\w+)\}/g, (_, k: string) => (vars[k] === undefined || vars[k] === null ? '' : String(vars[k]))) : raw;

/** Translate an app or shared key (shared bundles: states, banners, notifications, errors). */
export function tr(lang: Language, key: TKey, vars?: Vars): string {
  if (key in BUNDLES.en) return translate(lang, key as I18nKey, vars);
  const app = APP_BUNDLES[lang] as Record<string, string>;
  return fill(app[key] ?? (APP_BUNDLES.en as Record<string, string>)[key] ?? key, vars);
}

const Ctx = createContext<I18nValue>({ lang: 'en', setLang: () => {}, t: (k) => k, ready: false, chosen: false });

/** Device default (§1.6): Bengali when the phone is set to Bengali, Hindi for Hindi, otherwise English. */
export function deviceLanguage(): Language {
  const code = getLocales()[0]?.languageCode ?? 'en';
  return code === 'bn' ? 'bn' : code === 'hi' ? 'hi' : 'en';
}

let currentLang: Language = 'en';
/** Language outside React (push handlers, alerts). */
export const getLang = () => currentLang;

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(deviceLanguage());
  const [ready, setReady] = useState(false);
  const [chosen, setChosen] = useState(false);

  useEffect(() => {
    prefs.get<Language | null>('lang', null).then((saved) => {
      const l = saved ?? deviceLanguage();
      currentLang = l;
      setApiLanguage(l);
      setLangState(l);
      setChosen(!!saved);
      setReady(true);
    });
  }, []);

  const setLang = useCallback((l: Language) => {
    currentLang = l;
    setApiLanguage(l);
    setLangState(l);
    setChosen(true);
    prefs.set('lang', l);
  }, []);

  const value = useMemo<I18nValue>(() => ({ lang, setLang, ready, chosen, t: (key, vars) => tr(lang, key, vars) }), [lang, setLang, ready, chosen]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);
export const useT = () => useContext(Ctx).t;

/** Names of the three languages in their own script (language chips, §1.6). */
export const LANGUAGE_NAMES: Record<Language, string> = { bn: 'বাংলা', en: 'English', hi: 'हिन्दी' };
