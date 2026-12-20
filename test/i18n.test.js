'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const Module = require('node:module');
const { LANGUAGES, translatedText, localize, completeExisting } = require('../lib/i18n');
const { SYSTEM_REGISTERS, FLOW_STATES, CONTROL_REGISTERS, DEVICE_PROFILES, stateCommon } = require('../lib/registerMap');
const ioPackage = require('../io-package.json');

function checkText(text, context) {
    assert.ok(text && typeof text === 'object', `${context}: no translation object`);
    for (const language of LANGUAGES) {
        assert.equal(typeof text[language], 'string', `${context}: ${language} missing`);
        assert.ok(text[language].trim(), `${context}: ${language} empty`);
        assert.doesNotMatch(text[language], /\{\w+\}/, `${context}: untranslated placeholder`);
        if (language !== 'en' && language !== 'de') {
            assert.notEqual(translatedText(text.en, language), undefined, `${context}: ${language} fallback`);
        }
    }
}

class MockAdapter {
    constructor() {
        this.namespace = 'victronsimple.0';
        this.config = { useNewSetpoint: true, legacySetpointEnabled: true, writeSafetyMinW: -5000, writeSafetyMaxW: 5000 };
        this.objects = {};
        this.writes = [];
        this.log = { debug() {}, info() {}, warn() {}, error() {} };
    }
    on() {}
    async getObjectAsync(id) { return this.objects[id]; }
    async setObjectAsync(id, object) { this.objects[id] = structuredClone(object); }
    async setObjectNotExistsAsync(id, object) { this.objects[id] ??= structuredClone(object); }
    async subscribeStatesAsync() {}
    async delObjectAsync() {}
    async delForeignObjectAsync() {}
    async getAdapterObjectsAsync() {
        return Object.fromEntries(Object.entries(this.objects).map(([id, value]) => [`${this.namespace}.${id}`, value]));
    }
    async extendObjectAsync(id, patch) {
        this.writes.push({ id, patch: structuredClone(patch) });
        this.objects[id].common = { ...this.objects[id].common, ...patch.common };
    }
}

function createMockAdapter() {
    // The test only runs the object-construction methods. No Modbus connection is created.
    const load = Module._load;
    try {
        Module._load = function (id, ...args) {
            if (id === '@iobroker/adapter-core') return { Adapter: MockAdapter };
            return load.call(this, id, ...args);
        };
        delete require.cache[require.resolve('../main')];
        return require('../main')({});
    } finally {
        Module._load = load;
        delete require.cache[require.resolve('../main')];
    }
}

