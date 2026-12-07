/**
 * Slektr: a dependency-free replacement for select2.
 *
 * It hides a native <select> element and renders a searchable dropdown after
 * it. The original element is kept as the source of truth for forms: every
 * change in the widget is synced back to its <option> elements.
 *
 * Overview of the DOM built by the widget:
 *
 *   div.slektr                            (this.slektrEl)
 *     div.slektr-field                    (this.fieldEl, renders the value)
 *     div.slektr-options-container        (this.optionsContainerEl, only while open)
 *       div.slektr-options-filter-container > input.slektr-options-filter-input
 *       div.slektr-options-container-list (this.optionsContainerListEl)
 *
 * Options are plain objects: {value, label} or, for groups,
 * {group: true, label, options: [...]}. The option object rendered by each
 * element is stored in its `slektr_option` property.
 */
export default class Slektr {
  /**
   * @param {HTMLSelectElement} el - The select element to replace.
   * @param {Object} config - Options, see the README. They take precedence
   *   over the data-* attributes of the element.
   */
  constructor(el, config={}) {
    if (el.dataset.slektr) {
      throw("Slektr is already initialized");
    }

    this.config = Object.assign({}, buildConfigFromElement(el), config);

    // Flag the element so it can't be initialized twice
    el.dataset.slektr = true;

    this.originalEl = el;

    // Bind the handlers once so the same reference can be used to remove them
    this.toggleOptions = this.toggleOptions.bind(this);
    this.onClickOnOption = this.onClickOnOption.bind(this);
    this.onMouseEnterOption = this.onMouseEnterOption.bind(this);
    this.removeValueFromMultiple = this.removeValueFromMultiple.bind(this);
    this.resetValue = this.resetValue.bind(this);
    this.filterInputChanged = this.filterInputChanged.bind(this);
    this.fetchFilteredRemoteOptions = this.fetchFilteredRemoteOptions.bind(this);
    this.onClickOutside = this.onClickOutside.bind(this);
    this.onKeyPress = this.onKeyPress.bind(this);

    // The original element stays in the DOM (hidden) so it's submitted with the form
    el.style.display = 'none';

    this.setInitialValue();
    this.initOptions();

    // Create the widget and insert it after the original select
    this.buildElement();

    // Global registry, allows to access the instances by the field name
    if (!window.slektr) window.slektr = {};
    window.slektr[el.name] = this;
  }


  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------

  /**
   * Builds the list of options from the DOM, config.options and, asynchronously,
   * from config.initOptionsCallback.
   */
  initOptions() {
    this.options = [];

    this.domOptions = extractOptions(this.originalEl);

    if (this.domOptions) {
      this.options = this.options.concat(this.domOptions);
    }

    if (this.config.options) {
      this.options = this.options.concat(this.config.options);
    }

    this.initRemoteOptions();

    // A search callback switches the filter from local to remote mode
    if (this.config.searchOptionsCallback) {
      this.config.remoteOptions = true;
    }
  }


  /**
   * Runs config.initOptionsCallback and appends the returned options. The value
   * is rendered again because its label may only be known now.
   */
  initRemoteOptions() {
    if (!this.config.initOptionsCallback) return;
    this.config.initOptionsCallback(this).then(options => {
      if (options && Array.isArray(options) && options.length > 0) {
        this.options = this.options.concat(options);
        this.setOriginalElValue(this.value);
        this.renderValue(this.value);
      }
    });
  }


  /**
   * Resolves the initial value, in order of precedence: config.value, the value
   * attribute of the element and its selected options. Multiple selects always
   * get an array (comma separated strings are split).
   */
  setInitialValue() {
    let value;

    if (!isBlank(this.config.value)) {
      value = this.config.value;
      if (this.config.multiple) {
        // Copy arrays: the value is mutated in place when options are added or removed
        value = Array.isArray(value) ? [...value] : String(value).split(',').filter(item => item.length > 0);
      }
      return this.value = value;
    }

    if (this.originalEl.hasAttribute('value')) {
      value = this.originalEl.getAttribute('value');
      if (this.config.multiple) {
        value = value.split(',').filter(item => item && item.length > 0);
      }
      return this.value = value;
    }

    let selected_options = filterOptions(this.originalEl, o => o.selected);
    if (selected_options.length > 0) {
      if (this.config.multiple) {
        return this.value = selected_options.map(o => o.value);
      } else {
        return this.value = selected_options[0].value;
      }
    }

    return this.value = this.config.multiple ? [] : '';
  }


