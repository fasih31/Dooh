import content from './guides.json';
import arabicContent from './guides.ar.json';
import { faqsFor, guidesFor, guidesUpdatedFor, setHelp } from './help-answer';

/**
 * The support assistant with both languages' guides already in it, for the tests and for scripts.
 * Pages import lib/help-answer instead and load only the language they show.
 */
setHelp('en', content);
setHelp('ar', arabicContent);

export * from './help-answer';
export const guides = guidesFor('en');
export const faqs = faqsFor('en');
export const guidesUpdated = guidesUpdatedFor('en');
