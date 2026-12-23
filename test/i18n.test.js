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

describe('upgrade from 0.9.11', () => {
    const oldAlarm = 'devices.unit_227.vebus.temperatur_sensor_alarm';
    const newAlarm = 'devices.unit_227.vebus.temperature_sensor_alarm';
    const state = custom => ({ type: 'state', common: { custom }, native: {} });

    function withCleanup() {
        const a = createMockAdapter();
        a.delObjectAsync = async (id, opts) => {
            assert.ok(!opts?.recursive);
            assert.ok(!id.startsWith(a.namespace));
            delete a.objects[id];
        };
        a.delForeignObjectAsync = () => assert.fail('foreign deletion');
        return a;
    }

    it('migrates the alarm once and preserves user changes across rediscovery', async () => {
        const a = withCleanup();
        a.objects[oldAlarm] = state({ 'history.0': { enabled: true }, 'sql.0': { enabled: true } });
        a.objects[newAlarm] = state({ 'sql.0': { enabled: false } });
        await a.migrateTemperatureAlarm();
        assert.equal(a.objects[newAlarm].common.name.en, 'Temperature sensor alarm');
        assert.equal(a.objects[newAlarm].common.custom['history.0'].enabled, true);
        assert.equal(a.objects[newAlarm].common.custom['sql.0'].enabled, false);
        assert.ok(a.objects[oldAlarm]);
        delete a.objects[newAlarm].common.custom['history.0'];
        await a.createDeviceProfile(227, DEVICE_PROFILES.find(p => p.key === 'vebus'));
        await a.migrateTemperatureAlarm();
        assert.deepEqual(a.objects[newAlarm].common.custom, { 'sql.0': { enabled: false } });
        assert.ok(a.objects[oldAlarm]);
    });

    it('keeps the previous alarm until the new object exists', async () => {
        const a = withCleanup();
        a.objects[oldAlarm] = state({});
        const save = a.setObjectAsync.bind(a);
        a.setObjectAsync = async () => { throw new Error('test failure'); };
        await a.migrateTemperatureAlarm();
        assert.ok(a.objects[oldAlarm]);
        a.setObjectAsync = save;
        await a.migrateTemperatureAlarm();
        assert.ok(a.objects[newAlarm]);
        assert.equal(a.objects[oldAlarm], undefined);
    });

    it('protects disabled custom settings and their parents during cleanup', async () => {
        const a = withCleanup();
        const warnings = [];
        a.log.warn = message => warnings.push(message);
        for (const id of ['raw', 'raw.write']) a.objects[id] = { type: 'channel', common: {} };
        const ids = ['raw.write.keep', 'lovelace.lastRestart', 'custom.keep'];
        for (const id of ids) a.objects[id] = state({ 'influxdb.0': { enabled: false } });
        a.objects['raw.write.remove'] = state({});
        a.objects['custom.remove'] = state();
        await a.createBaseObjects();
        await a.createCustomRegisterObjects();
        await a.removeLegacyRawObjects();
        for (const id of [...ids, 'raw', 'raw.write']) assert.ok(a.objects[id], id);
        for (const id of ids) assert.ok(warnings.some(w => w.includes(id)));
        assert.equal(a.objects['raw.write.remove'], undefined);
        assert.equal(a.objects['custom.remove'], undefined);
    });

    it('preserves Lovelace names and disabled flags while clearing stale register limits', async () => {
        const a = withCleanup();
        a.config.installLovelaceCard = true;
        const id = 'dashboard.grid_total';
        const custom = { 'lovelace.0': { enabled: false, name: 'my_grid' } };
        a.objects[id] = state(custom);
        Object.assign(a.objects[id].common, { states: { 1: 'old' }, unit: 'W', min: 0, max: 1, step: 1 });
        await a.ensureStateObject(id, { id: 'grid_total', name: 'Grid power' }, false);
        assert.deepEqual(a.objects[id].common.custom, custom);
        for (const key of ['states', 'unit', 'min', 'max', 'step']) assert.ok(!(key in a.objects[id].common));
    });

    it('checks card availability without installing or modifying files', async () => {
        const a = withCleanup();
        a.config.installLovelaceCard = true;
        a.config.lovelaceInstance = 'lovelace.2';
        const results = {};
        a.setStateAsync = async (id, v) => { results[id] = v; };
        a.fileExistsAsync = async (instance, path) => {
            assert.equal(instance, 'lovelace.2');
            assert.equal(path, 'cards/victronsimple-card.js');
            return true;
        };
        await a.checkLovelaceCard();
        assert.equal(results['lovelace.cardInstalled'], true);
        a.fileExistsAsync = async () => false;
        await a.checkLovelaceCard();
        assert.equal(results['lovelace.cardInstalled'], false);
        assert.match(results['lovelace.cardError'], /Upload/);
    });

    it('bounds timeouts and delays even for malformed persisted values', () => {
        for (const [value, expected] of [
            ...[NaN, Infinity, 'abc', ' ', -2, 0, true, {}].map(x => [x, [3000, 2000, 300000]]),
            ['1', [500, 1000, 60000]], [1e15, [30000, 600000, 3600000]]
        ]) {
            const a = createMockAdapter();
            a.config = { ...ioPackage.native, host: 'localhost', timeout: value, pollInterval: value, scanInterval: value };
            a.normalizeConfig();
            assert.deepEqual([a.config.timeout, a.config.pollInterval, a.config.scanInterval], expected);
        }
    });

    it('uses only acknowledged forecasts at startup and on updates', async () => {
        const a = createMockAdapter();
        const id = 'test.0.forecast';
        a.config.forecastTodayStateId = id;
        a.config.forecastUnit = 'Wh';
        a.subscribeForeignStatesAsync = async () => {};
        a.getForeignStateAsync = async () => ({ val: 1234, ack: false });
        await a.setupForecast();
        assert.equal(a.forecastTodayKwh, null);
        a.getForeignStateAsync = async () => ({ val: 3500, ack: true });
        await a.setupForecast();
        assert.equal(a.forecastTodayKwh, 3.5);
        for (const ack of [false, undefined, 1]) await a.onStateChange(id, { val: 9000, ack });
        assert.equal(a.forecastTodayKwh, 3.5);
        await a.onStateChange(id, { val: 4800, ack: true });
        assert.equal(a.forecastTodayKwh, 4.8);
    });

    it('writes consistent English status strings into both trees and their JSON', async () => {
        const a = createMockAdapter();
        const out = {};
        a.setStateAsync = async (id, val) => { out[id] = val; };
        a.updateDashboardExtras = a.updateStatistics = async () => {};
        for (const [power, grid, battery] of [[100, 'Grid import', 'Charging'], [-100, 'Feed-in', 'Discharging'], [0, 'Balanced', 'Standby']]) {
            await a.updateDashboardSnapshot({ gridTotal: power, batteryPower: power });
            for (const path of ['view', 'dashboard']) {
                assert.equal(out[path + '.grid_status'], grid);
                assert.equal(out[path + '.battery_status'], battery);
            }
            for (const id of ['view.payload_json', 'dashboard.snapshot_json']) {
                const data = JSON.parse(out[id]);
                assert.equal(data.grid.status, grid);
                assert.equal(data.battery.status, battery);
            }
        }
    });

    it('awaits both final writes and prevents a pending poll from rescheduling', async () => {
        const a = createMockAdapter();
        const timers = [];
        a.setTimeout = cb => timers.push(cb);
        a.clearTimeout = () => {};
        let release;
        a.pollOnce = () => new Promise(resolve => { release = resolve; });
        a.schedulePolling();
        const pending = timers.shift()();
        assert.equal(timers.length, 0);
        const writes = {};
        a.stats = { today: { date: '2026-12-23' }, toJSON: () => ({ saved: true }) };
        a.setStateAsync = async (id, val, ack) => {
            await Promise.resolve();
            writes[id] = [val, ack];
        };
        let finished = false;
        await a.onUnload(() => {
            assert.deepEqual(writes['info.connection'], [false, true]);
            assert.deepEqual(writes['statistics.storage_json'], ['{"saved":true}', true]);
            finished = true;
        });
        release();
        await pending;
        assert.ok(finished);
        assert.equal(timers.length, 0);
    });
});