  // ---------------------------------------------------------------------------
  // Dropdown
  // ---------------------------------------------------------------------------

  /**
   * Click handler of the field: opens or closes the dropdown.
   */
  toggleOptions(e) {
    // Let links rendered by renderValueCallback work without opening the dropdown
    if (e.target.tagName.toUpperCase() === 'A') return;

    if (this.optionsDisplayed) {
      this.hideOptions();
    } else {
      this.showOptions();
    }
  }


  /**
   * Opens the dropdown and starts listening to the mouse and keyboard.
   */
  showOptions() {
    if (this.optionsDisplayed) return;

    this.buildOptionsContainer();
    this.slektrEl.classList.add('slektr-open');
    window.addEventListener('click', this.onClickOutside);
    this.optionsContainerListEl.addEventListener("click", this.onClickOnOption);
    // mouseenter doesn't bubble, capture it to handle all the options with a single listener
    this.optionsContainerListEl.addEventListener("mouseenter", this.onMouseEnterOption, true);

    // Capture phase so arrows and enter are handled before the page reacts to them
    window.addEventListener('keydown', this.onKeyPress, true);
    this.optionsDisplayed = true;

    // With remote search the list stays empty until the user types something.
    // If the search input is hidden the user can't type, so show the local options.
    if (this.config.remoteOptions && !this.config.hideSearch) return;

    let optionsEl = this.buildOptions(this.getCurrentOptions());
    this.optionsContainerListEl.replaceChildren(...optionsEl);

    this.scrollToSelectedOption(this.value);
  }


  /**
   * Closes the dropdown, removes its listeners and resets the search state.
   */
  hideOptions() {
    if (!this.optionsDisplayed) return;

    // Cancel any pending remote search and ignore in-flight responses
    if (this.filterRemoteOptionsPid) {
      clearTimeout(this.filterRemoteOptionsPid);
      this.filterRemoteOptionsPid = undefined;
    }
    this.remoteRequestId = (this.remoteRequestId || 0) + 1;

    window.removeEventListener('click', this.onClickOutside);
    this.optionsContainerListEl.removeEventListener("click", this.onClickOnOption);
    this.optionsContainerListEl.removeEventListener("mouseenter", this.onMouseEnterOption, true);

    window.removeEventListener('keydown', this.onKeyPress, true);

    if (this.filterInput) {
      this.filterInput.removeEventListener('input', this.filterInputChanged);
    }

    this.filter = undefined;
    this.filteredOptions = undefined;
    this.currentSelection = undefined;

    this.optionsContainerListEl.remove();
    this.optionsContainerEl.remove();
    this.slektrEl.classList.remove('slektr-open');
    this.optionsDisplayed = false;
  }


  /**
   * Closes the dropdown when the user clicks anywhere outside the widget.
   */
  onClickOutside(e) {
    // composedPath() instead of e.target: inside a shadow DOM, listeners on
    // window receive e.target retargeted to the shadow host
    if (!e.composedPath().includes(this.slektrEl)) {
      this.hideOptions();
    }
  }


  /**
   * Keyboard navigation while the dropdown is open.
   */
  onKeyPress(e) {
    if (e.keyCode === KEY_ARROW_UP) {
      this.selectPrevOption();
    } else if (e.keyCode === KEY_ARROW_DOWN) {
      this.selectNextOption();
    } else if (e.keyCode === KEY_ENTER && this.currentSelection) {
      // Don't submit the form
      e.preventDefault();
      this.selectOption(this.currentSelection.slektr_option);
    } else if (e.keyCode === KEY_ESCAPE) {
      this.hideOptions();
    }
  }


  /**
   * Highlights the option under the mouse, so the mouse and the keyboard share
   * the same "current selection".
   */
  onMouseEnterOption(e) {
    // The event also fires for the list itself, groups and the inner
    // elements of custom rendered options
    let optionEl = closestOptionEl(e.target);
    if (!optionEl) return;

    this.setCurrentSelection(optionEl);
  }


  /**
   * Moves the highlight (.current_selection) to the given option element.
   */
  setCurrentSelection(optionEl) {
    if (this.currentSelection) {
      this.currentSelection.classList.remove('current_selection');
    }
    this.currentSelection = optionEl;
    optionEl.classList.add('current_selection');
  }


