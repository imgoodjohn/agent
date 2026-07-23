import i18next from 'i18next';
import path from 'path';
import fs from 'fs';

const loadLocale = (lng: string, ns: string) => {
  try {
    const filePath = path.join(__dirname, '../../locales', lng, `${ns}.json`);
    const content = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(content);
  } catch {
    return {};
  }
};

const resources = (['en', 'zh', 'es', 'ar'] as const).reduce((acc, lng) => {
  acc[lng] = {
    common: loadLocale(lng, 'common'),
    errors: loadLocale(lng, 'errors'),
    validation: loadLocale(lng, 'validation'),
    auth: loadLocale(lng, 'auth'),
    config: loadLocale(lng, 'config'),
    users: loadLocale(lng, 'users'),
  };
  return acc;
}, {} as Record<string, Record<string, any>>);

export const initializeI18n = () => {
  if (i18next.isInitializing || i18next.isInitialized) {
    return;
  }

  i18next.init({
    lng: 'en',
    fallbackLng: 'en',
    preload: ['en', 'zh', 'es', 'ar'],
    resources,
    ns: ['common', 'errors', 'validation', 'auth', 'config', 'users'],
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
};

initializeI18n();

export const t = (key: string, options?: any): string => {
  return i18next.t(key, options) as string;
};

export default i18next;
