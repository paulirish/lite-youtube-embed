const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

test('no-prepare defers the player until activation on mobile Safari', async () => {
    let LiteYTEmbed;
    const navigator = { vendor: 'Apple Computer, Inc.', userAgent: 'Safari', maxTouchPoints: 5 };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/lite-yt-embed.js'), 'utf8'), {
        HTMLElement: class {},
        customElements: { get() {}, define(name, element) { LiteYTEmbed = element; } },
        navigator
    });

    for (const platform of ['iPhone', 'MacIntel']) {
        navigator.platform = platform;
        for (const optOut of [false, true]) {
            const calls = [];
            const embed = Object.assign(new LiteYTEmbed(), {
                getAttribute: () => null,
                hasAttribute: name => name === 'no-prepare' && optOut,
                querySelector: () => ({ textContent: 'Play' }),
                style: { backgroundImage: 'url(poster.jpg)' },
                dataset: {},
                classList: { contains: () => false, add() {} },
                addEventListener() {},
                addNoscriptIframe() {},
                prepareYTPlayerIframe() { calls.push('prepare'); },
                addYTPlayerIframe() { calls.push('api'); }
            });
            embed.connectedCallback();
            assert.deepEqual(calls, optOut ? [] : ['prepare']);
            if (optOut) {
                await embed.activate();
                assert.deepEqual(calls, ['api']);
            }
        }
    }
});