  selectNextOption() {
    this.selectCurrentSelection(1);
  }


  selectPrevOption() {
    this.selectCurrentSelection(-1);
  }


  /**
   * Moves the highlight `offset` positions (1 or -1), skipping group headers
   * and the spinner, and scrolls the list to keep it visible. The first arrow
   * press highlights the first option.
   */
  selectCurrentSelection(offset) {
    let validOptions = Array.from(this.optionsContainerListEl.children).filter(o => o.slektr_option);
    if (validOptions.length === 0) return;

    let index = 0;
    if (this.currentSelection) {
      index = validOptions.indexOf(this.currentSelection) + offset;
      // Stop at the edges of the list
      if (index < 0 || index >= validOptions.length) return;
    }

    this.setCurrentSelection(validOptions[index]);

    // Scroll the list only if the option is out of the visible area
    let list = this.optionsContainerListEl;
    let elOffset = findOffset(list, el => el === this.currentSelection);
    let elHeight = this.currentSelection.clientHeight;
    if (elOffset < list.scrollTop) {
      list.scrollTo(0, elOffset);
    } else if (elOffset + elHeight > list.scrollTop + list.clientHeight) {
      list.scrollTo(0, elOffset + elHeight - list.clientHeight);
    }
  }


  /**
   * Scrolls the list so the selected option is vertically centered.
   */
  scrollToSelectedOption(value) {
    let offset = findOffset(this.optionsContainerListEl, el => el.slektr_option && el.slektr_option.value === value);
    let elementHeight = this.optionsContainerListEl.clientHeight;
    let yPosition = offset - (elementHeight / 2);
    yPosition = Math.max(0, yPosition);
    this.optionsContainerListEl.scrollTo(0, yPosition);
  }


  // ---------------------------------------------------------------------------
  // Search
  // ---------------------------------------------------------------------------

  /**
   * Input handler of the search field.
   */
  filterInputChanged(e) {
    this.filter = e.target.value;
    // The highlighted option may not be part of the new results
    this.currentSelection = undefined;
    if (this.config.remoteOptions) {
      this.filterRemoteOptions(this.filter);
    } else {
      this.filterLocalOptions(this.filter);
    }
  }


  /**
   * Options to display: the filtered ones while searching, all of them otherwise.
   */
  getCurrentOptions() {
    if (this.filter) {
      return this.filteredOptions;
    } else {
      return this.options;
    }
  }


  /**
   * Case insensitive substring search over the labels. Groups are kept only
   * if some of their options match.
   */
  filterLocalOptions(filter) {
    let search = filter.toLowerCase();
    this.filteredOptions = filterOptions(this.options, o => String(o.label ?? '').toLowerCase().includes(search));
    this.resetOptions();
  }


  /**
   * Debounces the remote search: the request is sent once the user stops typing
   * for FETCH_REMOTE_OPTIONS_TIMEOUT ms. Queries shorter than 2 characters are ignored.
   */
  filterRemoteOptions(filter) {
    if (filter.length < 2) return;

    if (this.filterRemoteOptionsPid) {
      clearTimeout(this.filterRemoteOptionsPid);
    }

    this.filterRemoteOptionsPid = setTimeout(this.fetchFilteredRemoteOptions, FETCH_REMOTE_OPTIONS_TIMEOUT, filter);
  }


  /**
   * Calls config.searchOptionsCallback and renders the results.
   */
  fetchFilteredRemoteOptions(filter) {
    this.filterRemoteOptionsPid = undefined;
    this.showFetchingRemoteOptionsLoader();

    // Only the latest request is rendered, older responses are discarded
    let requestId = this.remoteRequestId = (this.remoteRequestId || 0) + 1;
    this.config.searchOptionsCallback(filter, this).then(options => {
      if (requestId !== this.remoteRequestId || !this.optionsDisplayed) return;
      this.currentSelection = undefined;
      let optionsEl = this.buildOptions(options || []);
      this.optionsContainerListEl.replaceChildren(...optionsEl);
    });
  }


  /**
   * Replaces the list content with a spinner while a remote search is running.
   */
  showFetchingRemoteOptionsLoader() {
    let spinner = document.createElement('div');
    spinner.className = "slektr-fetch-options-spinner";

    this.optionsContainerListEl.replaceChildren(spinner);
  }


