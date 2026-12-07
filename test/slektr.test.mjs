import {test, describe, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {setupDom, click, mouseenter, keydown, typeInFilter, optionEls, selectedValues} from './setup.mjs';
import Slektr from '../src/slektr.js';

const SINGLE = `
  <select name="color">
    <option value="">--</option>
    <option value="red">Red</option>
    <option value="green" selected>Green</option>
    <option value="blue">Blue</option>
  </select>`;

const MULTIPLE = `
  <select name="tags" multiple>
    <option value="a" selected>Alpha</option>
    <option value="b">Beta</option>
    <option value="c" selected>Gamma</option>
  </select>`;

const GROUPED = `
  <select name="city">
    <optgroup label="Spain">
      <option value="mad">Madrid</option>
      <option value="bcn">Barcelona</option>
    </optgroup>
    <optgroup label="France">
      <option value="par">Paris</option>
    </optgroup>
  </select>`;

const ARROW_UP = 38;
const ARROW_DOWN = 40;
const ENTER = 13;

function mount(html, config) {
  setupDom(html);
  let el = document.querySelector('select');
  return {el, slektr: new Slektr(el, config)};
}

function flush() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

describe('initialization', () => {
  test('hides the original element and inserts the widget after it', () => {
    let {el, slektr} = mount(SINGLE);
    assert.equal(el.style.display, 'none');
    assert.equal(el.nextElementSibling, slektr.slektrEl);
    assert.ok(slektr.slektrEl.classList.contains('slektr'));
  });

  test('does not copy the classes of the original element', () => {
    let {slektr} = mount('<select name="x" class="form-control"><option value="1">One</option></select>');
    assert.deepEqual(Array.from(slektr.slektrEl.classList), ['slektr']);
  });

  test('adds the classes from config.className', () => {
    let {slektr} = mount('<select name="x" data-class-name="country  big"><option value="1">One</option></select>');
    assert.deepEqual(Array.from(slektr.slektrEl.classList), ['slektr', 'country', 'big']);
  });

  test('delete buttons do not submit forms', () => {
    let {slektr} = mount(MULTIPLE);
    assert.equal(slektr.fieldEl.querySelector('.slektr-multiple-option-delete').type, 'button');
  });

  test('throws when initialized twice on the same element', () => {
    let {el} = mount(SINGLE);
    assert.throws(() => new Slektr(el));
  });

  test('registers the instance in window.slektr by name', () => {
    let {slektr} = mount(SINGLE);
    assert.equal(window.slektr.color, slektr);
  });

  test('reads the initial value from the selected option', () => {
    let {slektr} = mount(SINGLE);
    assert.equal(slektr.value, 'green');
    assert.equal(slektr.fieldEl.textContent, 'Green');
  });

  test('reads multiple initial values from the selected options', () => {
    let {slektr} = mount(MULTIPLE);
    assert.deepEqual(slektr.value, ['a', 'c']);
    let labels = Array.from(slektr.fieldEl.querySelectorAll('.slektr-multiple-option-label')).map(e => e.textContent);
    assert.deepEqual(labels, ['Alpha', 'Gamma']);
  });

  test('reads the initial value from the value attribute', () => {
    let {slektr} = mount('<select name="x" multiple value="1,2,"><option value="1">One</option><option value="2">Two</option></select>');
    assert.deepEqual(slektr.value, ['1', '2']);
  });

  test('config.value takes precedence', () => {
    let {slektr} = mount(SINGLE, {value: 'blue'});
    assert.equal(slektr.value, 'blue');
    assert.equal(slektr.fieldEl.textContent, 'Blue');
  });

  test('config.value array is not mutated by later selections', () => {
    let initial = ['a'];
    let {slektr} = mount(MULTIPLE, {value: initial});
    slektr.selectOption({value: 'b', label: 'Beta'});
    assert.deepEqual(initial, ['a']);
  });

  test('renders the placeholder when there is no value', () => {
    let {slektr} = mount('<select name="x" multiple><option value="1">One</option></select>', {placeholder: 'Pick one'});
    assert.equal(slektr.fieldEl.textContent, 'Pick one');
  });

  test('extracts optgroups', () => {
    let {slektr} = mount(GROUPED);
    assert.equal(slektr.options.length, 2);
    assert.equal(slektr.options[0].group, true);
    assert.equal(slektr.options[0].label, 'Spain');
    assert.deepEqual(slektr.options[0].options.map(o => o.value), ['mad', 'bcn']);
  });

  test('merges config.options with the DOM options', () => {
    let {slektr} = mount(SINGLE, {options: [{value: 'pink', label: 'Pink'}]});
    assert.deepEqual(slektr.options.map(o => o.value), ['', 'red', 'green', 'blue', 'pink']);
  });

  test('reads config from data attributes', () => {
    let {slektr} = mount('<select name="x" data-placeholder="Choose" data-allow_blank="true" data-hide-search="false"><option value="1">One</option></select>');
    assert.equal(slektr.config.placeholder, 'Choose');
    assert.equal(slektr.config.allowBlank, true);
    assert.equal(slektr.config.hideSearch, false);
  });
});

describe('options dropdown', () => {
  test('clicking the field toggles the options', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    assert.equal(slektr.optionsDisplayed, true);
    assert.equal(optionEls(slektr).length, 4);
    click(slektr.fieldEl);
    assert.equal(slektr.optionsDisplayed, false);
    assert.equal(slektr.slektrEl.querySelector('.slektr-options-container'), null);
  });

  test('adds the slektr-open class while the options are displayed', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    assert.ok(slektr.slektrEl.classList.contains('slektr-open'));
    click(document.body);
    assert.ok(!slektr.slektrEl.classList.contains('slektr-open'));
  });

  test('does not set inline paddings, exposes the nesting level as a CSS property', () => {
    let {slektr} = mount(GROUPED);
    click(slektr.fieldEl);
    let option = optionEls(slektr)[0];
    let group = slektr.optionsContainerListEl.querySelector('.slektr-option-group');
    assert.equal(option.style.paddingLeft, '');
    assert.equal(option.style.getPropertyValue('--slektr-level'), '1');
    assert.equal(group.style.getPropertyValue('--slektr-level'), '0');
  });

  test('marks the selected option', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    let selected = optionEls(slektr).filter(e => e.classList.contains('selected'));
    assert.deepEqual(selected.map(e => e.textContent), ['Green']);
  });

  test('clicking outside hides the options', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    click(document.body);
    assert.equal(slektr.optionsDisplayed, false);
  });

  test('renders groups with their options', () => {
    let {slektr} = mount(GROUPED);
    click(slektr.fieldEl);
    let groups = slektr.optionsContainerListEl.querySelectorAll('.slektr-option-group');
    assert.deepEqual(Array.from(groups).map(g => g.textContent), ['Spain', 'France']);
    assert.equal(optionEls(slektr)[0].dataset.level, '1');
  });

  test('hideSearch does not render the filter input', () => {
    let {slektr} = mount(SINGLE, {hideSearch: true});
    click(slektr.fieldEl);
    assert.equal(slektr.slektrEl.querySelector('.slektr-options-filter-input'), null);
  });

  test('option labels are rendered as text, not HTML', () => {
    let {slektr} = mount('<select name="x"><option value="1">&lt;img src=x onerror=alert(1)&gt;</option></select>');
    click(slektr.fieldEl);
    assert.equal(slektr.optionsContainerListEl.querySelector('img'), null);
    assert.equal(slektr.fieldEl.querySelector('img'), null);
    assert.equal(optionEls(slektr)[0].textContent, '<img src=x onerror=alert(1)>');
  });

  test('renderOptionCallback and renderValueCallback customize the output', () => {
    let {slektr} = mount(SINGLE, {
      renderOptionCallback: o => `<b>${o.label}</b>`,
      renderValueCallback: o => {
        let el = document.createElement('i');
        el.textContent = o.label;
        return el;
      }
    });
    assert.equal(slektr.fieldEl.querySelector('i').textContent, 'Green');
    click(slektr.fieldEl);
    assert.equal(optionEls(slektr)[1].querySelector('b').textContent, 'Red');
  });
});

