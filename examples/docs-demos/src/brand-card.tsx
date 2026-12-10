// The same files as the "Branded card" code on the Banner designs page.
import { ConsentUI } from '../../../apps/storybook-react/src/docs-recipes/brand-card';
import { brandTheme } from '../../../apps/storybook-react/src/docs-recipes/consent-theme';
import { mountDemo } from './demo';

mountDemo(ConsentUI, { options: { theme: brandTheme } });