  /**
   * Renders the list again with the current (maybe filtered) options.
   */
  resetOptions() {
    this.currentSelection = undefined;
    let optionsEl = this.buildOptions(this.getCurrentOptions());
    this.optionsContainerListEl.replaceChildren(...optionsEl);
  }


  // ---------------------------------------------------------------------------
  // Value
  // ---------------------------------------------------------------------------

  /**
   * Clears the value. Public API and click handler of the allowBlank button.
   * @param {Event} [e]
   */
  resetValue(e) {
    if (e) {
      // Don't submit the form and don't open the dropdown
      e.preventDefault();
      e.stopPropagation();
    }
    this.value = this.config.multiple ? [] : '';
    this.selectedOption = undefined;
    this.onValueChanged();
  }


  /**
   * Click handler of the delete button of each value of a multiple select.
   */
  removeValueFromMultiple(e) {
    // Don't submit the form and don't open the dropdown
    e.preventDefault();
    e.stopPropagation();
    // currentTarget is the button, target may be the svg icon inside it
    let value = e.currentTarget.slektr_value;
    let index = indexOfValue(this.value, value);
    if (index === -1) return;
    this.value.splice(index, 1);
    this.selectedOption = undefined;
    this.onValueChanged();
  }


  /**
   * Click handler of the options list (delegated to the list element).
   */
  onClickOnOption(e) {
    let optionEl = closestOptionEl(e.target);
    if (!optionEl) return;
    this.selectOption(optionEl.slektr_option);
  }


  /**
   * Selects an option: replaces the value of single selects or appends it to
   * multiple ones, then closes the dropdown.
   * @param {Object} option
   */
  selectOption(option) {
    let value = optionValue(option);
    if (this.config.multiple) {
      if (indexOfValue(this.value, value) === -1) {
        this.value.push(value);
      }
    } else {
      this.value = value;
    }
    this.selectedOption = option;

    // Remote options are not part of this.options, keep the selected ones so
    // the value can be rendered with its label
    if (this.config.remoteOptions) {
      this.selectRemoteOption(option);
    }

    this.hideOptions();
    this.onValueChanged();
  }


  /**
   * Stores a selected remote option in this.options.
   */
  selectRemoteOption(option) {
    if (this.config.multiple) {
      if (!findOption(optionValue(option), this.options)) {
        this.options.push(option);
      }
    } else {
      this.options = [option];
    }
  }


  /**
   * Public API: sets a new value (an array for multiple selects).
   * @param {string|Array} value
   * @param {boolean} ignoreCallback - Skip onChangeCallback and the change event.
   */
  setValue(value, ignoreCallback=false) {
    this.value = value;
    this.onValueChanged(ignoreCallback);
  }


  /**
   * Common path after every change of the value: render, sync the original
   * element and notify.
   */
  onValueChanged(ignoreCallback=false) {
    this.renderValue(this.value);
    this.setOriginalElValue(this.value);

    if (!ignoreCallback) {
      // Notify listeners of the original element (forms, frameworks, etc)
      this.originalEl.dispatchEvent(new Event('change', {bubbles: true}));

      this.config.onChangeCallback && this.config.onChangeCallback({value: this.value, name: this.config.name, option: this.selectedOption});
    }
  }


  /**
   * Syncs the original select: selects the <option> elements matching the
   * value and deselects the rest.
   */
  setOriginalElValue(value) {
    let values = this.config.multiple ? (value || []) : [value];
    values = values.filter(v => !isBlank(v));

    // Make sure the selected options exist on the original el so they are submitted
    for (let v of values) {
      let option = findOption(v, this.options) || findOption(v, this.selectedOption ? [this.selectedOption] : []);
      this.addOriginalElOption(v, option && option.label);
    }

    for (let optionEl of this.originalEl.options) {
      optionEl.selected = indexOfValue(values, optionEl.value) !== -1;
    }
  }


  /**
   * Appends an <option> to the original select unless one with the same value exists.
   */
  addOriginalElOption(value, label) {
    let exists = Array.from(this.originalEl.options).some(o => o.value == value);
    if (exists) return;

    let optionEl = document.createElement('option');
    optionEl.value = value;
    optionEl.textContent = isBlank(label) ? value : label;
    this.originalEl.appendChild(optionEl);
  }


  isOptionSelected(value) {
    if (this.config.multiple) {
      return indexOfValue(this.value, value) !== -1;
    } else {
      return !isBlank(this.value) && value == this.value;
    }
  }


