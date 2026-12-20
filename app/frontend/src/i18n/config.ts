import i18next from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

import enTranslation from "../locales/en/translation.json";
import esTranslation from "../locales/es/translation.json";
import frTranslation from "../locales/fr/translation.json";
import deTranslation from "../locales/de/translation.json";
import jaTranslation from "../locales/ja/translation.json";

export const supportedLngs: { [key: string]: { name: string; locale: string } } = {
    en: {
        name: "English",
        locale: "en-US"
    },
    es: {
        name: "Español",
        locale: "es-ES"
    },
    fr: {
        name: "Français",
        locale: "fr-FR"
    },
    ja: {
        name: "日本語",
        locale: "ja-JP"
    },
    de: {
        name: "Deutsch",
        locale: "de-DE"
    }
};

// Translations are bundled below, so no HTTP backend is needed.
i18next
    .use(LanguageDetector)
    .use(initReactI18next)
    // init i18next
    // for all options read: https://www.i18next.com/overview/configuration-options
    .init({
        resources: {
            en: { translation: enTranslation },
            es: { translation: esTranslation },
            fr: { translation: frTranslation },
            ja: { translation: jaTranslation },
            de: { translation: deTranslation }
        },
        // French is the default for the Contoso template: an unsupported browser language
        // opens in French; the other bundled languages fall back to English for missing keys.
        fallbackLng: { default: ["fr"], de: ["en"], es: ["en"], ja: ["en"] },
        load: "languageOnly",
        supportedLngs: Object.keys(supportedLngs),
        debug: import.meta.env.DEV,
        interpolation: {
            escapeValue: false // not needed for react as it escapes by default
        }
    });

// Screen readers, hyphenation and the browser's translate prompt rely on <html lang>.
const syncDocumentLanguage = (language: string) => {
    document.documentElement.lang = language.split("-")[0];
};
syncDocumentLanguage(i18next.resolvedLanguage ?? i18next.language ?? "fr");
i18next.on("languageChanged", syncDocumentLanguage);

export default i18next;