describe('selecting values', () => {
  test('clicking an option selects it and syncs the original select', () => {
    let {el, slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    click(optionEls(slektr)[1]);
    assert.equal(slektr.value, 'red');
    assert.equal(el.value, 'red');
    assert.equal(slektr.optionsDisplayed, false);
    assert.equal(slektr.fieldEl.textContent, 'Red');
  });

  test('clicking a nested element of a custom rendered option selects it', () => {
    let {slektr} = mount(SINGLE, {renderOptionCallback: o => `<span class="inner">${o.label}</span>`});
    click(slektr.fieldEl);
    click(optionEls(slektr)[3].querySelector('.inner'));
    assert.equal(slektr.value, 'blue');
  });

  test('does not add duplicated options to the original select', () => {
    let {el, slektr} = mount(SINGLE);
    slektr.setValue('red');
    slektr.setValue('blue');
    slektr.setValue('red');
    assert.equal(el.options.length, 4);
  });

  test('adds unknown values to the original select so they are submitted', () => {
    let {el, slektr} = mount(SINGLE);
    slektr.selectOption({value: 'remote', label: 'Remote'});
    assert.equal(el.options.length, 5);
    assert.equal(el.value, 'remote');
    assert.equal(el.options[4].textContent, 'Remote');
  });

  test('multiple: all selected values are selected on the original select', () => {
    let {el, slektr} = mount(MULTIPLE);
    assert.deepEqual(selectedValues(el), ['a', 'c']);
    slektr.selectOption({value: 'b', label: 'Beta'});
    assert.deepEqual(slektr.value, ['a', 'c', 'b']);
    assert.deepEqual(selectedValues(el), ['a', 'b', 'c']);
    assert.equal(el.options.length, 3);
  });

  test('multiple: selecting an already selected value does not duplicate it', () => {
    let {slektr} = mount(MULTIPLE);
    slektr.selectOption({value: 'a', label: 'Alpha'});
    assert.deepEqual(slektr.value, ['a', 'c']);
  });

  test('multiple: syncs values inside optgroups', () => {
    let {el, slektr} = mount(GROUPED.replace('<select name="city">', '<select name="city" multiple>'));
    slektr.setValue(['mad', 'par']);
    assert.deepEqual(selectedValues(el), ['mad', 'par']);
  });

  test('multiple: the delete button removes its own value', () => {
    let {el, slektr} = mount(MULTIPLE);
    let buttons = slektr.fieldEl.querySelectorAll('.slektr-multiple-option-delete');
    click(buttons[0]);
    assert.deepEqual(slektr.value, ['c']);
    assert.deepEqual(selectedValues(el), ['c']);
  });

  test('multiple: clicking the svg icon inside the delete button removes the right value', () => {
    let {slektr} = mount(MULTIPLE);
    let path = slektr.fieldEl.querySelectorAll('.slektr-multiple-option-delete path')[0];
    click(path);
    assert.deepEqual(slektr.value, ['c']);
  });

  test('multiple: disableDelete hides the delete buttons', () => {
    let {slektr} = mount(MULTIPLE, {disableDelete: true});
    assert.equal(slektr.fieldEl.querySelector('.slektr-multiple-option-delete'), null);
  });

  test('allowBlank: the delete button resets the value', () => {
    let {el, slektr} = mount(SINGLE, {allowBlank: true});
    click(slektr.fieldEl.querySelector('.slektr-single-option-delete'));
    assert.equal(slektr.value, '');
    assert.equal(el.value, '');
    assert.equal(slektr.optionsDisplayed, undefined);
  });

  test('multiple: resetValue clears the original select', () => {
    let {el, slektr} = mount(MULTIPLE);
    slektr.resetValue();
    assert.deepEqual(slektr.value, []);
    assert.deepEqual(selectedValues(el), []);
  });

  test('setValue accepts falsy but valid values like 0', () => {
    let {slektr} = mount('<select name="n"><option value="0">Zero</option><option value="1">One</option></select>');
    slektr.setValue(0);
    assert.equal(slektr.fieldEl.textContent, 'Zero');
  });

  test('multiple: numeric and string values are considered equal', () => {
    let {slektr} = mount('<select name="n" multiple><option value="1" selected>One</option><option value="2">Two</option></select>');
    slektr.selectOption({value: 1, label: 'One'});
    assert.deepEqual(slektr.value, ['1']);
  });

  test('onChangeCallback receives value, name and option', () => {
    let calls = [];
    let {slektr} = mount(SINGLE, {name: 'color', onChangeCallback: args => calls.push(args)});
    click(slektr.fieldEl);
    click(optionEls(slektr)[3]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].value, 'blue');
    assert.equal(calls[0].name, 'color');
    assert.deepEqual(calls[0].option, {label: 'Blue', value: 'blue'});
  });

  test('setValue can skip the callback', () => {
    let calls = 0;
    let {slektr} = mount(SINGLE, {onChangeCallback: () => calls++});
    slektr.setValue('red', true);
    assert.equal(calls, 0);
    slektr.setValue('blue');
    assert.equal(calls, 1);
  });

  test('dispatches a change event on the original select', () => {
    let {el, slektr} = mount(SINGLE);
    let events = 0;
    el.addEventListener('change', () => events++);
    slektr.setValue('red');
    assert.equal(events, 1);
    slektr.setValue('blue', true);
    assert.equal(events, 1);
  });
});

