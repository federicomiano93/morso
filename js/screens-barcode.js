// "Scan barcode": live camera, or the number typed by hand. Leads to the usual amount screen.

import { findByBarcode, parseBarcode, startScanner } from './barcode.js';
import { lookupOff } from './off.js';
import { visible } from './model.js';
import { fill, h } from './ui.js';
import { SCREENS, app, dateLabel, field, go, header, onLeave, replaceTop, showErrors, store } from './shell.js';

SCREENS.scan = ({ date, meal, pick = null }) => {
  // While picking an ingredient for a recipe there is no date or meal: the amount screen gets `pick` instead.
  const amountParams = (food) => (pick ? { food, pick } : { food, date, meal });
  let stop = () => {};
  let left = false;
  let controller = null;

  const video = h('video', { class: 'scan-video', playsinline: true, muted: true, 'aria-label': 'Camera picture' });
  video.muted = true; // the attribute alone is not enough for iOS to play it inline
  const frame = h('div', { class: 'scan-frame', hidden: true }, video, h('div', { class: 'scan-guide', 'aria-hidden': 'true' }));
  const status = h('div', { id: 'scan-status', 'aria-live': 'polite' });
  const input = h('input', { id: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: 'e.g. 8076800195057', maxlength: '20' });

  const say = (...children) => fill(status, h('div', { class: 'notice' }, children));
  const againButton = () => h('button', { type: 'button', class: 'btn', onClick: openCamera }, 'Use the camera again');

  function openCamera() {
    stop();
    controller?.abort();
    frame.hidden = false;
    say('Starting the camera…');
    stop = startScanner(video, {
      onReady: () => say('Hold the barcode inside the frame. Pictures are never saved.'),
      onCode: (code) => {
        frame.hidden = true;
        find(code);
      },
      onError: (message) => {
        frame.hidden = true;
        say(h('p', {}, message), againButton());
      },
    });
  }

  function closeCamera() {
    stop();
    stop = () => {};
    frame.hidden = true;
  }

  const createFood = (code) => replaceTop('food', {
    food: null,
    barcode: code,
    onSaved: (saved) => { app.stack.pop(); go('amount', amountParams(saved)); },
  });

  async function find(code) {
    closeCamera();
    controller?.abort();
    const own = findByBarcode(visible(store.getLibrary().foods), code);
    if (own) return replaceTop('amount', amountParams(own));
    const create = () => h('button', { type: 'button', class: 'btn primary', onClick: () => createFood(code) }, 'Create this food');
    if (!navigator.onLine) return say(h('p', {}, `${code}: not among your foods, and you are offline.`), h('div', { class: 'row-actions' }, create(), againButton()));
    say(`${code}: looking it up…`);
    controller = new AbortController();
    const { signal } = controller;
    try {
      const food = await lookupOff(code, { signal });
      if (left || signal.aborted) return;
      if (food) return replaceTop('amount', amountParams(food));
      say(h('p', {}, `${code}: Open Food Facts does not know this product.`), h('div', { class: 'row-actions' }, create(), againButton()));
    } catch (err) {
      if (left || signal.aborted) return;
      say(h('p', {}, err && err.message ? err.message : 'The search did not work.'),
        h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn', onClick: () => find(code) }, 'Try again'), create()));
    }
  }

  function submit() {
    const code = parseBarcode(input.value);
    if (!showErrors({ code: code ? '' : 'Check the number: it has 8, 12 or 13 digits, all printed under the bars.' }, ['code'])) return;
    find(code);
  }

  // The camera must not keep running behind another app or another screen.
  const onHidden = () => {
    if (document.visibilityState === 'visible' || frame.hidden) return;
    closeCamera();
    say(h('p', {}, 'The camera was switched off while Morso was in the background.'), againButton());
  };
  document.addEventListener('visibilitychange', onHidden);
  onLeave(() => {
    left = true;
    controller?.abort();
    stop();
    document.removeEventListener('visibilitychange', onHidden);
  });
  openCamera();

  return h('div', { class: 'screen' },
    header('Scan barcode', { home: !pick }),
    pick ? null : h('p', { class: 'sub' }, dateLabel(date)),
    frame,
    status,
    h('form', { novalidate: true, class: 'block', onSubmit: (ev) => { ev.preventDefault(); submit(); } },
      field({ id: 'code', label: 'Or type the number under the bars', control: input }),
      h('button', { type: 'submit', class: 'btn wide' }, 'Find product')),
  );
};