  // ---------------------------------------------------------------------------
  // Rendering of the field
  // ---------------------------------------------------------------------------

  /**
   * Renders the value inside the field, replacing the previous content.
   */
  renderValue(value) {
    // The listeners of the removed buttons are garbage collected with them
    this.fieldEl.replaceChildren();

    if (this.config.multiple) {
      this.renderMultipleValue(value);
    } else {
      this.renderSingleValue(value);
    }
  }


  /**
   * Fills `el` with the content of a selected option, using
   * config.renderValueCallback if present. Strings returned by the callback
   * are inserted as HTML, default labels as text.
   */
  renderValueContent(el, option) {
    if (!option) return;
    if (this.config.renderValueCallback) {
      let valueEl = this.config.renderValueCallback(option, this);
      if (typeof(valueEl) === 'string') {
        el.innerHTML = valueEl;
      } else {
        el.append(valueEl);
      }
    } else {
      el.textContent = option.label;
    }
  }


  /**
   * Single select: the label plus, with allowBlank, a button to clear it.
   */
  renderSingleValue(value) {
    if (isBlank(value)) {
      this.renderPrompt();
      return;
    }

    let el = document.createElement('div');
    el.className = "slektr-single-value";

    let option = findOption(value, this.options);
    this.renderValueContent(el, option);
    this.fieldEl.append(el);

    if (this.config.allowBlank) {
      let deleteButton = document.createElement('button');
      // Avoid submitting the form if the click is not prevented
      deleteButton.type = 'button';
      deleteButton.className = 'slektr-single-option-delete';
      deleteButton.appendChild(deleteIconElement());
      // Capture phase so the field doesn't toggle the dropdown
      deleteButton.addEventListener("click", this.resetValue, true);
      this.fieldEl.appendChild(deleteButton);
    }
  }


  /**
   * Multiple select: one badge per value, each with its own delete button
   * unless config.disableDelete is set.
   */
  renderMultipleValue(values) {
    if (!values || values.length === 0) {
      this.renderPrompt();
      return;
    }

    for (let value of values) {
      let el = document.createElement('div');
      el.className = "slektr-multiple-option";

      let badge = document.createElement('div');
      badge.className = 'slektr-multiple-option-label';

      let option = findOption(value, this.options);
      this.renderValueContent(badge, option);
      el.appendChild(badge);

      if (!this.config.disableDelete) {
        let deleteButton = document.createElement('button');
        // Avoid submitting the form if the click is not prevented
        deleteButton.type = 'button';
        deleteButton.className = 'slektr-multiple-option-delete';
        // Read by removeValueFromMultiple
        deleteButton.slektr_value = value;
        deleteButton.appendChild(deleteIconElement());
        // Capture phase so the field doesn't toggle the dropdown
        deleteButton.addEventListener("click", this.removeValueFromMultiple, true);
        el.appendChild(deleteButton);
      }

      this.fieldEl.appendChild(el);
    }
  }


  /**
   * Placeholder shown when there is no value.
   */
  renderPrompt() {
    let prompt = document.createElement('span');
    // 'slektr-propmt' is kept for backwards compatibility with existing styles
    prompt.className = 'slektr-prompt slektr-propmt';
    prompt.textContent = this.config.placeholder || "Select option";
    this.fieldEl.appendChild(prompt);
  }


  // ---------------------------------------------------------------------------
  // DOM construction
  // ---------------------------------------------------------------------------

  /**
   * Creates the root element and the field, and renders the initial value.
   */
  buildElement() {
    let el = document.createElement('div');

    // The classes of the original element are not copied: they are meant for a
    // native select (e.g. Bootstrap's form-control) and break the widget layout.
    // config.className allows to add classes to the widget instead.
    let classNames = ['slektr'];
    if (this.config.className) {
      classNames.push(...String(this.config.className).split(/\s+/).filter(c => c.length > 0));
    }
    el.className = classNames.join(' ');

    this.originalEl.after(el);
    this.slektrEl = el;

    this.buildField();

    this.renderValue(this.value);
  }


  /**
   * Creates the clickable field that displays the value.
   */
  buildField() {
    let el = document.createElement('div');
    el.addEventListener("click", this.toggleOptions, false);
    let extraClassName = this.config.multiple ? 'slektr-field-multiple' : 'slektr-field-single';
    el.className = 'slektr-field ' + extraClassName;
    this.slektrEl.append(el);
    this.fieldEl = el;
  }


