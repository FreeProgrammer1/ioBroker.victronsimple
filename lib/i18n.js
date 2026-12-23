'use strict';

const dictionary = require('./object-translations.json');

const LANGUAGES = Object.freeze(['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn']);
const EXTRA_LANGUAGES = LANGUAGES.slice(2);

function entry(key, lang) {
    return Object.hasOwn(dictionary, key.toLowerCase()) ? dictionary[key.toLowerCase()][lang] : undefined;
}

function template(key, lang, values) {
    const value = entry(key, lang);
    if (!value || Object.values(values).some((part) => part === undefined)) {
        return undefined;
    }
    return value.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);
}

/**
 * Translate the full label or a supported phrase pattern, never invent a partial translation.
 *
 * @param {string} source Source label or description
 * @param {string} lang Target language
 */
function translatedText(source, lang) {
    const text = String(source ?? '').trim();
    if (!text) {
        return '';
    }
    const direct = entry(text, lang);
    if (direct !== undefined) {
        return direct;
    }
    const part = (value) => translatedText(value, lang);
    const join = (...values) => (values.some((value) => value === undefined) ? undefined : values.join(' '));
    let match;

    if (text.endsWith('.')) {
        const translated = part(text.slice(0, -1));
        if (translated !== undefined) {
            return `${translated}.`;
        }
    }
    // These descriptions contain a register name followed by one or more explanatory sentences.
    // A dot inside VE.Bus or a decimal is not a sentence boundary.
    match = text.match(/^(.+?)\.\s+(.+)$/s);
    if (match) {
        const translated = part(match[1]);
        const details = part(match[2]);
        if (translated !== undefined && details !== undefined) {
            return `${translated}. ${details}`;
        }
    }
    match = text.match(
        /^(Live value|Calculated display value|Calculated display text|Automatically detected Victron profile): (.+)$/i
    );
    if (match) {
        return template(`${match[1]}: {text}`, lang, { text: part(match[2]) });
    }
    match = text.match(
        /^(Victron device Unit-ID|Victron Modbus register|Automatically detected Victron service on Modbus Unit-ID) (\d+)$/i
    );
    if (match) {
        return template(`${match[1]} {n}`, lang, { n: match[2] });
    }
    match = text.match(/^Unit (\d+) register (\d+)$/i);
    if (match) {
        return template('Unit {unit} register {address}', lang, { unit: match[1], address: match[2] });
    }
    match = text.match(/^User defined register (\d+) on Unit-ID (\d+) \((u?int(?:16|32)), scale ([-+\d.eE]+)\)$/i);
    if (match) {
        return template('User defined register {address} on Unit-ID {unit} ({type}, scale {scale})', lang, {
            address: match[1],
            unit: match[2],
            type: match[3],
            scale: match[4]
        });
    }
    match = text.match(/^(AC input) (\d+) (ignored|source type|source)$/i);
    if (match) {
        return template(`${match[1]} {n} ${match[3]}`, lang, { n: match[2] });
    }
    match = text.match(/^GX Relay (\d+) state$/i);
    if (match) {
        return template('GX Relay {n} state', lang, { n: match[1] });
    }
    match = text.match(/^Tracker (\d+) enabled$/i);
    if (match) {
        return template('Tracker {n} enabled', lang, { n: match[1] });
    }
    match = text.match(/^Energy from (.+?) to (.+?)(?: \((.+)\))?$/i);
    if (match) {
        const endpoint = (value) => part(value.replace(/^(AC-in)-(\d+)$/i, '$1 $2'));
        const route = template('Energy from {a} to {b}', lang, { a: endpoint(match[1]), b: endpoint(match[2]) });
        if (route === undefined || !match[3]) {
            return route;
        }
        const note = part(match[3]);
        return note === undefined ? undefined : `${route} (${note})`;
    }
    match = text.match(/^Grid (L[123])\s*[-–]\s*(.+)$/i);
    if (match) {
        return join(part('Grid'), match[1], '–', part(match[2]));
    }
    match = text.match(/^(L[123]) (.+)$/i);
    if (match) {
        return join(part(match[2]), match[1]);
    }
    match = text.match(/^(.+?)\s+–\s+(L[123]|Total)$/i);
    if (match) {
        return join(part(match[1]), '–', /^L[123]$/i.test(match[2]) ? match[2] : part(match[2]));
    }
    match = text.match(/^(.+) \(live\)$/i);
    if (match) {
        return join(part(match[1]), part('(live)'));
    }
    match = text.match(/^(.+) system$/i);
    if (match) {
        return join(part(match[1]), part('(system)'));
    }
    match = text.match(/^(.+) 32-bit$/i);
    if (match) {
        return join(part(match[1]), part('32-bit'));
    }
    match = text.match(/^(.+?) (?:for )?tracker (\d+)$/i);
    if (match) {
        return join(part(match[1]), '–', template('Tracker {n}', lang, { n: match[2] }));
    }
    match = text.match(/^(.+) phase (\d+)$/i);
    if (match) {
        return join(part(match[1]), '–', template('Phase {n}', lang, { n: match[2] }));
    }
    match = text.match(/^(.+) (current month|current year|today|yesterday)$/i);
    if (match) {
        return join(part(match[1]), '–', part(match[2]));
    }
    match = text.match(/^(.+) (L[123]|\d+)$/i);
    if (match) {
        return join(part(match[1]), match[2]);
    }
    match = text.match(/^(.+) in kWh$/i);
    if (match) {
        return template('{text} in kWh', lang, { text: part(match[1]) });
    }
    if (/alarms$/i.test(text)) {
        return part(text.slice(0, -1));
    }
    if (/starter voltage alarm$/i.test(text)) {
        return part(text.replace(/starter voltage alarm$/i, 'starter-voltage alarm'));
    }
    // Preserve the numeric enumeration values and order exactly.
    if (/^-?\d+\s*=\s*[^;=]+(?:;\s*-?\d+\s*=\s*[^;=]+)*;?$/.test(text)) {
        const translated = text
            .replace(/;$/, '')
            .split(';')
            .map((item) => {
                const [number, label] = item.split('=');
                const value = part(label.trim());
                return value === undefined ? undefined : `${number.trim()}=${value}`;
            });
        return translated.includes(undefined) ? undefined : translated.join('; ');
    }
    return undefined;
}

/**
 * Existing English and German wording stays untouched. Unknown/user-entered labels keep their original wording.
 *
 * @param {string} en English text
 * @param {string} de German text
 */
function localize(en, de = en) {
    const english = String(en ?? de ?? '');
    const german = String(de ?? en ?? '');
    const result = { en: english, de: german };
    for (const language of EXTRA_LANGUAGES) {
        result[language] = translatedText(english, language) ?? english;
    }
    return result;
}

/**
 * Fill only absent translations in old metadata; preserve any existing translations.
 *
 * @param {object} value Existing multilingual metadata
 */
function completeExisting(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.en !== 'string') {
        return undefined;
    }
    const localized = localize(value.en, typeof value.de === 'string' ? value.de : value.en);
    let changed = false;
    const result = { ...value };
    for (const language of LANGUAGES) {
        if (typeof result[language] !== 'string') {
            result[language] = localized[language];
            changed = true;
        }
    }
    return changed ? result : undefined;
}

module.exports = { LANGUAGES, translatedText, localize, completeExisting };
