/**
 * Gmail Recipes
 *
 * @example
 * import { emailTriage } from 'lobster/recipes/gmail';
 *
 * const result = await emailTriage({ query: 'newer_than:1d' }).run();
 */

export { emailTriage } from './triage.js';
export { gmailSearch, gmailSend } from './stages/index.js';

// Register recipes
import { registerRecipe } from '../registry.js';
import { emailTriage } from './triage.js';

registerRecipe(emailTriage);