describe('local filtering', () => {
  test('filters options case insensitively', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    typeInFilter(slektr, 'GR');
    assert.deepEqual(optionEls(slektr).map(e => e.textContent), ['Green']);
  });

  test('keeps groups with matching options only', () => {
    let {slektr} = mount(GROUPED);
    click(slektr.fieldEl);
    typeInFilter(slektr, 'par');
    let groups = slektr.optionsContainerListEl.querySelectorAll('.slektr-option-group');
    assert.deepEqual(Array.from(groups).map(g => g.textContent), ['France']);
  });

  test('regexp special characters are matched literally', () => {
    let {slektr} = mount('<select name="x"><option value="1">C++ (lang)</option><option value="2">Java</option></select>');
    click(slektr.fieldEl);
    assert.doesNotThrow(() => typeInFilter(slektr, '++ ('));
    assert.deepEqual(optionEls(slektr).map(e => e.textContent), ['C++ (lang)']);
  });

  test('the filter is reset when the options are closed', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    typeInFilter(slektr, 'blu');
    click(slektr.fieldEl);
    click(slektr.fieldEl);
    assert.equal(optionEls(slektr).length, 4);
  });
});

describe('keyboard navigation', () => {
  test('arrows move the selection and enter selects it', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    keydown(ARROW_DOWN);
    keydown(ARROW_DOWN);
    keydown(ARROW_DOWN);
    keydown(ARROW_UP);
    assert.equal(slektr.currentSelection.textContent, 'Red');
    keydown(ENTER);
    assert.equal(slektr.value, 'red');
  });

  test('skips group headers', () => {
    let {slektr} = mount(GROUPED);
    click(slektr.fieldEl);
    keydown(ARROW_DOWN);
    keydown(ARROW_DOWN);
    keydown(ARROW_DOWN);
    assert.equal(slektr.currentSelection.textContent, 'Paris');
  });

  test('arrow keys do nothing when there are no options', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    typeInFilter(slektr, 'zzz');
    assert.doesNotThrow(() => keydown(ARROW_DOWN));
    assert.equal(slektr.currentSelection, undefined);
  });

  test('hovering the list itself does not break the keyboard navigation', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    mouseenter(slektr.optionsContainerListEl);
    assert.doesNotThrow(() => keydown(ARROW_DOWN));
    keydown(ENTER);
    assert.ok(['', 'red', 'green', 'blue'].includes(slektr.value));
  });

  test('hovering an option makes it the current selection', () => {
    let {slektr} = mount(SINGLE, {renderOptionCallback: o => `<span>${o.label}</span>`});
    click(slektr.fieldEl);
    mouseenter(optionEls(slektr)[3].querySelector('span'));
    keydown(ENTER);
    assert.equal(slektr.value, 'blue');
  });

  test('the selection is reset when the filter changes', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    keydown(ARROW_DOWN);
    typeInFilter(slektr, 'blu');
    keydown(ENTER);
    assert.equal(slektr.value, 'green');
    keydown(ARROW_DOWN);
    keydown(ENTER);
    assert.equal(slektr.value, 'blue');
  });

  test('escape closes the options', () => {
    let {slektr} = mount(SINGLE);
    click(slektr.fieldEl);
    keydown(27);
    assert.equal(slektr.optionsDisplayed, false);
  });
});

