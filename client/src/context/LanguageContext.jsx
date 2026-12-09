import { createContext, useContext, useEffect, useState } from 'react';
import { translations, formatNumber } from '../i18n/translations';

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [lang, setLang] = useState(() => {
    try {
      const saved = localStorage.getItem('mvuac_lang');
      return saved === 'en' ? 'en' : 'km';
    } catch {
      return 'km';
    }
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem('mvuac_lang', lang);
    } catch {
      // ignore storage errors
    }
  }, [lang]);

  const t = translations[lang];
  const toggleLang = () => setLang((prev) => (prev === 'km' ? 'en' : 'km'));
  const num = (v) => formatNumber(v, lang);

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang, t, num }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLang() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLang must be used inside LanguageProvider');
  return ctx;
}
