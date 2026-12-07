# Slektr

A lightweight, dependency-free replacement for [select2](https://select2.org/) written in vanilla JavaScript.

Slektr hides a native `<select>` element and renders a searchable dropdown in its place. The original
element is kept in sync, so regular form submissions, `change` listeners and server-side frameworks keep
working without changes.

Features:

- Single and multiple selection.
- Local search over the options, including `<optgroup>` groups.
- Remote options (initial load and search-as-you-type with debounce).
- Keyboard navigation (arrow keys, `Enter`, `Escape`).
- Custom rendering of options and selected values.
- Configuration through JavaScript or `data-*` attributes.

## Installation

```sh
npm install slektr
```

The package ships an ES module and a stylesheet:

```js
import Slektr from 'slektr';
import 'slektr/dist/slektr.css';
```

If you don't use a bundler, copy `dist/slektr.js` and `dist/slektr.css` into your project:

```html
<link rel="stylesheet" href="slektr.css">
<script type="module">
  import Slektr from './slektr.js';
  new Slektr(document.querySelector('#color'));
</script>
```

## Usage

```html
<select id="color" name="color">
  <option value="">--</option>
  <option value="red">Red</option>
  <option value="green" selected>Green</option>
  <optgroup label="Blues">
    <option value="navy">Navy</option>
    <option value="sky">Sky</option>
  </optgroup>
</select>
```

```js
const slektr = new Slektr(document.querySelector('#color'), {
  placeholder: 'Pick a color',
  allowBlank: true,
  onChangeCallback: ({value, name, option}) => console.log(name, value, option)
});
```

For a multiple select just add the `multiple` attribute to the element (or pass `multiple: true`):

```html
<select name="tags[]" multiple>
  <option value="js" selected>JavaScript</option>
  <option value="rb">Ruby</option>
</select>
```

Each instance is also registered in `window.slektr` using the element `name`, e.g. `window.slektr.color`.
Initializing the same element twice throws an error.

## Options

An option is a plain object:

```js
{value: 'red', label: 'Red'}
```

Groups contain other options (and may be nested):

```js
{group: true, label: 'Blues', options: [{value: 'navy', label: 'Navy'}]}
```

Options can come from the `<option>`/`<optgroup>` children of the element, from `config.options` and from
`config.initOptionsCallback`. They are merged in that order. Extra properties are kept on the object, so they
are available in the render callbacks and in `onChangeCallback`.

Values are compared loosely (`1 == '1'`), so numeric ids returned by an API match string values in the DOM.

## Config Options

All options can be passed in the second argument of the constructor or as `data-*` attributes on the
element. Data attribute names are camelized (`data-allow-blank` and `data-allow_blank` both map to
`allowBlank`) and the strings `"true"` and `"false"` are converted to booleans. JavaScript config takes
precedence over data attributes.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `multiple` | boolean | `el.multiple` | Allow selecting several values. |
| `value` | string \| array | — | Initial value. Takes precedence over the `value` attribute and the selected options. In multiple mode a comma separated string is accepted. |
| `options` | array | — | Extra options added after the ones defined in the DOM. |
| `placeholder` | string | `"Select option"` | Text shown when there is no value. |
| `allowBlank` | boolean | `false` | Single mode: show a button to clear the value. |
| `disableDelete` | boolean | `false` | Multiple mode: hide the delete button of each selected value. |
| `hideSearch` | boolean | `false` | Don't render the search input. With remote options, the local options are displayed instead. |
| `name` | string | — | Passed back in `onChangeCallback`. |
| `className` | string | — | Extra classes (space separated) added to the root element of the widget. |

### Initial value

The initial value is resolved in this order:

1. `config.value` (or `data-value`).
2. The `value` attribute of the element (comma separated for multiple selects).
3. The `<option selected>` elements.
4. Empty (`''` or `[]`).

### onChangeCallback

```js
onChangeCallback: ({value, name, option}) => {}
```

Called every time the value changes from the UI or through `setValue`. `value` is a string (or an array in
multiple mode), `name` is `config.name` and `option` is the last selected option object (`undefined` when the
value was cleared or removed).

Slektr also dispatches a bubbling `change` event on the original element.

### initOptionsCallback

```js
initOptionsCallback: (slektr) => Promise<Option[]>
```

Called once on initialization. The returned options are appended to the list and the current value is
re-rendered, which is useful to show the label of a preselected value whose options live on a server:

```js
new Slektr(el, {
  value: '42',
  initOptionsCallback: () => fetch('/api/users/42').then(r => r.json()).then(user => [{value: user.id, label: user.name}])
});
```

### searchOptionsCallback

```js
searchOptionsCallback: (query, slektr) => Promise<Option[]>
```

Enables remote search. The callback runs when the user types at least 2 characters, debounced by 300ms. A
spinner (`.slektr-fetch-options-spinner`) is shown while the request is in progress and only the response of
the latest request is rendered. Local options are not displayed while remote search is enabled (unless
`hideSearch` is set).

```js
new Slektr(el, {
  searchOptionsCallback: query => fetch(`/api/users?q=${encodeURIComponent(query)}`).then(r => r.json())
});
```

The selected remote options are added to the original `<select>` so the value is submitted with the form.

### renderOptionCallback / renderValueCallback

```js
renderOptionCallback: (option, slektr) => string | Node
renderValueCallback: (option, slektr) => string | Node
```

Customize how an option is rendered in the dropdown and how a selected value is rendered in the field. A
returned string is inserted as **HTML**, a `Node` is appended as is.

By default labels are inserted as plain text. When returning HTML strings make sure to escape any user
provided data to avoid XSS.

```js
new Slektr(el, {
  renderOptionCallback: option => {
    let el = document.createElement('span');
    el.textContent = `${option.label} (${option.email})`;
    return el;
  }
});
```

## API

### setValue(value, ignoreCallback = false)

Sets a new value (an array in multiple mode), re-renders the field and syncs the original element. When
`ignoreCallback` is `true` neither `onChangeCallback` nor the `change` event are triggered, which is useful
to avoid loops when syncing from external state.

```js
window.slektr.color.setValue('red');
window.slektr.tags.setValue(['js', 'rb'], true);
```

### resetValue()

Clears the value (`''` or `[]`) and triggers the change callback.

### showOptions() / hideOptions()

Open or close the dropdown programmatically.

## Keyboard

| Key | Action |
| --- | --- |
| `↓` / `↑` | Move the current selection (groups are skipped). |
| `Enter` | Select the current option. |
| `Escape` | Close the dropdown. |

## Styling

Include `dist/slektr.css` (compiled from `src/slektr.scss`). The default theme is neutral and inherits the font
of the page. There are three ways to customize it, from the least to the most intrusive.

### 1. CSS custom properties (recommended)

Every color, size and spacing of the default theme reads a `--slektr-*` custom property and falls back to the
default value when the property is not defined. Set them on `:root` for a global theme, on any container to
theme a section of the page, or on a single widget:

```css
/* Global theme */
:root {
  --slektr-primary: #7c3aed;
  --slektr-highlight-bg: #7c3aed;
  --slektr-focus-ring: rgba(124, 58, 237, 0.25);
  --slektr-selected-bg: #f5f3ff;
  --slektr-selected-color: #6d28d9;
  --slektr-radius: 8px;
}

/* Smaller widgets inside filters bars */
.filters {
  --slektr-font-size: 13px;
  --slektr-min-height: 1.75em;
}

/* Dark mode */
@media (prefers-color-scheme: dark) {
  :root {
    --slektr-bg: #1f2937;
    --slektr-dropdown-bg: #1f2937;
    --slektr-input-bg: #111827;
    --slektr-border-color: #374151;
    --slektr-muted-color: #9ca3af;
    --slektr-tag-bg: #374151;
    --slektr-tag-border-color: #4b5563;
    --slektr-selected-bg: #1e3a8a;
    --slektr-selected-color: #bfdbfe;
  }
}
```

| Property | Default | Description |
| --- | --- | --- |
| `--slektr-font-size` | `1em` | Font size of the widget (all the spacing is relative to it). |
| `--slektr-color` | `inherit` | Text color. |
| `--slektr-bg` | `#fff` | Background of the field. |
| `--slektr-border-color` | `#d1d5db` | Border of the field, dropdown and search input. |
| `--slektr-border-width` | `1px` | Border width of the field and dropdown. |
| `--slektr-radius` | `6px` | Border radius of the field and dropdown. |
| `--slektr-min-width` | `10em` | Minimum width of the widget. |
| `--slektr-min-height` | `2.375em` | Minimum height of the field. |
| `--slektr-padding-y` | `0.25em` | Vertical padding of the field. |
| `--slektr-padding-x` | `0.75em` | Horizontal padding of the field. |
| `--slektr-muted-color` | `#6b7280` | Placeholder, caret and group headers. |
| `--slektr-primary` | `#2563eb` | Border of the open widget, focused input and spinner. |
| `--slektr-focus-ring` | `rgba(37, 99, 235, 0.25)` | Color of the focus ring (`box-shadow`). |
| `--slektr-highlight-bg` | `#2563eb` | Background of the hovered / keyboard highlighted option. |
| `--slektr-highlight-color` | `#fff` | Text of the highlighted option. |
| `--slektr-selected-bg` | `#eff6ff` | Background of the selected options. |
| `--slektr-selected-color` | `#1d4ed8` | Text of the selected options. |
| `--slektr-tag-bg` | `#f3f4f6` | Background of the values of a multiple select. |
| `--slektr-tag-color` | `inherit` | Text of the values of a multiple select. |
| `--slektr-tag-border-color` | `#e5e7eb` | Border of the values of a multiple select. |
| `--slektr-tag-radius` | `4px` | Border radius of the values of a multiple select. |
| `--slektr-delete-color` | `#9ca3af` | Delete buttons. |
| `--slektr-delete-hover-color` | `#dc2626` | Delete buttons on hover. |
| `--slektr-dropdown-bg` | `#fff` | Background of the dropdown. |
| `--slektr-dropdown-offset` | `4px` | Gap between the field and the dropdown. |
| `--slektr-dropdown-max-height` | `240px` | Max height of the options list before scrolling. |
| `--slektr-dropdown-shadow` | soft shadow | `box-shadow` of the dropdown. |
| `--slektr-z-index` | `99999` | `z-index` of the dropdown. |
| `--slektr-option-padding-y` | `0.375em` | Vertical padding of the options. |
| `--slektr-option-padding-x` | `0.625em` | Horizontal padding of the options. |
| `--slektr-option-radius` | `4px` | Border radius of the options and search input. |
| `--slektr-indent` | `0.75em` | Extra left padding per level of nested groups. |
| `--slektr-input-bg` | `#fff` | Background of the search input. |
| `--slektr-transition` | `0.15s ease` | Duration and easing of the transitions (`0s` to disable them). |

### 2. Overriding the CSS rules

The default rules use selectors like `.slektr .slektr-option`. Load your stylesheet after `slektr.css` and use
selectors with the same (or higher) specificity:

```css
.slektr .slektr-option.current_selection {
  background: none;
  text-decoration: underline;
}

/* Hide the caret */
.slektr .slektr-field::after {
  display: none;
}
```

The classes of the original `<select>` are **not** copied to the widget, since classes meant for native
selects (like Bootstrap's `form-control`) would break its layout. To target a specific widget use the
`className` option (or `data-class-name`):

```html
<select name="country" data-class-name="country-select">...</select>
```

```css
.slektr.country-select {
  width: 100%;
  --slektr-radius: 0;
}
```

Margins and width can be set on the root element (`.slektr`); use `.slektr-field` to change the inner spacing.

A few values are set by the JavaScript:

- The dropdown gets an inline `min-width` equal to the width of the widget. It can still grow to fit long
  options; set `width` or `max-width` on `.slektr .slektr-options-container` to constrain it.
- Options and group headers get a `--slektr-level` custom property with their nesting level, used to compute
  the indentation.

### 3. Your own stylesheet

To start from scratch don't include `slektr.css` and style the classes below, or copy `src/slektr.scss` into
your project and change the `$defaults` map. Remember that the dropdown must be `position: absolute` and the
options list needs a `max-height` with `overflow: auto`.

### CSS classes

| Class | Element |
| --- | --- |
| `.slektr` | Root element. |
| `.slektr.slektr-open` | Root element while the dropdown is open. |
| `.slektr-field`, `.slektr-field-single`, `.slektr-field-multiple` | The clickable field. The caret is its `::after`. |
| `.slektr-prompt` | Placeholder (also has the legacy `.slektr-propmt` class). |
| `.slektr-single-value` | Selected value in single mode. |
| `.slektr-multiple-option`, `.slektr-multiple-option-label` | Each selected value in multiple mode. |
| `.slektr-single-option-delete`, `.slektr-multiple-option-delete` | Delete buttons (contain an `svg` that uses `fill: currentColor`). |
| `.slektr-options-container`, `.slektr-options-container-list` | Dropdown and its scrollable list. |
| `.slektr-options-filter-container`, `.slektr-options-filter-input` | Search input and its wrapper. |
| `.slektr-option` | Option. `data-level` holds the nesting level. |
| `.slektr-option.selected` | Selected option. |
| `.slektr-option.current_selection` | Option highlighted with the mouse or the keyboard. |
| `.slektr-option-group` | Group header. |
| `.slektr-fetch-options-spinner` | Remote search spinner. |

## Development

The source lives in `src/` and is bundled with [esbuild](https://esbuild.github.io/) into `dist/`.

```sh
npm install
npm run build   # builds dist/slektr.js and dist/slektr.css
npm test        # runs the test suite
```

### Project structure

```
src/slektr.js      Library source (ES module)
src/slektr.scss    Styles
dist/              Build output (published to npm, committed to the repo)
esbuild.mjs        Build script
test/              Tests (node:test + jsdom)
demo/index.html    Playground with the different modes and theme examples
```

To try the widget in a browser run `npm run build`, serve the project root with any static server (e.g.
`npx serve .`) and open `/demo/`. The page has to be served over HTTP because it loads ES modules.

### Tests

Tests use the built-in Node.js test runner (Node 22+) and [jsdom](https://github.com/jsdom/jsdom). They run
against `src/slektr.js` directly, so no build is required. `test/setup.mjs` creates a fresh DOM for every test
and provides helpers to dispatch events; exceptions thrown inside event listeners are rethrown so they make
the tests fail.

### Releasing

```sh
npm test
npm run build
# bump "version" in package.json
npm publish
```

## License

MIT
