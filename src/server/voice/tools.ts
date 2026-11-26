import { Type, type FunctionDeclaration } from '@google/genai';
import type { ActionResult, ContactFieldUpdates, EspoCrmController } from '../browser/EspoCrmController.js';

export const AGENT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_screen_state',
    description:
      'Inspect the current EspoCRM browser screen, active route, open form field values, validation errors, or opened contact record. Use whenever you need to verify what is currently on screen.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'navigate_to_contacts',
    description: 'Navigate to the Contacts list view in EspoCRM using the left navigation sidebar.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'open_create_contact_form',
    description:
      'Open the Create Contact form in EspoCRM (navigates to Contacts first if needed). Does not fill or save anything yet.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'fill_contact_fields',
    description:
      'Fill or update one or more fields on the EspoCRM Create Contact form. Can be called multiple times to add details or correct a field before saving. Does NOT click Save.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        salutation: {
          type: Type.STRING,
          description: 'Optional salutation: Mr., Ms., Mrs., Dr., or empty string to clear.'
        },
        firstName: {
          type: Type.STRING,
          description: 'Contact first name.'
        },
        lastName: {
          type: Type.STRING,
          description: 'Contact last name (required by EspoCRM to save).'
        },
        email: {
          type: Type.STRING,
          description: 'Primary email address.'
        },
        phone: {
          type: Type.STRING,
          description: 'Primary phone number.'
        },
        phoneType: {
          type: Type.STRING,
          description: 'Phone type: Mobile, Office, Home, Fax, or Other.'
        },
        accountName: {
          type: Type.STRING,
          description:
            'Existing EspoCRM company/account name to search and link via autocomplete (e.g. "Intelacard", "Janeville").'
        },
        title: {
          type: Type.STRING,
          description:
            'Job title on the linked Account. Only works once an Account is linked (can be passed together with accountName).'
        },
        description: {
          type: Type.STRING,
          description: 'Notes or description about the contact.'
        },
        street: { type: Type.STRING, description: 'Street address.' },
        city: { type: Type.STRING, description: 'City.' },
        state: { type: Type.STRING, description: 'State or province.' },
        postalCode: { type: Type.STRING, description: 'Postal / ZIP code.' },
        country: { type: Type.STRING, description: 'Country.' }
      }
    }
  },
  {
    name: 'save_contact',
    description:
      'Click Save on the Create Contact form and verify that EspoCRM saves and opens the new Contact detail record. Only call after the user confirms or asks to save.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'search_and_open_contact',
    description: 'Search for a contact by name or email in EspoCRM Contacts and open their record.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Contact name or email to search for.'
        }
      },
      required: ['query']
    }
  },
  {
    name: 'cancel_contact_form',
    description: 'Cancel the currently open Create Contact form without saving.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  }
];

export const TOOL_LABELS: Record<string, string> = {
  get_screen_state: 'Inspecting screen state',
  navigate_to_contacts: 'Navigating to Contacts',
  open_create_contact_form: 'Opening Create Contact form',
  fill_contact_fields: 'Updating contact fields',
  save_contact: 'Saving & verifying contact',
  search_and_open_contact: 'Searching Contacts',
  cancel_contact_form: 'Cancelling contact form'
};

export async function executeAgentTool(
  name: string,
  args: Record<string, unknown> | undefined,
  controller: EspoCrmController
): Promise<ActionResult> {
  switch (name) {
    case 'get_screen_state': {
      const screen = await controller.getScreenState();
      return {
        ok: true,
        summary: `Current EspoCRM view is "${screen.view}" (${screen.hash}).`,
        screen
      };
    }
    case 'navigate_to_contacts':
      return controller.navigateToContacts();

    case 'open_create_contact_form':
      return controller.openCreateContactForm();

    case 'fill_contact_fields':
      return controller.fillContactFields((args ?? {}) as ContactFieldUpdates);

    case 'save_contact':
      return controller.saveContact();

    case 'search_and_open_contact': {
      const query = typeof args?.query === 'string' ? args.query.trim() : '';
      if (!query) {
        const screen = await controller.getScreenState();
        return { ok: false, summary: 'Please provide a name or email to search for.', screen };
      }
      return controller.searchAndOpenContact(query);
    }

    case 'cancel_contact_form':
      return controller.cancelForm();

    default: {
      const screen = await controller.getScreenState();
      return {
        ok: false,
        summary: `Unknown tool "${name}".`,
        screen
      };
    }
  }
}
