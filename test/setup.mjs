import {JSDOM, VirtualConsole} from 'jsdom';

// Create a fresh DOM and expose the globals the library relies on
export function setupDom(html = '') {
  // Silence the virtual console: listener errors are rethrown by dispatch()
  let dom = new JSDOM(`<!DOCTYPE html><body>${html}</body>`, {virtualConsole: new VirtualConsole()});
  let {window} = dom;
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.Event = window.Event;
  // jsdom does not implement layout APIs
  window.HTMLElement.prototype.scrollTo = function () {};
  return window;
}


// jsdom reports exceptions thrown by listeners instead of propagating them,
// so capture them and rethrow to make the tests fail
export function dispatch(target, event) {
  let errors = [];
  let onError = e => errors.push(e.error);
  window.addEventListener('error', onError);
  try {
    target.dispatchEvent(event);
  } finally {
    window.removeEventListener('error', onError);
  }
  if (errors.length > 0) throw errors[0];
}


export function click(el) {
  dispatch(el, new window.MouseEvent('click', {bubbles: true, cancelable: true}));
}


export function mouseenter(el) {
  dispatch(el, new window.MouseEvent('mouseenter'));
}


export function keydown(keyCode) {
  dispatch(window, new window.KeyboardEvent('keydown', {keyCode, bubbles: true, cancelable: true}));
}


export function typeInFilter(slektr, text) {
  slektr.filterInput.value = text;
  dispatch(slektr.filterInput, new window.Event('input', {bubbles: true}));
}


export function optionEls(slektr) {
  return Array.from(slektr.optionsContainerListEl.querySelectorAll('.slektr-option'));
}


export function selectedValues(select) {
  return Array.from(select.options).filter(o => o.selected).map(o => o.value);
}
