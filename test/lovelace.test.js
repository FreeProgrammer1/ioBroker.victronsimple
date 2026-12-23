'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { describe, it } = require('node:test');
const root = path.join(__dirname, '..');

describe('Lovelace cards and settings', () => {
    it('renders English state values in English and German on both classic flow cards', () => {
        const elements = new Map();
        const window = {};
        const context = {
            window,
            HTMLElement: class { attachShadow() { this.shadowRoot = {}; } },
            customElements: { get: key => elements.get(key), define: (k, v) => elements.set(k, v) }
        };
        vm.runInNewContext(fs.readFileSync(path.join(root, 'lovelace/victronsimple-card.js'), 'utf8'), context);
        assert.equal(window.customCards.length, 12);
        for (const type of ['victronsimple-flow', 'victronsimple-flow-circle']) {
            const Card = elements.get(type);
            const card = new Card();
            card._config.show_debug = true;
            card._hass = { states: {
                'sensor.victronsimple_0_dashboard_grid_total': { state: '500' },
                'sensor.victronsimple_0_dashboard_battery_power': { state: '-100' },
                'sensor.victronsimple_0_dashboard_grid_status': { state: 'Grid import' },
                'sensor.victronsimple_0_dashboard_battery_status': { state: 'Discharging' }
            } };
            card._renderNow();
            assert.match(card.shadowRoot.innerHTML, /Energy flow/);
            assert.match(card.shadowRoot.innerHTML, /Grid import/);
            assert.match(card.shadowRoot.innerHTML, /Discharging/);
            assert.doesNotMatch(card.shadowRoot.innerHTML, /Netz|Entladen|Lasten|gefunden/i);
            card._hass.language = 'de-DE';
            card._renderNow();
            assert.match(card.shadowRoot.innerHTML, /Energiefluss/);
            assert.match(card.shadowRoot.innerHTML, /Netzbezug/);
            assert.match(card.shadowRoot.innerHTML, /Entladen/);
            if (type.endsWith('circle')) assert.match(card.shadowRoot.innerHTML, /Netz → Anlage/);
            card._config.language = 'en';
            card._hass.states['sensor.victronsimple_0_dashboard_grid_status'].state = 'old label';
            assert.equal(card._values().gridStatus, 'Grid import');
        }
    });

    it('uses the same English keys in all eleven admin dictionaries', () => {
        const en = require('../admin/i18n/en.json');
        const values = new Set();
        const visit = x => {
            if (typeof x === 'string') values.add(x);
            else if (x && typeof x === 'object') Object.values(x).forEach(visit);
        };
        visit(require('../admin/jsonConfig.json'));
        for (const [k, v] of Object.entries(en)) {
            assert.equal(k, v);
            assert.ok(values.has(k), k);
        }
        const files = fs.readdirSync(path.join(root, 'admin/i18n')).filter(f => f.endsWith('.json'));
        assert.equal(files.length, 11);
        for (const file of files) {
            const translated = JSON.parse(fs.readFileSync(path.join(root, 'admin/i18n', file), 'utf8'));
            assert.deepEqual(Object.keys(translated).sort(), Object.keys(en).sort());
            assert.ok(Object.values(translated).every(v => v.trim()));
        }
    });
});
