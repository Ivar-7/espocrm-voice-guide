/**
 * Single source of truth for EspoCRM public demo DOM selectors.
 * Verified directly against https://demo.us.espocrm.com/
 */
export const ESPO_SELECTORS = {
  login: {
    submitButton: 'button#btn-login, button[type="submit"]:has-text("Login")',
    usernameSelect: 'select[name="username"], #field-userName'
  },
  nav: {
    contactsLink: 'a[href="#Contact"]',
    homeLink: 'a[href="#"]'
  },
  contactsList: {
    createButton: 'a[data-action="create"][href="#Contact/create"]',
    searchInput: 'input[data-name="textFilter"]',
    searchButton: 'button[data-action="search"]',
    firstRowLink: 'table.table tbody tr td[data-name="name"] a.link'
  },
  contactForm: {
    saveButton: 'button[data-action="save"]',
    cancelButton: 'button[data-action="cancel"]',
    nameField: '.field[data-name="name"]',
    salutationSelectizeInput: '.field[data-name="name"] .selectize-input',
    salutationSelectizeOption: '.field[data-name="name"] .selectize-dropdown .option',
    firstNameInput: 'input[placeholder="First Name"], input[data-name="firstName"]',
    lastNameInput: 'input[placeholder="Last Name"], input[data-name="lastName"]',
    accountsField: '.field[data-name="accounts"]',
    accountsInput: '.field[data-name="accounts"] input[data-name="accountsName"], .field[data-name="accounts"] input[placeholder="Select"]',
    accountsAutocompleteItem: '.autocomplete-suggestions .autocomplete-suggestion',
    accountsLinkedRow: '.field[data-name="accounts"] .link-container .list-group-item',
    accountsTitleInput: '.field[data-name="accounts"] input[placeholder="Title"]',
    emailInput: '.field[data-name="emailAddress"] input.email-address, .field[data-name="emailAddress"] input[type="email"]',
    phoneTypeSelectizeInput: '.field[data-name="phoneNumber"] .selectize-input',
    phoneTypeSelectizeOption: '.field[data-name="phoneNumber"] .selectize-dropdown .option',
    phoneInput: '.field[data-name="phoneNumber"] input.phone-number, .field[data-name="phoneNumber"] input[type="input"], .field[data-name="phoneNumber"] input.form-control:not([type="hidden"])',
    streetInput: 'textarea[placeholder="Street"], input[placeholder="Street"]',
    cityInput: 'input[placeholder="City"]',
    stateInput: 'input[placeholder="State"]',
    postalCodeInput: 'input[placeholder="Postal Code"]',
    countryInput: 'input[placeholder="Country"]',
    descriptionTextarea: '.field[data-name="description"] textarea, textarea[data-name="description"]',
    errorCells: '.cell.has-error, .form-group.has-error'
  },
  contactDetail: {
    headerTitle: '.header-title, .page-header h3',
    editButton: 'button[data-action="edit"]'
  },
  modal: {
    confirmButton: '.modal.in button[data-name="confirm"], .modal.show button[data-name="confirm"]'
  }
} as const;