  /**
   * Creates the dropdown with the search input and the (empty) options list.
   * It's recreated every time the dropdown is opened.
   */
  buildOptionsContainer() {
    let el = document.createElement('div');
    el.className = 'slektr-options-container';
    // min-width (not width) so the dropdown can be resized from CSS
    el.style.minWidth = this.slektrEl.offsetWidth + 'px';
    this.slektrEl.append(el);
    this.buildOptionsFilter(el);

    let list = document.createElement('div');
    list.className = 'slektr-options-container-list';
    el.append(list);

    this.optionsContainerEl = el;
    this.optionsContainerListEl = list;
  }


  /**
   * Creates the search input (unless config.hideSearch) and focuses it.
   */
  buildOptionsFilter(container) {
    if (this.config.hideSearch) return;

    let el = document.createElement('div');
    el.className = 'slektr-options-filter-container';
    container.append(el);

    let input = document.createElement('input');
    input.setAttribute('type', 'text');
    input.setAttribute('placeholder', 'Enter search text');
    input.className = 'slektr-options-filter-input';
    el.append(input);
    input.focus();
    this.filterInput = input;
    this.filterInput.addEventListener('input', this.filterInputChanged);
  }


  /**
   * Builds the elements of a list of options. Groups are flattened: the result
   * is a flat array with each group header followed by its options.
   * @param {Array} options
   * @param {number} level - Nesting level, used for the indentation.
   * @returns {HTMLElement[]}
   */
  buildOptions(options, level=0) {
    let optionsEl = [];
    for (let opt of options) {
      if (opt.group) {
        optionsEl = optionsEl.concat(this.buildOptionGroup(opt, level));
      } else {
        optionsEl.push(this.buildOption(opt, level));
      }
    }
    return optionsEl;
  }


  /**
   * Builds a group header followed by the elements of its options.
   */
  buildOptionGroup(group, level=0) {
    let el = document.createElement('div');
    el.dataset.level = level;
    el.className = 'slektr-option-group';
    // Marks the element as a group header
    el.slektrGroup = group;

    // The indentation is computed in CSS from this property
    el.style.setProperty('--slektr-level', level);
    el.appendChild(document.createTextNode(group.label));

    let groupOptions = this.buildOptions(group.options, level + 1);
    groupOptions.unshift(el);
    return groupOptions;
  }


  /**
   * Builds the element of a single option.
   */
  buildOption(option, level=0) {
    let el = document.createElement('div');
    // The indentation is computed in CSS from this property
    el.style.setProperty('--slektr-level', level);
    el.dataset.level = level;

    let classList = ['slektr-option'];
    if (this.isOptionSelected(option.value)) {
      classList.push('selected');
    }
    el.className = classList.join(' ');

    this.buildOptionValueContent(el, option);
    // Used by the click, mouse and keyboard handlers to get the option back
    el.slektr_option = option;

    return el;
  }


  /**
   * Fills `el` with the content of an option, using config.renderOptionCallback
   * if present. Strings returned by the callback are inserted as HTML, default
   * labels as text.
   */
  buildOptionValueContent(el, option) {
    if (!option) return;
    if (this.config.renderOptionCallback) {
      let optionEl = this.config.renderOptionCallback(option, this);
      if (typeof(optionEl) === 'string') {
        el.innerHTML = optionEl;
      } else {
        el.append(optionEl);
      }
    } else {
      el.textContent = option.label;
    }
  }
}


// Delay of the remote search after the last keystroke, in ms
const FETCH_REMOTE_OPTIONS_TIMEOUT = 300;

const KEY_ARROW_DOWN = 40;
const KEY_ARROW_UP = 38;
const KEY_ENTER = 13;
const KEY_ESCAPE = 27;

/**
 * Reads the config from the element: the multiple attribute and every data-*
 * attribute (data-allow-blank and data-allow_blank both become allowBlank).
 */
function buildConfigFromElement(el) {
  let config = {};
  config.multiple = el.multiple;

  for (let key of Object.keys(el.dataset)) {
    let config_key = camelize(key);
    config[config_key] = parseDataValue(el.dataset[key]);
  }
  return config;
}


// data-* attributes are always strings, convert the boolean ones
function parseDataValue(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}


