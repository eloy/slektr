// src/slektr.js
var Slektr = class {
  /**
   * @param {HTMLSelectElement} el - The select element to replace.
   * @param {Object} config - Options, see the README. They take precedence
   *   over the data-* attributes of the element.
   */
  constructor(el, config = {}) {
    if (el.dataset.slektr) {
      throw "Slektr is already initialized";
    }
    this.config = Object.assign({}, buildConfigFromElement(el), config);
    el.dataset.slektr = true;
    this.originalEl = el;
    this.toggleOptions = this.toggleOptions.bind(this);
    this.onClickOnOption = this.onClickOnOption.bind(this);
    this.onMouseEnterOption = this.onMouseEnterOption.bind(this);
    this.removeValueFromMultiple = this.removeValueFromMultiple.bind(this);
    this.resetValue = this.resetValue.bind(this);
    this.filterInputChanged = this.filterInputChanged.bind(this);
    this.fetchFilteredRemoteOptions = this.fetchFilteredRemoteOptions.bind(this);
    this.onClickOutside = this.onClickOutside.bind(this);
    this.onKeyPress = this.onKeyPress.bind(this);
    el.style.display = "none";
    this.setInitialValue();
    this.initOptions();
    this.buildElement();
    if (!window.slektr)
      window.slektr = {};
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
    if (this.config.searchOptionsCallback) {
      this.config.remoteOptions = true;
    }
  }
  /**
   * Runs config.initOptionsCallback and appends the returned options. The value
   * is rendered again because its label may only be known now.
   */
  initRemoteOptions() {
    if (!this.config.initOptionsCallback)
      return;
    this.config.initOptionsCallback(this).then((options) => {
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
        value = Array.isArray(value) ? [...value] : String(value).split(",").filter((item) => item.length > 0);
      }
      return this.value = value;
    }
    if (this.originalEl.hasAttribute("value")) {
      value = this.originalEl.getAttribute("value");
      if (this.config.multiple) {
        value = value.split(",").filter((item) => item && item.length > 0);
      }
      return this.value = value;
    }
    let selected_options = filterOptions(this.originalEl, (o) => o.selected);
    if (selected_options.length > 0) {
      if (this.config.multiple) {
        return this.value = selected_options.map((o) => o.value);
      } else {
        return this.value = selected_options[0].value;
      }
    }
    return this.value = this.config.multiple ? [] : "";
  }
  // ---------------------------------------------------------------------------
  // Dropdown
  // ---------------------------------------------------------------------------
  /**
   * Click handler of the field: opens or closes the dropdown.
   */
  toggleOptions(e) {
    if (e.target.tagName.toUpperCase() === "A")
      return;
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
    if (this.optionsDisplayed)
      return;
    this.buildOptionsContainer();
    this.slektrEl.classList.add("slektr-open");
    window.addEventListener("click", this.onClickOutside);
    this.optionsContainerListEl.addEventListener("click", this.onClickOnOption);
    this.optionsContainerListEl.addEventListener("mouseenter", this.onMouseEnterOption, true);
    window.addEventListener("keydown", this.onKeyPress, true);
    this.optionsDisplayed = true;
    if (this.config.remoteOptions && !this.config.hideSearch)
      return;
    let optionsEl = this.buildOptions(this.getCurrentOptions());
    this.optionsContainerListEl.replaceChildren(...optionsEl);
    this.scrollToSelectedOption(this.value);
  }
  /**
   * Closes the dropdown, removes its listeners and resets the search state.
   */
  hideOptions() {
    if (!this.optionsDisplayed)
      return;
    if (this.filterRemoteOptionsPid) {
      clearTimeout(this.filterRemoteOptionsPid);
      this.filterRemoteOptionsPid = void 0;
    }
    this.remoteRequestId = (this.remoteRequestId || 0) + 1;
    window.removeEventListener("click", this.onClickOutside);
    this.optionsContainerListEl.removeEventListener("click", this.onClickOnOption);
    this.optionsContainerListEl.removeEventListener("mouseenter", this.onMouseEnterOption, true);
    window.removeEventListener("keydown", this.onKeyPress, true);
    if (this.filterInput) {
      this.filterInput.removeEventListener("input", this.filterInputChanged);
    }
    this.filter = void 0;
    this.filteredOptions = void 0;
    this.currentSelection = void 0;
    this.optionsContainerListEl.remove();
    this.optionsContainerEl.remove();
    this.slektrEl.classList.remove("slektr-open");
    this.optionsDisplayed = false;
  }
  /**
   * Closes the dropdown when the user clicks anywhere outside the widget.
   */
  onClickOutside(e) {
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
    let optionEl = closestOptionEl(e.target);
    if (!optionEl)
      return;
    this.setCurrentSelection(optionEl);
  }
  /**
   * Moves the highlight (.current_selection) to the given option element.
   */
  setCurrentSelection(optionEl) {
    if (this.currentSelection) {
      this.currentSelection.classList.remove("current_selection");
    }
    this.currentSelection = optionEl;
    optionEl.classList.add("current_selection");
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
    let validOptions = Array.from(this.optionsContainerListEl.children).filter((o) => o.slektr_option);
    if (validOptions.length === 0)
      return;
    let index = 0;
    if (this.currentSelection) {
      index = validOptions.indexOf(this.currentSelection) + offset;
      if (index < 0 || index >= validOptions.length)
        return;
    }
    this.setCurrentSelection(validOptions[index]);
    let list = this.optionsContainerListEl;
    let elOffset = findOffset(list, (el) => el === this.currentSelection);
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
    let offset = findOffset(this.optionsContainerListEl, (el) => el.slektr_option && el.slektr_option.value === value);
    let elementHeight = this.optionsContainerListEl.clientHeight;
    let yPosition = offset - elementHeight / 2;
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
    this.currentSelection = void 0;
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
    this.filteredOptions = filterOptions(this.options, (o) => {
      var _a;
      return String((_a = o.label) != null ? _a : "").toLowerCase().includes(search);
    });
    this.resetOptions();
  }
  /**
   * Debounces the remote search: the request is sent once the user stops typing
   * for FETCH_REMOTE_OPTIONS_TIMEOUT ms. Queries shorter than 2 characters are ignored.
   */
  filterRemoteOptions(filter) {
    if (filter.length < 2)
      return;
    if (this.filterRemoteOptionsPid) {
      clearTimeout(this.filterRemoteOptionsPid);
    }
    this.filterRemoteOptionsPid = setTimeout(this.fetchFilteredRemoteOptions, FETCH_REMOTE_OPTIONS_TIMEOUT, filter);
  }
  /**
   * Calls config.searchOptionsCallback and renders the results.
   */
  fetchFilteredRemoteOptions(filter) {
    this.filterRemoteOptionsPid = void 0;
    this.showFetchingRemoteOptionsLoader();
    let requestId = this.remoteRequestId = (this.remoteRequestId || 0) + 1;
    this.config.searchOptionsCallback(filter, this).then((options) => {
      if (requestId !== this.remoteRequestId || !this.optionsDisplayed)
        return;
      this.currentSelection = void 0;
      let optionsEl = this.buildOptions(options || []);
      this.optionsContainerListEl.replaceChildren(...optionsEl);
    });
  }
  /**
   * Replaces the list content with a spinner while a remote search is running.
   */
  showFetchingRemoteOptionsLoader() {
    let spinner = document.createElement("div");
    spinner.className = "slektr-fetch-options-spinner";
    this.optionsContainerListEl.replaceChildren(spinner);
  }
  /**
   * Renders the list again with the current (maybe filtered) options.
   */
  resetOptions() {
    this.currentSelection = void 0;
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
      e.preventDefault();
      e.stopPropagation();
    }
    this.value = this.config.multiple ? [] : "";
    this.selectedOption = void 0;
    this.onValueChanged();
  }
  /**
   * Click handler of the delete button of each value of a multiple select.
   */
  removeValueFromMultiple(e) {
    e.preventDefault();
    e.stopPropagation();
    let value = e.currentTarget.slektr_value;
    let index = indexOfValue(this.value, value);
    if (index === -1)
      return;
    this.value.splice(index, 1);
    this.selectedOption = void 0;
    this.onValueChanged();
  }
  /**
   * Click handler of the options list (delegated to the list element).
   */
  onClickOnOption(e) {
    let optionEl = closestOptionEl(e.target);
    if (!optionEl)
      return;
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
  setValue(value, ignoreCallback = false) {
    this.value = value;
    this.onValueChanged(ignoreCallback);
  }
  /**
   * Common path after every change of the value: render, sync the original
   * element and notify.
   */
  onValueChanged(ignoreCallback = false) {
    this.renderValue(this.value);
    this.setOriginalElValue(this.value);
    if (!ignoreCallback) {
      this.originalEl.dispatchEvent(new Event("change", { bubbles: true }));
      this.config.onChangeCallback && this.config.onChangeCallback({ value: this.value, name: this.config.name, option: this.selectedOption });
    }
  }
  /**
   * Syncs the original select: selects the <option> elements matching the
   * value and deselects the rest.
   */
  setOriginalElValue(value) {
    let values = this.config.multiple ? value || [] : [value];
    values = values.filter((v) => !isBlank(v));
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
    let exists = Array.from(this.originalEl.options).some((o) => o.value == value);
    if (exists)
      return;
    let optionEl = document.createElement("option");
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
    if (!option)
      return;
    if (this.config.renderValueCallback) {
      let valueEl = this.config.renderValueCallback(option, this);
      if (typeof valueEl === "string") {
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
    let el = document.createElement("div");
    el.className = "slektr-single-value";
    let option = findOption(value, this.options);
    this.renderValueContent(el, option);
    this.fieldEl.append(el);
    if (this.config.allowBlank) {
      let deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "slektr-single-option-delete";
      deleteButton.appendChild(deleteIconElement());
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
      let el = document.createElement("div");
      el.className = "slektr-multiple-option";
      let badge = document.createElement("div");
      badge.className = "slektr-multiple-option-label";
      let option = findOption(value, this.options);
      this.renderValueContent(badge, option);
      el.appendChild(badge);
      if (!this.config.disableDelete) {
        let deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "slektr-multiple-option-delete";
        deleteButton.slektr_value = value;
        deleteButton.appendChild(deleteIconElement());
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
    let prompt = document.createElement("span");
    prompt.className = "slektr-prompt slektr-propmt";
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
    let el = document.createElement("div");
    let classNames = ["slektr"];
    if (this.config.className) {
      classNames.push(...String(this.config.className).split(/\s+/).filter((c) => c.length > 0));
    }
    el.className = classNames.join(" ");
    this.originalEl.after(el);
    this.slektrEl = el;
    this.buildField();
    this.renderValue(this.value);
  }
  /**
   * Creates the clickable field that displays the value.
   */
  buildField() {
    let el = document.createElement("div");
    el.addEventListener("click", this.toggleOptions, false);
    let extraClassName = this.config.multiple ? "slektr-field-multiple" : "slektr-field-single";
    el.className = "slektr-field " + extraClassName;
    this.slektrEl.append(el);
    this.fieldEl = el;
  }
  /**
   * Creates the dropdown with the search input and the (empty) options list.
   * It's recreated every time the dropdown is opened.
   */
  buildOptionsContainer() {
    let el = document.createElement("div");
    el.className = "slektr-options-container";
    el.style.minWidth = this.slektrEl.offsetWidth + "px";
    this.slektrEl.append(el);
    this.buildOptionsFilter(el);
    let list = document.createElement("div");
    list.className = "slektr-options-container-list";
    el.append(list);
    this.optionsContainerEl = el;
    this.optionsContainerListEl = list;
  }
  /**
   * Creates the search input (unless config.hideSearch) and focuses it.
   */
  buildOptionsFilter(container) {
    if (this.config.hideSearch)
      return;
    let el = document.createElement("div");
    el.className = "slektr-options-filter-container";
    container.append(el);
    let input = document.createElement("input");
    input.setAttribute("type", "text");
    input.setAttribute("placeholder", "Enter search text");
    input.className = "slektr-options-filter-input";
    el.append(input);
    input.focus();
    this.filterInput = input;
    this.filterInput.addEventListener("input", this.filterInputChanged);
  }
  /**
   * Builds the elements of a list of options. Groups are flattened: the result
   * is a flat array with each group header followed by its options.
   * @param {Array} options
   * @param {number} level - Nesting level, used for the indentation.
   * @returns {HTMLElement[]}
   */
  buildOptions(options, level = 0) {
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
  buildOptionGroup(group, level = 0) {
    let el = document.createElement("div");
    el.dataset.level = level;
    el.className = "slektr-option-group";
    el.slektrGroup = group;
    el.style.setProperty("--slektr-level", level);
    el.appendChild(document.createTextNode(group.label));
    let groupOptions = this.buildOptions(group.options, level + 1);
    groupOptions.unshift(el);
    return groupOptions;
  }
  /**
   * Builds the element of a single option.
   */
  buildOption(option, level = 0) {
    let el = document.createElement("div");
    el.style.setProperty("--slektr-level", level);
    el.dataset.level = level;
    let classList = ["slektr-option"];
    if (this.isOptionSelected(option.value)) {
      classList.push("selected");
    }
    el.className = classList.join(" ");
    this.buildOptionValueContent(el, option);
    el.slektr_option = option;
    return el;
  }
  /**
   * Fills `el` with the content of an option, using config.renderOptionCallback
   * if present. Strings returned by the callback are inserted as HTML, default
   * labels as text.
   */
  buildOptionValueContent(el, option) {
    if (!option)
      return;
    if (this.config.renderOptionCallback) {
      let optionEl = this.config.renderOptionCallback(option, this);
      if (typeof optionEl === "string") {
        el.innerHTML = optionEl;
      } else {
        el.append(optionEl);
      }
    } else {
      el.textContent = option.label;
    }
  }
};
var FETCH_REMOTE_OPTIONS_TIMEOUT = 300;
var KEY_ARROW_DOWN = 40;
var KEY_ARROW_UP = 38;
var KEY_ENTER = 13;
var KEY_ESCAPE = 27;
function buildConfigFromElement(el) {
  let config = {};
  config.multiple = el.multiple;
  for (let key of Object.keys(el.dataset)) {
    let config_key = camelize(key);
    config[config_key] = parseDataValue(el.dataset[key]);
  }
  return config;
}
function parseDataValue(value) {
  if (value === "true")
    return true;
  if (value === "false")
    return false;
  return value;
}
function isBlank(value) {
  return value === void 0 || value === null || value === "" || Array.isArray(value) && value.length === 0;
}
function optionValue(option) {
  return option.hasOwnProperty("value") ? option.value : option.label;
}
function indexOfValue(values, value) {
  return values.findIndex((v) => v == value);
}
function closestOptionEl(el) {
  while (el && el.nodeType === 1) {
    if (el.slektr_option)
      return el;
    if (el.classList.contains("slektr-options-container-list"))
      return null;
    el = el.parentNode;
  }
  return null;
}
function extractOptions(el) {
  let options = [];
  for (let child of el.children) {
    if (child.tagName.toUpperCase() === "OPTGROUP") {
      let groupOptions = extractOptions(child);
      let groupData = { group: true, label: child.label, options: groupOptions };
      options.push(groupData);
    } else {
      options.push({ label: child.label, value: child.value });
    }
  }
  return options;
}
function findOption(value, options) {
  for (let opt of options) {
    if (opt.group) {
      let option = findOption(value, opt.options);
      if (option !== void 0)
        return option;
    } else {
      if (opt.value == value) {
        return opt;
      }
    }
  }
  return void 0;
}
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
function filterOptions(options, callback) {
  let filteredOptions = [];
  for (let option of options) {
    if (option.group) {
      let group_options = filterOptions(option.options, callback);
      if (group_options.length > 0) {
        let group = { group: true, label: option.label, options: group_options };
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
function camelize(str) {
  if (!str.includes("_"))
    return str;
  return str.toLowerCase().replace(/[^a-zA-Z0-9]+(.)/g, (m, chr) => chr.toUpperCase());
}
var DELETE_ICON_PATH = "M36,12c13.255,0,24,10.745,24,24c0,13.255-10.745,24-24,24S12,49.255,12,36C12,22.745,22.745,12,36,12z M40.243,44.485	c1.171,1.171,3.071,1.172,4.243,0c1.172-1.172,1.171-3.071,0-4.243C44.253,40.01,42.063,37.82,40.243,36	c1.82-1.82,4.01-4.01,4.243-4.243c1.171-1.171,1.172-3.071,0-4.243c-1.171-1.171-3.071-1.171-4.243,0	C40.01,27.747,37.82,29.937,36,31.757c-1.82-1.82-4.01-4.01-4.243-4.243c-1.171-1.171-3.071-1.172-4.243,0	c-1.172,1.172-1.171,3.071,0,4.243c0.232,0.232,2.423,2.423,4.243,4.243c-1.82,1.82-4.01,4.01-4.243,4.243	c-1.171,1.171-1.171,3.071,0,4.243c1.172,1.172,3.071,1.171,4.243,0c0.232-0.232,2.423-2.423,4.243-4.243	C37.82,42.063,40.01,44.253,40.243,44.485z";
function deleteIconElement(opt = {}) {
  let size = opt.size || 20;
  let path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", DELETE_ICON_PATH);
  let svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("x", 0);
  svg.setAttribute("y", 0);
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("viewBox", "0 0 72 72");
  svg.appendChild(path);
  return svg;
}
export {
  Slektr as default
};
