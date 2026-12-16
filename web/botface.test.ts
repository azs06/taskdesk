import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botTitleText, expression } from './botface.ts';

test('Bot titles leave the avatar to the face renderer', () => {
  assert.equal(botTitleText('Finish the checkout', { face: '📈' }), 'Finish the checkout');
  assert.equal(botTitleText('🩺 Linedesk Health', { face: '🩺' }), 'Linedesk Health');
  assert.equal(botTitleText('Fix the login', null), 'Fix the login');
  assert.equal(botTitleText('Fix the login', { face: '' }), 'Fix the login');
  assert.equal(botTitleText('Release Manager', { face: 'g:ghost:blue' }), 'Release Manager');
});

test('Rim reflects real activity and gives attention priority over sleep', () => {
  const t = {status: 'input', nextWake: 42};
  assert.equal(expression(t), 'Asleep');
  assert.equal(expression({...t, needsYou:true}), 'Idle');
  assert.equal(expression({...t, pending:'done'}), 'Happy');
  assert.equal(expression({...t, busy:true, pending:'done'}), 'Working');
});
