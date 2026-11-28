import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './pages/App.js';
import { LanguageProvider } from './lib/i18n.js';
import './styles.css';
import './card-fonts.css';
import './auth.css';
import './rtl.css';

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><LanguageProvider><App /></LanguageProvider></React.StrictMode>);