describe('object translations', () => {
    it('translates all predefined registers and flow states in all 11 languages', () => {
        const definitions = [...SYSTEM_REGISTERS, ...FLOW_STATES, ...CONTROL_REGISTERS, ...DEVICE_PROFILES.flatMap((p) => p.registers)];
        assert.equal(definitions.length, 514);
        for (const definition of definitions) {
            const common = stateCommon(definition, Boolean(definition.write));
            checkText(common.name, `${definition.id} name`);
            checkText(common.desc, `${definition.id} desc`);
        }
    });

    it('uses correct translated control semantics and does not change numeric enum values', () => {
        const mode = stateCommon(CONTROL_REGISTERS.find((d) => d.id === 'ess_mode'), true);
        assert.equal(mode.name['zh-cn'], 'ESS 模式');
        for (const lang of LANGUAGES.slice(2)) {
            assert.match(mode.desc[lang], /1\s*=.*2\s*=.*3\s*=/);
        }
        const control = stateCommon(CONTROL_REGISTERS.find((d) => d.id === 'dynamic_ess_schedule_start_unix'), true);
        assert.match(control.desc['zh-cn'], /5428/);
        assert.equal(control.write, true);
    });

    it('generates complete metadata for base, system, control, dashboard, view, statistics and discovered device objects', async () => {
        const adapter = createMockAdapter();
        for (const method of ['createBaseObjects', 'createSystemObjects', 'createFlowObjects', 'createDashboardObjects', 'createViewObjects', 'createStatisticsObjects', 'createControlObjects', 'createCustomRegisterObjects']) {
            await adapter[method]();
        }
        for (const profile of DEVICE_PROFILES) await adapter.createDeviceProfile(100, profile);
        assert.equal(Object.keys(adapter.objects).length, 660);
        for (const [id, object] of Object.entries(adapter.objects)) {
            checkText(object.common.name, `${id} name`);
            checkText(object.common.desc, `${id} desc`);
        }
        for (const object of ioPackage.instanceObjects) checkText(object.common.name, `${object._id} name`);
    });

    it('preserves custom user labels and translates the dynamic custom-register description', async () => {
        const adapter = createMockAdapter();
        adapter.customRegisters = adapter.normalizeCustomRegisters([
            { name: 'Meine eigene Messstelle', unitId: 55, address: 123, type: 'int32', scale: -0.1, writable: true },
            { name: '', unitId: 55, address: 124, type: 'uint16', scale: 0.01 }
        ]);
        await adapter.createCustomRegisterObjects();
        const custom = adapter.objects['custom.unit_55_reg_123'].common;
        for (const lang of LANGUAGES) assert.equal(custom.name[lang], 'Meine eigene Messstelle');
        checkText(custom.desc, 'custom description');
        checkText(adapter.objects['custom.unit_55_reg_124'].common.name, 'default custom name');
        checkText(adapter.objects['custom'].common.desc, 'custom channel');
        assert.match(custom.desc['zh-cn'], /123/);
        assert.match(custom.desc['zh-cn'], /-0\.1/);
    });

    it('fills only missing language keys in old metadata and preserves user-specific strings', () => {
        const original = { en: 'Battery power', de: 'Eigener Name', fr: 'Ma batterie' };
        const result = completeExisting(original);
        assert.equal(result.fr, 'Ma batterie');
        assert.equal(result.de, 'Eigener Name');
        assert.equal(result['zh-cn'], '电池功率');
        assert.equal(Object.keys(original).length, 3);
        assert.equal(completeExisting(result), undefined);
        assert.equal(completeExisting('Custom name'), undefined);
        assert.equal(localize('Site A – customer label')['zh-cn'], 'Site A – customer label');
    });

    it('migrates only own old state/channel metadata and is idempotent', async () => {
        const adapter = createMockAdapter();
        const old = { type: 'state', common: { name: { en: 'Battery power', de: 'Batterieleistung' }, desc: { en: 'Battery power. Victron Modbus register 842.', de: 'Batterieleistung.' }, type: 'number', role: 'value.power', read: true, write: false, custom: { 'history.0': { enabled: true }, 'lovelace.0': { enabled: true, name: 'custom-battery' } } }, native: { address: 842, unitId: 100 }, acl: { object: 1636 } };
        adapter.objects['devices.unit_100.old'] = structuredClone(old);
        adapter.getAdapterObjectsAsync = async () => ({ 'victronsimple.0.devices.unit_100.old': adapter.objects['devices.unit_100.old'], 'victronsimple.1.other': old, 'foreign.0.state': old });
        await adapter.migrateObjectTranslations();
        assert.equal(adapter.writes.length, 1);
        assert.deepEqual(Object.keys(adapter.writes[0].patch.common).sort(), ['desc', 'name']);
        const migrated = adapter.objects['devices.unit_100.old'];
        checkText(migrated.common.name, 'migrated name');
        checkText(migrated.common.desc, 'migrated description');
        assert.deepEqual(migrated.common.custom, old.common.custom);
        assert.deepEqual(migrated.native, old.native);
        assert.deepEqual(migrated.acl, old.acl);
        for (const key of ['type', 'role', 'read', 'write']) assert.equal(migrated.common[key], old.common[key]);
        await adapter.migrateObjectTranslations();
        assert.equal(adapter.writes.length, 1);
    });
});
