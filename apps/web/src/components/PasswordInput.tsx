import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useLanguage } from '../lib/i18n.js';

/// A password box with an eye button that shows or hides what has been typed, so a typo can be
/// caught before it is submitted. Used on the sign-in page and in the Admin console.
///
/// The eye is `tabIndex={-1}`: Tab goes from the password straight to the next field or the submit
/// button, as people expect, while a mouse or touch can still toggle it. `aria-pressed` tells a
/// screen reader whether the password is currently visible.
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(
  function PasswordInput(props, ref) {
    const [visible, setVisible] = useState(false);
    const { t } = useLanguage();
    const label = visible ? t('Hide password') : t('Show password');
    return <span className="password-input">
      <input {...props} ref={ref} type={visible ? 'text' : 'password'} />
      <button type="button" className="password-toggle" tabIndex={-1} onClick={() => setVisible((shown) => !shown)} aria-label={label} aria-pressed={visible} title={label}>
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </span>;
  },
);
