const { test } = require('node:test');
const assert = require('node:assert/strict');
const Size = require('../drawer-size');
test('drawer sizes clamp minimum, persisted oversize and viewport shrink', () => {
  assert.deepEqual(Size.clampSize({width:100,height:100},{width:1200,height:900}),{width:480,height:360});
  assert.deepEqual(Size.clampSize({width:2000,height:1500},{width:1200,height:900}),{width:1184,height:884});
  assert.deepEqual(Size.clampSize({width:880,height:820},{width:390,height:300}),{width:374,height:284});
  assert.equal(Size.defaultSize({width:1200,height:900}).width,880);
});
test('keyboard respects anchor, axis, shift and reset', () => {
  const v={width:1200,height:900},s={width:880,height:600};
  assert.equal(Size.applyKeyboardDelta(s,'ArrowLeft',false,'width',v).width,900);
  assert.equal(Size.applyKeyboardDelta(s,'ArrowUp',true,'both',v).height,520);
  assert.deepEqual(Size.applyKeyboardDelta(s,'ArrowDown',true,'width',v),s);
  assert.deepEqual(Size.applyKeyboardDelta(s,'Home',false,'both',v),Size.defaultSize(v));
  assert.deepEqual(Size.applyKeyboardDelta(s,'Escape',false,'both',v),Size.defaultSize(v));
});
