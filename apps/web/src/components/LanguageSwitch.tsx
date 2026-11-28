/**
 * THE LANGUAGE SWITCH — English or Arabic, in one press.
 *
 * It sits next to the portal's name on the sign-in page and in the top bar of every screen, so a
 * person can change language before they sign in as well as after. Each button carries its own
 * language's name written in that language ("English", "العربية"), because somebody who reads only
 * Arabic should not have to recognise the English word "Arabic" to find their way.
 */
import { Languages } from 'lucide-react';
import { useLanguage, type Language } from '../lib/i18n.js';

const OPTIONS: { value: Language; label: string; title: string }[] = [
  { value: 'en', label: 'EN', title: 'English' },
  { value: 'ar', label: 'ع', title: 'العربية' },
];

export function LanguageSwitch() {
  const { lang, setLang, t } = useLanguage();
  return <div className="language-switch" role="group" aria-label={t('Language')}>
    <Languages size={15} className="language-switch-icon" aria-hidden="true" />
    {OPTIONS.map((option) => <button
      key={option.value}
      type="button"
      title={option.title}
      aria-label={option.title}
      aria-pressed={lang === option.value}
      onClick={() => setLang(option.value)}
    >{option.label}</button>)}
  </div>;
}
