'use strict';
const assert = require('node:assert/strict');
const C = require('../src/checker.js');
const cases = [
 ['Expected: TalkBack says “Café 東京”.\nActual: TalkBack says “زر”.', 'TalkBack says “Café 東京”.', 'TalkBack says “زر”.'],
 ['Expected: Save. Actual: Button.', 'Save.', 'Button.'],
 ['### Expected behavior\nFirst line\nSecond line\n### Actual behavior\nObserved line', 'First line\nSecond line', 'Observed line'],
 ['**Expected:** Save\n**Actual:** Button', 'Save', 'Button'],
];
for (const [body, expected, actual] of cases) {
 const text = C.analyze({title:'Unicode evidence',body}).text;
 assert.ok(text.includes('### Expected behavior\n'+expected+'\n\n### Actual behavior\n'+actual+'\n'), text);
 assert.ok(text.includes(body.split('\n').map(l=>'> '+l).join('\n')));
}
const settings = C.analyze({title:'Settings',body:'TalkBack 15.0\nSpeech rate: 2x\nVerbosity: high'}).text.split('### Where')[0];
assert.ok(settings.includes('Speech rate: 2x') && settings.includes('Verbosity: high'), settings);
const location = 'Episode screen > Show notes > links, with dynamic colors enabled in Preferences and `Café 東京` visible.';
const labelled = C.analyze({title:'Links on dynamic themes',body:'Screen: '+location+'\nDo not include the next line.'});
assert.ok(labelled.text.includes('### Where in the app\n'+location+'\n\n### Steps to reproduce'));
assert.equal(labelled.items.find(item => item.key === 'where').status, 'present');
assert.equal(labelled.items.find(item => item.key === 'where').found, location.slice(0, 60));
const breadcrumb = 'Library > Subscriptions > Settings > Accessibility > Playback > Episode > Shownotes';
const inferred = C.analyze({title:'Links on dynamic themes',body:breadcrumb});
assert.ok(inferred.text.includes('### Where in the app\n'+breadcrumb+'\n\n### Steps to reproduce'));
assert.ok(inferred.items.find(item => item.key === 'where').found.endsWith('…'));
// GitHub issue forms put the value on its own line under a "### Location" heading. A re-imported draft uses "### Where in the app".
const formLocation = 'Inbox > Episode «Café 東京» row > `Play` button (second from left), only in landscape';
for (const heading of ['### Location', '### Where in the app', '**Screen or element**']) {
 const form = C.analyze({title:'Synthetic form report',body:'### Steps to reproduce\n1. Go to the Settings screen\n\n'+heading+'\n\n'+formLocation+'\n\n### Expected behavior\nPlay is announced'});
 assert.ok(form.text.includes('### Where in the app\n'+formLocation+'\n\n### Steps to reproduce'), heading+'\n'+form.text);
}
const sentence = C.analyze({title:'t',body:'I go to Settings > Playback and then nothing happens.'});
assert.equal(sentence.text.split('### Where in the app\n')[1].split('\n')[0], 'Settings > Playback');
const unfilled = C.analyze({title:'t',body:'### Where in the app\n[ADD: screen and element, e.g. Post list > three-dot menu button]\n\n### Steps to reproduce\n1. Open the app'});
assert.ok(!unfilled.text.split('### Where in the app\n')[1].startsWith('[ADD: screen and element, e.g. Post list > three-dot menu button]\n\n### Steps'), 'A re-imported placeholder is not a location');
// A heading value is used only when it holds the location that was recognised, never an unrelated section.
const whereOf = (body) => C.analyze({title:'t',body}).text.split('### Where in the app\n')[1].split('\n')[0];
assert.ok(!whereOf('Go to the Post list screen and tap Share.\n\n### Screen\nPixel 8 with 1080p display').includes('Pixel 8'), 'a device under a Screen heading is not the location');
assert.ok(!whereOf('Go to the Post list screen and tap Share.\n\n### Where\n```\nlog\n```').startsWith('```'), 'a code fence is not the location');
assert.ok(!whereOf('Tap the Play button on an episode.\n\n### Steps\n### Where\nI tapped around a lot').includes('tapped around'), 'unrelated text under a Where heading is not the location');
assert.ok(!whereOf('### Location\n\n- Inbox > Play button\n').startsWith('- '), 'a list bullet is not part of the location');
// A location form field is used only when its value is itself recognised as a location.
const step = 'Go to the Post list screen and tap Share.\n\n';
for (const junk of ['- [ ] I searched existing issues', '~~~\nlog\n~~~', 'see above', '    E/AndroidRuntime: FATAL', '> Pixel 8', '![shot](https://example.invalid/y.png)', 'Pixel 8, Android 14']) {
 for (const heading of ['### Location', '**Screen or element**']) {
  assert.equal(whereOf(step+heading+'\n\n'+junk+'\n'), 'Post list screen', heading+' / '+junk);
 }
}
console.log('Draft evidence: 30 fixtures passed');
