import i18next from 'i18next';
import Backend from 'i18next-fs-backend';
import path from 'path';

export const initializeI18n = () => {
  i18next.use(Backend).init({
    lng: 'en',
    fallbackLng: 'en',
    preload: ['en', 'zh', 'es', 'ar'],
    backend: {
      loadPath: path.join(__dirname, '../../locales/{{lng}}/{{ns}}.json'),
    },
    ns: ['common', 'errors', 'validation'],
    defaultNS: 'common',
  });
};

export const t = (key: string, options?: any) => {
  return i18next.t(key, options);
};

export default i18next;