describe('remote options', () => {
  test('initOptionsCallback adds options and re-renders the value', async () => {
    let {slektr} = mount('<select name="x" value="42"></select>', {
      initOptionsCallback: () => Promise.resolve([{value: 42, label: 'Answer'}])
    });
    await flush();
    assert.equal(slektr.fieldEl.textContent, 'Answer');
  });

  test('searchOptionsCallback is debounced and renders the results', async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    let queries = [];
    let {el, slektr} = mount('<select name="x"></select>', {
      searchOptionsCallback: q => {
        queries.push(q);
        return Promise.resolve([{value: 'r1', label: 'Result 1'}]);
      }
    });
    click(slektr.fieldEl);
    assert.equal(optionEls(slektr).length, 0);
    typeInFilter(slektr, 'r');
    typeInFilter(slektr, 're');
    typeInFilter(slektr, 'res');
    t.mock.timers.tick(300);
    assert.deepEqual(queries, ['res']);
    assert.ok(slektr.optionsContainerListEl.querySelector('.slektr-fetch-options-spinner'));
    t.mock.timers.reset();
    await flush();
    assert.deepEqual(optionEls(slektr).map(e => e.textContent), ['Result 1']);

    click(optionEls(slektr)[0]);
    assert.equal(el.value, 'r1');
    assert.equal(slektr.fieldEl.textContent, 'Result 1');
  });

  test('a pending search is cancelled when the options are closed', async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    let queries = [];
    let {slektr} = mount('<select name="x"></select>', {
      searchOptionsCallback: q => {
        queries.push(q);
        return Promise.resolve([]);
      }
    });
    click(slektr.fieldEl);
    typeInFilter(slektr, 'abc');
    click(document.body);
    t.mock.timers.tick(300);
    assert.deepEqual(queries, []);
  });

  test('stale search responses are ignored', async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    let resolvers = [];
    let {slektr} = mount('<select name="x"></select>', {
      searchOptionsCallback: q => new Promise(resolve => resolvers.push(() => resolve([{value: q, label: q}])))
    });
    click(slektr.fieldEl);
    typeInFilter(slektr, 'first');
    t.mock.timers.tick(300);
    typeInFilter(slektr, 'second');
    t.mock.timers.tick(300);
    t.mock.timers.reset();
    resolvers[1]();
    await flush();
    resolvers[0]();
    await flush();
    assert.deepEqual(optionEls(slektr).map(e => e.textContent), ['second']);
  });

  test('multiple remote selections are kept in the options without duplicates', () => {
    let {slektr} = mount('<select name="x" multiple></select>', {searchOptionsCallback: () => Promise.resolve([])});
    slektr.selectOption({value: 1, label: 'One'});
    slektr.selectOption({value: 2, label: 'Two'});
    slektr.selectOption({value: 1, label: 'One'});
    assert.deepEqual(slektr.options.map(o => o.value), [1, 2]);
    let labels = Array.from(slektr.fieldEl.querySelectorAll('.slektr-multiple-option-label')).map(e => e.textContent);
    assert.deepEqual(labels, ['One', 'Two']);
  });
});