// Empty value: undefined, null, '' or []. Unlike a falsy check, 0 is a valid value.
function isBlank(value) {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}


// Options without a value use their label as value
function optionValue(option) {
  return option.hasOwnProperty('value') ? option.value : option.label;
}


// Values may be numbers (remote options) or strings (DOM), compare them loosely
function indexOfValue(values, value) {
  return values.findIndex(v => v == value);
}


/**
 * Returns the option element that contains `el` (or `el` itself), or null if
 * it's not inside an option (the list, a group header, the spinner...).
 */
function closestOptionEl(el) {
  while (el && el.nodeType === 1) {
    if (el.slektr_option) return el;
    if (el.classList.contains('slektr-options-container-list')) return null;
    el = el.parentNode;
  }
  return null;
}


/**
 * Converts the <option> and <optgroup> children of an element into option objects.
 */
function extractOptions(el) {
  let options = [];

  for (let child of el.children) {
    if (child.tagName.toUpperCase() === 'OPTGROUP') {
      let groupOptions = extractOptions(child);
      let groupData = {group: true, label: child.label, options: groupOptions};
      options.push(groupData);
    } else {
      options.push({label: child.label, value: child.value});
    }
  }


  return options;
}


/**
 * Finds the option with the given value, searching inside groups.
 */
function findOption(value, options) {
  for (let opt of options) {
    if (opt.group) {
      let option = findOption(value, opt.options);
      if (option !== undefined) return option;
    } else {
      // We use == to compare integers and strings
      if (opt.value == value) {
        return opt;
      }
    }
  }
  return undefined;
}


/**
 * Vertical offset, inside `container`, of the first child matching `callback`.
 * Computed from the heights of the previous siblings. Returns 0 if none matches.
 */
function findOffset(container, callback) {
  let offset = 0;
  for (let el of container.children) {
    if (callback(el)) {
      return offset;
    }
    offset = offset + el.clientHeight;
  }
  return 0;
}


/**
 * Returns the options (and groups with at least one option) matching
 * `callback`. Works both with option objects and with the <option> elements
 * of a select.
 */
function filterOptions(options, callback) {
  let filteredOptions = [];
  for (let option of options) {
    if (option.group) {
      let group_options = filterOptions(option.options, callback);
      if (group_options.length > 0) {
        let group = {group: true, label: option.label, options: group_options};
        filteredOptions.push(group);
      }
    } else {
      if (callback(option)) {
        filteredOptions.push(option);
      }
    }
  }
  return filteredOptions;
}


// snake_case to camelCase. The browser already camelizes kebab-case data attributes.
function camelize(str) {
  if (!str.includes('_')) return str;
  return str.toLowerCase().replace(/[^a-zA-Z0-9]+(.)/g, (m, chr) => chr.toUpperCase());
}


// Circle with a cross, 72x72 viewBox
const DELETE_ICON_PATH = 'M36,12c13.255,0,24,10.745,24,24c0,13.255-10.745,24-24,24S12,49.255,12,36C12,22.745,22.745,12,36,12z M40.243,44.485	c1.171,1.171,3.071,1.172,4.243,0c1.172-1.172,1.171-3.071,0-4.243C44.253,40.01,42.063,37.82,40.243,36	c1.82-1.82,4.01-4.01,4.243-4.243c1.171-1.171,1.172-3.071,0-4.243c-1.171-1.171-3.071-1.171-4.243,0	C40.01,27.747,37.82,29.937,36,31.757c-1.82-1.82-4.01-4.01-4.243-4.243c-1.171-1.171-3.071-1.172-4.243,0	c-1.172,1.172-1.171,3.071,0,4.243c0.232,0.232,2.423,2.423,4.243,4.243c-1.82,1.82-4.01,4.01-4.243,4.243	c-1.171,1.171-1.171,3.071,0,4.243c1.172,1.172,3.071,1.171,4.243,0c0.232-0.232,2.423-2.423,4.243-4.243	C37.82,42.063,40.01,44.253,40.243,44.485z'

/**
 * Builds the SVG icon of the delete buttons. The size can be overridden with CSS.
 */
function deleteIconElement(opt={}) {
  let size = opt.size || 20;

  let path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute("d", DELETE_ICON_PATH);

  let svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('x', 0);
  svg.setAttribute('y', 0);
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('viewBox', '0 0 72 72');

  svg.appendChild(path);
  return svg;
}
